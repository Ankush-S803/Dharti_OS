"""The daily office, workshop and owner actions, each done for real and then read back."""
import json
import socket
import threading
import time
import uuid
from datetime import datetime, timedelta

import httpx
import uvicorn
from sqlalchemy import select

from app.config import TZ
from app.db import SessionLocal
from app.models import Booking, Farmer, LoanEmi, Resource, SparePart, SubsidyClaim, Tool, ToolLoan, Village
from app.services import billing
from app.services.events import announce
from app.services.money import Line

today = lambda: datetime.now(TZ).date()
soon = lambda n=1: (today() + timedelta(days=n)).isoformat()


def ok(r, code=200):
    assert r.status_code == code, r.text
    return r.json()


def new_farmer(staff, name="Naya Kisan", phone=None):
    with SessionLocal() as db:
        village = db.scalar(select(Village.id).where(Village.name == "Hatod"))
    return ok(staff.post("/api/farmers", json={"name": name, "phone": phone or f"63{uuid.uuid4().int % 10**8:08d}", "village_id": village}), 201)


def first(model, *where):
    with SessionLocal() as db:
        return db.scalars(select(model).where(*where).order_by(model.id)).first()


def test_farmer_is_added_edited_found_and_has_a_page(client):
    staff, f = client("staff"), new_farmer(client("staff"))
    body = {"name": "Naya Kisan Patel", "phone": f["phone"], "village_id": f["village_id"], "crop_sale_on": soon(40)}
    assert ok(staff.patch(f"/api/farmers/{f['id']}", json=body))["name"] == "Naya Kisan Patel"
    assert staff.post("/api/farmers", json=body).status_code == 409
    size = ok(staff.post(f"/api/farmers/{f['id']}/fields", json={"name": "Khet 1", "value": 8, "unit": "bigha"}), 201)
    page = ok(staff.get(f"/api/farmers/{f['id']}"))
    assert page["fields"][0]["area_acres"] == size["area_acres"] == round(8 * page["acres_per_bigha"], 3) and page["balance"] == 0
    assert [x["id"] for x in ok(staff.get("/api/farmers", params={"q": f["phone"]}))["rows"]] == [f["id"]]
    assert ok(staff.get("/api/farmers", params={"q": "%"}))["total"] == 0                        # % is a letter here, not "everything"


def test_a_booking_can_be_cancelled_once(client):
    staff, f = client("staff"), new_farmer(client("staff"))
    field = ok(staff.post(f"/api/farmers/{f['id']}/fields", json={"name": "Khet", "value": 3, "unit": "acre"}), 201)["id"]
    b = ok(staff.post("/api/bookings", json={"farmer_id": f["id"], "field_id": field, "service": "rotavator", "crop": "Wheat", "wanted_on": soon()}), 201)
    ok(staff.post(f"/api/bookings/{b['id']}/cancel", json={}))
    assert staff.post(f"/api/bookings/{b['id']}/cancel", json={}).status_code == 409
    assert first(Booking, Booking.id == b["id"]).status == "cancelled"
    assert any("रद्द" in m["body"] for m in ok(staff.get("/api/messages", params={"phone": f["phone"]})))


def test_owner_moves_a_ticket_and_everyone_sees_why(client):
    staff, tickets = client("staff"), []
    for _ in range(2):
        f = new_farmer(staff)
        field = ok(staff.post(f"/api/farmers/{f['id']}/fields", json={"name": "Khet", "value": 3, "unit": "acre"}), 201)["id"]
        tickets.append(ok(staff.post("/api/bookings", json={"farmer_id": f["id"], "field_id": field, "service": "rotavator", "crop": "Wheat", "wanted_on": soon()}), 201)["ticket_no"])
    body = {"ticket": tickets[1], "before": tickets[0], "reason": "Field floods tomorrow"}
    assert staff.post("/api/queue/jump", json=body).status_code == 403
    assert client("owner").post("/api/queue/jump", json={**body, "reason": ""}).status_code == 422
    ok(client("owner").post("/api/queue/jump", json=body))
    line = [w for w in ok(client().get("/api/public/queue"))["waiting"] if w["ticket_no"] in tickets]
    assert [w["ticket_no"] for w in line] == tickets[::-1] and line[0]["moved_reason"] == "Field floods tomorrow"


def test_request_is_closed(client):
    r = ok(client("staff").post("/api/requests", json={"channel": "missed_call", "phone": "9876500012"}), 201)
    ok(client("staff").post(f"/api/requests/{r['id']}/close", json={}))
    assert client("staff").post(f"/api/requests/{r['id']}/close", json={}).status_code == 409


def test_workshop_repairs_a_machine_and_uses_a_part(client):
    m, part = first(Resource, Resource.kind == "straw_reaper"), first(SparePart, SparePart.stock > 0)
    b = ok(client("mechanic").post("/api/breakdowns", json={"resource_id": m.id, "note": "Belt is torn"}), 201)
    assert first(Resource, Resource.id == m.id).status != "active"
    ok(client("mechanic").post(f"/api/breakdowns/{b['breakdown_id']}/fixed", json={"cost": 450, "part_id": part.id}))
    assert client("mechanic").post(f"/api/breakdowns/{b['breakdown_id']}/fixed", json={"cost": 1}).status_code == 409
    assert first(Resource, Resource.id == m.id).status == "active" and first(SparePart, SparePart.id == part.id).stock == part.stock - 1
    assert ok(client("mechanic").post(f"/api/parts/{part.id}/stock", json={"add": 5}))["stock"] == part.stock + 4
    ok(client("mechanic").post(f"/api/machines/{m.id}/serviced", json={"cost": 900, "note": "Oil"}))
    operator = first(Resource, Resource.kind == "operator")
    assert client("mechanic").post(f"/api/machines/{operator.id}/serviced", json={"cost": 1}).status_code == 422


def test_late_tool_reminder_then_repair(client):
    staff, tool = client("staff"), first(Tool, Tool.status == "in_store")
    loan = ok(staff.post(f"/api/tools/{tool.id}/out", json={"farmer_id": new_farmer(staff)["id"], "days": 2, "condition": "good"}), 201)
    assert staff.post(f"/api/loans/{loan['id']}/remind", json={}).status_code == 409             # not late yet
    with SessionLocal.begin() as db:
        x = db.get(ToolLoan, loan["id"])
        x.out_on, x.due_on = today() - timedelta(days=5), today() - timedelta(days=3)
    ok(staff.post(f"/api/loans/{loan['id']}/remind", json={}))
    ok(staff.post(f"/api/loans/{loan['id']}/back", json={"condition": "damaged", "damage": 100}))
    ok(client("mechanic").post(f"/api/tools/{tool.id}/repaired", json={}))
    assert first(Tool, Tool.id == tool.id).status == "in_store"


def test_bill_reminder_once_a_day(client):
    staff, f = client("staff"), new_farmer(client("staff"))
    with SessionLocal.begin() as db:
        bill = billing._create(db, db.get(Farmer, f["id"]), [Line("Trolley", 1, "hour", 500, 500)], None, today()).id
    ok(staff.post(f"/api/bills/{bill}/remind", json={}))
    assert staff.post(f"/api/bills/{bill}/remind", json={}).status_code == 409
    assert ok(staff.get("/api/bills", params={"q": f["phone"]}))["rows"][0]["left"] == 500


def test_owner_money_page(client):
    owner = client("owner")
    with SessionLocal.begin() as db:
        m = db.scalars(select(Resource).where(Resource.kind == "harvester")).first()
        man = db.scalars(select(Resource).where(Resource.kind == "operator").order_by(Resource.id.desc())).first()
        emi, claim = LoanEmi(resource_id=m.id, due_on=today(), amount=25000), SubsidyClaim(resource_id=m.id, scheme="SMAM", machine_cost=800000, pct=40, status="documents", history=[])
        db.add_all([emi, claim])
        db.flush()
        emi, claim, man = emi.id, claim.id, man.id
    ok(owner.post(f"/api/finance/emis/{emi}/paid", json={}))
    assert owner.post(f"/api/finance/emis/{emi}/paid", json={}).status_code == 409
    assert [ok(owner.post(f"/api/finance/subsidies/{claim}/next", json={}))["status"] for _ in range(4)] == ["submitted", "inspected", "approved", "received"]
    assert owner.post(f"/api/finance/subsidies/{claim}/next", json={}).status_code == 409
    page = ok(owner.get("/api/finance"))
    for o in page["operators"]:
        assert float(ok(owner.post("/api/finance/operators/pay", json={"operator_id": o["id"], "up_to": soon()}))["amount"]) == float(o["amount"]) > 0
    assert owner.post("/api/finance/operators/pay", json={"operator_id": man, "up_to": soon()}).status_code == 409
    assert ok(owner.get("/api/finance"))["operators"] == []


def test_reports_open_in_excel(client):
    for kind in ("machines", "dues", "bills"):
        r = client("owner").get(f"/api/reports/{kind}.csv")
        assert r.status_code == 200 and r.headers["content-type"].startswith("text/csv") and r.text.startswith("\ufeff")
        assert client("staff").get(f"/api/reports/{kind}.csv").status_code == 403


def test_pictures_are_private(client):
    from app.config import settings
    settings.upload_dir.mkdir(parents=True, exist_ok=True)
    name = uuid.uuid4().hex + ".png"
    (settings.upload_dir / name).write_bytes(b"\x89PNG\r\n\x1a\n")
    assert client("staff").get(f"/api/files/{name}").status_code == 200
    assert client("farmer").get(f"/api/files/{name}").status_code == 403
    assert client("staff").get("/api/files/..%2F..%2F.env").status_code in (404, 422)


def test_live_updates_reach_an_open_screen(client):
    """A real server on a real port: save something, and the open screen hears about it."""
    app = client().app
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="error"))
    threading.Thread(target=server.run, daemon=True).start()
    for _ in range(100):
        if server.started:
            break
        time.sleep(0.1)
    base = f"http://127.0.0.1:{port}/api"
    try:
        assert httpx.get(base + "/events").status_code == 401
        assert httpx.get(base + "/health").json() == {"ok": True}
        with httpx.stream("GET", base + "/events?public=1", timeout=10) as r:
            lines = r.iter_lines()
            next(lines)
            time.sleep(1)                                    # the database listener starts beside the server
            with SessionLocal.begin() as db:
                announce(db, "bookings")
            assert any(json.loads(x[5:]) == ["bookings"] for x in lines if x.startswith("data:"))     # the worker may speak first
    finally:
        server.should_exit = True


def test_sample_accounts_and_the_sample_rush(client, monkeypatch):
    from fastapi.testclient import TestClient
    from app.config import settings
    c = TestClient(client().app)
    assert ok(c.post("/api/auth/demo", json={"role": "staff"}))["role"] == "staff"
    made = ok(c.post("/api/rain/rush", json={}), 201)["tickets"]
    assert len(made) == 20 == len(set(made))
    assert c.post("/api/rain/rush", json={}).status_code == 409
    monkeypatch.setattr(settings, "demo_mode", False)                # a real business switches these off
    assert c.post("/api/auth/demo", json={"role": "owner"}).status_code == 404


def test_a_lost_answer_at_sign_up_does_not_confuse_the_farmer(client):
    from fastapi.testclient import TestClient
    phone, village = f"64{uuid.uuid4().int % 10**8:08d}", first(Village).id
    app, body = client().app, {"name": "Weak Signal", "phone": phone, "village_id": village, "password": "a-good-password"}
    code = ok(TestClient(app).post("/api/auth/signup", json=body))["demo_code"]
    ok(TestClient(app).post("/api/auth/verify", json={"phone": phone, "code": code}))
    again = TestClient(app).post("/api/auth/verify", json={"phone": phone, "code": code})
    assert again.status_code == 409 and "Sign in" in again.json()["detail"]

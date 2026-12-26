"""The full journey and every promise in the master plan, against a real PostgreSQL."""
import base64
import re
import threading
import uuid
from datetime import date, datetime, timedelta
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event, select, text
from sqlalchemy.exc import IntegrityError

from app.config import TZ, settings
from app.db import SessionLocal
from app.models import Allocation, Booking, Field, KhataEntry, Message, Resource, ToolLoan, User
from conftest import PASSWORD, PHONES

PNG = "data:image/png;base64," + base64.b64encode(b"\x89PNG\r\n\x1a\n" + b"0" * 60).decode()
soon = lambda n=1: (datetime.now(TZ).date() + timedelta(days=n)).isoformat()
stamp = lambda: datetime.now(TZ).isoformat()
act = lambda type, **kw: {"id": uuid.uuid4().hex, "at": stamp(), "type": type, **kw}


def ok(r, code=200):
    assert r.status_code == code, r.text
    return r.json()


def field_of(farmer_id: int) -> int:
    with SessionLocal() as db:
        return db.scalar(select(Field.id).where(Field.farmer_id == farmer_id))


def book(staff, farmer_id: int, service="seed_drill", days=1) -> dict:
    return ok(staff.post("/api/bookings", json={"farmer_id": farmer_id, "field_id": field_of(farmer_id), "service": service, "crop": "Wheat", "wanted_on": soon(days)}), 201)


def ids(kind: str) -> list[int]:
    with SessionLocal() as db:
        return list(db.scalars(select(Resource.id).where(Resource.kind == kind).order_by(Resource.id)))


def sent_code(phone: str) -> str:
    with SessionLocal() as db:
        return re.search(r"\d{6}", db.scalars(select(Message.body).where(Message.phone == phone, Message.kind == "code").order_by(Message.id.desc())).first())[0]


def set_job_now(booking_id: int) -> None:
    """Put a job on the test operator's phone for today, whatever the clock says."""
    from sqlalchemy.dialects.postgresql import Range
    with SessionLocal.begin() as db:
        b = db.get(Booking, booking_id)
        now = datetime.now(TZ)
        b.status, b.planned_start, b.planned_end, b.fair_start = "scheduled", now, now + timedelta(minutes=1), now
        for k in b.service.needs:
            db.add(Allocation(booking_id=b.id, resource_id=ids(k)[0], during=Range(now, now + timedelta(milliseconds=1))))


def test_roles_are_checked_on_the_server(client):
    assert client().get("/api/dashboard").status_code == 401
    for role in ("operator", "staff", "farmer", "mechanic"):
        assert client(role).get("/api/dashboard").status_code == 403
    assert client("operator").get("/api/farmers").status_code == 403
    assert client("farmer").get("/api/bills").status_code == 403
    assert client("staff").get("/api/my").status_code == 403
    ok(client("owner").get("/api/dashboard"))


def test_wrong_password_locks_after_five_tries(app):
    c = TestClient(app)
    codes = [c.post("/api/auth/login", json={"login": "6999999999", "password": "nope"}).status_code for _ in range(6)]
    assert codes == [401] * 5 + [429]


def test_farmer_signs_up_books_and_sees_a_ticket(app, monkeypatch):
    c = TestClient(app)
    who = {"name": "Naya Kisan", "phone": "6200000009", "password": "long-enough", "village_id": 2}
    monkeypatch.setattr(settings, "whatsapp_token", "t")
    monkeypatch.setattr(settings, "whatsapp_phone_id", "1")
    monkeypatch.setattr(settings, "whatsapp_allowed", "*")
    assert ok(c.post("/api/auth/signup", json=who)) == {"code_sent": True}
    code = sent_code(who["phone"])
    wrong = "000000" if code != "000000" else "111111"
    assert c.post("/api/auth/verify", json={"phone": who["phone"], "code": wrong}).status_code == 422
    me = ok(c.post("/api/auth/verify", json={"phone": who["phone"], "code": code}))
    assert me["role"] == "farmer"
    assert c.post("/api/auth/signup", json=who).status_code == 409
    f = ok(c.post("/api/my/fields", json={"name": "Ghar wala khet", "value": 12, "unit": "bigha"}), 201)
    assert f["area_acres"] == 3.3
    t = ok(c.post("/api/my/bookings", json={"farmer_id": me["farmer_id"], "field_id": f["id"], "service": "seed_drill", "crop": "Wheat", "wanted_on": soon()}), 201)
    mine = next(b for b in ok(c.get("/api/my"))["bookings"] if b["ticket_no"] == t["ticket_no"])
    assert mine["place"] >= 1
    assert c.post("/api/my/bookings", json={"farmer_id": 1, "field_id": 1, "service": "seed_drill", "crop": "Wheat", "wanted_on": soon()}).status_code == 403


@pytest.mark.parametrize("change", [{"wanted_on": (date.today() - timedelta(days=2)).isoformat()}, {"service": "helicopter"}, {"field_id": 999999}, {"crop": ""}, {"wanted_on": "soon"}])
def test_bad_bookings_are_refused(client, change):
    body = {"farmer_id": 3, "field_id": field_of(3), "service": "seed_drill", "crop": "Wheat", "wanted_on": soon()} | change
    r = client("staff").post("/api/bookings", json=body)
    assert r.status_code in (404, 422) and r.json()["detail"]


def test_two_people_book_the_same_tractor_at_the_same_second(client, app):
    staff = client("staff")
    a, b = book(staff, 10, "rotavator"), book(staff, 11, "rotavator")
    start = datetime.combine(date.fromisoformat(soon(20)), datetime.min.time(), TZ) + timedelta(hours=9)
    ops, results, gate = ids("operator"), {}, threading.Barrier(2)
    staff2 = TestClient(app)
    staff2.cookies = staff.cookies

    def go(c, booking, operator):
        gate.wait()
        results[booking["id"]] = c.post("/api/schedule/by-hand", json={"booking_id": booking["id"], "start": start.isoformat(), "crew": [ids("tractor")[7], operator]})
    threads = [threading.Thread(target=go, args=x) for x in ((staff, a, ops[8]), (staff2, b, ops[9]))]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert sorted(r.status_code for r in results.values()) == [200, 409]
    assert "database refused" in next(r for r in results.values() if r.status_code == 409).json()["detail"]
    with SessionLocal() as db:
        kept = db.scalars(select(Allocation.booking_id).where(Allocation.booking_id.in_([a["id"], b["id"]]))).all()
        assert len(kept) == 2 and len(set(kept)) == 1             # tractor + operator of the winner, nothing left from the loser


def test_drill_job_fails_completely_if_only_the_operator_is_busy(client):
    staff = client("staff")
    a, b = book(staff, 12, "rotavator"), book(staff, 13)
    start = (datetime.combine(date.fromisoformat(soon(21)), datetime.min.time(), TZ) + timedelta(hours=9)).isoformat()
    op = ids("operator")[5]
    ok(staff.post("/api/schedule/by-hand", json={"booking_id": a["id"], "start": start, "crew": [ids("tractor")[0], op]}))
    assert staff.post("/api/schedule/by-hand", json={"booking_id": b["id"], "start": start, "crew": [ids("seed_drill")[0], ids("tractor")[1], op]}).status_code == 409
    with SessionLocal() as db:
        assert not db.scalars(select(Allocation).where(Allocation.booking_id == b["id"])).all()
        assert db.get(Booking, b["id"]).status == "waiting"


def test_group_booking_plan_and_public_queue(client):
    staff = client("staff")
    fields = ok(staff.get("/api/groups/1/fields"))
    one_each = list({f["farmer"] + str(f["id"]): f["id"] for f in fields}.values())[:20]
    with SessionLocal() as db:
        used = set(db.scalars(select(Booking.field_id)))
    tickets = ok(staff.post("/api/bookings/bulk", json={"group_id": 1, "service": "seed_drill", "crop": "Wheat", "wanted_on": soon(), "field_ids": [i for i in one_each if i not in used]}), 201)["tickets"]
    assert len(set(tickets)) == len(tickets) >= 15
    public = ok(client().get("/api/public/queue"))
    assert [t["ticket_no"] for t in public["waiting"]] == sorted(t["ticket_no"] for t in public["waiting"])
    assert "phone" not in str(public)

    last = tickets[-1]
    assert staff.post("/api/queue/jump", json={"ticket": last, "before": tickets[0], "reason": "my cousin"}).status_code == 403
    ok(client("owner").post("/api/queue/jump", json={"ticket": last, "before": tickets[0], "reason": "Seed was already wet"}))
    order = ok(client().get("/api/public/queue"))["waiting"]
    spot = [t["ticket_no"] for t in order]
    assert spot.index(last) == spot.index(tickets[0]) - 1
    assert next(t for t in order if t["ticket_no"] == last)["moved_reason"] == "Seed was already wet"

    plan = ok(staff.post("/api/schedule/plan"), 201)
    assert not plan["unplaced"] and plan["driving"] <= plan["driving_fair"] and all(s["shift_minutes"] <= 60 for s in plan["slots"])
    assert ok(staff.post(f"/api/schedule/plan/{plan['id']}/apply"))["jobs"] == len(plan["slots"])
    assert staff.post(f"/api/schedule/plan/{plan['id']}/apply").status_code == 409
    assert ok(client().get("/api/public/queue"))["waiting"] == []


def test_breakdown_frees_jobs_and_keeps_tickets(client):
    staff, mechanic = client("staff"), client("mechanic")
    with SessionLocal() as db:
        busiest = db.execute(text("SELECT a.resource_id, count(*) FROM allocation a JOIN resource r ON r.id = a.resource_id AND r.kind = 'seed_drill' WHERE a.status = 'held' GROUP BY 1 ORDER BY 2 DESC LIMIT 1")).one()
        before = dict(db.execute(select(Booking.id, Booking.ticket_no).join(Allocation).where(Allocation.resource_id == busiest[0], Allocation.status == "held")).all())
    out = ok(mechanic.post("/api/breakdowns", json={"resource_id": busiest[0], "note": "Seed tube cracked"}), 201)
    assert out["jobs_moved"] == len(before) == busiest[1]
    assert mechanic.post("/api/breakdowns", json={"resource_id": busiest[0], "note": "Seed tube cracked"}).status_code == 409
    plan = ok(staff.post("/api/schedule/plan"), 201)
    assert {s["ticket_no"] for s in plan["slots"]} >= set(before.values())
    assert all(c["id"] != busiest[0] for s in plan["slots"] for c in s["crew"])
    ok(staff.post(f"/api/schedule/plan/{plan['id']}/apply"))
    parts = ok(mechanic.get("/api/workshop"))["parts"]
    tube = next(p for p in parts if p["name"] == "Drill seed tube")
    ok(mechanic.post(f"/api/breakdowns/{out['breakdown_id']}/fixed", json={"cost": 100, "part_id": tube["id"]}))
    after = next(p for p in ok(mechanic.get("/api/workshop"))["parts"] if p["id"] == tube["id"])
    assert after["stock"] == tube["stock"] - 1


def test_operator_record_becomes_a_bill_and_repeats_change_nothing(client):
    staff, operator = client("staff"), client("operator")
    b = book(staff, 70, "rotavator")
    set_job_now(b["id"])
    job = next(j for j in ok(operator.get("/api/operator/jobs"))["jobs"] if j["booking_id"] == b["id"])
    m = Decimal(str(job["meter"]))
    steps = [act("start", booking_id=b["id"], meter=str(m)), act("pause", booking_id=b["id"], reason="stuck", minutes=60),
             act("finish", booking_id=b["id"], meter=str(m + Decimal("4.5")), area=str(b["area_acres"])[:4], photo=PNG),
             act("diesel", resource_id=job["engine_id"], booking_id=b["id"], litres="20", amount="1840"), act("confirm", booking_id=b["id"], name="Ramesh", signature=PNG)]
    first = ok(operator.post("/api/sync", json={"actions": steps}))["results"]
    assert all(x["ok"] for x in first), first
    assert first[-1]["result"]["total"] == 3500                     # 4.5 hours less 1 hour stuck
    again = ok(operator.post("/api/sync", json={"actions": steps}))["results"]
    assert all(x["ok"] and x["repeat"] for x in again)
    row = ok(staff.get("/api/bills", params={"q": first[-1]["result"]["invoice"]}))["rows"][0]
    page = ok(staff.get(f"/api/bills/{row['id']}"))
    assert page["photo"] and page["signature"] and page["job"]["confirmed_name"] == "Ramesh" and staff.get(f"/api/files/{page['photo']}").status_code == 200
    assert client("operator").get(f"/api/files/{page['photo']}").status_code == 403

    pay = {"amount": 1500, "method": "cash", "client_id": uuid.uuid4().hex}
    ok(staff.post(f"/api/bills/{row['id']}/pay", json=pay), 201)
    ok(staff.post(f"/api/bills/{row['id']}/pay", json=pay), 201)     # a double click
    assert ok(staff.get(f"/api/bills/{row['id']}"))["left"] == 2000
    assert staff.post(f"/api/bills/{row['id']}/pay", json={"amount": 2001, "method": "upi", "client_id": uuid.uuid4().hex}).status_code == 422
    public = ok(client().get(f"/api/public/bill/{page['token']}"))
    assert public["left"] == 2000 and public["phone"].startswith("******") and "photo" not in public


def test_wrong_readings_are_refused_one_by_one(client):
    b = book(client("staff"), 71, "harvester")
    set_job_now(b["id"])
    op = client("operator")
    m = Decimal(str(next(j for j in ok(op.get("/api/operator/jobs"))["jobs"] if j["booking_id"] == b["id"])["meter"]))
    send = lambda *a: [x["ok"] for x in ok(op.post("/api/sync", json={"actions": list(a)}))["results"]]
    assert send(act("start", booking_id=b["id"], meter=str(m - 5)), act("start", booking_id=b["id"], meter=str(m + 900))) == [False, False]
    assert send(act("finish", booking_id=b["id"], meter=str(m), area="2")) == [False]
    assert send(act("start", booking_id=b["id"], meter=str(m)), act("finish", booking_id=b["id"], meter=str(m - 1), area="2")) == [True, False]
    assert send(act("finish", booking_id=b["id"], meter=str(m + 1), area="150")) == [False]
    assert send(act("confirm", booking_id=b["id"], name="Someone", signature=PNG)) == [False]
    assert op.post("/api/sync", json={"actions": [act("finish", booking_id=b["id"], meter=str(m + 1), area="0")]}).status_code == 422
    assert send(act("finish", booking_id=b["id"], meter=str(m + 2), area=str(b["area_acres"])[:4], photo="data:image/png;base64,PHNjcmlwdD4=")) == [False]
    assert send(act("start", booking_id=book(client("staff"), 72)["id"], meter="1")) == [False]       # someone else's job


def test_late_tool_adds_days_and_takes_damage_from_the_deposit(client):
    staff = client("staff")
    tool = next(t for t in ok(staff.get("/api/tools"))["tools"] if t["status"] == "in_store")
    loan = ok(staff.post(f"/api/tools/{tool['id']}/out", json={"farmer_id": 5, "days": 1, "condition": "good"}), 201)
    assert staff.post(f"/api/tools/{tool['id']}/out", json={"farmer_id": 6, "days": 1, "condition": "good"}).status_code == 409
    with SessionLocal.begin() as db:
        x = db.get(ToolLoan, loan["id"])
        x.out_on, x.due_on = x.out_on - timedelta(days=4), x.due_on - timedelta(days=4)
    r = ok(staff.post(f"/api/loans/{loan['id']}/back", json={"condition": "damaged", "damage": 400, "note": "Tank cracked"}))
    assert (r["late_days"], r["rent"], r["refund"]) == (3, 1200, 600)
    assert staff.post(f"/api/loans/{loan['id']}/back", json={"condition": "good"}).status_code == 409


def test_khata_adds_up_and_cannot_be_edited(client):
    with SessionLocal() as db:
        wrong = db.execute(text("""SELECT f.id FROM farmer f WHERE (SELECT coalesce(sum(debit - credit), 0) FROM khata_entry k WHERE k.farmer_id = f.id)
          <> (SELECT coalesce(sum(total - paid), 0) FROM invoice i WHERE i.farmer_id = f.id)""")).all()
        assert wrong == [] and db.scalar(select(KhataEntry.id).limit(1))
    for sql in ("UPDATE khata_entry SET debit = 1", "DELETE FROM khata_entry"):
        with SessionLocal() as db, pytest.raises(IntegrityError):
            db.execute(text(sql))


def test_field_drawn_on_the_map_gets_its_area_from_postgis(client):
    d = 0.001
    box = [[75.80, 22.60], [75.80 + d, 22.60], [75.80 + d, 22.60 + d], [75.80, 22.60 + d]]
    f = ok(client("staff").post("/api/farmers/8/fields", json={"name": "Drawn", "boundary": box}), 201)
    assert f["source"] == "map" and 2.7 < f["area_acres"] < 2.95          # about 103 m x 111 m
    crossed = [box[0], box[2], box[1], box[3]]
    assert client("staff").post("/api/farmers/8/fields", json={"name": "Bad", "boundary": crossed}).status_code == 422


def test_rain_stop_and_leave(client):
    staff = client("staff")
    b = book(staff, 80, "harvester", days=30)
    start = (datetime.combine(date.fromisoformat(soon(30)), datetime.min.time(), TZ) + timedelta(hours=10)).isoformat()
    ok(staff.post("/api/schedule/by-hand", json={"booking_id": b["id"], "start": start, "crew": [ids("harvester")[1], ids("operator")[7]]}))
    leave = {"resource_id": ids("operator")[7], "first_day": soon(30), "last_day": soon(31), "reason": "Family wedding"}
    assert staff.post("/api/schedule/block", json=leave).status_code == 409
    assert ok(staff.post("/api/schedule/rain-stop", json={"day": soon(30)}))["jobs"] == 1
    ok(staff.post("/api/schedule/block", json=leave))
    row = next(x for x in ok(staff.get("/api/bookings"))["rows"] if x["id"] == b["id"])
    assert row["status"] == "waiting" and row["ticket_no"] == b["ticket_no"] and row["wanted_on"] == soon(31)


def test_requests_are_read_and_never_lost(client):
    staff = client("staff")
    r = ok(staff.post("/api/requests", json={"channel": "whatsapp", "phone": "6000000001", "text": "गेहूं की बुवाई करनी है 12 बीघा कल"}), 201)
    assert r["farmer"]["name"] == "Ramesh Patel" and r["read"]["service"] == "seed_drill" and r["read"]["area_value"] == 12 and r["read"]["wanted_on"] == soon()
    ok(staff.post("/api/requests", json={"channel": "missed_call", "phone": "6555500000"}), 201)
    assert {"6000000001", "6555500000"} <= {x["phone"] for x in ok(staff.get("/api/requests"))["rows"]}


@pytest.mark.parametrize("path", ["/api/lookups", "/api/farmers?q=ram", "/api/farmers/1", "/api/requests?status=all", "/api/bookings?status=all", "/api/schedule?days=7", "/api/tools", "/api/workshop", "/api/bills", "/api/finance", "/api/todo",
                                  "/api/dashboard?period=today", "/api/dashboard?period=week", "/api/reports/machines.csv", "/api/reports/dues.csv", "/api/reports/bills.csv", "/api/map", "/api/messages", "/api/team", "/api/rain", "/api/rain/months", "/api/machines", "/api/public/start"])
def test_every_page_loads_for_the_owner(client, path):
    assert client("owner").get(path).status_code == 200


def test_owner_settings_and_team(client, app):
    owner = client("owner")
    assert owner.put("/api/settings/day_end_hour", json={"value": 3}).status_code == 422
    ok(owner.put("/api/settings/bill_due_days", json={"value": 20}))
    new = {"name": "Ravi Desk", "phone": "6300000001", "password": "a-new-password", "role": "staff"}
    uid = ok(owner.post("/api/team", json=new), 201)["id"]
    c = TestClient(app)
    ok(c.post("/api/auth/login", json={"login": new["phone"], "password": new["password"]}))
    ok(owner.patch(f"/api/team/{uid}", json={"active": False}))
    assert c.get("/api/auth/me").status_code == 401
    assert client("staff").post("/api/team", json=new).status_code == 403


def test_saved_before_the_answer(app, client):
    """The answer may only leave when the data is safe. Otherwise the next request can miss it, or a failed save looks fine."""
    order = []

    async def watched(scope, receive, send):
        async def say(message):
            if message["type"] == "http.response.start":
                order.append("answered")
            await send(message)
        await app(scope, receive, say)

    def saved(_):
        order.append("saved")

    event.listen(SessionLocal, "after_commit", saved)
    try:
        assert TestClient(watched).post("/api/auth/login", json={"login": PHONES["staff"], "password": PASSWORD}).status_code == 200
    finally:
        event.remove(SessionLocal, "after_commit", saved)
    assert order == ["saved", "answered"]

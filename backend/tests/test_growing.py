"""Time slots, saying no politely, new machines, real accounts, one rate for everyone, and rain in any month."""
import calendar
import json
import os
import subprocess
import sys
import uuid
from datetime import date, datetime, timedelta

import httpx
import psycopg
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, select

from app.config import BACKEND, TZ, settings
from app.db import SessionLocal
from app.models import Farmer, FarmerGroup, Field, Message, RainForecast, Resource, Setting, User
from app.services import fresh, rain
from app.services.messages import NO_MACHINE

from conftest import PASSWORD, PHONES
from test_api import act, ids, ok, set_job_now, soon, PNG

today = lambda: datetime.now(TZ).date()


def farmer_with_field(staff, acres=3) -> tuple[dict, int]:
    f = ok(staff.post("/api/farmers", json={"name": "Slot Kisan", "phone": f"65{uuid.uuid4().int % 10**8:08d}", "village_id": 2}), 201)
    return f, ok(staff.post(f"/api/farmers/{f['id']}/fields", json={"name": "Khet", "value": acres, "unit": "acre"}), 201)["id"]


def book(staff, service="rotavator", **more) -> dict:
    f, field = farmer_with_field(staff)
    return ok(staff.post("/api/bookings", json={"farmer_id": f["id"], "field_id": field, "service": service, "crop": "Wheat", "wanted_on": soon(40), **more}), 201)


def last_message(phone: str) -> str:
    with SessionLocal() as db:
        return db.scalars(select(Message.body).where(Message.phone == phone).order_by(Message.id.desc())).first()


def test_the_plan_keeps_the_part_of_the_day(client):
    staff = client("staff")
    wants = {book(staff, slot=slot)["id"]: hours for slot, hours in (("morning", (6, 10)), ("midday", (10, 14)), ("afternoon", (14, 18)))}
    plan = ok(staff.post("/api/schedule/plan"), 201)
    mine = {s["booking_id"]: s for s in plan["slots"] if s["booking_id"] in wants}
    assert len(mine) == 3
    for i, (a, z) in wants.items():
        t = datetime.fromisoformat(mine[i]["start"]).astimezone(TZ)
        assert a <= t.hour + t.minute / 60 <= z and t.date().isoformat() == soon(40)
    assert staff.post("/api/bookings", json={"farmer_id": 3, "field_id": 3, "service": "rotavator", "crop": "Wheat", "wanted_on": soon(), "slot": "night"}).status_code == 422
    for i in wants:
        ok(staff.post(f"/api/bookings/{i}/cancel", json={}))


def test_farmer_books_a_slot_and_sees_what_is_free(client):
    me = client("farmer")
    field = ok(me.get("/api/my"))["fields"][0]["id"]
    ask = {"service": "harvester", "field_id": field, "day": soon(45)}
    free = ok(me.get("/api/availability", params=ask))
    assert free["free"] == {"any": 2, "morning": 2, "midday": 2, "afternoon": 2} and free["minutes"] >= 30
    staff = client("staff")
    for i, crew in enumerate(ids("harvester")):                                  # both combines are away that day
        ok(staff.post("/api/schedule/block", json={"resource_id": crew, "first_day": soon(45), "last_day": soon(45), "reason": "Hired out for the day"}))
    assert set(ok(me.get("/api/availability", params=ask))["free"].values()) == {0}
    t = ok(me.post("/api/my/bookings", json={"farmer_id": ok(me.get("/api/auth/me"))["farmer_id"], "field_id": field, "service": "harvester", "crop": "Wheat", "wanted_on": soon(45), "slot": "afternoon"}), 201)
    b = next(b for b in ok(me.get("/api/my"))["bookings"] if b["ticket_no"] == t["ticket_no"])
    assert b["slot"] == "afternoon" and "दोपहर 2 से शाम 6 बजे" in last_message(PHONES["farmer"])
    with SessionLocal() as db:
        other = db.scalar(select(Field.id).where(Field.farmer_id != 1).limit(1))
    assert me.get("/api/availability", params={**ask, "field_id": other}).status_code == 403
    assert me.get("/api/availability", params={**ask, "day": "2020-01-01"}).status_code == 422

    said = "अभी हार्वेस्टर खाली नहीं है, सोमवार को फोन करेंगे।"                          # the office writes its own words
    ok(staff.post(f"/api/bookings/{b['id']}/cancel", json={"reason": "no_machine", "message": said}))
    b = next(x for x in ok(me.get("/api/my"))["bookings"] if x["id"] == b["id"])
    assert (b["status"], b["cancel_reason"], b["cancel_note"]) == ("cancelled", "no_machine", said) and said in last_message(PHONES["farmer"])


def test_a_request_is_closed_with_no_machine_free(client):
    staff, phone = client("staff"), f"66{uuid.uuid4().int % 10**8:08d}"
    r = ok(staff.post("/api/requests", json={"channel": "call", "phone": phone, "text": "harvester chahiye 5 acre"}), 201)
    ok(staff.post(f"/api/requests/{r['id']}/close", json={"reason": "no_machine"}))
    row = next(x for x in ok(staff.get("/api/requests", params={"status": "closed"}))["rows"] if x["id"] == r["id"])
    assert row["close_reason"] == "no_machine" and row["close_note"] == NO_MACHINE and NO_MACHINE in last_message(phone)
    quiet = ok(staff.post("/api/requests", json={"channel": "call", "phone": f"66{uuid.uuid4().int % 10**8:08d}"}), 201)
    ok(staff.post(f"/api/requests/{quiet['id']}/close", json={}))                 # only marked as handled: no message goes out
    row = next(x for x in ok(staff.get("/api/requests", params={"status": "closed"}))["rows"] if x["id"] == quiet["id"])
    assert row["close_note"] is None


def test_more_machines_and_a_new_type_work_from_booking_to_bill(client):
    staff, owner = client("staff"), client("owner")
    before = ok(client().get("/api/public/start"))["machines"]
    ok(staff.post("/api/machines", json={"kind": "tractor", "name": "Tractor T9 Kubota", "meter": 12.5, "litres_per_hour": 4.4}), 201)
    assert staff.post("/api/machines", json={"kind": "tractor", "name": "tractor t9 kubota"}).status_code == 409
    assert staff.post("/api/machines", json={"kind": "helicopter", "name": "H1"}).status_code == 404
    assert ok(client().get("/api/public/start"))["machines"] == before + 1

    new = {"name": "Sugarcane harvester", "name_hi": "गन्ना हार्वेस्टर", "engine": True, "unit": "acre", "rate": 3500, "acres_per_hour": 1.2, "service_every": 120}
    assert staff.post("/api/machine-types", json=new).status_code == 403                    # prices are the owner's
    kind = ok(owner.post("/api/machine-types", json=new), 201)["code"]
    assert kind == "sugarcane_harvester" and owner.post("/api/machine-types", json=new).status_code == 409
    machine = ok(staff.post("/api/machines", json={"kind": kind, "name": "Cane harvester C1", "meter": 100}), 201)["id"]
    drone = ok(owner.post("/api/machine-types", json={"name": "Potato planter", "name_hi": "आलू प्लांटर", "engine": False, "unit": "hour", "rate": 700, "acres_per_hour": 1}), 201)["code"]
    assert next(s for s in ok(staff.get("/api/lookups"))["services"] if s["code"] == drone)["needs"] == [drone, "tractor", "operator"]

    b = book(staff, kind, wanted_on=soon(1))
    set_job_now(b["id"])
    op = client("operator")
    job = next(j for j in ok(op.get("/api/operator/jobs"))["jobs"] if j["booking_id"] == b["id"])
    assert job["engine_id"] == machine and job["meter"] == 100
    steps = [act("start", booking_id=b["id"], meter="100"), act("finish", booking_id=b["id"], meter="102.5", area="3"), act("diesel", resource_id=machine, booking_id=b["id"], litres="20", amount="1840"),
             act("confirm", booking_id=b["id"], name="Kisan", signature=PNG)]
    done = ok(op.post("/api/sync", json={"actions": steps}))["results"]
    assert all(x["ok"] for x in done) and done[-1]["result"]["total"] == 10500
    assert any(m["name"] == "Cane harvester C1" and m["every_hours"] == 120 for m in ok(staff.get("/api/workshop"))["machines"])
    assert any(s["machine"] == "Cane harvester C1" for s in ok(staff.get("/api/map", params={"day": today().isoformat()}))["stops"])

    ok(owner.patch(f"/api/services/{kind}", json={"rate": 3600}))
    assert staff.patch(f"/api/services/{kind}", json={"rate": 1}).status_code == 403
    ok(owner.patch(f"/api/services/{kind}", json={"active": False}))
    f, field = farmer_with_field(staff)
    assert staff.post("/api/bookings", json={"farmer_id": f["id"], "field_id": field, "service": kind, "crop": "Wheat", "wanted_on": soon()}).status_code == 409
    extra = ok(owner.post("/api/services", json={"name": "Tractor + trolley", "name_hi": "ट्रैक्टर ट्रॉली", "machine": "tractor", "unit": "hour", "rate": 800, "acres_per_hour": 1}), 201)["code"]
    assert next(s for s in ok(owner.get("/api/machines"))["services"] if s["code"] == extra)["needs"] == ["tractor", "operator"]


def test_a_machine_goes_out_of_use_only_without_planned_work(client):
    staff = client("staff")
    m = ok(staff.post("/api/machines", json={"kind": "tractor", "name": "Old tractor"}), 201)["id"]
    o = ok(staff.post("/api/machines", json={"kind": "operator", "name": "Naya Driver"}), 201)["id"]
    b = book(staff)
    start = datetime.combine(date.fromisoformat(soon(40)), datetime.min.time(), TZ) + timedelta(hours=9)
    ok(staff.post("/api/schedule/by-hand", json={"booking_id": b["id"], "start": start.isoformat(), "crew": [m, o]}))
    r = staff.patch(f"/api/machines/{m}", json={"in_use": False})
    assert r.status_code == 409 and "planned work" in r.json()["detail"]
    ok(staff.post(f"/api/bookings/{b['id']}/cancel", json={"reason": "farmer"}))
    ok(staff.patch(f"/api/machines/{m}", json={"in_use": False, "name": "Old tractor (sold)"}))
    assert m not in [x["id"] for x in ok(staff.get("/api/schedule"))["resources"]]
    ok(staff.patch(f"/api/machines/{m}", json={"in_use": True}))
    assert m in [x["id"] for x in ok(staff.get("/api/schedule"))["resources"]]
    ok(staff.patch(f"/api/machines/{m}", json={"in_use": False}))
    ok(staff.patch(f"/api/machines/{o}", json={"in_use": False}))


def test_new_tools_parts_groups_loans_and_bigha_sizes(client):
    staff, owner = client("staff"), client("owner")
    assert ok(staff.post("/api/tools", json={"kind": "Battery sprayer", "count": 2}), 201)["codes"] == ["Sprayer 9", "Sprayer 10"]
    assert ok(staff.post("/api/tools", json={"kind": "brush cutter"}), 201)["codes"] == ["Brush cutter 1"]
    part = {"name": "Fan belt", "fits": "Tractors", "stock": 2, "min_stock": 1, "unit_cost": 350}
    ok(client("mechanic").post("/api/parts", json=part), 201)
    assert client("mechanic").post("/api/parts", json=part).status_code == 409
    g = ok(staff.post("/api/groups", json={"name": "Naya samuh", "leader": "Sita Bai"}), 201)
    assert g["id"] in [x["id"] for x in ok(staff.get("/api/lookups"))["groups"]] and staff.post("/api/groups", json={"name": "naya samuh", "leader": "Sita Bai"}).status_code == 409
    tractor = ids("tractor")[0]
    assert ok(owner.post("/api/finance/loans", json={"resource_id": tractor, "amount": 15000, "first_due": f"{today().year + 1}-11-05", "months": 3}), 201)["months"] == 3
    due = [e["due_on"] for e in ok(owner.get("/api/finance"))["emis"] if e["amount"] == 15000]
    assert due == [f"{today().year + 1}-11-05", f"{today().year + 1}-12-05", f"{today().year + 2}-01-05"]
    assert owner.post("/api/finance/loans", json={"resource_id": ids("operator")[0], "amount": 1, "first_due": soon(), "months": 1}).status_code == 422
    ok(owner.post("/api/finance/subsidies", json={"resource_id": tractor, "scheme": "SMAM", "machine_cost": 800000, "pct": 40}), 201)
    ok(owner.patch("/api/villages/5", json={"acres_per_bigha": 0.33}))
    assert next(v for v in ok(staff.get("/api/lookups"))["villages"] if v["id"] == 5)["acres_per_bigha"] == 0.33 and staff.patch("/api/villages/5", json={"acres_per_bigha": 0.3}).status_code == 403


def test_everyone_pays_the_same_rate(client):
    """A farmer in a group used to get 10% off. Now the bill is only area x rate."""
    staff, op = client("staff"), client("operator")
    with SessionLocal() as db:
        f = db.scalars(select(Farmer).where(Farmer.group_id.is_not(None)).order_by(Farmer.id.desc())).first().id
    field = ok(staff.post(f"/api/farmers/{f}/fields", json={"name": "Same rate", "value": 2, "unit": "acre"}), 201)["id"]
    b = ok(staff.post("/api/bookings", json={"farmer_id": f, "field_id": field, "service": "seed_drill", "crop": "Wheat", "wanted_on": soon()}), 201)
    set_job_now(b["id"])
    job = next(j for j in ok(op.get("/api/operator/jobs"))["jobs"] if j["booking_id"] == b["id"])
    m = job["meter"]
    done = ok(op.post("/api/sync", json={"actions": [act("start", booking_id=b["id"], meter=str(m)), act("finish", booking_id=b["id"], meter=str(m + 1), area="2"), act("confirm", booking_id=b["id"], name="Kisan", signature=PNG)]}))["results"]
    assert done[-1]["ok"] and done[-1]["result"]["total"] == 1800 and "discount_pct" not in job
    assert "discount" not in json.dumps(ok(staff.get("/api/lookups"))) and not hasattr(FarmerGroup, "discount_pct")


def test_accounts_have_an_id_and_demo_logins_only_with_sample_data(client, app):
    team = {u["role"]: u for u in reversed(ok(client("owner").get("/api/team"))["users"])}
    assert [team[r]["login_id"][:3] for r in ("owner", "staff", "operator", "mechanic")] == ["OWN", "OFF", "OPR", "MEC"]
    for role in ("owner", "staff", "operator", "mechanic"):
        for name in (team[role]["login_id"].lower(), PHONES[role]):              # the ID or the mobile number
            assert ok(TestClient(app).post("/api/auth/login", json={"login": name, "password": PASSWORD}))["role"] == role
    for sample in (False, True):                                                # a real business has no sample mark, so no demo login
        assert ok(client().get("/api/public/start"))["demo"] is sample
        for role in PHONES:
            r = TestClient(app).post("/api/auth/demo", json={"role": role})
            assert (r.status_code, r.json().get("role")) == ((200, role) if sample else (404, None))
        with SessionLocal.begin() as db:
            fresh.mark(db) if not sample else db.execute(delete(Setting).where(Setting.key == fresh.MARK))
    assert TestClient(app).post("/api/rain/rush", json={}).status_code in (404, 405)


def test_sign_up_without_a_message_service_is_safe(client, app):
    phone = f"67{uuid.uuid4().int % 10**8:08d}"
    who = {"name": "Seedha Kisan", "phone": phone, "password": "long-enough", "village_id": 2}
    c = TestClient(app)
    out = ok(c.post("/api/auth/signup", json=who))
    assert out["code_sent"] is False and out["login_id"].startswith("FRM") and ok(c.get("/api/auth/me"))["phone"] == phone
    known, _ = farmer_with_field(client("staff"))                                 # their khata must not open for a stranger
    r = TestClient(app).post("/api/auth/signup", json={**who, "phone": known["phone"]})
    assert r.status_code == 409 and "Ask the office" in r.json()["detail"]
    login = ok(client("staff").post(f"/api/farmers/{known['id']}/login", json={"password": "from-the-office"}))
    c = TestClient(app)
    assert ok(c.post("/api/auth/login", json={"login": login["login_id"], "password": "from-the-office"}))["farmer_id"] == known["id"]
    ok(client("staff").post(f"/api/farmers/{known['id']}/login", json={"password": "a-second-one"}))
    assert c.get("/api/auth/me").status_code == 401                               # the old sign-in is over


def test_people_change_their_own_password(client, app):
    who = {"name": "Badal Kisan", "phone": f"67{uuid.uuid4().int % 10**8:08d}", "password": "first-password", "village_id": 2}
    c = TestClient(app)
    ok(c.post("/api/auth/signup", json=who))
    assert c.post("/api/auth/password", json={"old": "wrong", "new": "second-password"}).status_code == 422
    assert c.post("/api/auth/password", json={"old": "first-password", "new": "short"}).status_code == 422
    ok(c.post("/api/auth/password", json={"old": "first-password", "new": "second-password"}))
    assert TestClient(app).post("/api/auth/login", json={"login": who["phone"], "password": "first-password"}).status_code == 401
    ok(TestClient(app).post("/api/auth/login", json={"login": who["phone"], "password": "second-password"}))


def test_a_new_operator_login_also_joins_the_schedule(client):
    ok(client("owner").post("/api/team", json={"name": "Gopal Chalak", "phone": "6300000077", "password": "operator-pass", "role": "operator"}), 201)
    with SessionLocal() as db:
        u = db.scalar(select(User).where(User.phone == "6300000077"))
        assert db.get(Resource, u.resource_id).name == "Gopal Chalak"
    ok(client("staff").patch(f"/api/machines/{u.resource_id}", json={"in_use": False}))


def test_rain_for_this_month_and_the_next_eleven(client):
    r = ok(client("staff").get("/api/rain/months"))
    t = today()
    assert [(m["year"], m["month"]) for m in r["months"]] == [divmod(t.year * 12 + t.month - 1 + i, 12)[0:1] + (divmod(t.year * 12 + t.month - 1 + i, 12)[1] + 1,) for i in range(12)]
    by = {m["month"]: m for m in r["months"]}
    assert by[7]["chance"] == 1 and by[12]["chance"] < 0.5 and by[7]["mm"] > 100 * by[12]["mm"] and r["years"] == 86 and r["accuracy"] > r["always_no"]
    assert all(m["dry_mm"] <= m["mm"] <= m["wet_mm"] and len(m["weeks"]) == 4 for m in r["months"])
    assert r["months"][0]["now"] and all(m["now"] is None for m in r["months"][1:])


def test_the_live_forecast_is_used_for_the_days_left(client):
    client("staff")
    t = today()
    days = [t + timedelta(days=i) for i in range(-3, 40)]
    answer = {"daily": {"time": [d.isoformat() for d in days], "precipitation_sum": [2.5 if d < t else 0.4 for d in days], "precipitation_probability_max": [0 if d < t else 70 if d == t else 10 for d in days]}}
    http = httpx.Client(transport=httpx.MockTransport(lambda _: httpx.Response(200, json=answer)))
    with SessionLocal.begin() as db:
        assert rain.refresh(db, http) == 4                                       # three past days and today; a forecast is never saved as rain that fell
    first = ok(client("staff").get("/api/rain/months"))["months"][0]
    assert first["now"]["source"] == "live" and first["now"]["chance"] == 0.7 and first["now"]["day"] == t.isoformat()
    assert first["now"]["days_left"] == calendar.monthrange(t.year, t.month)[1] - t.day + 1 == len(first["live"])
    with SessionLocal.begin() as db:
        db.query(RainForecast).delete()


def test_a_new_business_starts_with_an_owner_and_no_made_up_people():
    """What a hosting service does on the first day: empty database, OWNER_PHONE and OWNER_PASSWORD."""
    host, name = str(settings.database_url).removeprefix("postgresql+psycopg://").rsplit("/", 1)[0], "dharti_first_day_test"
    with psycopg.connect(f"postgresql://{host}/postgres", autocommit=True) as con:
        con.execute(f"DROP DATABASE IF EXISTS {name} WITH (FORCE)")
        con.execute(f"CREATE DATABASE {name}")
        try:
            env = {**os.environ, "DATABASE_URL": f"postgresql://{host}/{name}", "OWNER_NAME": "Asli Malik", "OWNER_PHONE": "9876500000", "OWNER_PASSWORD": "a-strong-one", "SAMPLE_DATA": "false"}
            for _ in range(2):                                                   # a restart changes nothing
                r = subprocess.run([sys.executable, "-c", "from app.start import prepare; prepare()"], cwd=BACKEND, env=env, capture_output=True, text=True)
                assert r.returncode == 0, r.stderr[-800:]
            with psycopg.connect(f"postgresql://{host}/{name}") as db:
                count = lambda t: db.execute(f"SELECT count(*) FROM {t}").fetchone()[0]
                assert db.execute("SELECT login_id, name, phone, role FROM app_user").fetchall() == [("OWN001", "Asli Malik", "9876500000", "owner")]
                assert (count("farmer"), count("booking"), count("resource"), count("service"), count("machine_type"), count("village")) == (0, 0, 0, 4, 4, 40) and count("rain_day") > 31000
        finally:
            con.execute(f"DROP DATABASE IF EXISTS {name} WITH (FORCE)")

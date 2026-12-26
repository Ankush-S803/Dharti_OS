"""Fills the database with a working business to try things on:  python -m app.seed --reset

Village names and rain are real. Farmers, phone numbers, jobs and money are made up.
Its accounts sign in with a mobile number or login ID and SEED_PASSWORD (see backend/.env.example).
"""
import os
import random
import sys
from datetime import date, datetime, timedelta
from decimal import Decimal as D

from dotenv import dotenv_values
from sqlalchemy import select, text
from sqlalchemy.dialects.postgresql import Range

from . import basics
from .config import BACKEND, TZ
from .db import SessionLocal
from .models import (Allocation, Base, Booking, Breakdown, DieselFill, Farmer, FarmerGroup, Field, JobLog, JobPause, KhataEntry, LoanEmi, OperatorPay, Payment, Request, Resource,
                     Service, ServiceLog, SparePart, SubsidyClaim, Tool, ToolLoan, User)
from .security import hash_password
from .services import billing, fresh, messages, reader
from .services.common import at, today
from .services.geo import BASE, travel_minutes
from .services.money import billable_hours, rupees, to_acres

FIRST = "Ramesh Suresh Mahesh Dinesh Rajesh Mukesh Kailash Prakash Santosh Ashok Vinod Manoj Anil Sunil Gopal Mohan Sohan Bherulal Ganpat Jagdish Radheshyam Kamal Bharat Shyam Narayan Lakhan Arjun Devilal Shankar Balram Sunita Anita Kamla Sushila Lata Geeta Meena Rekha Santoshi Durga Imran Salim Yusuf Rafiq".split()
LAST = "Patel Verma Sharma Chouhan Solanki Yadav Choudhary Parmar Rathore Malviya Patidar Mukati Dangi Jat Khan Mandloi Kushwah Panwar Goyal Joshi".split()
FIELDS = ["Nala wala khet", "Kuan wala khet", "Road wala khet", "Bada khet", "Mandir ke paas", "Neem wala khet", "Purana khet", "Talab ke paas"]
OPERATORS = ["Raju Solanki", "Vikram Yadav", "Sanjay Malviya", "Deepak Parmar", "Imran Khan", "Bablu Chouhan", "Hari Mukati", "Pappu Verma", "Dilip Dangi", "Kamal Rathore"]
MACHINES = [
    *[("tractor", f"Tractor T{i} {m}", l) for i, (m, l) in enumerate([("Mahindra 575", 4.5), ("Swaraj 744", 4.6), ("Mahindra 475", 4.2), ("John Deere 5050", 5.0), ("Swaraj 735", 4.0), ("Sonalika 745", 4.7), ("Eicher 485", 4.3), ("New Holland 3630", 5.1)], 1)],
    *[("seed_drill", f"Seed drill D{i}", None) for i in range(1, 6)], *[("harvester", f"Combine H{i}", l) for i, l in ((1, 9.5), (2, 9.0))], *[("straw_reaper", f"Straw reaper S{i}", None) for i in (1, 2)],
]
PARTS = [("Engine oil filter", "Tractors", 9, 6, 450), ("Rotavator blade set", "Rotavator", 3, 4, 3200), ("Drill seed tube", "Seed drill", 22, 10, 180), ("Combine V-belt", "Combine", 1, 3, 1850), ("Cutter bar knife", "Combine", 14, 8, 220), ("Reaper blade", "Straw reaper", 12, 10, 260), ("Hydraulic hose", "Tractors", 5, 4, 900), ("Sprayer battery 12V", "Sprayers", 4, 3, 1400)]
# what the season asks for in each month: (service, how likely)
SEASON = {6: [("rotavator", 5), ("seed_drill", 5)], 7: [("seed_drill", 6), ("rotavator", 2)], 8: [("rotavator", 1)], 9: [("rotavator", 1), ("harvester", 2)],
          10: [("harvester", 6), ("straw_reaper", 2), ("rotavator", 3)], 11: [("seed_drill", 6), ("rotavator", 4)], 12: [("rotavator", 5), ("seed_drill", 3)]}
CROP = {"seed_drill": {6: "Soybean", 7: "Soybean", 11: "Wheat", 12: "Wheat"}, "harvester": {9: "Soybean", 10: "Soybean"}, "straw_reaper": {10: "Soybean"}}
JOBS_A_DAY = {6: 5, 7: 5, 8: 1, 9: 2, 10: 5, 11: 6, 12: 5}


def people(db, r: random.Random, count: int = 1200) -> tuple[list[Farmer], dict]:
    villages = basics.add_villages(db, r)
    groups = [FarmerGroup(name="Hatod kisan samuh", leader="Sarpanch Kailash Patidar"), FarmerGroup(name="Betma FPO", leader="Sunita Choudhary")]
    db.add_all(groups)
    db.flush()
    farmers = []
    for i in range(count):
        v = villages[1] if i < 20 else villages[0] if i < 34 else r.choice(villages)
        name = "Ramesh Patel" if i == 0 else f"{r.choice(FIRST)} {r.choice(LAST)}"
        f = Farmer(name=name, phone=f"60000{i + 1:05d}", village=v, group=groups[0] if i < 20 else groups[1] if i < 34 else None, crop_sale_on=date(today().year + 1, 4, 15) if r.random() < 0.15 else None)
        for n, place in enumerate(r.sample(FIELDS, 1 if i == 0 else r.choice([1, 1, 2, 2, 3]))):
            size, unit = (D(12), "bigha") if i == 0 else (D(r.randint(4, 24)), "bigha") if r.random() < 0.8 else (D(r.randint(4, 24)) / 2, "acre")
            f.fields.append(Field(name="Nala wala khet" if i == 0 else place, entered_value=size, entered_unit=unit, area_acres=to_acres(size, unit, v.acres_per_bigha)))
        farmers.append(f)
    db.add_all(farmers)
    db.flush()
    return farmers, {v.name: v for v in villages}


def things(db, r: random.Random) -> dict[str, list[Resource]]:
    basics.add_lists(db)
    db.add_all([SparePart(name=n, fits=f, stock=s, min_stock=m, unit_cost=D(c)) for n, f, s, m, c in PARTS])
    db.add_all([Tool(code=f"Sprayer {i}", kind="battery_sprayer") for i in range(1, 9)] + [Tool(code=f"Water pump {i}", kind="water_pump") for i in range(1, 5)])
    items = [Resource(kind=k, name=n, meter=D(r.randint(9000, 42000)) / 10 if l else D(0), litres_per_hour=D(str(l)) if l else None) for k, n, l in MACHINES] + [Resource(kind="operator", name=n) for n in OPERATORS]
    db.add_all(items)
    db.flush()
    out: dict[str, list[Resource]] = {}
    for x in items:
        out.setdefault(x.kind, []).append(x)
    db.add_all([ServiceLog(resource_id=m.id, done_on=date(2026, 5, 20), meter=m.meter - 5, cost=D(2800 if m.kind == "tractor" else 6500), note="Before the season") for m in out["tractor"] + out["harvester"]])
    return out


def past_jobs(db, r: random.Random, farmers: list[Farmer], res: dict, boss: User) -> None:
    """Every sample bill goes through the same billing code as a real one."""
    services = {s.code: s for s in db.scalars(select(Service))}
    last_service = {m.id: m.meter - 5 for m in res["tractor"] + res["harvester"]}
    day, busy_fields = date(2026, 6, 14), set()
    while day < today():
        n = 0 if r.random() < 0.12 else max(0, JOBS_A_DAY[day.month] + r.randint(-2, 2))
        if day.month == 6 and day.day < 29:
            n = min(n, 2)                                    # the soil was still too dry to sow
        free = {k: r.sample(v, len(v)) for k, v in res.items()}
        for _ in range(n):
            names, weights = zip(*SEASON[day.month])
            code = r.choices(names, weights)[0]
            if code == "seed_drill" and day.month == 6 and day.day < 29:
                code = "rotavator"
            s = services[code]
            if any(not free[k] for k in s.needs):
                continue
            crew = {k: free[k].pop() for k in s.needs}
            t = at(day, 6)
            place = BASE
            for _ in range(r.choice([1, 2, 2])):
                f = r.choice(farmers)
                field = r.choice(f.fields)
                go, work = travel_minutes(place, (f.village.lat, f.village.lng), 20), max(40, int(float(field.area_acres / s.acres_per_hour) * 60))
                begin, end = t + timedelta(minutes=go), t + timedelta(minutes=go + work)
                if end > at(day, 18) or (field.id, day.month) in busy_fields:
                    continue
                busy_fields.add((field.id, day.month))
                past_job(db, r, f, field, s, crew, t, begin, end, day, boss, last_service)
                t, place = end, (f.village.lat, f.village.lng)
        day += timedelta(days=1)
    for m, left in ((res["tractor"][2], 12), (res["harvester"][1], -6)):       # one service due soon, one overdue
        every = 250 if m.kind == "tractor" else 100
        db.execute(text("DELETE FROM service_log WHERE resource_id = :r AND meter > :m"), {"r": m.id, "m": m.meter - every + left})
        db.add(ServiceLog(resource_id=m.id, done_on=today() - timedelta(days=60), meter=m.meter - every + left, cost=D(3100)))


def past_job(db, r, f, field, s, crew, t, begin, end, day, boss, last_service) -> None:
    engine = crew.get("harvester") or crew["tractor"]
    b = Booking(farmer=f, field=field, service=s, crop=CROP.get(s.code, {}).get(day.month, "Wheat" if day.month > 9 else "Soybean"), area_acres=field.area_acres, wanted_on=day, status="done",
                fair_start=begin, planned_start=begin, planned_end=end, created_at=begin - timedelta(days=r.randint(1, 6)))
    db.add(b)
    db.flush()
    db.add_all([Allocation(booking_id=b.id, resource_id=x.id, during=Range(t, end), status="done") for x in crew.values()])
    hours = (D((end - begin).seconds) / 3600).quantize(D("0.1"))
    stuck = 30 if s.code == "rotavator" and r.random() < 0.18 else 0
    job = JobLog(booking=b, operator_id=crew["operator"].id, machine_id=crew[s.needs[0]].id, engine_id=engine.id, started_at=begin, ended_at=end, meter_start=engine.meter, meter_end=engine.meter + hours,
                 area_acres=field.area_acres, area_source="told", confirmed_name=f.name, confirmed_at=end)
    job.pauses = [JobPause(reason="stuck", minutes=stuck, billable=False)] if stuck else []
    db.add(job)
    db.flush()
    engine.meter += hours
    if s.code == "harvester" or engine.kind == "tractor":
        burn = float(engine.litres_per_hour) * (1.5 if r.random() < 0.03 else r.uniform(0.88, 1.1))
        litres = (hours * D(str(round(burn, 2)))).quantize(D("0.01"))
        db.add(DieselFill(resource_id=engine.id, booking_id=b.id, litres=max(litres, D(1)), amount=rupees(max(litres, D(1)) * 92), filled_at=end, user_id=boss.id))
    db.add(OperatorPay(operator_id=crew["operator"].id, job_id=job.id, earned_on=day, hours=hours, rate=D(100), amount=rupees(hours * 100), paid_on=date(day.year, day.month, 28) if day < today().replace(day=1) else None))
    inv = billing.make_bill(db, job, issued=day)
    age = (today() - day).days
    if r.random() < (0.93 if age > 60 else 0.72 if age > 20 else 0.35):
        when = min(end + timedelta(days=r.randint(0, 25), hours=1), datetime.now(TZ) - timedelta(hours=1))
        amount = inv.total if r.random() < 0.85 else rupees(inv.total / 2)
        if amount > 0:
            p = Payment(client_id=f"seed-payment-{inv.id:08d}", invoice_id=inv.id, amount=amount, method=r.choice(["cash", "upi", "upi"]), received_at=when, received_by=boss.id)
            db.add(p)
            inv.paid = amount
            db.flush()
            db.add(KhataEntry(farmer_id=f.id, at=when, debit=D(0), credit=amount, note=f"{'UPI' if p.method == 'upi' else 'Cash'} for {inv.number}", invoice_id=inv.id, payment_id=p.id))
    every = 250 if engine.kind == "tractor" else 100
    if engine.meter - last_service[engine.id] >= every:
        last_service[engine.id] = engine.meter
        db.add(ServiceLog(resource_id=engine.id, done_on=day, meter=engine.meter, cost=D(r.randint(26, 38) * 100), note="Regular service"))


def open_work(db, r: random.Random, farmers: list[Farmer], res: dict, boss: User) -> None:
    """Jobs for today and tomorrow, a short queue, new requests and tools that are out."""
    services = {s.code: s for s in db.scalars(select(Service))}
    t, d, o = res["tractor"], res["seed_drill"], res["operator"]
    board = [(0, "seed_drill", (d[0], t[0], o[0]), [farmers[0], farmers[40]]), (0, "rotavator", (t[1], o[1]), [farmers[55], farmers[56]]), (0, "seed_drill", (d[1], t[3], o[2]), [farmers[57]]),
             (0, "rotavator", (t[4], o[3]), [farmers[58]]), (1, "seed_drill", (d[0], t[0], o[0]), [farmers[59], farmers[60]]), (1, "rotavator", (t[5], o[4]), [farmers[61]])]
    for ahead, code, crew, visits in board:
        day = today() + timedelta(days=ahead)
        start, place = at(day, 6), BASE
        for f in visits:
            s, field = services[code], f.fields[0]
            begin = start + timedelta(minutes=travel_minutes(place, (f.village.lat, f.village.lng), 20))
            end = begin + timedelta(minutes=max(45, int(float(field.area_acres / s.acres_per_hour) * 60)))
            b = Booking(farmer=f, field=field, service=s, crop="Wheat", area_acres=field.area_acres, wanted_on=day, status="scheduled", fair_start=begin, planned_start=begin, planned_end=end, created_at=at(today() - timedelta(days=2), 9))
            db.add(b)
            db.flush()
            db.refresh(b, ["ticket_no"])
            db.add_all([Allocation(booking_id=b.id, resource_id=x.id, during=Range(start, end)) for x in crew])
            messages.scheduled(db, b)
            start, place = end, (f.village.lat, f.village.lng)
    for i, f in enumerate(farmers[70:77]):
        code = ["rotavator", "seed_drill", "seed_drill", "rotavator", "seed_drill", "rotavator", "seed_drill"][i]
        db.add(Booking(farmer=f, field=f.fields[0], service=services[code], crop=["Wheat", "Gram", "Wheat"][i % 3], area_acres=f.fields[0].area_acres, wanted_on=today() + timedelta(days=1 + i % 3), created_at=at(today(), 0) - timedelta(hours=20 - i)))
        db.flush()
    calls = [("whatsapp", farmers[80], "गेहूं की बुवाई करनी है 8 बीघा, परसों मशीन भेज दो"), ("missed_call", farmers[81], None), ("voice", farmers[82], "bhaiya khet jotna hai 6 bigha kal subah rotavator bhej dena"),
             ("whatsapp", farmers[83], "spray pump chahiye do din ke liye"), ("missed_call", None, None), ("call", farmers[84], "need seed drill for gram 4 acres next week")]
    for i, (channel, f, words) in enumerate(calls):
        db.add(Request(channel=channel, phone=f.phone if f else "6000099001", farmer_id=f and f.id, raw_text=words, parsed=reader.read(words, today()) if words else None, created_at=datetime.now(TZ) - timedelta(minutes=9 + 34 * (len(calls) - i))))
    tools = db.scalars(select(Tool).order_by(Tool.id)).all()
    for i, (n, out, due) in enumerate([(0, 6, 4), (1, 5, 2), (2, 1, -1), (8, 4, 1), (9, 1, -2)]):
        tools[n].status = "out"
        db.add(ToolLoan(tool_id=tools[n].id, farmer_id=farmers[90 + i].id, out_on=today() - timedelta(days=out), due_on=today() - timedelta(days=due), condition_out="good", day_rate=D(300), deposit=D(1000)))
    db.add(Breakdown(resource_id=t[6].id, note="Hydraulic hose leaking", reported_by=boss.id, reported_at=at(today() - timedelta(days=9), 11), fixed_at=at(today() - timedelta(days=9), 16), cost=D(1700)))
    h1, h2, t8 = res["harvester"][0], res["harvester"][1], t[7]
    for m, amount in ((h1, 48500), (t8, 14200)):
        for k in range(-5, 4):
            y, mo = divmod(today().year * 12 + today().month - 1 + k, 12)
            due = date(y, mo + 1, 5)
            db.add(LoanEmi(resource_id=m.id, due_on=due, amount=D(amount), paid_on=due if due < today() - timedelta(days=30) else None))
    db.add(SubsidyClaim(resource_id=h2.id, scheme="Farm machinery subsidy, 40%", machine_cost=D(2400000), pct=D(40), status="submitted", history=[{"status": "documents", "on": "2026-09-12"}, {"status": "submitted", "on": "2026-10-03"}]))


def main() -> None:
    r, password = random.Random(26), os.environ.get("SEED_PASSWORD") or dotenv_values(BACKEND / ".env").get("SEED_PASSWORD") or dotenv_values(BACKEND / ".env.example")["SEED_PASSWORD"]
    with SessionLocal.begin() as db:
        if db.scalar(select(Farmer.id).limit(1)):
            if "--reset" not in sys.argv:
                sys.exit("The database already has data. Run with --reset to delete it all and start again.")
            db.execute(text("TRUNCATE " + ", ".join(f'"{t}"' for t in Base.metadata.tables) + " RESTART IDENTITY CASCADE"))
            db.execute(text("ALTER SEQUENCE booking_ticket_seq RESTART"))
            db.execute(text("ALTER SEQUENCE invoice_no_seq RESTART"))
        farmers, _ = people(db, r)
        res = things(db, r)
        basics.add_rain(db)
        h = hash_password(password)
        boss = User(name="Asha Dharti", phone="6100000001", role="owner", password_hash=h)
        db.add(boss)
        db.flush()
        db.add_all([User(name="Neha Office", phone="6100000002", role="staff", password_hash=h), User(name=OPERATORS[0], phone="6100000003", role="operator", password_hash=h, resource_id=res["operator"][0].id),
                    User(name="Iqbal Mistri", phone="6100000004", role="mechanic", password_hash=h), User(name=farmers[0].name, phone=farmers[0].phone, role="farmer", password_hash=h, farmer_id=farmers[0].id)])
        past_jobs(db, r, farmers, res, boss)
        db.execute(text("DELETE FROM message"))            # old jobs should not send messages now
        open_work(db, r, farmers, res, boss)
        fresh.mark(db)
    print("Sample data is ready.")


if __name__ == "__main__":
    main()

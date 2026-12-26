"""What every Dharti OS needs before the first booking: villages, rates, rules, 87 years of rain and the owner's account.

`python -m app.start` calls this on every start. It only adds what is missing, so running it again changes nothing.
"""
import csv
import random
from datetime import date
from decimal import Decimal as D

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from .config import BACKEND, settings
from .models import MachineType, RainDay, Service, ServiceRule, Setting, User, Village
from .security import hash_password

TYPES = [("tractor", "Tractor", "ट्रैक्टर", True), ("seed_drill", "Seed drill", "सीड ड्रिल", False), ("harvester", "Combine harvester", "कंबाइन हार्वेस्टर", True), ("straw_reaper", "Straw reaper", "स्ट्रॉ रीपर", False)]
SERVICES = [
    ("rotavator", "Tractor + rotavator", "ट्रैक्टर रोटावेटर", "hour", 1000, ["tractor", "operator"], 1.0), ("seed_drill", "Seed drill", "सीड ड्रिल", "acre", 900, ["seed_drill", "tractor", "operator"], 1.5),
    ("harvester", "Combine harvester", "कंबाइन हार्वेस्टर", "acre", 2000, ["harvester", "operator"], 2.0), ("straw_reaper", "Straw reaper", "स्ट्रॉ रीपर", "acre", 1500, ["straw_reaper", "tractor", "operator"], 1.5),
]
SETTINGS = [
    ("day_start_hour", 6, "Work starts at", "hour"), ("day_end_hour", 18, "Work ends at", "hour"), ("road_kmph", 20, "Tractor speed on the road", "km/h"), ("max_shift_minutes", 60, "Most a farmer can move after the fair slot", "minutes"),
    ("bill_stuck_time", 0, "Bill the time a machine is stuck (1 = yes)", "yes/no"), ("operator_hour_rate", 100, "Operator pay", "₹/hour"), ("bill_due_days", 15, "Days to pay a bill", "days"),
    ("service_warn_hours", 25, "Warn before a service is due", "engine hours"), ("tool_day_rate", 300, "Small tool rent", "₹/day"), ("tool_deposit", 1000, "Small tool deposit", "₹"),
]
RULES = [("tractor", "Oil, filter and greasing", 250), ("harvester", "Belts, knives and oil", 100)]


def add_villages(db: Session, r: random.Random) -> list[Village]:
    """Real villages near Indore. A bigha differs from place to place, so each one has its own size."""
    with open(BACKEND / "app/data/villages.csv", encoding="utf8") as f:
        villages = [Village(name=v["name"], name_hi=v["name_hi"], lat=float(v["lat"]), lng=float(v["lng"]), acres_per_bigha=D(r.choice(["0.275", "0.275", "0.275", "0.33", "0.4"]))) for v in csv.DictReader(f)]
    villages[1].acres_per_bigha = D("0.275")
    db.add_all(villages)
    db.flush()
    return villages


def add_lists(db: Session) -> None:
    db.add_all([MachineType(code=c, name=n, name_hi=h, engine=e) for c, n, h, e in TYPES])
    db.add_all([Service(code=c, name=n, name_hi=h, unit=u, rate=D(p), needs=k, acres_per_hour=D(str(s))) for c, n, h, u, p, k, s in SERVICES])
    db.add_all([Setting(key=k, value=D(v), label=l, unit=u) for k, v, l, u in SETTINGS])
    db.add_all([ServiceRule(kind=k, name=n, every_hours=h) for k, n, h in RULES])
    db.flush()


def add_rain(db: Session) -> int:
    with open(BACKEND / "app/ml/data/indore_rain.csv", encoding="utf8") as f:
        rows = [{"day": date.fromisoformat(x["day"]), "mm": x["mm"]} for x in csv.DictReader(f)]
    if db.scalar(select(func.count()).select_from(RainDay)) >= len(rows):
        return 0
    for i in range(0, len(rows), 5000):
        db.execute(insert(RainDay).values(rows[i:i + 5000]).on_conflict_do_nothing())
    return len(rows)


def first_owner(db: Session) -> User | None:
    """A new business has no accounts yet. The owner's number and password come from the hosting service's settings."""
    if db.scalar(select(User.id).where(User.role == "owner").limit(1)) or not (settings.owner_phone and settings.owner_password):
        return None
    if len(settings.owner_password) < 8:
        raise SystemExit("OWNER_PASSWORD needs at least 8 characters.")
    u = User(name=settings.owner_name, phone=settings.owner_phone, role="owner", password_hash=hash_password(settings.owner_password))
    db.add(u)
    db.flush()
    return u


def fill(db: Session) -> None:
    if not db.scalar(select(func.count()).select_from(Village)):
        for v in add_villages(db, random.Random(26)):
            v.acres_per_bigha = D("0.275")                   # the usual size here; the office corrects a village when it differs
    if not db.scalar(select(func.count()).select_from(Service)):
        add_lists(db)
    add_rain(db)
    first_owner(db)

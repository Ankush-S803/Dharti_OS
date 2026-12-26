"""Owner dashboard, rain, map, messages, reports, team and settings."""
import csv
import io
from datetime import date, timedelta
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field as F
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session, joinedload

from ..config import settings
from ..db import get_db
from ..models import AuditLog, Booking, Farmer, Field, LoginSession, Message, RainDay, Resource, Setting, User
from ..security import current_user, hash_password, office, owner
from ..services import dashboard as numbers
from ..services import planner, rain, speech
from ..services.common import audit, get_or_404, today
from ..services.events import announce
from ..services.geo import BASE
from .auth import Name, Password, Phone
from .office import BookingIn, new_booking

router = APIRouter(prefix="/api", tags=["Owner and insights"])
Period = Literal["today", "week", "season"]


class SettingIn(BaseModel):
    value: Annotated[Decimal, F(ge=0, le=100000)]


class StaffIn(BaseModel):
    name: Name
    phone: Phone
    password: Password
    role: Literal["staff", "operator", "mechanic"]
    resource_id: int | None = None


class UserEdit(BaseModel):
    active: bool | None = None
    password: Password | None = None


@router.get("/todo")
def todo(db: Session = Depends(get_db), user: User = Depends(office)):
    return numbers.todo(db)


@router.get("/dashboard")
def dashboard(period: Period = "season", db: Session = Depends(get_db), user: User = Depends(owner)):
    return numbers.dashboard(db, period)


@router.get("/reports/{kind}.csv")
def report(kind: Literal["machines", "dues", "bills"], period: Period = "season", db: Session = Depends(get_db), user: User = Depends(owner)):
    d1, d2 = numbers.period(period)
    if kind == "machines":
        data = numbers.dashboard(db, period)["machines"]
        rows = [{"Machine": m["name"], "Jobs": m["jobs"], "Income": m["income"], "Diesel": m["diesel"], "Operator pay": m["operator_pay"], "Repairs": m["repairs"], "Profit": m["profit"], "EMI": m["emi"], "Busy %": m["busy_pct"]} for m in data]
    elif kind == "dues":
        rows = [{"Village": v["name"], "Farmers": v["farmers"], "Dues": v["dues"]} for v in numbers.dues_by_village(db)]
    else:
        rows = numbers.rows(db, """SELECT i.number AS "Bill", f.name AS "Farmer", f.phone AS "Mobile", v.name AS "Village", i.issued_on AS "Date", i.due_on AS "Due", i.total AS "Total", i.paid AS "Paid", i.total - i.paid AS "Left"
          FROM invoice i JOIN farmer f ON f.id = i.farmer_id JOIN village v ON v.id = f.village_id WHERE i.issued_on BETWEEN :a AND :z ORDER BY i.id""", a=d1, z=d2)
    out = io.StringIO()
    if rows:
        w = csv.DictWriter(out, rows[0].keys())
        w.writeheader()
        # a cell starting with = + - @ could run as a formula in Excel
        w.writerows({k: f"'{v}" if isinstance(v, str) and v[:1] in "=+-@" else v for k, v in r.items()} for r in rows)
    return Response("\ufeff" + out.getvalue(), media_type="text/csv; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="dharti-{kind}-{d2}.csv"'})


@router.get("/rain")
def rain_status(day: date | None = None, db: Session = Depends(get_db), user: User = Depends(office)):
    """Pass a past day to replay that season as it looked on that morning."""
    d = day or today()
    r = rain.report()
    return {**rain.season(db, d.year, d), "drill_waiting": db.scalar(select(func.count()).select_from(Booking).where(Booking.status == "waiting", Booking.service_code == "seed_drill")),
            "drills": db.scalar(select(func.count()).select_from(Resource).where(Resource.kind == "seed_drill", Resource.status == "active")),
            "history": r["rain"], "reader": {k: v for k, v in r["messages"].items() if k != "confusion"},
            "years": sorted(set(db.scalars(select(func.extract("year", RainDay.day)).distinct())))}


@router.post("/rain/rush", status_code=201)
def rush(db: Session = Depends(get_db), user: User = Depends(office)):
    """Demo helper: 20 real-looking seed drill bookings arrive together, as they do after 100 mm of rain."""
    if db.scalar(select(func.count()).select_from(Booking).where(Booking.is_demo_rush, Booking.status == "waiting")):
        raise HTTPException(409, "The sample rush is already waiting in the queue.")
    taken = select(Booking.field_id).where(Booking.status.in_(["waiting", "scheduled", "in_progress"]))
    fields = db.scalars(select(Field).where(Field.id.not_in(taken), Field.area_acres.between(2, 7)).order_by(func.md5(func.concat(Field.id, func.current_date()))).limit(20)).all()
    out = []
    for f in fields:
        b = new_booking(db, BookingIn(farmer_id=f.farmer_id, field_id=f.id, service="seed_drill", crop="Soybean", wanted_on=today() + timedelta(days=1), note="Sample rush"), user)
        b.is_demo_rush = True
        out.append(b.ticket_no)
    return {"tickets": out}


@router.get("/map")
def map_data(day: date | None = None, db: Session = Depends(get_db), user: User = Depends(office)):
    d = day or today()
    villages = numbers.rows(db, """
      SELECT v.id, v.name, v.lat, v.lng, (SELECT count(*) FROM farmer f WHERE f.village_id = v.id) AS farmers,
        coalesce((SELECT sum(i.total - i.paid) FROM invoice i JOIN farmer f ON f.id = i.farmer_id WHERE f.village_id = v.id), 0) AS dues,
        (SELECT count(*) FROM booking b JOIN farmer f ON f.id = b.farmer_id WHERE f.village_id = v.id AND b.status = 'waiting') AS waiting,
        (SELECT count(*) FROM booking b JOIN farmer f ON f.id = b.farmer_id WHERE f.village_id = v.id AND b.status IN ('scheduled', 'in_progress') AND b.planned_start::date = :d) AS jobs
      FROM village v ORDER BY v.name""", d=d)
    stops = numbers.rows(db, """
      SELECT r.id AS machine_id, r.name AS machine, b.ticket_no, f.name AS farmer, v.name AS village, v.lat, v.lng, s.name AS service, b.planned_start AS start, b.planned_end AS end, b.status
      FROM booking b JOIN allocation a ON a.booking_id = b.id AND a.status <> 'released' JOIN resource r ON r.id = a.resource_id AND r.kind IN ('tractor', 'harvester')
        JOIN farmer f ON f.id = b.farmer_id JOIN village v ON v.id = f.village_id JOIN service s ON s.code = b.service_code
      WHERE b.planned_start::date = :d ORDER BY r.name, b.planned_start""", d=d)
    return {"day": d, "base": BASE, "villages": villages, "stops": stops,
            "busy_days": list(db.scalars(select(func.date(Booking.planned_start)).where(Booking.planned_start.is_not(None), func.date(Booking.planned_start) >= today()).distinct().order_by(func.date(Booking.planned_start))))}


@router.get("/messages")
def messages(phone: str | None = None, db: Session = Depends(get_db), user: User = Depends(office)):
    q = select(Message, Farmer.name).outerjoin(Farmer, Farmer.id == Message.farmer_id).where(Message.kind != "code").order_by(Message.id.desc()).limit(80)
    if phone:
        q = q.where(Message.phone == phone)
    return [{"id": m.id, "farmer": n, "phone": m.phone, "kind": m.kind, "body": m.body, "status": m.status, "channel": m.channel, "at": m.created_at} for m, n in db.execute(q)]


@router.get("/team")
def team(db: Session = Depends(get_db), user: User = Depends(owner)):
    used = select(User.resource_id).where(User.resource_id.is_not(None))
    return {"users": [{"id": u.id, "name": u.name, "phone": u.phone, "role": u.role, "active": u.active, "since": u.created_at} for u in db.scalars(select(User).where(User.role != "farmer").order_by(User.id))],
            "farmer_logins": db.scalar(select(func.count()).select_from(User).where(User.role == "farmer")),
            "free_operators": [{"id": r.id, "name": r.name} for r in db.scalars(select(Resource).where(Resource.kind == "operator", Resource.id.not_in(used)).order_by(Resource.name))],
            "connections": {"whatsapp": bool(settings.whatsapp_token and settings.whatsapp_phone_id), "speech": speech.ready(), "calls": len(settings.call_secret) >= 16,
                            "payment": bool(settings.razorpay_key_id and settings.razorpay_key_secret), "upi": bool(settings.upi_id)},
            "settings": [{"key": s.key, "value": s.value, "label": s.label, "unit": s.unit} for s in db.scalars(select(Setting).where(Setting.unit != "hidden").order_by(Setting.label))],
            "audit": [{"id": a.id, "who": a.user.name if a.user else "System", "action": a.action, "entity": a.entity, "detail": a.detail, "at": a.at}
                      for a in db.scalars(select(AuditLog).options(joinedload(AuditLog.user)).order_by(AuditLog.id.desc()).limit(40))]}


@router.post("/team", status_code=201)
def add_user(body: StaffIn, db: Session = Depends(get_db), user: User = Depends(owner)):
    if db.scalar(select(User.id).where(User.phone == body.phone)):
        raise HTTPException(409, "This number already has an account.")
    if (body.role == "operator") != (body.resource_id is not None):
        raise HTTPException(422, "Choose which operator this login is for.")
    if body.resource_id:
        r = get_or_404(db, Resource, body.resource_id, "Operator")
        if r.kind != "operator" or db.scalar(select(User.id).where(User.resource_id == r.id)):
            raise HTTPException(409, "That operator already has a login.")
    u = User(name=body.name, phone=body.phone, password_hash=hash_password(body.password), role=body.role, resource_id=body.resource_id)
    db.add(u)
    db.flush()
    audit(db, user, "added a team member", "app_user", u.id, role=u.role)
    return {"id": u.id}


@router.patch("/team/{user_id}")
def edit_user(user_id: int, body: UserEdit, db: Session = Depends(get_db), user: User = Depends(owner)):
    u = get_or_404(db, User, user_id, "Person")
    if u.id == user.id and body.active is False:
        raise HTTPException(422, "You can't switch off your own account.")
    if body.active is not None:
        u.active = body.active
    if body.password:
        u.password_hash = hash_password(body.password)
    db.query(LoginSession).filter(LoginSession.user_id == u.id, LoginSession.user_id != user.id).delete()      # sign them out everywhere
    audit(db, user, "changed an account", "app_user", u.id, active=body.active, password_reset=bool(body.password))
    return {"ok": True}


@router.put("/settings/{key}")
def change_setting(key: str, body: SettingIn, db: Session = Depends(get_db), user: User = Depends(owner)):
    s = get_or_404(db, Setting, key, "Setting")
    if s.unit == "hidden":
        raise HTTPException(404, "Setting not found.")
    limits = {"day_start_hour": (0, 12), "day_end_hour": (13, 24), "road_kmph": (5, 80), "max_shift_minutes": (0, 240), "bill_stuck_time": (0, 1)}
    low, high = limits.get(key, (0, 100000))
    if not low <= body.value <= high:
        raise HTTPException(422, f"Use a number from {low} to {high}.")
    audit(db, user, "changed a setting", "setting", None, key=key, old=str(s.value), new=str(body.value))
    s.value = body.value
    return {"ok": True}

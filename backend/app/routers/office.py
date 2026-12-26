"""Farmers, fields, requests and bookings."""
import base64
import binascii
import json
from datetime import date, timedelta
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import FileResponse
from pydantic import AwareDatetime, BaseModel, Field as F, StringConstraints, model_validator
from sqlalchemy import delete, func, or_, select, text
from sqlalchemy.orm import Session, joinedload

from ..db import get_db
from ..models import Booking, Farmer, FarmerGroup, Field, Invoice, KhataEntry, LoginSession, MachineType, Message, Request, Service, ToolLoan, User, Village
from ..security import current_user, hash_password, office, owner
from ..services import billing, calls, messages, planner, reader, speech
from ..services.common import audit, get_or_404, today
from ..services.events import announce
from ..services.money import to_acres
from .auth import Name, Password, Phone

router = APIRouter(prefix="/api", tags=["Office"])
Short = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
Acres = Annotated[Decimal, F(gt=0, le=200, max_digits=8, decimal_places=2)]
Channel = Literal["call", "missed_call", "whatsapp", "voice", "walk_in"]
CROPS = ["Soybean", "Wheat", "Gram", "Maize", "Garlic", "Onion"]
Slot = Literal["any", "morning", "midday", "afternoon"]


class FieldIn(BaseModel):
    name: Short
    value: Annotated[Decimal, F(gt=0, le=1000, max_digits=8, decimal_places=2)] | None = None
    unit: Literal["acre", "bigha"] = "bigha"
    boundary: Annotated[list[tuple[float, float]], F(min_length=3, max_length=500)] | None = None    # lng, lat

    @model_validator(mode="after")
    def one_size(self):
        if (self.value is None) == (self.boundary is None):
            raise ValueError("Give the size or draw the field, not both.")
        return self


class FarmerIn(BaseModel):
    name: Name
    phone: Phone
    village_id: int
    group_id: int | None = None
    crop_sale_on: date | None = None


class RequestIn(BaseModel):
    channel: Channel
    phone: Phone
    text: Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)] | None = None


class VoiceIn(BaseModel):
    phone: Phone
    audio: Annotated[str, StringConstraints(max_length=7_000_000)]          # a data: address, like the field photo


class CallIn(BaseModel):
    id: Annotated[str, StringConstraints(pattern=r"^[\w-]{6,64}$")]
    number: Annotated[str, StringConstraints(max_length=24)]
    at: AwareDatetime


class CallsIn(BaseModel):
    calls: Annotated[list[CallIn], F(min_length=1, max_length=100)]


class BookingIn(BaseModel):
    farmer_id: int
    field_id: int
    service: str
    crop: Short
    wanted_on: date
    slot: Slot = "any"
    request_id: int | None = None
    parent_id: int | None = None
    note: Annotated[str, StringConstraints(max_length=300)] | None = None


class BulkIn(BaseModel):
    group_id: int
    service: str
    crop: Short
    wanted_on: date
    slot: Slot = "any"
    field_ids: Annotated[list[int], F(min_length=1, max_length=60)]


class Goodbye(BaseModel):
    """Why the office says no, and the words the farmer gets."""
    reason: Literal["no_machine", "farmer", "other"] = "other"
    message: Annotated[str, StringConstraints(strip_whitespace=True, min_length=5, max_length=300)] | None = None

    def words(self) -> str | None:
        return self.message or (messages.NO_MACHINE if self.reason == "no_machine" else None)


class GroupIn(BaseModel):
    name: Name
    leader: Name


class VillageEdit(BaseModel):
    acres_per_bigha: Annotated[Decimal, F(gt=0, lt=2, max_digits=6, decimal_places=4)]


class LoginIn(BaseModel):
    password: Password


def field_out(f: Field) -> dict:
    return {"id": f.id, "name": f.name, "area_acres": f.area_acres, "entered_value": f.entered_value, "entered_unit": f.entered_unit, "source": f.area_source}


def farmer_out(f: Farmer) -> dict:
    return {"id": f.id, "name": f.name, "phone": f.phone, "village": f.village.name, "village_id": f.village_id, "group": f.group and f.group.name,
            "group_id": f.group_id, "crop_sale_on": f.crop_sale_on}


def booking_out(b: Booking) -> dict:
    return {"id": b.id, "ticket_no": b.ticket_no, "farmer": b.farmer.name, "farmer_id": b.farmer_id, "phone": b.farmer.phone, "village": b.farmer.village.name,
            "field": b.field.name, "service": b.service.name, "service_code": b.service_code, "crop": b.crop, "area_acres": b.area_acres, "wanted_on": b.wanted_on, "slot": b.slot,
            "cancel_reason": b.cancel_reason, "cancel_note": b.cancel_note,
            "status": b.status, "planned_start": b.planned_start, "planned_end": b.planned_end, "moved_reason": b.override_reason, "needs": b.service.needs,
            "minutes": planner.job_minutes(b), "note": b.note, "created_at": b.created_at}


def new_booking(db: Session, body: BookingIn, user: User | None) -> Booking:
    farmer = get_or_404(db, Farmer, body.farmer_id, "Farmer")
    field = get_or_404(db, Field, body.field_id, "Field")
    service = get_or_404(db, Service, body.service, "Service")
    if not service.active:
        raise HTTPException(409, f"{service.name} can't be booked now.")
    if field.farmer_id != farmer.id:
        raise HTTPException(422, "That field belongs to another farmer.")
    if body.wanted_on < today():
        raise HTTPException(422, "The date can't be in the past.")
    same = db.scalar(select(Booking).where(Booking.field_id == field.id, Booking.service_code == service.code, Booking.status.in_(["waiting", "scheduled", "in_progress"])))
    if same:
        raise HTTPException(409, f"This field already has a {service.name.lower()} booking, ticket {same.ticket_no}.")
    b = Booking(farmer=farmer, field=field, service=service, crop=body.crop, area_acres=field.area_acres, wanted_on=body.wanted_on, slot=body.slot, parent_id=body.parent_id, note=body.note)
    db.add(b)
    db.flush()
    db.refresh(b, ["ticket_no"])
    if body.request_id:
        r = get_or_404(db, Request, body.request_id, "Request")
        r.status, r.booking_id, r.farmer_id = "booked", b.id, farmer.id
    messages.booked(db, b)
    audit(db, user, "booked", "booking", b.id, ticket=b.ticket_no)
    announce(db, "bookings", "queue", "requests", "messages")
    return b


@router.get("/lookups")
def lookups(db: Session = Depends(get_db, scope="function"), user: User = Depends(office)):
    return {
        "villages": [{"id": v.id, "name": v.name, "acres_per_bigha": v.acres_per_bigha, "lat": v.lat, "lng": v.lng} for v in db.scalars(select(Village).order_by(Village.name))],
        "groups": [{"id": g.id, "name": g.name, "leader": g.leader} for g in db.scalars(select(FarmerGroup).order_by(FarmerGroup.name))],
        "services": [{"code": s.code, "name": s.name, "name_hi": s.name_hi, "unit": s.unit, "rate": s.rate, "needs": s.needs} for s in db.scalars(select(Service).where(Service.active).order_by(Service.name))],
        "types": [{"code": t.code, "name": t.name, "name_hi": t.name_hi, "engine": t.engine} for t in db.scalars(select(MachineType).order_by(MachineType.name))],
        "no_machine": messages.NO_MACHINE,
        "crops": CROPS,
    }


@router.get("/availability")
def availability(service: str, field_id: int, day: date, db: Session = Depends(get_db, scope="function"), user: User = Depends(current_user)):
    """For the booking form: which parts of that day still have a free team, and how many people are waiting."""
    s, f = get_or_404(db, Service, service, "Service"), get_or_404(db, Field, field_id, "Field")
    if user.role == "farmer" and f.farmer_id != user.farmer_id:
        raise HTTPException(403, "You can book only for your own fields.")
    if not today() <= day <= today() + timedelta(days=366):
        raise HTTPException(422, "Choose a day from today up to one year ahead.")
    v = f.farmer.village
    return {"free": planner.free_machines(db, s, day, planner.minutes_for(f.area_acres, s), (v.lat, v.lng)), "minutes": planner.minutes_for(f.area_acres, s),
            "waiting": db.scalar(select(func.count()).select_from(Booking).where(Booking.status == "waiting", Booking.service_code == s.code, Booking.wanted_on <= day))}


@router.post("/groups", status_code=201)
def add_group(body: GroupIn, db: Session = Depends(get_db, scope="function"), user: User = Depends(office)):
    if db.scalar(select(FarmerGroup.id).where(func.lower(FarmerGroup.name) == body.name.lower())):
        raise HTTPException(409, "A group with this name is already saved.")
    g = FarmerGroup(name=body.name, leader=body.leader)
    db.add(g)
    db.flush()
    audit(db, user, "added a group", "farmer_group", g.id)
    return {"id": g.id, "name": g.name, "leader": g.leader}


@router.patch("/villages/{village_id}")
def edit_village(village_id: int, body: VillageEdit, db: Session = Depends(get_db, scope="function"), user: User = Depends(owner)):
    """Fields that are already saved keep their acres."""
    v = get_or_404(db, Village, village_id, "Village")
    audit(db, user, "changed a bigha size", "village", v.id, old=str(v.acres_per_bigha), new=str(body.acres_per_bigha))
    v.acres_per_bigha = body.acres_per_bigha
    return {"ok": True}


@router.get("/farmers")
def farmers(q: str = "", village_id: int | None = None, page: Annotated[int, Query(ge=1)] = 1, db: Session = Depends(get_db, scope="function"), user: User = Depends(office)):
    where = []
    if q.strip():
        like = "%" + q.strip().replace("\\", "\\\\").replace("%", r"\%").replace("_", r"\_") + "%"
        where.append(or_(Farmer.name.ilike(like), Farmer.phone.like(like)))
    if village_id:
        where.append(Farmer.village_id == village_id)
    dues = select(Invoice.farmer_id, func.sum(Invoice.total - Invoice.paid).label("dues")).group_by(Invoice.farmer_id).subquery()
    acres = select(Field.farmer_id, func.sum(Field.area_acres).label("acres"), func.count().label("n")).group_by(Field.farmer_id).subquery()
    rows = db.execute(select(Farmer, dues.c.dues, acres.c.acres, acres.c.n).outerjoin(dues, dues.c.farmer_id == Farmer.id).outerjoin(acres, acres.c.farmer_id == Farmer.id)
                      .options(joinedload(Farmer.village), joinedload(Farmer.group)).where(*where).order_by(Farmer.name, Farmer.id).limit(25).offset((page - 1) * 25)).all()
    return {"total": db.scalar(select(func.count()).select_from(Farmer).where(*where)),
            "rows": [{**farmer_out(f), "dues": d or 0, "acres": a or 0, "fields": n or 0} for f, d, a, n in rows]}


@router.post("/farmers", status_code=201)
def add_farmer(body: FarmerIn, db: Session = Depends(get_db, scope="function"), user: User = Depends(office)):
    if db.scalar(select(Farmer.id).where(Farmer.phone == body.phone)):
        raise HTTPException(409, "A farmer with this number is already saved.")
    get_or_404(db, Village, body.village_id, "Village")
    f = Farmer(**body.model_dump())
    db.add(f)
    db.flush()
    audit(db, user, "added a farmer", "farmer", f.id)
    return farmer_out(f)


@router.post("/farmers/{farmer_id}/login")
def farmer_login(farmer_id: int, body: LoginIn, db: Session = Depends(get_db, scope="function"), user: User = Depends(office)):
    """A new password for a farmer who asks at the counter. Makes the account if there is none."""
    f = get_or_404(db, Farmer, farmer_id, "Farmer")
    u = db.scalar(select(User).where(User.farmer_id == f.id))
    if u is None:
        if db.scalar(select(User.id).where(User.phone == f.phone)):
            raise HTTPException(409, "This number already has an account.")
        u = User(name=f.name, phone=f.phone, role="farmer", farmer_id=f.id, password_hash=hash_password(body.password))
        db.add(u)
        db.flush()
    else:
        u.password_hash, u.phone, u.active = hash_password(body.password), f.phone, True
        db.execute(delete(LoginSession).where(LoginSession.user_id == u.id))
    audit(db, user, "gave a farmer a login", "farmer", f.id)
    return {"login_id": u.login_id, "phone": f.phone}


@router.patch("/farmers/{farmer_id}")
def edit_farmer(farmer_id: int, body: FarmerIn, db: Session = Depends(get_db, scope="function"), user: User = Depends(office)):
    f = get_or_404(db, Farmer, farmer_id, "Farmer")
    if db.scalar(select(Farmer.id).where(Farmer.phone == body.phone, Farmer.id != farmer_id)):
        raise HTTPException(409, "Another farmer has this number.")
    get_or_404(db, Village, body.village_id, "Village")
    for k, v in body.model_dump().items():
        setattr(f, k, v)
    if u := db.scalar(select(User).where(User.farmer_id == f.id)):          # they sign in with the same number
        if db.scalar(select(User.id).where(User.phone == f.phone, User.id != u.id)):
            raise HTTPException(409, "This number already has an account.")
        u.name, u.phone = f.name, f.phone
    audit(db, user, "edited a farmer", "farmer", f.id)
    db.flush()
    db.refresh(f)
    return farmer_out(f)


def farmer_page(db: Session, farmer_id: int) -> dict:
    f = get_or_404(db, Farmer, farmer_id, "Farmer")
    shapes = dict(db.execute(text("SELECT id, ST_AsGeoJSON(boundary) FROM field WHERE farmer_id = :f AND boundary IS NOT NULL"), {"f": farmer_id}).all())
    return {
        **farmer_out(f), "login_id": db.scalar(select(User.login_id).where(User.farmer_id == f.id, User.active)), "lat": f.village.lat, "lng": f.village.lng, "acres_per_bigha": f.village.acres_per_bigha, "balance": billing.balance(db, f.id),
        "fields": [{**field_out(x), "shape": json.loads(shapes[x.id]) if x.id in shapes else None} for x in f.fields],
        "bookings": [booking_out(b) for b in db.scalars(select(Booking).options(*planner.LOAD).where(Booking.farmer_id == f.id).order_by(Booking.id.desc()).limit(20))],
        "bills": [{"id": i.id, "number": i.number, "token": i.token, "issued_on": i.issued_on, "due_on": i.due_on, "total": i.total, "paid": i.paid}
                  for i in db.scalars(select(Invoice).where(Invoice.farmer_id == f.id).order_by(Invoice.id.desc()).limit(20))],
        "khata": khata_rows(db, f.id),
        "tools": [{"code": t.tool.code, "due_on": t.due_on} for t in db.scalars(select(ToolLoan).where(ToolLoan.farmer_id == f.id, ToolLoan.returned_on.is_(None)))],
        "messages": [{"id": m.id, "body": m.body, "at": m.created_at} for m in db.scalars(select(Message).where(Message.farmer_id == f.id).order_by(Message.id.desc()).limit(10))],
    }


def khata_rows(db: Session, farmer_id: int) -> list[dict]:
    left, out = Decimal(0), []
    for k in db.scalars(select(KhataEntry).where(KhataEntry.farmer_id == farmer_id).order_by(KhataEntry.at, KhataEntry.id)):
        left += k.debit - k.credit
        out.append({"id": k.id, "at": k.at, "note": k.note, "debit": k.debit, "credit": k.credit, "balance": left})
    return out[::-1]


@router.get("/farmers/{farmer_id}")
def one_farmer(farmer_id: int, db: Session = Depends(get_db, scope="function"), user: User = Depends(office)):
    return farmer_page(db, farmer_id)


def save_field(db: Session, farmer: Farmer, body: FieldIn) -> Field:
    """Bigha differs from village to village, so we convert once and keep acres."""
    if body.boundary:
        ring = [*body.boundary, body.boundary[0]]
        if any(not (68 < x < 98 and 6 < y < 38) for x, y in ring):
            raise HTTPException(422, "The field must be in India.")
        wkt = "POLYGON((" + ",".join(f"{x:.7f} {y:.7f}" for x, y in ring) + "))"
        ok, acres = db.execute(text("SELECT ST_IsValid(ST_GeomFromText(:w, 4326)), ST_Area(ST_GeogFromText(:w)) / 4046.8564224"), {"w": wkt}).one()
        if not ok:
            raise HTTPException(422, "The lines of the field cross each other. Draw it again.")
        acres = round(Decimal(acres), 3)
        if not Decimal("0.01") <= acres <= 200:
            raise HTTPException(422, "The field must be between 0.01 and 200 acres.")
        f = Field(farmer_id=farmer.id, name=body.name, area_acres=acres, entered_value=round(acres, 2), entered_unit="gps", area_source="map", boundary=f"SRID=4326;{wkt}")
    else:
        acres = to_acres(body.value, body.unit, farmer.village.acres_per_bigha)
        if not 0 < acres <= 200:
            raise HTTPException(422, "The field must be under 200 acres.")
        f = Field(farmer_id=farmer.id, name=body.name, area_acres=acres, entered_value=body.value, entered_unit=body.unit)
    db.add(f)
    db.flush()
    return f


@router.post("/farmers/{farmer_id}/fields", status_code=201)
def add_field(farmer_id: int, body: FieldIn, db: Session = Depends(get_db, scope="function"), user: User = Depends(office)):
    f = save_field(db, get_or_404(db, Farmer, farmer_id, "Farmer"), body)
    audit(db, user, "added a field", "field", f.id, acres=str(f.area_acres))
    return field_out(f)


@router.get("/requests")
def requests(status: Literal["new", "booked", "closed", "all"] = "new", db: Session = Depends(get_db, scope="function"), user: User = Depends(office)):
    q = select(Request).options(joinedload(Request.farmer).joinedload(Farmer.village), joinedload(Request.booking)).order_by(Request.id.desc()).limit(100)
    if status != "all":
        q = q.where(Request.status == status)
    return {"counts": dict(db.execute(select(Request.status, func.count()).group_by(Request.status)).all()),
            "rows": [{"id": r.id, "channel": r.channel, "phone": r.phone, "text": r.raw_text, "read": r.parsed, "status": r.status, "at": r.created_at, "voice": r.voice_state, "audio": r.audio is not None,
                      "close_reason": r.close_reason, "close_note": r.close_note,
                      "ticket_no": r.booking and r.booking.ticket_no, "farmer": r.farmer and farmer_out(r.farmer)} for r in db.scalars(q)]}


@router.post("/requests", status_code=201)
def add_request(body: RequestIn, db: Session = Depends(get_db, scope="function"), user: User = Depends(office)):
    """Calls, missed calls and WhatsApp all land here, so nothing depends on memory."""
    farmer = db.scalar(select(Farmer).where(Farmer.phone == body.phone))
    r = Request(channel=body.channel, phone=body.phone, farmer_id=farmer and farmer.id, raw_text=body.text, parsed=reader.read(body.text, today()) if body.text else None)
    db.add(r)
    db.flush()
    announce(db, "requests")
    return {"id": r.id, "read": r.parsed, "farmer": farmer and farmer_out(farmer)}


@router.post("/requests/voice", status_code=201)
def add_voice(body: VoiceIn, db: Session = Depends(get_db, scope="function"), user: User = Depends(office)):
    """A recording made at the counter, or a voice note saved from someone's own WhatsApp."""
    try:
        raw = base64.b64decode(body.audio.split(",", 1)[-1], validate=True)
    except (binascii.Error, ValueError) as e:
        raise HTTPException(422, "The voice note could not be opened.") from e
    farmer = db.scalar(select(Farmer).where(Farmer.phone == body.phone))
    r = Request(channel="voice", phone=body.phone, farmer_id=farmer and farmer.id, audio=speech.save(raw), voice_state="waiting")
    db.add(r)
    db.flush()
    announce(db, "requests")
    return {"id": r.id}


@router.get("/requests/{request_id}/audio")
def request_audio(request_id: int, db: Session = Depends(get_db, scope="function"), user: User = Depends(office)):
    r = get_or_404(db, Request, request_id, "Request")
    path = speech.folder() / (r.audio or "none")
    if not r.audio or not path.is_file():
        raise HTTPException(404, "Voice note not found.")
    return FileResponse(path, media_type=speech.TYPES[path.suffix[1:]], headers={"Cache-Control": "private, max-age=86400"})


@router.post("/requests/calls", status_code=201)
def phone_calls(body: CallsIn, db: Session = Depends(get_db, scope="function"), user: User = Depends(office)):
    """The app on the office phone sends the calls nobody picked up. Sending the same call again changes nothing."""
    new = sum(calls.missed(db, phone, f"phone:{user.id}:{c.id}", c.at) for c in body.calls if (phone := calls.indian(c.number)))
    return {"new": new}


@router.post("/requests/{request_id}/close")
def close_request(request_id: int, body: Goodbye, db: Session = Depends(get_db, scope="function"), user: User = Depends(office)):
    r = get_or_404(db, Request, request_id, "Request")
    if r.status != "new":
        raise HTTPException(409, "This request is already handled.")
    r.status, r.close_reason, r.close_note = "closed", body.reason, body.words()
    if r.close_note:                                             # for example: no machine is free now
        messages.request_closed(db, r)
    audit(db, user, "closed a request", "request", r.id, reason=body.reason)
    announce(db, "requests", "messages")
    return {"ok": True}


@router.get("/bookings")
def bookings(status: Literal["waiting", "scheduled", "in_progress", "done", "cancelled", "all"] = "waiting", q: str = "",
             page: Annotated[int, Query(ge=1)] = 1, db: Session = Depends(get_db, scope="function"), user: User = Depends(office)):
    where = [] if status == "all" else [Booking.status == status]
    if q.strip():
        word = q.strip().replace("\\", "\\\\").replace("%", r"\%").replace("_", r"\_")
        match = [Farmer.name.ilike(f"%{word}%"), Farmer.phone.like(f"%{word}%"), Village.name.ilike(f"%{word}%")]
        if word.isdigit() and len(word) < 10:
            match.append(Booking.ticket_no == int(word))
        where.append(or_(*match))
    base = select(Booking).join(Booking.farmer).join(Farmer.village).where(*where)
    order = planner.QUEUE_ORDER if status == "waiting" else (Booking.planned_start.asc() if status in ("scheduled", "in_progress") else Booking.id.desc(),)
    return {"counts": dict(db.execute(select(Booking.status, func.count()).group_by(Booking.status)).all()),
            "total": db.scalar(select(func.count()).select_from(base.subquery())),
            "rows": [booking_out(b) for b in db.scalars(base.options(*planner.LOAD).order_by(*order).limit(25).offset((page - 1) * 25))]}


@router.post("/bookings", status_code=201)
def add_booking(body: BookingIn, db: Session = Depends(get_db, scope="function"), user: User = Depends(office)):
    return booking_out(new_booking(db, body, user))


@router.get("/groups/{group_id}/fields")
def group_fields(group_id: int, db: Session = Depends(get_db, scope="function"), user: User = Depends(office)):
    rows = db.scalars(select(Field).join(Farmer).options(joinedload(Field.farmer)).where(Farmer.group_id == group_id).order_by(Farmer.name, Field.id))
    return [{**field_out(f), "farmer": f.farmer.name} for f in rows]


@router.post("/bookings/bulk", status_code=201)
def add_bulk(body: BulkIn, db: Session = Depends(get_db, scope="function"), user: User = Depends(office)):
    """The sarpanch books for twenty families. Each family gets its own ticket: same rate as everyone, no better place."""
    get_or_404(db, FarmerGroup, body.group_id, "Group")
    fields = db.scalars(select(Field).join(Farmer).where(Field.id.in_(body.field_ids), Farmer.group_id == body.group_id).order_by(Field.id)).all()
    if len(fields) != len(set(body.field_ids)):
        raise HTTPException(422, "Some of these fields are not in the group.")
    made = [new_booking(db, BookingIn(farmer_id=f.farmer_id, field_id=f.id, service=body.service, crop=body.crop, wanted_on=body.wanted_on, slot=body.slot), user) for f in fields]
    return {"tickets": [b.ticket_no for b in made]}


@router.post("/bookings/{booking_id}/cancel")
def cancel(booking_id: int, body: Goodbye, db: Session = Depends(get_db, scope="function"), user: User = Depends(office)):
    b = get_or_404(db, Booking, booking_id, "Booking")
    if b.status not in ("waiting", "scheduled"):
        raise HTTPException(409, "Only a booking that has not started can be cancelled.")
    planner.release(db, [b], None)
    b.status, b.cancel_reason, b.cancel_note = "cancelled", body.reason, body.words()
    messages.cancelled(db, b)
    audit(db, user, "cancelled a booking", "booking", b.id, ticket=b.ticket_no, reason=body.reason)
    return {"ok": True}

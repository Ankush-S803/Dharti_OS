"""What operators record in the field. Everything arrives through /api/sync, online or offline."""
import base64
import binascii
import uuid
from datetime import datetime, timedelta
from decimal import Decimal

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import Range
from sqlalchemy.orm import Session

from ..config import TZ, settings
from ..models import Allocation, Booking, Breakdown, DieselFill, Farmer, JobLog, JobPause, MachineType, OperatorPay, Resource, User
from . import messages, planner
from .billing import make_bill
from .common import audit, get_or_404, setting, today
from .events import announce
from .money import billable_hours, rupees

MAGIC = {b"\xff\xd8\xff": "jpg", b"\x89PNG\r\n\x1a\n": "png", b"RIFF": "webp"}


def engines(db: Session) -> set[str]:
    """Machine types that drive themselves, so they have an hour meter and a diesel tank."""
    return set(db.scalars(select(MachineType.code).where(MachineType.engine)))


def save_image(data_url: str) -> str:
    """Accepts only small, real pictures. The file name is ours, never the phone's."""
    try:
        raw = base64.b64decode(data_url.split(",", 1)[-1], validate=True)
    except (binascii.Error, ValueError) as e:
        raise HTTPException(422, "The picture could not be read.") from e
    kind = next((ext for magic, ext in MAGIC.items() if raw.startswith(magic)), None)
    if not kind or len(raw) > 3_000_000:
        raise HTTPException(422, "Send a JPG, PNG or WebP picture under 3 MB.")
    settings.upload_dir.mkdir(parents=True, exist_ok=True)
    name = f"{uuid.uuid4().hex}.{kind}"
    (settings.upload_dir / name).write_bytes(raw)
    return name


def _mine(db: Session, booking_id: int, user: User) -> tuple[Booking, dict[str, Resource]]:
    b = db.scalar(select(Booking).where(Booking.id == booking_id).with_for_update())
    if b is None:
        raise HTTPException(404, "Job not found.")
    crew = {a.resource.kind: a.resource for a in db.scalars(select(Allocation).where(Allocation.booking_id == b.id, Allocation.status != "released"))}
    if "operator" not in crew or crew["operator"].id != user.resource_id:
        raise HTTPException(403, "This job is not on your list any more. Check with the office.")
    return b, crew


def _open_job(db: Session, booking_id: int, user: User) -> JobLog:
    b, _ = _mine(db, booking_id, user)
    if not b.job:
        raise HTTPException(409, "Start the job first.")
    return b.job


def _when(at: datetime) -> datetime:
    """Trust the phone's clock for offline work, but never let it be in the future."""
    return min(at.astimezone(TZ), datetime.now(TZ))


def start(db: Session, user: User, booking_id: int, at: datetime, meter: Decimal) -> dict:
    b, crew = _mine(db, booking_id, user)
    if b.job:
        return {"job_id": b.job.id}
    if b.status != "scheduled":
        raise HTTPException(409, "This job is not ready to start.")
    own = engines(db)
    engine = next((crew[k] for k in b.service.needs if k in crew and k in own), None)
    if engine is None:
        raise HTTPException(409, "This job has no machine with an hour meter. Call the office.")
    if meter < engine.meter:
        raise HTTPException(422, f"{engine.name} was last at {engine.meter} hours. The start reading can't be lower.")
    if meter > engine.meter + 100:
        raise HTTPException(422, f"{engine.name} was last at {engine.meter} hours. Check the reading.")
    job = JobLog(booking_id=b.id, operator_id=user.resource_id, machine_id=crew[b.service.needs[0]].id, engine_id=engine.id, started_at=_when(at), meter_start=meter)
    b.status = "in_progress"
    db.add(job)
    db.flush()
    announce(db, "schedule", "bookings", "queue")
    return {"job_id": job.id}


def pause(db: Session, user: User, booking_id: int, reason: str, minutes: int) -> dict:
    job = _open_job(db, booking_id, user)
    if job.ended_at:
        raise HTTPException(409, "This job is already finished.")
    free = reason != "farmer" and not setting(db, "bill_stuck_time")
    db.add(JobPause(job_id=job.id, reason=reason, minutes=minutes, billable=not free))
    return {"billable": not free}


def finish(db: Session, user: User, booking_id: int, at: datetime, meter: Decimal, area: Decimal, area_source: str, photo: str | None) -> dict:
    job = _open_job(db, booking_id, user)
    if job.confirmed_at:
        raise HTTPException(409, "The farmer has already confirmed this job.")
    if meter < job.meter_start:
        raise HTTPException(422, f"The end reading can't be lower than the start reading, {job.meter_start}.")
    if meter - job.meter_start > 24:
        raise HTTPException(422, "That is more than 24 engine hours. Check the reading.")
    paused = Decimal(sum(p.minutes for p in job.pauses)) / 60
    if job.booking.service.unit == "hour" and paused > meter - job.meter_start:
        raise HTTPException(422, "Paused time is longer than the job. Check the end reading.")
    if area > job.booking.area_acres * 3:
        raise HTTPException(422, f"The field is {job.booking.area_acres.normalize():f} acres. Check the area.")
    job.ended_at, job.meter_end, job.area_acres, job.area_source = max(_when(at), job.started_at), meter, area, area_source
    if photo:
        job.photo = save_image(photo)
    job.engine.meter = max(job.engine.meter, meter)
    announce(db, "schedule", "workshop")
    return {"job_id": job.id}


def confirm(db: Session, user: User, booking_id: int, name: str, signature: str) -> dict:
    job = _open_job(db, booking_id, user)
    b = job.booking
    if job.confirmed_at:
        return {"job_id": job.id}
    if not job.ended_at:
        raise HTTPException(409, "Finish the job before the farmer confirms it.")
    job.signature, job.confirmed_name, job.confirmed_at, b.status = save_image(signature), name, datetime.now(TZ), "done"
    for a in db.scalars(select(Allocation).where(Allocation.booking_id == b.id, Allocation.status == "held")):
        a.status = "done"
        if a.during.lower < job.ended_at < a.during.upper:          # finished early, so give the time back
            a.during = Range(a.during.lower, job.ended_at)
    invoice = make_bill(db, job)
    hours = billable_hours(job.meter_start, job.meter_end, 0)
    if hours:
        rate = setting(db, "operator_hour_rate")
        db.add(OperatorPay(operator_id=job.operator_id, job_id=job.id, earned_on=job.ended_at.date(), hours=hours, rate=rate, amount=rupees(hours * rate)))
    if b.service_code == "harvester":
        messages.straw_reaper(db, b)
    audit(db, user, "farmer confirmed the job", "booking", b.id, name=name, bill=invoice.number)
    announce(db, "schedule", "bookings", "queue", "bills", "dashboard", "messages")
    return {"job_id": job.id, "invoice": invoice.number, "total": float(invoice.total)}


def diesel(db: Session, user: User, resource_id: int, booking_id: int | None, litres: Decimal, amount: Decimal, at: datetime) -> dict:
    engine = get_or_404(db, Resource, resource_id, "Machine")
    if engine.kind not in engines(db):
        raise HTTPException(422, "Diesel goes to a machine with its own engine, such as a tractor.")
    if booking_id:
        _mine(db, booking_id, user)
    db.add(DieselFill(resource_id=engine.id, booking_id=booking_id, litres=litres, amount=amount, filled_at=_when(at), user_id=user.id))
    announce(db, "dashboard")
    return {}


def breakdown(db: Session, user: User, resource_id: int, booking_id: int | None, note: str) -> dict:
    """One tap: stop the machine, tell the mechanic, free its jobs and tell those farmers."""
    machine = db.scalar(select(Resource).where(Resource.id == resource_id).with_for_update())
    if machine is None or machine.kind == "operator":
        raise HTTPException(404, "Machine not found.")
    if user.role == "operator":
        mine = db.scalar(select(func.count()).select_from(Allocation).where(Allocation.booking_id.in_(
            select(Allocation.booking_id).where(Allocation.resource_id == user.resource_id, Allocation.status != "released")), Allocation.resource_id == machine.id))
        if not mine:
            raise HTTPException(403, "You can report only machines on your own jobs.")
    if machine.status == "down":
        raise HTTPException(409, f"{machine.name} is already reported. The mechanic knows.")
    machine.status = "down"
    row = Breakdown(resource_id=machine.id, booking_id=booking_id, note=note, reported_by=user.id)
    db.add(row)
    hit = list(db.scalars(select(Booking).join(Allocation).where(Allocation.resource_id == machine.id, Allocation.status == "held", Booking.status == "scheduled")))
    planner.release(db, hit, "breakdown")
    db.flush()
    audit(db, user, "reported a breakdown", "resource", machine.id, jobs_moved=len(hit), note=note)
    announce(db, "workshop", "alerts")
    return {"breakdown_id": row.id, "jobs_moved": len(hit)}


def jobs_for(db: Session, user: User) -> list[dict]:
    """The operator's next jobs, with everything the phone needs to work without a signal."""
    since = datetime.combine(today() - timedelta(days=1), datetime.min.time(), TZ)
    rows = db.scalars(select(Booking).join(Allocation).where(
        Allocation.resource_id == user.resource_id, Allocation.status != "released", Booking.planned_start >= since,
        Booking.status.in_(["scheduled", "in_progress", "done"])).order_by(Booking.planned_start).limit(20)).unique().all()
    out, own = [], engines(db)
    for b in rows:
        crew = [a.resource for a in db.scalars(select(Allocation).where(Allocation.booking_id == b.id, Allocation.status != "released")) if a.resource.kind != "operator"]
        engine = next((r for r in crew if r.kind in own), None)
        f: Farmer = b.farmer
        out.append({
            "booking_id": b.id, "ticket_no": b.ticket_no, "status": b.status, "start": b.planned_start, "end": b.planned_end,
            "service": b.service.name, "service_hi": b.service.name_hi, "unit": b.service.unit, "rate": b.service.rate,
            "slot": b.slot, "farmer": f.name, "phone": f.phone, "village": f.village.name, "village_hi": f.village.name_hi,
            "lat": f.village.lat, "lng": f.village.lng, "field": b.field.name, "area_acres": b.area_acres, "crop": b.crop,
            "machines": [{"id": r.id, "name": r.name, "kind": r.kind} for r in crew], "engine_id": engine and engine.id, "meter": engine and engine.meter,
            "started_at": b.job and b.job.started_at, "meter_start": b.job and b.job.meter_start, "meter_end": b.job and b.job.meter_end,
            "done_acres": b.job and b.job.area_acres, "ended_at": b.job and b.job.ended_at,
            "pauses": [{"reason": p.reason, "minutes": p.minutes, "billable": p.billable} for p in b.job.pauses] if b.job else [],
        })
    return out

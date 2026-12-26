"""Connects the scheduler to the database: load the world, propose a plan, save it safely."""
import math
from datetime import date, datetime, timedelta
from decimal import Decimal

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import Range
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from ..config import TZ
from ..models import Allocation, Booking, Farmer, Plan, Resource, Service, User
from . import messages
from .common import at, audit, get_or_404, setting, today
from .events import announce
from .geo import BASE, travel_minutes
from .scheduler import Busy, Job, World, _drive_to, _windows, make_plan

SLOTS = {"morning": (6, 10), "midday": (10, 14), "afternoon": (14, 18)}            # hours in which the work should start
QUEUE_ORDER = (func.coalesce(Booking.queue_rank, Booking.ticket_no), Booking.ticket_no)
LOAD = (joinedload(Booking.farmer).joinedload(Farmer.village), joinedload(Booking.service), joinedload(Booking.field))


def is_clash(e: IntegrityError) -> bool:
    return getattr(e.orig, "sqlstate", None) == "23P01"


def minutes_for(acres: Decimal, service: Service) -> int:
    return max(30, math.ceil(float(acres / service.acres_per_hour) * 12) * 5)


def job_minutes(b: Booking) -> int:
    return minutes_for(b.area_acres, b.service)


def slot_window(slot: str, minutes: int, world: World, place: tuple[float, float]) -> tuple[int, int] | None:
    """First and last minute the job may start. None when the job is too long, or the office closed, for that part of the day."""
    if slot not in SLOTS:
        return None
    first, last = max(SLOTS[slot][0] * 60, world.day_start + travel_minutes(BASE, place, world.kmph)), min(SLOTS[slot][1] * 60, world.day_end - minutes)
    return (first, last) if first <= last else None


def free_machines(db: Session, service: Service, day: date, minutes: int, place: tuple[float, float]) -> dict:
    """How many full teams (machine, tractor, operator) could still take this job, for each part of the day."""
    world = load_world(db, day)
    out = {}
    for slot in ("any", *SLOTS):
        window = slot_window(slot, minutes, world, place)
        job = Job(0, tuple(service.needs), place, minutes, slot=window)
        out[slot] = 0 if slot != "any" and window is None else min(sum(bool(_windows(world, world.busy.get(r, []), job, 0)) for r in world.resources.get(kind, [])) for kind in service.needs)
    return out


def waiting(db: Session) -> list[Booking]:
    return list(db.scalars(select(Booking).options(*LOAD).where(Booking.status == "waiting").order_by(*QUEUE_ORDER)))


def load_world(db: Session, day0: date) -> World:
    base = at(day0)
    minute = lambda t: int((t.astimezone(TZ) - base).total_seconds() // 60)
    resources: dict[str, list[int]] = {}
    for r in db.scalars(select(Resource).where(Resource.status == "active").order_by(Resource.id)):
        resources.setdefault(r.kind, []).append(r.id)
    busy: dict[int, list[Busy]] = {}
    rows = db.scalars(select(Allocation).options(joinedload(Allocation.booking).joinedload(Booking.farmer).joinedload(Farmer.village))
                      .where(Allocation.status != "released", func.upper(Allocation.during) > base))
    for a in rows:
        b = a.booking
        start = minute(b.planned_start) if b and b.planned_start else minute(a.during.lower)
        busy.setdefault(a.resource_id, []).append(Busy(minute(a.during.lower), start, minute(a.during.upper), (b.farmer.village.lat, b.farmer.village.lng) if b else None))
    soon = math.ceil((minute(datetime.now(TZ)) + 15) / 15) * 15
    return World(resources, busy, day_start=int(setting(db, "day_start_hour") * 60), day_end=int(setting(db, "day_end_hour") * 60),
                 now=soon, kmph=float(setting(db, "road_kmph")), max_shift=int(setting(db, "max_shift_minutes")))


def propose(db: Session, user: User) -> Plan:
    bookings = waiting(db)
    if not bookings:
        raise HTTPException(409, "No bookings are waiting to be planned.")
    day0, names = today(), {r.id: r for r in db.scalars(select(Resource))}
    world = load_world(db, day0)
    place = lambda b: (b.farmer.village.lat, b.farmer.village.lng)
    jobs = [Job(b.id, tuple(b.service.needs), place(b), job_minutes(b), max(0, (b.wanted_on - day0).days), slot_window(b.slot, job_minutes(b), world, place(b))) for b in bookings]
    plan = make_plan(jobs, world)
    by_id, stamp = {b.id: b for b in bookings}, lambda m: (at(day0) + timedelta(minutes=m)).isoformat()
    slots = []
    for s in sorted(plan["slots"], key=lambda s: s.start):
        b = by_id[s.job_id]
        slots.append({"booking_id": b.id, "ticket_no": b.ticket_no, "farmer": b.farmer.name, "village": b.farmer.village.name, "service": b.service.name, "slot": b.slot,
                      "start": stamp(s.start), "end": stamp(s.end), "fair_start": stamp(s.fair_start), "shift_minutes": s.start - s.fair_start,
                      "crew": [{"id": r, "name": names[r].name, "travel": t} for r, t in zip(s.crew, s.travel)]})
    row = Plan(created_by=user.id, data={
        "slots": slots, "unplaced": [by_id[i].ticket_no for i in plan["unplaced"]],
        "driving_fair": plan["driving_fair"], "driving": plan["driving"], "days": len({s["start"][:10] for s in slots})})
    db.add(row)
    db.flush()
    return row


def _hold(db: Session, b: Booking, start: datetime, end: datetime, crew: list[tuple[int, int]], fair: datetime) -> None:
    """Put a booking on the calendar. PostgreSQL refuses if any machine or person is already busy."""
    was_told_before = b.fair_start is not None
    b.planned_start, b.planned_end, b.fair_start, b.status = start, end, fair, "scheduled"
    for resource_id, travel in crew:
        db.add(Allocation(booking_id=b.id, resource_id=resource_id, during=Range(start - timedelta(minutes=travel), end)))
    db.flush()
    (messages.moved if was_told_before else messages.scheduled)(db, b)


def apply(db: Session, plan_id: int, user: User) -> int:
    plan = db.scalar(select(Plan).where(Plan.id == plan_id).with_for_update())
    if plan is None:
        raise HTTPException(404, "Plan not found.")
    if plan.applied_at:
        raise HTTPException(409, "This plan has already been saved.")
    slots = plan.data["slots"]
    rows = {b.id: b for b in db.scalars(select(Booking).where(Booking.id.in_([s["booking_id"] for s in slots])).with_for_update(of=Booking))}
    if any(rows[s["booking_id"]].status != "waiting" for s in slots):
        raise HTTPException(409, "Bookings changed since this plan was made. Make a new plan.")
    try:
        for s in slots:
            _hold(db, rows[s["booking_id"]], datetime.fromisoformat(s["start"]), datetime.fromisoformat(s["end"]),
                  [(c["id"], c["travel"]) for c in s["crew"]], datetime.fromisoformat(s["fair_start"]))
    except IntegrityError as e:
        if is_clash(e):
            raise HTTPException(409, "Someone else booked one of these machines. Make a new plan.") from e
        raise
    plan.applied_at = datetime.now(TZ)
    audit(db, user, "applied the plan", "plan", plan.id, jobs=len(slots))
    announce(db, "schedule", "bookings", "queue", "messages")
    return len(slots)


def place_by_hand(db: Session, b: Booking, start: datetime, crew: list[int], user: User) -> None:
    if b.status != "waiting":
        raise HTTPException(409, "This booking already has a time.")
    if start < datetime.now(TZ):
        raise HTTPException(422, "Choose a time in the future.")
    chosen = {r.id: r for r in db.scalars(select(Resource).where(Resource.id.in_(crew)))}
    if sorted(r.kind for r in chosen.values()) != sorted(b.service.needs) or len(chosen) != len(crew):
        raise HTTPException(422, "This job needs: " + ", ".join(k.replace("_", " ") for k in b.service.needs) + ".")
    if gone := [r.name for r in chosen.values() if r.status == "retired"]:
        raise HTTPException(409, f"{gone[0]} is no longer in use.")
    if down := [r.name for r in chosen.values() if r.status == "down"]:
        raise HTTPException(409, f"{down[0]} is under repair.")
    day0 = start.astimezone(TZ).date()
    world, minute = load_world(db, day0), int((start - at(day0)).total_seconds() // 60)
    job = Job(b.id, tuple(b.service.needs), (b.farmer.village.lat, b.farmer.village.lng), job_minutes(b))
    travel = {r: _drive_to(world, world.busy.get(r, []), job, minute) for r in crew}
    try:
        _hold(db, b, start, start + timedelta(minutes=job.minutes), list(travel.items()), start)
    except IntegrityError as e:
        db.rollback()
        if not is_clash(e):
            raise
        busy = db.scalars(select(Allocation).options(joinedload(Allocation.resource)).where(
            Allocation.resource_id.in_(crew), Allocation.status != "released", Allocation.during.op("&&")(Range(start - timedelta(minutes=max(travel.values())), start + timedelta(minutes=job.minutes))))).first()
        name = busy.resource.name if busy else "That machine"
        raise HTTPException(409, f"{name} is already booked at that time. The database refused the double booking.") from e
    world.now = 0
    for r in crew:                                              # free on paper, but can it get there and to the next job?
        if not any(a <= minute <= z for a, z in _windows(world, world.busy.get(r, []), job, 0)):
            raise HTTPException(409, f"{chosen[r].name} can't get there in time, or the job runs past closing time.")
    audit(db, user, "placed a booking by hand", "booking", b.id, start=start.isoformat())
    announce(db, "schedule", "bookings", "queue", "messages")


def release(db: Session, bookings: list[Booking], why: str | None) -> None:
    """Give the slots back. Ticket numbers stay, so these farmers are first when we plan again."""
    for b in bookings:
        for a in db.scalars(select(Allocation).where(Allocation.booking_id == b.id, Allocation.status == "held")):
            a.status = "released"
        b.status, b.planned_start, b.planned_end = "waiting", None, None
        if why:
            messages.delayed(db, b, why)
    announce(db, "schedule", "bookings", "queue", "messages")


def jump_queue(db: Session, ticket: int, before: int, reason: str, user: User) -> None:
    b = db.scalar(select(Booking).where(Booking.ticket_no == ticket).with_for_update())
    target = db.scalar(select(Booking).where(Booking.ticket_no == before))
    if not b or not target or b.id == target.id:
        raise HTTPException(404, "Ticket not found.")
    if b.status != "waiting" or target.status != "waiting":
        raise HTTPException(409, "Both tickets must still be waiting.")
    rank = func.coalesce(Booking.queue_rank, Booking.ticket_no)
    place = target.queue_rank if target.queue_rank is not None else Decimal(target.ticket_no)
    ahead = db.scalar(select(func.max(rank)).where(Booking.status == "waiting", rank < place, Booking.id != b.id))
    b.queue_rank = (place + (ahead if ahead is not None else place - 1)) / 2
    b.override_reason = reason
    audit(db, user, "moved up the queue", "booking", b.id, ticket=ticket, before=before, reason=reason)
    announce(db, "queue", "bookings")


def block_time(db: Session, resource: Resource, start: datetime, end: datetime, reason: str, user: User) -> None:
    name = resource.name
    db.add(Allocation(resource_id=resource.id, during=Range(start, end), reason=reason))
    try:
        db.flush()
    except IntegrityError as e:
        if is_clash(e):
            raise HTTPException(409, f"{name} already has work in that time. Move those jobs first.") from e
        raise
    audit(db, user, "blocked time", "resource", resource.id, reason=reason)
    announce(db, "schedule")

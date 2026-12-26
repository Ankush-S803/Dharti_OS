"""The schedule board, the fair queue, breakdowns and rain stops."""
from datetime import date, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from pydantic import AwareDatetime, BaseModel, Field as F, StringConstraints
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import Range
from sqlalchemy.orm import Session, joinedload

from ..db import get_db
from ..models import Allocation, Booking, Farmer, Plan, Resource, User
from ..security import office, owner, workshop
from ..services import fieldwork, planner
from ..services.common import at, audit, get_or_404, today

router = APIRouter(prefix="/api", tags=["Schedule"])
Reason = Annotated[str, StringConstraints(strip_whitespace=True, min_length=5, max_length=200)]


class ByHand(BaseModel):
    booking_id: int
    start: AwareDatetime
    crew: Annotated[list[int], F(min_length=2, max_length=3)]


class Block(BaseModel):
    resource_id: int
    first_day: date
    last_day: date
    reason: Reason


class Jump(BaseModel):
    ticket: int
    before: int
    reason: Reason


class RainStop(BaseModel):
    day: date


class Broken(BaseModel):
    resource_id: int
    note: Reason


@router.get("/schedule")
def board(day: date | None = None, days: Annotated[int, F(ge=1, le=7)] = 1, db: Session = Depends(get_db, scope="function"), user: User = Depends(workshop)):
    first = day or today()
    span = Range(at(first), at(first + timedelta(days=days)))
    rows = db.scalars(select(Allocation).options(joinedload(Allocation.booking).joinedload(Booking.farmer).joinedload(Farmer.village), joinedload(Allocation.booking).joinedload(Booking.service))
                      .where(Allocation.status != "released", Allocation.during.op("&&")(span)).order_by(Allocation.during)).all()
    return {
        "day": first, "days": days,
        "resources": [{"id": r.id, "name": r.name, "kind": r.kind, "status": r.status} for r in db.scalars(select(Resource).where(Resource.status != "retired").order_by(Resource.kind.desc(), Resource.id))],
        "blocks": [{"id": a.id, "resource_id": a.resource_id, "from": a.during.lower, "to": a.during.upper, "reason": a.reason, "status": a.booking.status if a.booking else "blocked",
                    "work_from": a.booking.planned_start if a.booking else a.during.lower, "booking_id": a.booking_id,
                    "ticket_no": a.booking and a.booking.ticket_no, "farmer": a.booking and a.booking.farmer.name, "village": a.booking and a.booking.farmer.village.name,
                    "lat": a.booking and a.booking.farmer.village.lat, "lng": a.booking and a.booking.farmer.village.lng,
                    "service": a.booking and a.booking.service.name} for a in rows],
        "busy_days": [d for d in db.scalars(select(func.date(Booking.planned_start)).where(Booking.status.in_(["scheduled", "in_progress"])).distinct().order_by(func.date(Booking.planned_start)))],
    }


@router.post("/schedule/plan", status_code=201)
def make_plan(db: Session = Depends(get_db, scope="function"), user: User = Depends(office)):
    p = planner.propose(db, user)
    return {"id": p.id, **p.data}


@router.post("/schedule/plan/{plan_id}/apply")
def apply_plan(plan_id: int, db: Session = Depends(get_db, scope="function"), user: User = Depends(office)):
    return {"jobs": planner.apply(db, plan_id, user)}


@router.post("/schedule/by-hand")
def by_hand(body: ByHand, db: Session = Depends(get_db, scope="function"), user: User = Depends(office)):
    planner.place_by_hand(db, get_or_404(db, Booking, body.booking_id, "Booking"), body.start, body.crew, user)
    return {"ok": True}


@router.post("/schedule/block")
def block(body: Block, db: Session = Depends(get_db, scope="function"), user: User = Depends(office)):
    """Leave for a festival, or a machine kept back for repair."""
    if body.first_day < today() or body.last_day < body.first_day or (body.last_day - body.first_day).days > 60:
        raise HTTPException(422, "Check the dates.")
    planner.block_time(db, get_or_404(db, Resource, body.resource_id, "Machine or operator"), at(body.first_day), at(body.last_day + timedelta(days=1)), body.reason, user)
    return {"ok": True}


@router.post("/schedule/rain-stop")
def rain_stop(body: RainStop, db: Session = Depends(get_db, scope="function"), user: User = Depends(office)):
    """Rain stopped work: free that day's jobs, keep their tickets, tell the farmers."""
    if body.day < today():
        raise HTTPException(422, "That day has passed.")
    hit = db.scalars(select(Booking).where(Booking.status == "scheduled", Booking.planned_start >= at(body.day), Booking.planned_start < at(body.day + timedelta(days=1)))).all()
    if not hit:
        raise HTTPException(409, "No jobs are planned on that day.")
    for b in hit:
        b.wanted_on = max(b.wanted_on, body.day + timedelta(days=1))
    planner.release(db, list(hit), "rain")
    audit(db, user, "stopped work for rain", "schedule", None, day=str(body.day), jobs=len(hit))
    return {"jobs": len(hit)}


@router.post("/queue/jump")
def jump(body: Jump, db: Session = Depends(get_db, scope="function"), user: User = Depends(owner)):
    """Only the owner, only with a reason, and everyone can see it."""
    planner.jump_queue(db, body.ticket, body.before, body.reason, user)
    return {"ok": True}


@router.post("/breakdowns", status_code=201)
def broken(body: Broken, db: Session = Depends(get_db, scope="function"), user: User = Depends(workshop)):
    return fieldwork.breakdown(db, user, body.resource_id, None, body.note)

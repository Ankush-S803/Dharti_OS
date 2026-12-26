"""Pages that need no login, the farmer's own page, and live updates."""
import asyncio
from datetime import timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import StringConstraints
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from ..db import SessionLocal, get_db
from ..models import Booking, Farmer, Field, Invoice, Request as FarmerRequest, Resource, Service, User, Village
from ..security import allow, current_user
from ..services import fresh, online, planner, rain
from ..services.common import get_or_404, today
from ..services.events import announce, subscribe, unsubscribe
from .money import bill_page
from .office import CROPS, BookingIn, FieldIn, farmer_page, field_out, new_booking, save_field

router = APIRouter(prefix="/api", tags=["Public and farmer"])
farmer_only = allow("farmer")


def short(name: str) -> str:
    """Ramesh Patel becomes Ramesh P. so the public page does not show full names."""
    first, *rest = name.split()
    return f"{first} {rest[-1][0]}." if rest else first


def ticket(b: Booking, place: int | None) -> dict:
    return {"ticket_no": b.ticket_no, "name": short(b.farmer.name), "village": b.farmer.village.name, "village_hi": b.farmer.village.name_hi, "service": b.service.name, "service_hi": b.service.name_hi,
            "status": b.status, "place": place, "planned_start": b.planned_start, "wanted_on": b.wanted_on, "slot": b.slot, "moved_reason": b.override_reason}


@router.get("/public/queue")
def public_queue(db: Session = Depends(get_db, scope="function")):
    waiting = planner.waiting(db)
    set_jobs = db.scalars(select(Booking).options(*planner.LOAD).where(Booking.status.in_(["scheduled", "in_progress"])).order_by(Booking.planned_start).limit(100)).all()
    return {"waiting": [ticket(b, i) for i, b in enumerate(waiting, 1)], "scheduled": [ticket(b, None) for b in set_jobs]}


@router.get("/public/start")
def start(db: Session = Depends(get_db, scope="function")):
    """Numbers and lists for the landing and sign-up pages."""
    r = rain.report()
    kinds = dict(db.execute(select(Resource.kind, func.count()).where(Resource.status != "retired").group_by(Resource.kind)).all())
    return {"demo": fresh.is_sample(db), "farmers": db.scalar(select(func.count()).select_from(Farmer)), "machines": sum(n for k, n in kinds.items() if k != "operator"), "kinds": kinds,
            "villages": [{"id": v.id, "name": v.name, "name_hi": v.name_hi, "lat": v.lat, "lng": v.lng} for v in db.scalars(select(Village).order_by(Village.name))],
            "services": [{"code": s.code, "name": s.name, "name_hi": s.name_hi, "unit": s.unit, "rate": s.rate, "machine": s.needs[0]} for s in db.scalars(select(Service).where(Service.active).order_by(Service.rate))],
            "rain": {k: r["rain"][k] for k in ("years", "usual_day", "early_day", "late_day")}, "crossed_2026": r["rain"]["crossed"]["2026"]}


@router.get("/public/bill/{token}")
def public_bill(token: Annotated[str, StringConstraints(min_length=20, max_length=48)], db: Session = Depends(get_db, scope="function")):
    i = db.scalar(select(Invoice).where(Invoice.token == token))
    if i is None:
        raise HTTPException(404, "Bill not found. Check the link.")
    page = bill_page(i)
    page["phone"] = "******" + page["phone"][-4:]
    return {**page, "upi_link": online.upi_link(i), "online": online.provider() if i.paid < i.total else None}


@router.get("/my")
def my_page(db: Session = Depends(get_db, scope="function"), user: User = Depends(farmer_only)):
    page = farmer_page(db, user.farmer_id)
    places = {b.id: i for i, b in enumerate(planner.waiting(db), 1)}
    for b in page["bookings"]:
        b["place"] = places.get(b["id"])
    return {**page, "services": [{"code": s.code, "name": s.name, "name_hi": s.name_hi, "unit": s.unit, "rate": s.rate, "machine": s.needs[0]} for s in db.scalars(select(Service).where(Service.active).order_by(Service.name))], "crops": CROPS}


@router.post("/my/fields", status_code=201)
def my_field(body: FieldIn, db: Session = Depends(get_db, scope="function"), user: User = Depends(farmer_only)):
    return field_out(save_field(db, get_or_404(db, Farmer, user.farmer_id, "Farmer"), body))


@router.post("/my/bookings", status_code=201)
def my_booking(body: BookingIn, db: Session = Depends(get_db, scope="function"), user: User = Depends(farmer_only)):
    if body.farmer_id != user.farmer_id:
        raise HTTPException(403, "You can book only for your own fields.")
    r = FarmerRequest(channel="portal", phone=user.phone, farmer_id=user.farmer_id)
    db.add(r)
    db.flush()
    b = new_booking(db, body.model_copy(update={"request_id": r.id, "parent_id": None}), user)
    return {"ticket_no": b.ticket_no}


@router.get("/events")
async def events(request: Request):
    """Tells open pages which data changed. It carries no private data, only topic names."""
    def signed_in():
        with SessionLocal() as db:
            current_user(request, db)
    if request.query_params.get("public") != "1":
        await asyncio.to_thread(signed_in)
    q = subscribe()

    async def stream():
        try:
            yield "retry: 3000\n\n"
            while True:
                try:
                    yield f"data: {await asyncio.wait_for(q.get(), 20)}\n\n"
                except TimeoutError:
                    yield ": still here\n\n"
        finally:
            unsubscribe(q)
    return StreamingResponse(stream(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})

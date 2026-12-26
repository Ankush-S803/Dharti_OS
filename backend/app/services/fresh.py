"""Keeps the sample data in today. A database filled on Saturday still has jobs for today when it is shown on Sunday.

Only a database filled by `python -m app.seed` has the "sample_day" mark, so a real business is never touched.
"""
from datetime import date, timedelta

from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..models import Allocation, Booking, Request, Setting, ToolLoan
from .common import today
from .events import announce

MARK = "sample_day"


def mark(db: Session) -> None:
    db.add(Setting(key=MARK, value=today().toordinal(), label="Sample data was made for this day", unit="hidden"))


def is_sample(db: Session) -> bool:
    """Is this the made-up business? Only then are there one-tap demo logins."""
    return db.scalar(select(Setting.key).where(Setting.key == MARK)) is not None


def roll(db: Session) -> int:
    """Moves open sample work forward by the days that have passed. Returns that number of days."""
    s = db.scalar(select(Setting).where(Setting.key == MARK).with_for_update())
    days = today().toordinal() - int(s.value) if s else 0
    if days <= 0:
        return 0
    on = timedelta(days=days)
    s.value = today().toordinal()
    # Latest first, so a job never lands on one that has not moved yet
    for b in db.scalars(select(Booking).where(Booking.status == "scheduled").order_by(Booking.planned_start.desc()).with_for_update()).all():
        try:
            with db.begin_nested():
                b.wanted_on, b.fair_start, b.planned_start, b.planned_end = b.wanted_on + on, b.fair_start and b.fair_start + on, b.planned_start + on, b.planned_end + on
                db.flush()
                db.execute(text("UPDATE allocation SET during = tstzrange(lower(during) + :on, upper(during) + :on) WHERE booking_id = :b AND status = 'held'"), {"on": on, "b": b.id})
        except IntegrityError:                                   # something else has that slot now: the ticket goes back to the queue
            db.execute(text("UPDATE allocation SET status = 'released' WHERE booking_id = :b AND status = 'held'"), {"b": b.id})
            b.status, b.fair_start, b.planned_start, b.planned_end, b.wanted_on = "waiting", None, None, None, today()
            db.flush()
    db.expire_all()
    for b in db.scalars(select(Booking).where(Booking.status == "waiting", Booking.wanted_on < today() + timedelta(days=1))):
        b.wanted_on, b.created_at = b.wanted_on + on, b.created_at + on
    for r in db.scalars(select(Request).where(Request.status == "new")):
        r.created_at += on
        if r.parsed and r.parsed.get("wanted_on"):
            r.parsed = {**r.parsed, "wanted_on": (date.fromisoformat(r.parsed["wanted_on"]) + on).isoformat()}
    for loan in db.scalars(select(ToolLoan).where(ToolLoan.returned_on.is_(None))):
        loan.out_on, loan.due_on = loan.out_on + on, loan.due_on + on
    announce(db, "schedule", "bookings", "requests", "tools")
    return days

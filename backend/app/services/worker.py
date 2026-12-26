"""Background thread: sends queued messages and the daily reminders."""
import logging
import threading

import httpx
from sqlalchemy import or_, select

from ..config import TZ, settings
from ..db import SessionLocal
from ..models import Message
from ..security import now
from . import billing, fresh, rain
from .events import announce
from .whatsapp import deliver

log = logging.getLogger("dharti.worker")


def send_waiting(http: httpx.Client) -> int:
    """SKIP LOCKED lets several workers run without sending anything twice."""
    with SessionLocal.begin() as db:
        rows = db.scalars(select(Message).where(Message.status == "queued", or_(Message.next_try_at.is_(None), Message.next_try_at <= now())).order_by(Message.id).limit(50).with_for_update(skip_locked=True)).all()
        for m in rows:
            deliver(m, http)
        if rows:
            announce(db, "messages")
        return len(rows)


def run(stop: threading.Event) -> None:
    reminded = fresh_on = None
    with httpx.Client(timeout=10) as http:
        while not stop.wait(2):
            try:
                while send_waiting(http) == 50:
                    pass
                t = now().astimezone(TZ)
                if settings.demo_mode and fresh_on != t.date():
                    with SessionLocal.begin() as db:
                        fresh.roll(db)
                    fresh_on = t.date()
                if t.hour >= 9 and reminded != t.date():
                    with SessionLocal.begin() as db:
                        billing.daily_reminders(db)
                    reminded = t.date()
                    with SessionLocal.begin() as db:
                        rain.refresh(db, http)
            except Exception:
                log.exception("Background work failed, trying again")

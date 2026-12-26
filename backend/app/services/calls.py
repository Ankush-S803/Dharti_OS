"""Phone calls that arrive by themselves: from the office phone's app, or from a call service such as Exotel or Twilio."""
import re
from datetime import datetime, timedelta
from urllib.parse import urlparse

import httpx
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from ..config import settings
from ..models import Farmer, Message, Request
from ..security import now
from . import speech
from .events import announce

NOBODY = {"no-answer", "busy", "failed", "canceled", "call-attempt", "incomplete", "client-hangup", "voicemail"}      # how the two services say it
AGAIN = timedelta(minutes=30)                                    # someone who rings five times in a row needs one call back


def indian(number: str) -> str | None:
    """+91 98260 12345, 098260 12345 and 9826012345 are all the same phone."""
    digits = re.sub(r"\D", "", number)
    m = re.fullmatch(r"(?:0091|91|0)?([6-9]\d{9})", digits)
    return m and m[1]


def missed(db: Session, phone: str, call_id: str, when: datetime | None = None) -> bool:
    """One missed call becomes one request. True when it is new."""
    when = min(when or now(), now())
    db.execute(select(func.pg_advisory_xact_lock(int(phone))))          # two reports of one call take turns
    if db.scalar(select(Request.id).where(Request.phone == phone, Request.channel == "missed_call", Request.status == "new", Request.created_at > when - AGAIN).limit(1)):
        return False
    return _add(db, "missed_call", phone, call_id, when)


def _add(db: Session, channel: str, phone: str, call_id: str, when: datetime, media: str | None = None) -> bool:
    farmer_id = db.scalar(select(Farmer.id).where(Farmer.phone == phone))
    row = db.scalar(insert(Request).values(channel=channel, phone=phone, farmer_id=farmer_id, external_id=call_id, created_at=when, media=media, voice_state=media and "waiting")
                    .on_conflict_do_nothing(index_elements=["external_id"]).returning(Request.id))
    if row is None:
        return False
    db.add(Message(farmer_id=farmer_id, phone=phone, kind="received", body="नमस्ते, आपकी कॉल मिल गई है। हम जल्द ही आपको वापस फोन करेंगे।\n— धरती एग्री रेंटल्स"))
    announce(db, "requests", "messages")
    return True


def allowed(url: str) -> bool:
    """Recordings are fetched only from the call service, so nobody can point this server at another address."""
    u = urlparse(url)
    return u.scheme == "https" and u.port in (None, 443) and any(u.hostname == h or (u.hostname or "").endswith(f".{h}") for h in settings.recording_hosts)


def event(db: Session, said: dict[str, str]) -> bool:
    """What Exotel and Twilio tell us about a call. Both use almost the same names."""
    call_id, phone = said.get("CallSid", "")[:80], indian(said.get("CallFrom") or said.get("From") or "")
    if not call_id or not phone or said.get("Direction", "incoming").startswith("outbound"):
        return False
    link = said.get("RecordingUrl", "")
    if link and allowed(link):                                   # the caller left a message after the beep
        old = db.scalar(select(Request).where(Request.external_id == f"call:{call_id}").with_for_update())
        if old is None:
            return _add(db, "voice", phone, f"call:{call_id}", now(), link)
        if old.media is None and old.status == "new":
            old.channel, old.media, old.voice_state = "voice", link, "waiting"
            announce(db, "requests")
        return False
    status = (said.get("DialCallStatus") or said.get("CallStatus") or said.get("CallType") or "").lower()
    return status in NOBODY and missed(db, phone, f"call:{call_id}")


def fetch(http: httpx.Client, link: str) -> bytes:
    r = http.get(link, auth=(settings.call_user, settings.call_password) if settings.call_user else None)
    r.raise_for_status()
    return r.content

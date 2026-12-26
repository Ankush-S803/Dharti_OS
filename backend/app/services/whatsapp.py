"""WhatsApp through Meta's official Cloud API: sending, delivery ticks and incoming messages."""
import hashlib
import hmac
import re
from datetime import timedelta

import httpx
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from ..config import settings
from ..models import Farmer, Message, Request
from ..security import now
from . import reader
from .common import today
from .events import announce

URL = "https://graph.facebook.com/v23.0"
MAX_TRIES = 5
NEEDS_TEMPLATE = 131047          # Meta's code for "this person has not written to you in 24 hours"
ORDER = {"queued": 0, "sent": 1, "delivered": 2, "read": 3}


def _post(http: httpx.Client, phone: str, what: dict) -> httpx.Response:
    return http.post(f"{URL}/{settings.whatsapp_phone_id}/messages", headers={"Authorization": f"Bearer {settings.whatsapp_token}"},
                     json={"messaging_product": "whatsapp", "to": f"91{phone}", **what})


def _error(r: httpx.Response) -> dict:
    try:
        return r.json().get("error", {})
    except ValueError:
        return {}


def deliver(m: Message, http: httpx.Client) -> None:
    # The sample farmers have made-up numbers that could belong to someone, so only listed numbers get a real message.
    if not (settings.whatsapp_token and settings.whatsapp_phone_id and m.phone in settings.whatsapp_numbers):
        m.channel, m.status, m.sent_at = "simulator", "sent", now()
        return
    m.channel, m.tries = "whatsapp", (m.tries or 0) + 1
    try:
        r = _post(http, m.phone, {"type": "text", "text": {"body": m.body}})
        if r.is_error and _error(r).get("code") == NEEDS_TEMPLATE and settings.whatsapp_template:
            r = _post(http, m.phone, {"type": "template", "template": {"name": settings.whatsapp_template, "language": {"code": "hi"},
                      "components": [{"type": "body", "parameters": [{"type": "text", "text": " ".join(m.body.split())}]}]}})
        busy = r.status_code == 429 or r.status_code >= 500
        problem = None if r.is_success else str(_error(r).get("message") or f"HTTP {r.status_code}")
    except httpx.HTTPError as e:
        busy, problem = True, type(e).__name__
    if problem is None:
        m.status, m.sent_at, m.error = "sent", now(), None
        m.provider_id = (r.json().get("messages") or [{}])[0].get("id")
    elif busy and m.tries < MAX_TRIES:                          # weak network or a busy server: wait longer each time
        m.error, m.next_try_at = problem[:300], now() + timedelta(seconds=30 * 2 ** m.tries)
    else:
        m.status, m.error = "failed", problem[:300]


def media(http: httpx.Client, media_id: str) -> bytes:
    """Meta first gives a short-lived link, then the recording itself."""
    key = {"Authorization": f"Bearer {settings.whatsapp_token}"}
    r = http.get(f"{URL}/{media_id}", headers=key)
    r.raise_for_status()
    link = str(r.json().get("url", ""))
    host = httpx.URL(link).host if link.startswith("https://") else ""
    if not host.endswith((".facebook.com", ".fbsbx.com", ".whatsapp.net")):       # the key must never go to another address
        raise httpx.UnsupportedProtocol("Not a WhatsApp address")
    r = http.get(link, headers=key)
    r.raise_for_status()
    return r.content


def signed(body: bytes, header: str) -> bool:
    if not settings.whatsapp_app_secret:
        return False
    good = "sha256=" + hmac.new(settings.whatsapp_app_secret.encode(), body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(good.encode(), header.encode())


def receive(db: Session, event: dict) -> int:
    """Incoming messages go to the Requests inbox. Returns how many were new."""
    new = 0
    for entry in event.get("entry", []):
        for change in entry.get("changes", []):
            value = change.get("value", {})
            for s in value.get("statuses", []):
                _tick(db, s)
            for msg in value.get("messages", []):
                new += _incoming(db, msg)
    return new


def _tick(db: Session, s: dict) -> None:
    m = db.scalar(select(Message).where(Message.provider_id == s.get("id")).with_for_update())
    if not m:
        return
    if s.get("status") == "failed":
        m.status, m.error = "failed", str((s.get("errors") or [{}])[0].get("title", "Not delivered"))[:300]
    elif ORDER.get(s.get("status"), 0) > ORDER.get(m.status, 9):       # "read" can arrive before "delivered"
        m.status = s["status"]
    announce(db, "messages")


def _incoming(db: Session, msg: dict) -> int:
    number = str(msg.get("from", ""))
    phone = number[-10:]
    if not (len(number) == 12 and number.startswith("91") and phone[0] in "6789" and msg.get("id")):
        return 0
    text = (msg.get("text") or {}).get("body") or (msg.get("button") or {}).get("text")
    said = (text or "").strip()[:1000] or None
    voice = str((msg.get("audio") or {}).get("id") or "")
    voice = voice if re.fullmatch(r"\w{5,64}", voice) else None
    farmer = db.scalar(select(Farmer).where(Farmer.phone == phone))
    row = db.scalar(insert(Request).values(channel="voice" if voice else "whatsapp", phone=phone, farmer_id=farmer and farmer.id, raw_text=said or (None if voice else f"[{msg.get('type', 'message')}]"),
                                           external_id=msg["id"], media=voice, voice_state=voice and "waiting",
                                           parsed=reader.read(said, today()) if said else None).on_conflict_do_nothing(index_elements=["external_id"]).returning(Request.id))
    if row is None:                                             # Meta sends a message again if our answer was slow
        return 0
    db.add(Message(farmer_id=farmer and farmer.id, phone=phone, kind="received", body="नमस्ते, आपका संदेश मिल गया है। हम जल्द ही आपको टोकन भेजेंगे।\n— धरती एग्री रेंटल्स"))
    announce(db, "requests", "messages")
    return 1

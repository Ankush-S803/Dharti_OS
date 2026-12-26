"""Fetches voice notes, turns them into words and reads them like any other message."""
import logging
import threading
from datetime import timedelta

import httpx
from fastapi import HTTPException
from sqlalchemy import or_, select

from ..db import SessionLocal
from ..models import Request
from ..security import now
from . import calls, reader, speech, whatsapp
from .common import today
from .events import announce

log = logging.getLogger("dharti.voice")
MAX_TRIES = 5


def next_one(http: httpx.Client) -> bool:
    """One voice note at a time. False when none is waiting."""
    with SessionLocal.begin() as db:                             # take it and let go of the row, so staff can keep working on it
        r = db.scalar(select(Request).where(Request.voice_state == "waiting", or_(Request.voice_next_at.is_(None), Request.voice_next_at <= now())).order_by(Request.id).limit(1).with_for_update(skip_locked=True))
        if r is None:
            return False
        r.voice_tries, r.voice_next_at = r.voice_tries + 1, now() + timedelta(minutes=5)          # if the server stops now, it is tried again
        request_id, tries, audio, media = r.id, r.voice_tries, r.audio, r.media
    words, wait = "", None
    try:
        if audio is None:
            audio = speech.save(calls.fetch(http, media) if media.startswith("https://") else whatsapp.media(http, media))
        if speech.ready():
            words = speech.hear(audio)
            state = "heard" if words else "silent"
        else:
            state = "no_model"                                   # staff can still press play
    except (httpx.HTTPError, OSError) as e:
        log.warning("Voice note %s: %s", request_id, type(e).__name__)
        state, wait = ("waiting", timedelta(seconds=30 * 2 ** tries)) if tries < MAX_TRIES else ("failed", None)
    except HTTPException:                                        # not a sound file
        state = "failed"
    except Exception:
        log.exception("Voice note %s", request_id)
        state = "failed"
    with SessionLocal.begin() as db:
        r = db.get(Request, request_id)
        r.audio, r.voice_state, r.voice_next_at = audio, state, wait and now() + wait
        if words:
            r.raw_text, r.parsed = words, reader.read(words, today())
        announce(db, "requests")
    return True


def run(stop: threading.Event) -> None:
    with httpx.Client(timeout=30, follow_redirects=False) as http:
        while not stop.wait(1.5):
            try:
                while not stop.is_set() and next_one(http):
                    pass
            except Exception:
                log.exception("Listening failed, trying again")

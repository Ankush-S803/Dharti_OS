"""Live updates: PostgreSQL NOTIFY -> one listener thread -> every open browser."""
import asyncio
import json
import logging
import threading
import time

import psycopg
from sqlalchemy import text
from sqlalchemy.orm import Session

from ..config import settings

CHANNEL = "dharti"
log = logging.getLogger("dharti.events")
_queues: set[asyncio.Queue] = set()


def announce(db: Session, *topics: str) -> None:
    """Sent by PostgreSQL only if the transaction commits, so screens never see half-saved work."""
    db.execute(text("SELECT pg_notify(:c, :p)"), {"c": CHANNEL, "p": json.dumps(topics)})


def subscribe() -> asyncio.Queue:
    q: asyncio.Queue = asyncio.Queue(maxsize=100)
    _queues.add(q)
    return q


def unsubscribe(q: asyncio.Queue) -> None:
    _queues.discard(q)


def _deliver(payload: str) -> None:
    for q in list(_queues):
        if q.full():
            q.get_nowait()
        q.put_nowait(payload)


def listen(loop: asyncio.AbstractEventLoop, stop: threading.Event) -> None:
    url = settings.database_url.replace("+psycopg", "")
    while not stop.is_set():
        try:
            with psycopg.connect(url, autocommit=True) as con:
                con.execute(f"LISTEN {CHANNEL}")
                while not stop.is_set():
                    for n in con.notifies(timeout=1):
                        loop.call_soon_threadsafe(_deliver, n.payload)
        except psycopg.Error as e:
            log.warning("Live updates lost the database, trying again: %s", e)
            time.sleep(2)

"""Starts the site on a hosting service:  python -m app.start

Makes or updates the tables, adds sample data to an empty demo, then runs the server on $PORT.
"""
import os
import sys

import uvicorn
from alembic import command
from alembic.config import Config
from sqlalchemy import func, select

from .config import BACKEND, settings
from .db import SessionLocal
from .models import Village


def prepare() -> None:
    command.upgrade(Config(BACKEND / "alembic.ini"), "head")
    with SessionLocal() as db:
        empty = not db.scalar(select(func.count()).select_from(Village))
    if empty and settings.demo_mode:
        from . import seed
        seed.main()


if __name__ == "__main__":
    os.chdir(BACKEND)
    prepare()
    sys.stdout.flush()
    # The hosting service's own front door ends https and passes the visitor's address on
    uvicorn.run("app.main:app", host="0.0.0.0", port=int(os.environ.get("PORT", 8000)), proxy_headers=True, forwarded_allow_ips="*")

"""API tests run on a separate database, dharti_test, which is rebuilt every time."""
import os
import random
import tempfile
from pathlib import Path

os.environ["DATABASE_URL"] = os.environ.get("TEST_DATABASE_URL", "postgresql+psycopg://dharti@127.0.0.1:5544/dharti_test")
os.environ["UPLOAD_DIR"] = tempfile.mkdtemp()
os.environ["PRACTICE_PAYMENT"] = "true"
os.environ |= {k: "" for k in ("WHATSAPP_TOKEN", "WHATSAPP_PHONE_ID", "WHATSAPP_ALLOWED", "OWNER_PHONE", "OWNER_PASSWORD")}

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import text

PASSWORD = "test-password-1"
USED: set[tuple[str, str]] = set()          # every endpoint that gave a good answer in this run
PHONES = {"owner": "6100000001", "staff": "6100000002", "operator": "6100000003", "mechanic": "6100000004", "farmer": "6000000001"}


@pytest.fixture(scope="session")
def app():
    from app import seed
    from app.db import SessionLocal, engine
    from app.main import app
    from app.models import User
    from app.security import hash_password
    assert engine.url.database.endswith("_test"), "Tests must never touch the real database."
    with engine.begin() as con:
        con.execute(text("DROP SCHEMA public CASCADE; CREATE SCHEMA public"))
        cfg = Config(Path(__file__).parent.parent / "alembic.ini")
        cfg.attributes["connection"] = con
        command.upgrade(cfg, "head")
    with SessionLocal.begin() as db:
        r = random.Random(1)
        farmers, _ = seed.people(db, r, 120)
        res = seed.things(db, r)
        h = hash_password(PASSWORD)
        db.add_all([User(name=role.title(), phone=PHONES[role], role=role, password_hash=h, resource_id=res["operator"][0].id if role == "operator" else None,
                         farmer_id=farmers[0].id if role == "farmer" else None) for role in PHONES])

    @app.middleware("http")
    async def note(request, call_next):
        r = await call_next(request)
        if r.status_code < 400 and "route" in request.scope:
            USED.add((request.method, request.scope["route"].path))
        return r
    return app


@pytest.fixture(scope="session")
def client(app):
    """client("staff") gives a browser that is signed in as staff."""
    made = {}

    def get(role=None):
        if role not in made:
            made[role] = TestClient(app)
            if role:
                assert made[role].post("/api/auth/login", json={"login": PHONES[role], "password": PASSWORD}).status_code == 200
        return made[role]
    return get

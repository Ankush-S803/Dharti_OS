"""Runs the whole site on port 8010 with its own throwaway database, for the browser tests in web/e2e.
Set E2E_PORT to run two halves of the tests side by side.

Sample data takes about half a minute to make, so it is made once a day and copied for every run.
"""
import os
import subprocess
import sys
import tempfile
from datetime import date
from pathlib import Path

import psycopg
from dotenv import dotenv_values

BACKEND = Path(__file__).resolve().parent.parent
HOST = os.environ.get("TEST_PG", "dharti@127.0.0.1:5544")
PORT = int(os.environ.get("E2E_PORT", 8010))
READY, RUN = "dharti_browser_ready", f"dharti_browser_test_{PORT}"


def url(name: str) -> str:
    return f"postgresql+psycopg://{HOST}/{name}"


def make(con, name: str, template: str | None = None) -> None:
    con.execute(f"DROP DATABASE IF EXISTS {name} WITH (FORCE)")
    con.execute(f"CREATE DATABASE {name}" + (f" TEMPLATE {template}" if template else ""))


# The day and the starting-data code decide if yesterday's copy can be used again
stamp = f"{date.today()} {max((BACKEND / 'app' / f).stat().st_mtime_ns for f in ('seed.py', 'basics.py'))} {max(p.stat().st_mtime_ns for p in (BACKEND / 'migrations/versions').glob('*.py'))}"
with psycopg.connect(f"postgresql://{HOST}/postgres", autocommit=True) as con:
    con.execute("SELECT pg_advisory_lock(5544)")          # two halves starting together take turns
    old = con.execute("SELECT shobj_description(oid, 'pg_database') FROM pg_database WHERE datname = %s", [READY]).fetchone()
    if not old or old[0] != stamp:
        make(con, READY)
        env = {**os.environ, "DATABASE_URL": url(READY), "SEED_PASSWORD": dotenv_values(BACKEND / ".env.example")["SEED_PASSWORD"]}
        subprocess.run([sys.executable, "-m", "alembic", "upgrade", "head"], cwd=BACKEND, env=env, check=True)
        subprocess.run([sys.executable, "-m", "app.seed"], cwd=BACKEND, env=env, check=True)
        con.execute(f"COMMENT ON DATABASE {READY} IS '{stamp}'")
    make(con, RUN, READY)

os.environ |= {"DATABASE_URL": url(RUN), "UPLOAD_DIR": tempfile.mkdtemp(), "PRACTICE_PAYMENT": "true", "WHATSAPP_TOKEN": "", "WHATSAPP_PHONE_ID": "", "RAZORPAY_KEY_ID": "", "RAZORPAY_KEY_SECRET": "",
               "UPI_ID": "dharti@testbank", "PUBLIC_URL": "http://192.168.1.5:8000"}
sys.path.insert(0, str(BACKEND))
import uvicorn  # noqa: E402

uvicorn.run("app.main:app", host="127.0.0.1", port=PORT, log_level="warning", app_dir=str(BACKEND))

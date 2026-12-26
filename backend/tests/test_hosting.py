"""Settings that a hosting service gives us, and a first start on an empty database."""
import os
import subprocess
import sys

import pytest

from app.config import BACKEND, Settings


@pytest.mark.parametrize("given", ["postgres://u:p@h:5432/d", "postgresql://u:p@h:5432/d", "postgresql+psycopg://u:p@h:5432/d"])
def test_any_way_of_writing_the_database_address(given):
    assert Settings(_env_file=None, database_url=given).database_url == "postgresql+psycopg://u:p@h:5432/d"


def test_the_hosting_address_is_used_for_bill_links(monkeypatch):
    monkeypatch.delenv("PUBLIC_URL", raising=False)
    monkeypatch.setenv("RENDER_EXTERNAL_URL", "https://dharti.example")
    assert Settings(_env_file=None).public_url == "https://dharti.example"
    monkeypatch.setenv("PUBLIC_URL", "https://own.example")
    assert Settings(_env_file=None).public_url == "https://own.example"


def test_start_makes_the_tables_and_can_run_again(client):
    """The test database already has villages, so this checks the tables step and that sample data is never added twice."""
    client()
    for _ in range(2):
        r = subprocess.run([sys.executable, "-c", "from app.start import prepare; prepare()"], cwd=BACKEND, env={**os.environ}, capture_output=True, text=True)
        assert r.returncode == 0, r.stderr[-600:]
        assert "Sample data" not in r.stdout

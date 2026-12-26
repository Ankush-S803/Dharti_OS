"""Runs last: every address in the API must have given a good answer at least once in this run."""
import pytest

from conftest import USED


def test_every_endpoint_worked(request, client):
    if len({i.path.name for i in request.session.items}) < 6:
        pytest.skip("Only checked when all tests run together.")
    api = {(m.upper(), path) for path, ways in client().app.openapi()["paths"].items() for m in ways}
    assert len(api) > 70
    never = sorted(api - USED)
    assert not never, "Never worked in any test: " + ", ".join(" ".join(x) for x in never)

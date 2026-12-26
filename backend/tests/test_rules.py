"""Every money example in the master plan, plus the message reader."""
from datetime import date
from decimal import Decimal as D

import pytest

from app.services.money import billable_hours, job_lines, to_acres, tool_return
from app.services.reader import read

TODAY = date(2026, 6, 28)


def test_bigha_becomes_acres():
    assert to_acres(D(12), "bigha", D("0.275")) == D("3.300")
    assert to_acres(D(12), "bigha", D("0.4")) == D("4.800")
    assert to_acres(D("4.2"), "acre", D("0.275")) == D("4.200")


def test_rotavator_bill_leaves_out_the_stuck_hour():
    hours = billable_hours(D("1204.0"), D("1208.5"), 60)
    assert hours == D("3.50")
    assert job_lines("Rotavator", "hour", D(1000), hours, None, D(0))[0].amount == D("3500.00")


@pytest.mark.parametrize("rate,total", [(900, "3780.00"), (2000, "8400.00")])
def test_acre_bills(rate, total):
    assert job_lines("Job", "acre", D(rate), D("4.2"), None, D(0))[0].amount == D(total)


def test_group_rate_is_a_separate_line():
    lines = job_lines("Seed drill", "acre", D(900), D(4), "Hatod group", D(10))
    assert [x.amount for x in lines] == [D("3600.00"), D("-360.00")]


def test_late_tool_with_damage():
    r = tool_return(date(2026, 8, 1), date(2026, 8, 2), date(2026, 8, 5), D(300), D(1000), D(400))
    assert (r.days, r.late_days, r.rent, r.refund, r.extra_damage) == (4, 3, D("1200.00"), D(600), D(0))
    assert tool_return(date(2026, 8, 1), date(2026, 8, 2), date(2026, 8, 2), D(300), D(1000), D(1500)).extra_damage == D(500)


@pytest.mark.parametrize("text,want", [
    ("soyabean ki buwai karni hai 12 bigha kal", dict(service="seed_drill", area_value=12, area_unit="bigha", crop="Soybean", wanted_on="2026-06-29")),
    ("गेहूं की कटाई करनी है ५ एकड़ परसों", dict(service="harvester", area_value=5, area_unit="acre", crop="Wheat", wanted_on="2026-06-30")),
    ("need rotavator on 2 july for do acre", dict(service="rotavator", area_value=2, area_unit="acre", crop=None, wanted_on="2026-07-02")),
    ("mera bill kitna hua", dict(service="other", area_value=None, crop=None, wanted_on=None)),
])
def test_message_reader(text, want):
    got = read(text, TODAY)
    assert {k: got[k] for k in want} == want

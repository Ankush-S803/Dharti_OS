"""Billing rules. Pure functions: no database, easy to test and to explain."""
from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

CENT = Decimal("0.01")


def rupees(value) -> Decimal:
    return Decimal(value).quantize(CENT, ROUND_HALF_UP)


def to_acres(value: Decimal, unit: str, acres_per_bigha: Decimal) -> Decimal:
    acres = value * acres_per_bigha if unit == "bigha" else value
    return acres.quantize(Decimal("0.001"), ROUND_HALF_UP)


def billable_hours(meter_start: Decimal, meter_end: Decimal, free_minutes: int) -> Decimal:
    """Engine hours minus pauses the farmer does not pay for (stuck in mud, rain, breakdown)."""
    hours = meter_end - meter_start - Decimal(free_minutes) / 60
    return max(hours, Decimal(0)).quantize(CENT, ROUND_HALF_UP)


@dataclass
class Line:
    description: str
    qty: Decimal
    unit: str
    rate: Decimal
    amount: Decimal


def job_lines(name: str, unit: str, rate: Decimal, qty: Decimal, group: str | None, discount_pct: Decimal) -> list[Line]:
    full = rupees(qty * rate)
    lines = [Line(name, qty, unit, rate, full)]
    if group and discount_pct:
        off = rupees(full * discount_pct / 100)
        lines.append(Line(f"{group} agreed rate, {discount_pct.normalize():f}% off", Decimal(1), "group", -off, -off))
    return lines


@dataclass
class ToolReturn:
    days: int
    late_days: int
    rent: Decimal
    refund: Decimal
    extra_damage: Decimal


def tool_return(out_on: date, due_on: date, returned_on: date, day_rate: Decimal, deposit: Decimal, damage: Decimal) -> ToolReturn:
    booked = max(1, (due_on - out_on).days)
    late = max(0, (returned_on - due_on).days)
    days = booked + late
    return ToolReturn(days, late, rupees(days * day_rate), max(Decimal(0), deposit - damage), max(Decimal(0), damage - deposit))

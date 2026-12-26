"""The chance of rain in any month, and in June how close the 100 mm sowing mark is."""
import calendar
import json
from datetime import date, timedelta
from decimal import Decimal
from functools import lru_cache

import httpx
import joblib
import pandas as pd
from sqlalchemy import delete, select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from ..config import BACKEND
from ..ml.features import RAIN_FEATURES, TARGET_MM, rain_features
from ..models import RainDay, RainForecast
from ..security import now
from .common import today

ART = BACKEND / "app/ml/artifacts"


@lru_cache(maxsize=1)
def _models():
    return joblib.load(ART / "rain.joblib")


@lru_cache(maxsize=1)
def report() -> dict:
    return json.loads((ART / "report.json").read_text("utf8"))


def season(db: Session, year: int, until: date) -> dict:
    rows = db.execute(select(RainDay.day, RainDay.mm).where(RainDay.day.between(date(year, 6, 1), min(until, date(year, 9, 30)))).order_by(RainDay.day)).all()
    total, days, crossed = 0.0, [], None
    for d, mm in rows:
        total += float(mm)
        if crossed is None and total >= TARGET_MM:
            crossed = d
        days.append({"day": d.isoformat(), "mm": float(mm), "total": round(total, 1)})
    out = {"year": year, "target": TARGET_MM, "total": round(total, 1), "days": days, "crossed_on": crossed and crossed.isoformat(), "forecast": None}
    if days and not crossed:
        x = pd.DataFrame([rain_features([r["mm"] for r in days])])[RAIN_FEATURES]
        early, likely, late = sorted(max(1, round(float(_models()["quantiles"][q].predict(x)[0]))) for q in (0.1, 0.5, 0.9))
        last = rows[-1][0]
        chance = float(_models()["alert"].predict_proba(x)[0][1])
        out["forecast"] = {"early": (last + timedelta(early)).isoformat(), "likely": (last + timedelta(likely)).isoformat(),
                           "late": (last + timedelta(late)).isoformat(), "chance_7_days": round(chance, 2), "alert": chance >= 0.5}
    return out


def outlook(db: Session, months: int = 12) -> dict:
    """The chance of rain for this month and the months after it.

    Each month's chance is how often it rained there in the past. This month also counts the days that are left,
    and the live forecast is used for the days it covers.
    """
    book, t = report()["months"], today()
    live = [{"day": r.day, "mm": r.mm, "chance": r.chance} for r in db.scalars(select(RainForecast).where(RainForecast.day >= t, RainForecast.made_at > now() - timedelta(days=2)).order_by(RainForecast.day))]
    out = []
    for i in range(months):
        y, m = divmod(t.year * 12 + t.month - 1 + i, 12)
        first, last = date(y, m + 1, 1), date(y, m + 1, calendar.monthrange(y, m + 1)[1])
        out.append({**book["months"][m], "year": y, "from": first, "to": last, "live": [d for d in live if first <= d["day"] <= last], "now": _so_far(db, first, last, live) if i == 0 else None})
    return {"months": out, **{k: book[k] for k in ("years", "first_year", "test_years", "test_weeks", "accuracy", "always_no")}}


def _so_far(db: Session, first: date, last: date, live: list[dict]) -> dict:
    t = today()
    mm, wet = db.execute(text("SELECT coalesce(sum(mm), 0), count(*) FILTER (WHERE mm >= 1) FROM rain_day WHERE day BETWEEN :a AND :t"), {"a": first, "t": t}).one()
    left = db.scalar(text("""SELECT avg(rained::int) FROM (SELECT bool_or(mm >= 1) AS rained FROM rain_day
      WHERE extract(month FROM day) = :m AND extract(day FROM day) >= :d AND day < :first GROUP BY extract(year FROM day)) y"""), {"m": t.month, "d": t.day, "first": first})
    out = {"mm": mm, "wet_days": wet, "days_left": (last - t).days + 1, "chance": round(float(left or 0), 2), "source": "record", "day": None}
    covered = {d["day"] for d in live}
    if all(t + timedelta(days=i) in covered for i in range(out["days_left"])):      # the forecast reaches the end of the month, so it knows better
        best = max((d for d in live if d["day"] <= last), key=lambda d: d["chance"])
        out |= {"chance": best["chance"] / 100, "source": "live", "day": best["day"]}
    return out


def refresh(db: Session, http: httpx.Client) -> int:
    """Real rain for the last 30 days and the forecast for the next 16, from Open-Meteo. No key needed; the app keeps working if it fails."""
    r = http.get("https://api.open-meteo.com/v1/forecast", params={
        "latitude": 22.72, "longitude": 75.86, "daily": "precipitation_sum,precipitation_probability_max", "past_days": 30, "forecast_days": 16, "timezone": "Asia/Kolkata"})
    r.raise_for_status()
    daily, t = r.json()["daily"], today()
    days = [(date.fromisoformat(d), Decimal(str(mm)), chance) for d, mm, chance in zip(daily["time"], daily["precipitation_sum"], daily["precipitation_probability_max"]) if mm is not None]
    ahead = [RainForecast(day=d, mm=mm, chance=chance, made_at=now()) for d, mm, chance in days if d >= t and chance is not None]
    if ahead:
        db.execute(delete(RainForecast))
        db.add_all(ahead)
    rows = [{"day": d, "mm": mm} for d, mm, _ in days if d <= t]
    q = insert(RainDay).values(rows)
    db.execute(q.on_conflict_do_update(index_elements=["day"], set_={"mm": q.excluded.mm}))
    return len(rows)

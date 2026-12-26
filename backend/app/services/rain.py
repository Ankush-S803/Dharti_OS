"""How close is the 100 mm sowing mark, and when will it be crossed?"""
import json
from datetime import date, timedelta
from functools import lru_cache

import httpx
import joblib
import pandas as pd
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from ..config import BACKEND
from ..ml.features import RAIN_FEATURES, TARGET_MM, rain_features
from ..models import RainDay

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


def refresh(db: Session, http: httpx.Client) -> int:
    """Real rain for the last 30 days from Open-Meteo. No key needed; the app keeps working if it fails."""
    r = http.get("https://api.open-meteo.com/v1/forecast", params={
        "latitude": 22.72, "longitude": 75.86, "daily": "precipitation_sum", "past_days": 30, "forecast_days": 1, "timezone": "Asia/Kolkata"})
    r.raise_for_status()
    daily = r.json()["daily"]
    rows = [{"day": date.fromisoformat(d), "mm": mm} for d, mm in zip(daily["time"], daily["precipitation_sum"]) if mm is not None]
    q = insert(RainDay).values(rows)
    db.execute(q.on_conflict_do_update(index_elements=["day"], set_={"mm": q.excluded.mm}))
    return len(rows)

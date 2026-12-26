"""Inputs for both models. Training and the live app use this same code."""
import re
from datetime import date

import numpy as np
import pandas as pd

RAIN_FEATURES = ["t", "total", "last7", "last3"]
TARGET_MM = 100


def rain_features(mm: list[float]) -> dict:
    """mm = rain for each day since 1 June, oldest first."""
    return {"t": len(mm) - 1, "total": sum(mm), "last7": sum(mm[-7:]), "last3": sum(mm[-3:])}


def season_rows(rain: pd.Series, year: int) -> tuple[pd.DataFrame, date]:
    """One row for each day from 1 June until the 100 mm mark, and the day it was crossed."""
    season = rain[f"{year}-06-01":f"{year}-08-31"]
    k = int(np.argmax(season.cumsum().values >= TARGET_MM))
    rows = [{"year": year, **rain_features(season.iloc[: i + 1].tolist()), "left": k - i} for i in range(k)]
    return pd.DataFrame(rows), season.index[k].date()


def normalise(text: str) -> str:
    """Numbers say nothing about which machine is wanted, so they all become one symbol."""
    text = re.sub(r"\d+([.,]\d+)?", " # ", text.lower())
    return re.sub(r"[^\w\u0900-\u097f# ]+", " ", text)

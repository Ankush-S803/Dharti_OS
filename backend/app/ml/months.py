"""How likely is rain in any month of the year? Learnt from every day since 1940.

A trained model beats the calendar only two or three days ahead, so for whole months the record itself is the best guide.
The live forecast covers the next 16 days (services/rain.py). Scores here are for years that were kept out.
"""
import numpy as np
import pandas as pd

WET = 1.0                   # mm in a day that counts as rain
HEAVY = 25.0                # mm in a day that stops field work
WEEKS = [(1, 7), (8, 14), (15, 21), (22, 31)]
TEST_FROM = 2006


def _weeks(rain: pd.Series) -> pd.Series:
    week = np.minimum((rain.index.day - 1) // 7, 3)
    return (rain >= WET).groupby([rain.index.year, rain.index.month, week]).any()


def month_table(rain: pd.Series) -> dict:
    whole = rain[rain.index.year <= rain.index[-1].year - 1]                      # this year is not finished
    out = []
    for m in range(1, 13):
        days = whole[whole.index.month == m]
        by_year = days.groupby(days.index.year)
        total, wet = by_year.sum(), (days >= WET).groupby(days.index.year).sum()
        in_week = _weeks(days).groupby(level=2).mean()
        out.append({
            "month": m, "chance": round(float((wet > 0).mean()), 2), "day_chance": round(float((days >= WET).mean()), 3), "heavy_chance": round(float((by_year.max() >= HEAVY).mean()), 2),
            "wet_days": round(float(wet.mean()), 1), "mm": round(float(total.median()), 1), "dry_mm": round(float(total.quantile(0.1)), 1), "wet_mm": round(float(total.quantile(0.9)), 1),
            "wettest": {"year": int(total.idxmax()), "mm": round(float(total.max()), 1)},
            "weeks": [{"from": a, "to": min(z, int(days.index.day.max())), "chance": round(float(in_week[i]), 2)} for i, (a, z) in enumerate(WEEKS)]})
    seen = _weeks(whole).astype(float)
    year = seen.index.get_level_values(0)
    learnt = seen[year < TEST_FROM].groupby(level=[1, 2]).mean()
    truth = seen[year >= TEST_FROM]
    guess = learnt.reindex(truth.index.droplevel(0)).to_numpy()
    return {"months": out, "years": int(whole.index.year.nunique()), "first_year": int(whole.index.year.min()), "test_years": f"{TEST_FROM}-{whole.index.year.max()}", "test_weeks": len(truth),
            "accuracy": float(((guess >= 0.5) == (truth.to_numpy() > 0.5)).mean()), "always_no": float(1 - truth.mean()), "gap": float(abs(guess.mean() - truth.mean()))}

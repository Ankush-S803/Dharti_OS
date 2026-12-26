"""Trains and tests both models:  python -m app.ml.train

Scores are measured only on data the models never saw and saved to artifacts/report.json.
"""
import json
from datetime import date
from pathlib import Path

import joblib
import lightgbm as lgb
import numpy as np
import pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import confusion_matrix
from sklearn.pipeline import make_pipeline

from .features import RAIN_FEATURES, normalise, season_rows
from .make_messages import build
from .months import month_table

HERE = Path(__file__).parent
ART = HERE / "artifacts"
TRAIN_UNTIL = 2005


def train_messages() -> dict:
    texts, labels = build()
    model = make_pipeline(
        TfidfVectorizer(preprocessor=normalise, analyzer="char_wb", ngram_range=(2, 5), min_df=3, sublinear_tf=True),
        LogisticRegression(C=8, max_iter=2000),
    ).fit(texts, labels)
    test = [line.split("\t") for line in (HERE / "data/message_test.tsv").read_text("utf8").splitlines()]
    truth, said = [t[0] for t in test], [t[1] for t in test]
    guess = model.predict(said)
    joblib.dump(model, ART / "messages.joblib", compress=3)
    classes = list(model.classes_)
    return {
        "train_size": len(texts), "test_size": len(test),
        "accuracy": float(np.mean(guess == np.array(truth))),
        "guessing": 1 / len(classes),
        "classes": classes, "confusion": confusion_matrix(truth, guess, labels=classes).tolist(),
        "mistakes": [{"text": s, "truth": t, "guess": str(g)} for s, t, g in zip(said, truth, guess) if t != g],
    }


def rain_record() -> pd.Series:
    return pd.read_csv(HERE / "data/indore_rain.csv", parse_dates=["day"]).set_index("day").mm


def train_rain() -> dict:
    rain = rain_record()
    rows, crossed = [], {}
    for year in sorted(set(rain.index.year)):
        table, day = season_rows(rain[rain.index.year == year], year)
        crossed[year] = day
        rows.append(table)
    df = pd.concat(rows)
    train, test = df[df.year <= TRAIN_UNTIL], df[df.year > TRAIN_UNTIL]     # split by year, never randomly
    small = dict(n_estimators=150, learning_rate=0.05, num_leaves=8, min_child_samples=40, verbose=-1, n_jobs=4, random_state=1)
    models = {q: lgb.LGBMRegressor(objective="quantile", alpha=q, **small).fit(train[RAIN_FEATURES], train.left) for q in (0.1, 0.5, 0.9)}
    alert = lgb.LGBMClassifier(**small).fit(train[RAIN_FEATURES], train.left <= 7)
    joblib.dump({"quantiles": models, "alert": alert}, ART / "rain.joblib", compress=3)

    guess = {q: np.maximum(1, m.predict(test[RAIN_FEATURES])) for q, m in models.items()}
    usual = np.median([(d - date(y, 6, 1)).days for y, d in crossed.items() if y <= TRAIN_UNTIL])
    calendar = np.maximum(1, usual - test.t)
    truth = test.left <= 7
    called = alert.predict(test[RAIN_FEATURES]).astype(bool)
    days = pd.Series([d.timetuple().tm_yday for d in crossed.values()])
    show = lambda n: date.fromordinal(date(2025, 1, 1).toordinal() + round(n) - 1).strftime("%d %B").lstrip("0")
    return {
        "years": len(crossed), "train_years": f"1940-{TRAIN_UNTIL}", "test_years": f"{TRAIN_UNTIL + 1}-2026",
        "test_seasons": int(test.year.nunique()), "test_days": len(test),
        "error_days": float(abs(test.left - guess[0.5]).mean()), "calendar_error_days": float(abs(test.left - calendar).mean()),
        "range_coverage": float(((test.left >= guess[0.1]) & (test.left <= guess[0.9])).mean()),
        "alert_accuracy": float((called == truth).mean()), "alert_always_no": float((~truth).mean()),
        "alert_caught": float(called[truth].mean()), "alert_false_alarm": float(called[~truth].mean()),
        "usual_day": show(days.median()), "early_day": show(days.quantile(0.1)), "late_day": show(days.quantile(0.9)),
        "crossed": {str(y): d.isoformat() for y, d in crossed.items()},
    }


if __name__ == "__main__":
    ART.mkdir(exist_ok=True)
    report = {"messages": train_messages(), "rain": train_rain(), "months": month_table(rain_record())}
    (ART / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), "utf8")
    m, r = report["messages"], report["rain"]
    print(f"Message reader: {m['accuracy']:.1%} on {m['test_size']} hand-written messages")
    for x in m["mistakes"]:
        print("   wrong:", ascii(x["text"]), x["truth"], "->", x["guess"])
    print(f"Rain date: {r['error_days']:.2f} days off (calendar guess {r['calendar_error_days']:.2f}), range right {r['range_coverage']:.0%}")
    w = report["months"]
    print(f"Rain in a week of any month: {w['accuracy']:.1%} right on {w['test_weeks']} weeks it never saw (always 'no' {w['always_no']:.1%})")
    print(f"Rush alert: {r['alert_accuracy']:.1%} (always 'no' {r['alert_always_no']:.1%}), caught {r['alert_caught']:.0%}, false alarms {r['alert_false_alarm']:.0%}")

"""The owner's numbers. All worked out from job records, so nothing is typed twice."""
from datetime import date, datetime, timedelta
from decimal import Decimal

from sqlalchemy import text
from sqlalchemy.orm import Session

from ..config import TZ
from .common import setting, today

PERIODS = {"today": "Today", "week": "Last 7 days", "season": "This season"}


def period(name: str) -> tuple[date, date]:
    t = today()
    if name == "today":
        return t, t
    if name == "week":
        return t - timedelta(days=6), t
    # kharif runs June to October, rabi November to May
    if 6 <= t.month <= 10:
        return date(t.year, 6, 1), t
    return date(t.year if t.month >= 11 else t.year - 1, 11, 1), t


def rows(db: Session, sql: str, **p) -> list[dict]:
    return [dict(r) for r in db.execute(text(sql), p).mappings()]


MACHINES = """
WITH jobs AS (
  SELECT j.id, j.machine_id, j.engine_id, j.booking_id, j.meter_end - j.meter_start AS hours, j.area_acres
  FROM job_log j WHERE j.confirmed_at IS NOT NULL AND j.ended_at >= :a AND j.ended_at < :z
), diesel AS (                                      -- fuel follows the job; fuel with no job stays with its own machine
  SELECT coalesce(j.machine_id, d.resource_id) AS id, sum(d.amount) AS amount
  FROM diesel_fill d LEFT JOIN job_log j ON j.booking_id = d.booking_id WHERE d.filled_at >= :a AND d.filled_at < :z GROUP BY 1
)
SELECT r.id, r.name, r.kind, r.status,
  coalesce((SELECT sum(i.total) FROM jobs JOIN invoice i ON i.booking_id = jobs.booking_id WHERE jobs.machine_id = r.id), 0) AS income,
  coalesce((SELECT amount FROM diesel WHERE diesel.id = r.id), 0) AS diesel,
  coalesce((SELECT sum(p.amount) FROM operator_pay p JOIN jobs ON jobs.id = p.job_id WHERE jobs.machine_id = r.id), 0) AS operator_pay,
  coalesce((SELECT sum(cost) FROM breakdown b WHERE b.resource_id = r.id AND b.fixed_at >= :a AND b.fixed_at < :z), 0)
   + coalesce((SELECT sum(cost) FROM service_log s WHERE s.resource_id = r.id AND s.done_on BETWEEN :d1 AND :d2), 0) AS repairs,
  coalesce((SELECT sum(amount) FROM loan_emi e WHERE e.resource_id = r.id AND e.due_on BETWEEN :d1 AND :d2), 0) AS emi,
  (SELECT count(*) FROM jobs WHERE jobs.machine_id = r.id) AS jobs,
  coalesce((SELECT sum(extract(epoch FROM upper(x.during) - lower(x.during))) / 3600 FROM allocation x
     WHERE x.resource_id = r.id AND x.status = 'done' AND x.booking_id IS NOT NULL AND lower(x.during) >= :a AND lower(x.during) < :z), 0) AS busy_hours
FROM resource r WHERE r.kind <> 'operator' AND (r.status <> 'retired' OR EXISTS (SELECT 1 FROM jobs WHERE jobs.machine_id = r.id)) ORDER BY income DESC, r.name
"""


def dashboard(db: Session, name: str) -> dict:
    d1, d2 = period(name)
    a, z = datetime.combine(d1, datetime.min.time(), TZ), datetime.combine(d2 + timedelta(days=1), datetime.min.time(), TZ)
    p = {"a": a, "z": z, "d1": d1, "d2": d2}
    machines = rows(db, MACHINES, **p)
    open_hours = float(setting(db, "day_end_hour") - setting(db, "day_start_hour")) * ((d2 - d1).days + 1)
    for m in machines:
        m["cost"] = m["diesel"] + m["operator_pay"] + m["repairs"]
        m["profit"] = m["income"] - m["cost"]
        m["busy_pct"] = round(float(m["busy_hours"]) / open_hours * 100, 1)
    tools = db.scalar(text("SELECT coalesce(sum(total), 0) FROM invoice WHERE booking_id IS NULL AND issued_on BETWEEN :d1 AND :d2"), p)
    income = sum((m["income"] for m in machines), Decimal(0)) + tools
    cost = sum((m["cost"] for m in machines), Decimal(0))
    return {
        "period": name, "label": PERIODS[name], "from": d1, "to": d2, "income": income, "cost": cost, "profit": income - cost, "tool_income": tools,
        "collected": db.scalar(text("SELECT coalesce(sum(amount), 0) FROM payment WHERE received_at >= :a AND received_at < :z"), p),
        "dues": db.scalar(text("SELECT coalesce(sum(total - paid), 0) FROM invoice")),
        "overdue": rows(db, "SELECT count(*) AS bills, coalesce(sum(total - paid), 0) AS amount FROM invoice WHERE paid < total AND due_on < :d2", **p)[0],
        "machines": machines, "months": months(db), "villages": dues_by_village(db), "todo": todo(db),
        "acres": db.scalar(text("SELECT coalesce(sum(area_acres), 0) FROM job_log WHERE confirmed_at IS NOT NULL AND ended_at >= :a AND ended_at < :z"), p),
        "diesel_flags": diesel_flags(db, a, z),
    }


def months(db: Session) -> list[dict]:
    return rows(db, """
      WITH m AS (SELECT generate_series(date_trunc('month', now()) - interval '6 months', date_trunc('month', now()), interval '1 month') AS month)
      SELECT to_char(m.month, 'Mon') AS label,
        coalesce((SELECT sum(total) FROM invoice WHERE issued_on >= m.month::date AND issued_on < (m.month + interval '1 month')::date), 0) AS billed,
        coalesce((SELECT sum(amount) FROM payment WHERE received_at >= m.month AND received_at < m.month + interval '1 month'), 0) AS collected
      FROM m ORDER BY m.month""")


def dues_by_village(db: Session) -> list[dict]:
    return rows(db, """
      SELECT v.id, v.name, v.lat, v.lng, sum(i.total - i.paid) AS dues, count(DISTINCT f.id) AS farmers
      FROM invoice i JOIN farmer f ON f.id = i.farmer_id JOIN village v ON v.id = f.village_id
      WHERE i.paid < i.total GROUP BY v.id ORDER BY dues DESC""")


def todo(db: Session) -> dict:
    """What needs someone today."""
    return rows(db, """
      SELECT (SELECT count(*) FROM request WHERE status = 'new') AS requests,
        (SELECT count(*) FROM booking WHERE status = 'waiting') AS waiting,
        (SELECT count(*) FROM booking WHERE status IN ('scheduled', 'in_progress') AND planned_start::date = current_date) AS jobs_today,
        (SELECT count(*) FROM tool_loan WHERE returned_on IS NULL AND due_on < current_date) AS late_tools,
        (SELECT count(*) FROM breakdown WHERE fixed_at IS NULL) AS breakdowns,
        (SELECT count(*) FROM spare_part WHERE stock < min_stock) AS low_parts""")[0]


def diesel_flags(db: Session, a: datetime, z: datetime) -> list[dict]:
    """Jobs that burned over 25% more diesel for each engine hour than that machine usually does."""
    return rows(db, """
      SELECT b.ticket_no, r.name AS machine, o.name AS operator, j.ended_at::date AS day,
        round(sum(d.litres) / (j.meter_end - j.meter_start), 1) AS litres_per_hour, r.litres_per_hour AS usual
      FROM diesel_fill d JOIN job_log j ON j.booking_id = d.booking_id JOIN booking b ON b.id = j.booking_id
        JOIN resource r ON r.id = d.resource_id JOIN resource o ON o.id = j.operator_id
      WHERE j.ended_at >= :a AND j.ended_at < :z AND j.meter_end > j.meter_start AND r.litres_per_hour IS NOT NULL
      GROUP BY b.ticket_no, r.name, o.name, j.ended_at, j.meter_end, j.meter_start, r.litres_per_hour
      HAVING sum(d.litres) / (j.meter_end - j.meter_start) > r.litres_per_hour * 1.25 ORDER BY sum(d.litres) / (j.meter_end - j.meter_start) / r.litres_per_hour DESC LIMIT 5""", a=a, z=z)


def services_due(db: Session) -> list[dict]:
    warn = setting(db, "service_warn_hours")
    out = rows(db, """
      SELECT r.id, r.name, r.kind, r.status, r.meter, s.name AS service, s.every_hours,
        coalesce((SELECT max(meter) FROM service_log l WHERE l.resource_id = r.id), 0) AS last_meter,
        (SELECT max(done_on) FROM service_log l WHERE l.resource_id = r.id) AS last_on
      FROM resource r JOIN service_rule s ON s.kind = r.kind WHERE r.status <> 'retired' ORDER BY r.name""")
    for m in out:
        m["hours_left"] = m["last_meter"] + m["every_hours"] - m["meter"]
        m["state"] = "overdue" if m["hours_left"] <= 0 else "soon" if m["hours_left"] <= warn else "ok"
    return sorted(out, key=lambda m: m["hours_left"])

"""Bills, payments, operator pay, EMIs and the subsidy claim."""
from datetime import date
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field as F, StringConstraints
from sqlalchemy import func, or_, select, update
from sqlalchemy.orm import Session, joinedload

from ..db import get_db
from ..models import Farmer, Invoice, LoanEmi, OperatorPay, Resource, SubsidyClaim, User
from ..security import office, owner
from ..services import billing
from ..services.common import audit, get_or_404, today
from ..services.events import announce

router = APIRouter(prefix="/api", tags=["Money"])
STEPS = ["documents", "submitted", "inspected", "approved", "received"]


class Pay(BaseModel):
    amount: Annotated[Decimal, F(gt=0, le=10_000_000, decimal_places=2)]
    method: Literal["cash", "upi"]
    reference: Annotated[str, StringConstraints(strip_whitespace=True, max_length=60)] | None = None
    client_id: Annotated[str, StringConstraints(min_length=16, max_length=64)]


class Upto(BaseModel):
    operator_id: int
    up_to: date


def state(i: Invoice) -> str:
    return "paid" if i.paid >= i.total else "overdue" if i.due_on < today() else "due"


def bill_row(i: Invoice) -> dict:
    return {"id": i.id, "number": i.number, "farmer": i.farmer.name, "farmer_id": i.farmer_id, "village": i.farmer.village.name, "issued_on": i.issued_on, "due_on": i.due_on,
            "total": i.total, "paid": i.paid, "left": i.total - i.paid, "state": state(i), "last_reminded_on": i.last_reminded_on}


def bill_page(i: Invoice) -> dict:
    j = i.booking.job if i.booking else None
    return {**bill_row(i), "phone": i.farmer.phone, "token": i.token,
            "lines": [{"description": x.description, "qty": x.qty, "unit": x.unit, "rate": x.rate, "amount": x.amount} for x in i.lines],
            "payments": [{"amount": p.amount, "method": p.method, "at": p.received_at, "reference": p.reference} for p in i.payments],
            "job": j and {"ticket_no": i.booking.ticket_no, "service": i.booking.service.name, "service_hi": i.booking.service.name_hi, "machine": j.machine.name, "operator": j.operator.name, "started_at": j.started_at, "ended_at": j.ended_at,
                          "meter_start": j.meter_start, "meter_end": j.meter_end, "area_acres": j.area_acres, "confirmed_name": j.confirmed_name, "confirmed_at": j.confirmed_at,
                          "pauses": [{"reason": p.reason, "minutes": p.minutes, "billable": p.billable} for p in j.pauses]}}


@router.get("/bills")
def bills(show: Literal["all", "due", "overdue", "paid"] = "all", q: str = "", page: Annotated[int, Query(ge=1)] = 1, db: Session = Depends(get_db, scope="function"), user: User = Depends(office)):
    tests = {"all": [], "paid": [Invoice.paid >= Invoice.total], "due": [Invoice.paid < Invoice.total], "overdue": [Invoice.paid < Invoice.total, Invoice.due_on < today()]}
    where = list(tests[show])
    if q.strip():
        word = "%" + q.strip().replace("\\", "\\\\").replace("%", r"\%").replace("_", r"\_") + "%"
        where.append(or_(Farmer.name.ilike(word), Invoice.number.ilike(word), Farmer.phone.like(word)))
    base = select(Invoice).join(Invoice.farmer).where(*where)
    count = lambda k: db.scalar(select(func.count()).select_from(Invoice).where(*tests[k]))
    return {"counts": {k: count(k) for k in tests}, "total": db.scalar(select(func.count()).select_from(base.subquery())),
            "sum_left": db.scalar(select(func.coalesce(func.sum(Invoice.total - Invoice.paid), 0))),
            "rows": [bill_row(i) for i in db.scalars(base.options(joinedload(Invoice.farmer).joinedload(Farmer.village)).order_by(Invoice.id.desc()).limit(25).offset((page - 1) * 25))]}


@router.get("/bills/{bill_id}")
def bill(bill_id: int, db: Session = Depends(get_db, scope="function"), user: User = Depends(office)):
    i = get_or_404(db, Invoice, bill_id, "Bill")
    j = i.booking.job if i.booking else None
    return {**bill_page(i), "photo": j and j.photo, "signature": j and j.signature}


@router.post("/bills/{bill_id}/pay", status_code=201)
def pay(bill_id: int, body: Pay, db: Session = Depends(get_db, scope="function"), user: User = Depends(office)):
    p = billing.pay(db, bill_id, body.amount, body.method, body.reference, body.client_id, user)
    return {"id": p.id, "amount": p.amount}


@router.post("/bills/{bill_id}/remind")
def remind(bill_id: int, db: Session = Depends(get_db, scope="function"), user: User = Depends(office)):
    billing.remind(db, get_or_404(db, Invoice, bill_id, "Bill"))
    return {"ok": True}


@router.get("/finance")
def finance(db: Session = Depends(get_db, scope="function"), user: User = Depends(owner)):
    pay = db.execute(select(OperatorPay.operator_id, Resource.name, func.sum(OperatorPay.hours), func.sum(OperatorPay.amount), func.count())
                     .join(Resource, Resource.id == OperatorPay.operator_id).where(OperatorPay.paid_on.is_(None)).group_by(OperatorPay.operator_id, Resource.name).order_by(Resource.name)).all()
    return {"operators": [{"id": i, "name": n, "hours": h, "amount": a, "jobs": c} for i, n, h, a, c in pay],
            "emis": [{"id": e.id, "machine": e.resource.name, "due_on": e.due_on, "amount": e.amount, "paid_on": e.paid_on} for e in db.scalars(select(LoanEmi).options(joinedload(LoanEmi.resource)).order_by(LoanEmi.due_on))],
            "subsidies": [{"id": s.id, "machine": s.resource.name, "scheme": s.scheme, "machine_cost": s.machine_cost, "pct": s.pct, "amount": s.machine_cost * s.pct / 100, "status": s.status, "steps": STEPS, "history": s.history}
                          for s in db.scalars(select(SubsidyClaim).options(joinedload(SubsidyClaim.resource)))]}


@router.post("/finance/operators/pay")
def pay_operator(body: Upto, db: Session = Depends(get_db, scope="function"), user: User = Depends(owner)):
    """Marks the wages as paid. The money itself is handed over outside the app."""
    done = db.scalars(update(OperatorPay).where(OperatorPay.operator_id == body.operator_id, OperatorPay.paid_on.is_(None), OperatorPay.earned_on <= body.up_to)
                      .values(paid_on=today()).returning(OperatorPay.amount)).all()
    if not done:
        raise HTTPException(409, "Nothing is waiting to be paid.")
    audit(db, user, "marked wages as paid", "resource", body.operator_id, amount=str(sum(done)))
    announce(db, "dashboard")
    return {"amount": sum(done)}


@router.post("/finance/emis/{emi_id}/paid")
def emi_paid(emi_id: int, db: Session = Depends(get_db, scope="function"), user: User = Depends(owner)):
    e = get_or_404(db, LoanEmi, emi_id, "EMI")
    if e.paid_on:
        raise HTTPException(409, "This EMI is already marked as paid.")
    e.paid_on = today()
    audit(db, user, "marked an EMI as paid", "loan_emi", e.id)
    return {"ok": True}


@router.post("/finance/subsidies/{claim_id}/next")
def subsidy_next(claim_id: int, db: Session = Depends(get_db, scope="function"), user: User = Depends(owner)):
    s = get_or_404(db, SubsidyClaim, claim_id, "Claim")
    if s.status == STEPS[-1]:
        raise HTTPException(409, "This claim is complete.")
    s.status = STEPS[STEPS.index(s.status) + 1]
    s.history = [*s.history, {"status": s.status, "on": today().isoformat()}]
    audit(db, user, "moved the subsidy claim", "subsidy_claim", s.id, status=s.status)
    return {"status": s.status}

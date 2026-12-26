"""Small tools and the workshop."""
from datetime import date, timedelta
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field as F, StringConstraints
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from ..db import get_db
from ..models import Breakdown, Farmer, Resource, ServiceLog, SparePart, Tool, ToolLoan, User
from ..security import now, office, workshop
from ..services import billing, dashboard, messages
from ..services.common import audit, get_or_404, setting, today
from ..services.events import announce
from ..services.money import tool_return

router = APIRouter(prefix="/api", tags=["Tools and workshop"])
Condition = Literal["good", "worn", "damaged"]
Rupees = Annotated[Decimal, F(ge=0, le=1_000_000, decimal_places=2)]


class Out(BaseModel):
    farmer_id: int
    days: Annotated[int, F(ge=1, le=30)]
    condition: Condition


class Back(BaseModel):
    condition: Condition
    damage: Rupees = Decimal(0)
    note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)] | None = None


class Fixed(BaseModel):
    cost: Rupees
    part_id: int | None = None


class Serviced(BaseModel):
    cost: Rupees
    note: Annotated[str, StringConstraints(max_length=200)] | None = None


class Stock(BaseModel):
    add: Annotated[int, F(ge=1, le=500)]


def loan_out(x: ToolLoan) -> dict:
    late = max(0, ((x.returned_on or today()) - x.due_on).days)
    return {"id": x.id, "tool_id": x.tool_id, "code": x.tool.code, "kind": x.tool.kind, "farmer": x.farmer.name, "farmer_id": x.farmer_id, "phone": x.farmer.phone, "village": x.farmer.village.name,
            "out_on": x.out_on, "due_on": x.due_on, "late_days": late, "condition_out": x.condition_out, "day_rate": x.day_rate, "deposit": x.deposit,
            "rent_so_far": tool_return(x.out_on, x.due_on, x.returned_on or today(), x.day_rate, x.deposit, Decimal(0)).rent}


@router.get("/tools")
def tools(db: Session = Depends(get_db, scope="function"), user: User = Depends(office)):
    loans = db.scalars(select(ToolLoan).options(joinedload(ToolLoan.tool), joinedload(ToolLoan.farmer).joinedload(Farmer.village)).where(ToolLoan.returned_on.is_(None)).order_by(ToolLoan.due_on)).all()
    return {"tools": [{"id": t.id, "code": t.code, "kind": t.kind, "condition": t.condition, "status": t.status} for t in db.scalars(select(Tool).order_by(Tool.kind, Tool.code))],
            "loans": [loan_out(x) for x in loans], "day_rate": setting(db, "tool_day_rate"), "deposit": setting(db, "tool_deposit")}


@router.post("/tools/{tool_id}/out", status_code=201)
def check_out(tool_id: int, body: Out, db: Session = Depends(get_db, scope="function"), user: User = Depends(office)):
    tool = db.scalar(select(Tool).where(Tool.id == tool_id).with_for_update())
    if tool is None:
        raise HTTPException(404, "Tool not found.")
    if tool.status != "in_store":
        raise HTTPException(409, f"{tool.code} is not in the store.")
    get_or_404(db, Farmer, body.farmer_id, "Farmer")
    x = ToolLoan(tool_id=tool.id, farmer_id=body.farmer_id, out_on=today(), due_on=today() + timedelta(days=body.days), condition_out=body.condition,
                 day_rate=setting(db, "tool_day_rate"), deposit=setting(db, "tool_deposit"))
    tool.status, tool.condition = "out", body.condition
    db.add(x)
    db.flush()
    audit(db, user, "gave out a tool", "tool", tool.id, farmer=body.farmer_id)
    announce(db, "tools")
    return loan_out(x)


@router.post("/loans/{loan_id}/back")
def check_in(loan_id: int, body: Back, db: Session = Depends(get_db, scope="function"), user: User = Depends(office)):
    x = db.scalar(select(ToolLoan).where(ToolLoan.id == loan_id).with_for_update())
    if x is None:
        raise HTTPException(404, "Loan not found.")
    if x.returned_on:
        raise HTTPException(409, "This tool is already back.")
    r = tool_return(x.out_on, x.due_on, today(), x.day_rate, x.deposit, body.damage)
    x.returned_on, x.condition_in, x.damage_note, x.late_days, x.damage, x.refund = today(), body.condition, body.note, r.late_days, body.damage, r.refund
    x.tool.status, x.tool.condition = ("repair" if body.condition == "damaged" else "in_store"), body.condition
    inv = billing.make_tool_bill(db, x, r)
    x.invoice_id = inv.id
    audit(db, user, "took back a tool", "tool", x.tool_id, late=r.late_days, damage=str(body.damage))
    announce(db, "tools")
    return {"days": r.days, "late_days": r.late_days, "rent": r.rent, "refund": r.refund, "extra_damage": r.extra_damage, "invoice_id": inv.id, "number": inv.number}


@router.post("/loans/{loan_id}/remind")
def chase(loan_id: int, db: Session = Depends(get_db, scope="function"), user: User = Depends(office)):
    x = get_or_404(db, ToolLoan, loan_id, "Loan")
    late = (today() - x.due_on).days
    if x.returned_on or late <= 0:
        raise HTTPException(409, "This tool is not late.")
    messages.tool_late(db, x, late)
    announce(db, "messages")
    return {"ok": True}


@router.post("/tools/{tool_id}/repaired")
def repaired(tool_id: int, db: Session = Depends(get_db, scope="function"), user: User = Depends(workshop)):
    t = get_or_404(db, Tool, tool_id, "Tool")
    if t.status != "repair":
        raise HTTPException(409, f"{t.code} is not under repair.")
    t.status, t.condition = "in_store", "good"
    announce(db, "tools")
    return {"ok": True}


@router.get("/workshop")
def workshop_page(db: Session = Depends(get_db, scope="function"), user: User = Depends(workshop)):
    recent = db.scalars(select(Breakdown).options(joinedload(Breakdown.resource)).order_by(Breakdown.fixed_at.is_not(None), Breakdown.id.desc()).limit(12))
    return {"machines": dashboard.services_due(db),
            "all_machines": [{"id": r.id, "name": r.name, "status": r.status} for r in db.scalars(select(Resource).where(Resource.kind != "operator", Resource.status != "retired").order_by(Resource.name))],
            "parts": [{"id": p.id, "name": p.name, "fits": p.fits, "stock": p.stock, "min_stock": p.min_stock, "unit_cost": p.unit_cost} for p in db.scalars(select(SparePart).order_by(SparePart.stock - SparePart.min_stock))],
            "breakdowns": [{"id": b.id, "machine": b.resource.name, "note": b.note, "reported_at": b.reported_at, "fixed_at": b.fixed_at, "cost": b.cost} for b in recent]}


@router.post("/breakdowns/{breakdown_id}/fixed")
def fixed(breakdown_id: int, body: Fixed, db: Session = Depends(get_db, scope="function"), user: User = Depends(workshop)):
    b = db.scalar(select(Breakdown).where(Breakdown.id == breakdown_id).with_for_update())
    if b is None:
        raise HTTPException(404, "Breakdown not found.")
    if b.fixed_at:
        raise HTTPException(409, "This is already fixed.")
    cost = body.cost
    if body.part_id:
        part = db.scalar(select(SparePart).where(SparePart.id == body.part_id).with_for_update())
        if part is None or part.stock < 1:
            raise HTTPException(409, "That part is out of stock.")
        part.stock -= 1
        cost += part.unit_cost
        b.part_id = part.id
    b.fixed_at, b.cost, b.resource.status = now(), cost, "active"
    audit(db, user, "fixed a machine", "resource", b.resource_id, cost=str(cost))
    announce(db, "workshop", "schedule", "dashboard")
    return {"ok": True}


@router.post("/machines/{resource_id}/serviced")
def serviced(resource_id: int, body: Serviced, db: Session = Depends(get_db, scope="function"), user: User = Depends(workshop)):
    r = get_or_404(db, Resource, resource_id, "Machine")
    if r.kind == "operator":
        raise HTTPException(422, "Choose a machine.")
    db.add(ServiceLog(resource_id=r.id, done_on=today(), meter=r.meter, cost=body.cost, note=body.note))
    audit(db, user, "serviced a machine", "resource", r.id, meter=str(r.meter))
    announce(db, "workshop", "dashboard")
    return {"ok": True}


@router.post("/parts/{part_id}/stock")
def add_stock(part_id: int, body: Stock, db: Session = Depends(get_db, scope="function"), user: User = Depends(workshop)):
    p = db.scalar(select(SparePart).where(SparePart.id == part_id).with_for_update())
    if p is None:
        raise HTTPException(404, "Part not found.")
    p.stock += body.add
    audit(db, user, "added stock", "spare_part", p.id, added=body.add)
    announce(db, "workshop")
    return {"stock": p.stock}

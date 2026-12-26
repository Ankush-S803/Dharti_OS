"""The list of machines, and how it grows: more tractors, new kinds of machine, new work to book, new tools."""
import re
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field as F, StringConstraints
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import TZ
from ..db import get_db
from ..models import Allocation, LoanEmi, MachineType, Resource, Service, ServiceRule, SparePart, SubsidyClaim, Tool, User
from ..security import office, owner, workshop
from ..services.common import audit, get_or_404, today
from ..services.events import announce

router = APIRouter(prefix="/api", tags=["Machines"])
Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=60)]
Rate = Annotated[Decimal, F(gt=0, le=100_000, decimal_places=2)]
Speed = Annotated[Decimal, F(gt=0, le=100, decimal_places=2)]


class MachineIn(BaseModel):
    kind: Annotated[str, StringConstraints(max_length=40)]
    name: Text
    meter: Annotated[Decimal, F(ge=0, le=200_000, decimal_places=1)] = Decimal(0)
    litres_per_hour: Annotated[Decimal, F(gt=0, le=99, decimal_places=2)] | None = None


class MachineEdit(BaseModel):
    name: Text | None = None
    in_use: bool | None = None


class ServiceIn(BaseModel):
    name: Text
    name_hi: Text
    machine: str
    unit: Literal["hour", "acre"]
    rate: Rate
    acres_per_hour: Speed


class TypeIn(BaseModel):
    name: Text
    name_hi: Text
    engine: bool                                       # drives itself; if not, one of our tractors pulls it
    unit: Literal["hour", "acre"]
    rate: Rate
    acres_per_hour: Speed
    service_every: Annotated[int, F(ge=10, le=5000)] | None = None        # engine hours


class ServiceEdit(BaseModel):
    rate: Rate | None = None
    acres_per_hour: Speed | None = None
    active: bool | None = None


class ToolIn(BaseModel):
    kind: Text
    count: Annotated[int, F(ge=1, le=50)] = 1


class PartIn(BaseModel):
    name: Text
    fits: Text
    stock: Annotated[int, F(ge=0, le=10_000)]
    min_stock: Annotated[int, F(ge=0, le=10_000)]
    unit_cost: Annotated[Decimal, F(ge=0, le=1_000_000, decimal_places=2)]


class LoanIn(BaseModel):
    resource_id: int
    amount: Annotated[Decimal, F(gt=0, le=10_000_000, decimal_places=2)]
    first_due: date
    months: Annotated[int, F(ge=1, le=120)]


class ClaimIn(BaseModel):
    resource_id: int
    scheme: Text
    machine_cost: Annotated[Decimal, F(gt=0, le=100_000_000, decimal_places=2)]
    pct: Annotated[Decimal, F(gt=0, le=100, decimal_places=2)]


def code_for(db: Session, name: str, *tables) -> str:
    """Mini tractor becomes mini_tractor. A name with no English letters gets a number."""
    base = re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_")[:34]
    base = base if re.match(r"[a-z].", base) else f"type_{base or 'new'}"
    taken = {"operator"} | {c for t in tables for c in db.scalars(select(t))}
    return next(c for c in (base, *(f"{base}_{i}" for i in range(2, 999))) if c not in taken)


def free_name(db: Session, model, column, name: str, what: str) -> None:
    if db.scalar(select(model).where(func.lower(column) == name.lower()).limit(1)):
        raise HTTPException(409, f"{what} with this name is already saved.")


def service_out(s: Service) -> dict:
    return {"code": s.code, "name": s.name, "name_hi": s.name_hi, "unit": s.unit, "rate": s.rate, "needs": s.needs, "acres_per_hour": s.acres_per_hour, "active": s.active}


@router.get("/machines")
def machines(db: Session = Depends(get_db, scope="function"), user: User = Depends(office)):
    ahead = dict(db.execute(select(Allocation.resource_id, func.count()).where(Allocation.status == "held", Allocation.booking_id.is_not(None), func.upper(Allocation.during) > datetime.now(TZ)).group_by(Allocation.resource_id)).all())
    return {"types": [{"code": t.code, "name": t.name, "name_hi": t.name_hi, "engine": t.engine} for t in db.scalars(select(MachineType).order_by(MachineType.name))],
            "machines": [{"id": r.id, "kind": r.kind, "name": r.name, "status": r.status, "meter": r.meter, "litres_per_hour": r.litres_per_hour, "jobs_ahead": ahead.get(r.id, 0)}
                         for r in db.scalars(select(Resource).order_by(Resource.kind, Resource.id))],
            "services": [service_out(s) for s in db.scalars(select(Service).order_by(Service.name))]}


@router.post("/machines", status_code=201)
def add_machine(body: MachineIn, db: Session = Depends(get_db, scope="function"), user: User = Depends(office)):
    """One more tractor, drill or driver. The planner uses it from the next plan."""
    kind = None if body.kind == "operator" else get_or_404(db, MachineType, body.kind, "Machine type")
    free_name(db, Resource, Resource.name, body.name, "Something")
    engine = kind is not None and kind.engine
    r = Resource(kind=body.kind, name=body.name, meter=body.meter if engine else 0, litres_per_hour=body.litres_per_hour if engine else None)
    db.add(r)
    db.flush()
    audit(db, user, "added a machine" if kind else "added an operator", "resource", r.id, name=r.name)
    announce(db, "machines", "schedule", "workshop")
    return {"id": r.id, "name": r.name}


@router.patch("/machines/{resource_id}")
def edit_machine(resource_id: int, body: MachineEdit, db: Session = Depends(get_db, scope="function"), user: User = Depends(office)):
    """Rename it, or take it out of use. Nothing is deleted, so old jobs and bills stay complete."""
    r = db.scalar(select(Resource).where(Resource.id == resource_id).with_for_update())
    if r is None:
        raise HTTPException(404, "Machine not found.")
    if body.name and body.name != r.name:
        if db.scalar(select(Resource.id).where(func.lower(Resource.name) == body.name.lower(), Resource.id != r.id)):
            raise HTTPException(409, "Something with this name is already saved.")
        r.name = body.name
    if body.in_use is False and r.status != "retired":
        if r.status == "down":
            raise HTTPException(409, f"{r.name} is under repair. Mark it fixed first.")
        if db.scalar(select(func.count()).select_from(Allocation).where(Allocation.resource_id == r.id, Allocation.status == "held", func.upper(Allocation.during) > datetime.now(TZ))):
            raise HTTPException(409, f"{r.name} still has planned work. Move those jobs first.")
        r.status = "retired"
    elif body.in_use and r.status == "retired":
        r.status = "active"
    audit(db, user, "changed a machine", "resource", r.id, name=r.name, status=r.status)
    announce(db, "machines", "schedule", "workshop")
    return {"ok": True}


def add_work(db: Session, code: str, kind: MachineType, name: str, name_hi: str, unit: str, rate: Decimal, speed: Decimal) -> Service:
    needs = [kind.code, *([] if kind.engine else ["tractor"]), "operator"]
    s = Service(code=code, name=name, name_hi=name_hi, unit=unit, rate=rate, needs=needs, acres_per_hour=speed)
    db.add(s)
    db.flush()
    return s


@router.post("/machine-types", status_code=201)
def add_type(body: TypeIn, db: Session = Depends(get_db, scope="function"), user: User = Depends(owner)):
    """A kind of machine the business never had, with its price. Farmers can book it as soon as one is added."""
    free_name(db, MachineType, MachineType.name, body.name, "A machine type")
    free_name(db, Service, Service.name, body.name, "Work")
    t = MachineType(code=code_for(db, body.name, MachineType.code, Service.code), name=body.name, name_hi=body.name_hi, engine=body.engine)
    db.add(t)
    db.flush()
    add_work(db, t.code, t, t.name, t.name_hi, body.unit, body.rate, body.acres_per_hour)
    if t.engine and body.service_every:
        db.add(ServiceRule(kind=t.code, name="Regular service", every_hours=body.service_every))
    audit(db, user, "added a machine type", "machine_type", None, name=t.name)
    announce(db, "machines", "schedule")
    return {"code": t.code}


@router.post("/services", status_code=201)
def add_service(body: ServiceIn, db: Session = Depends(get_db, scope="function"), user: User = Depends(owner)):
    """More work for a machine we already have, for example tractor and trolley."""
    kind = get_or_404(db, MachineType, body.machine, "Machine type")
    free_name(db, Service, Service.name, body.name, "Work")
    s = add_work(db, code_for(db, body.name, Service.code), kind, body.name, body.name_hi, body.unit, body.rate, body.acres_per_hour)
    audit(db, user, "added work to book", "service", None, name=s.name)
    announce(db, "machines")
    return {"code": s.code}


@router.patch("/services/{code}")
def edit_service(code: str, body: ServiceEdit, db: Session = Depends(get_db, scope="function"), user: User = Depends(owner)):
    """A new rate counts for bills made from now on. Bills already made do not change."""
    s = get_or_404(db, Service, code, "Service")
    for k, v in body.model_dump(exclude_none=True).items():
        audit(db, user, "changed a rate" if k == "rate" else "changed work to book", "service", None, name=s.name, what=k, old=str(getattr(s, k)), new=str(v))
        setattr(s, k, v)
    announce(db, "machines")
    return {"ok": True}


@router.post("/tools", status_code=201)
def add_tools(body: ToolIn, db: Session = Depends(get_db, scope="function"), user: User = Depends(office)):
    """More sprayers and pumps, or a new kind of small tool. Each one gets the next number."""
    label = body.kind[0].upper() + body.kind[1:]
    prefix = {"battery sprayer": "Sprayer"}.get(label.lower(), label)
    kind = re.sub(r"[^a-z0-9]+", "_", label.lower()).strip("_")[:40]
    if not re.match(r"^[a-z][a-z0-9_]+$", kind):
        raise HTTPException(422, "Write the tool's name in English letters.")
    used = [int(m[1]) for c in db.scalars(select(Tool.code)) if (m := re.fullmatch(re.escape(prefix) + r" (\d+)", c))]
    made = [Tool(code=f"{prefix} {n}", kind=kind) for n in range(max(used, default=0) + 1, max(used, default=0) + 1 + body.count)]
    db.add_all(made)
    db.flush()
    audit(db, user, "added tools", "tool", None, names=", ".join(t.code for t in made))
    announce(db, "tools")
    return {"codes": [t.code for t in made]}


@router.post("/parts", status_code=201)
def add_part(body: PartIn, db: Session = Depends(get_db, scope="function"), user: User = Depends(workshop)):
    free_name(db, SparePart, SparePart.name, body.name, "A part")
    p = SparePart(**body.model_dump())
    db.add(p)
    db.flush()
    audit(db, user, "added a spare part", "spare_part", p.id, name=p.name)
    announce(db, "workshop")
    return {"id": p.id}


def owned(db: Session, resource_id: int) -> Resource:
    r = get_or_404(db, Resource, resource_id, "Machine")
    if r.kind == "operator":
        raise HTTPException(422, "Choose a machine.")
    return r


@router.post("/finance/loans", status_code=201)
def add_loan(body: LoanIn, db: Session = Depends(get_db, scope="function"), user: User = Depends(owner)):
    """Writes every monthly payment of a machine loan, so the owner sees what is due next."""
    r = owned(db, body.resource_id)
    if body.first_due.day > 28:
        raise HTTPException(422, "Choose a day from 1 to 28, so that every month has it.")
    for i in range(body.months):
        y, m = divmod(body.first_due.year * 12 + body.first_due.month - 1 + i, 12)
        db.add(LoanEmi(resource_id=r.id, due_on=date(y, m + 1, body.first_due.day), amount=body.amount))
    audit(db, user, "added a loan", "resource", r.id, months=body.months, amount=str(body.amount))
    announce(db, "dashboard")
    return {"months": body.months}


@router.post("/finance/subsidies", status_code=201)
def add_claim(body: ClaimIn, db: Session = Depends(get_db, scope="function"), user: User = Depends(owner)):
    r = owned(db, body.resource_id)
    s = SubsidyClaim(**body.model_dump(), status="documents", history=[{"status": "documents", "on": today().isoformat()}])
    db.add(s)
    db.flush()
    audit(db, user, "added a subsidy claim", "resource", r.id, scheme=s.scheme)
    return {"id": s.id}

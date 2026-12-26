"""Small helpers used by several services."""
from datetime import date, datetime, time, timedelta
from decimal import Decimal

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import TZ
from ..models import AuditLog, Setting, User


def today() -> date:
    return datetime.now(TZ).date()


def at(day: date, hour: float = 0) -> datetime:
    return datetime.combine(day, time(), TZ) + timedelta(hours=hour)


def get_or_404(db: Session, model, key, name: str):
    row = db.get(model, key)
    if row is None:
        raise HTTPException(404, f"{name} not found.")
    return row


def setting(db: Session, key: str) -> Decimal:
    return db.scalars(select(Setting.value).where(Setting.key == key)).one()


def audit(db: Session, user: User | None, action: str, entity: str, entity_id: int | None = None, **detail) -> None:
    db.add(AuditLog(user_id=user and user.id, action=action, entity=entity, entity_id=entity_id, detail=detail or None))

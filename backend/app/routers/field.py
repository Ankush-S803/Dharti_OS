"""The operator's phone. One endpoint takes everything, so online and offline work the same way."""
from decimal import Decimal
from typing import Annotated, Literal, Union

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from pydantic import AwareDatetime, BaseModel, Field as F, StringConstraints
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..models import SyncAction, User
from ..security import allow, office
from ..services import fieldwork

router = APIRouter(prefix="/api", tags=["Operator app"])
operator = allow("operator")
Meter = Annotated[Decimal, F(ge=0, le=99999, decimal_places=1)]


class Action(BaseModel):
    id: Annotated[str, StringConstraints(min_length=16, max_length=64)]      # made on the phone
    at: AwareDatetime


class Start(Action):
    type: Literal["start"]
    booking_id: int
    meter: Meter


class Pause(Action):
    type: Literal["pause"]
    booking_id: int
    reason: Literal["stuck", "rain", "breakdown", "farmer"]
    minutes: Annotated[int, F(ge=1, le=720)]


class Finish(Action):
    type: Literal["finish"]
    booking_id: int
    meter: Meter
    area: Annotated[Decimal, F(gt=0, le=200, decimal_places=2)]
    area_source: Literal["told", "gps"] = "told"
    photo: Annotated[str, StringConstraints(max_length=4_200_000)] | None = None


class Confirm(Action):
    type: Literal["confirm"]
    booking_id: int
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=60)]
    signature: Annotated[str, StringConstraints(max_length=1_000_000)]


class Diesel(Action):
    type: Literal["diesel"]
    resource_id: int
    booking_id: int | None = None
    litres: Annotated[Decimal, F(gt=0, le=400, decimal_places=2)]
    amount: Annotated[Decimal, F(ge=0, le=100000, decimal_places=2)]


class Breakdown(Action):
    type: Literal["breakdown"]
    resource_id: int
    booking_id: int | None = None
    note: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=300)]


class Batch(BaseModel):
    actions: Annotated[list[Annotated[Union[Start, Pause, Finish, Confirm, Diesel, Breakdown], F(discriminator="type")]], F(min_length=1, max_length=50)]


def run(db: Session, user: User, a) -> dict:
    match a.type:
        case "start": return fieldwork.start(db, user, a.booking_id, a.at, a.meter)
        case "pause": return fieldwork.pause(db, user, a.booking_id, a.reason, a.minutes)
        case "finish": return fieldwork.finish(db, user, a.booking_id, a.at, a.meter, a.area, a.area_source, a.photo)
        case "confirm": return fieldwork.confirm(db, user, a.booking_id, a.name, a.signature)
        case "diesel": return fieldwork.diesel(db, user, a.resource_id, a.booking_id, a.litres, a.amount, a.at)
        case "breakdown": return fieldwork.breakdown(db, user, a.resource_id, a.booking_id, a.note)


@router.get("/operator/jobs")
def jobs(db: Session = Depends(get_db, scope="function"), user: User = Depends(operator)):
    return {"operator": user.name, "jobs": fieldwork.jobs_for(db, user)}


@router.post("/sync")
def sync(body: Batch, db: Session = Depends(get_db, scope="function"), user: User = Depends(operator)):
    """Each action succeeds or fails alone. Sending the same action twice changes nothing."""
    out = []
    for a in body.actions:
        seen = db.get(SyncAction, a.id)
        if seen:
            ok = seen.user_id == user.id
            out.append({"id": a.id, "ok": ok, "repeat": True, "result": seen.result if ok else None, "error": None if ok else "This id is already used."})
            continue
        try:
            with db.begin_nested():
                result = run(db, user, a)
                db.add(SyncAction(id=a.id, user_id=user.id, result=result))
            out.append({"id": a.id, "ok": True, "repeat": False, "result": result, "error": None})
        except HTTPException as e:
            out.append({"id": a.id, "ok": False, "repeat": False, "result": None, "error": e.detail})
        except IntegrityError:
            out.append({"id": a.id, "ok": False, "repeat": False, "result": None, "error": "This was not saved. Check the numbers and try again."})
    return {"results": out}


@router.get("/files/{name}")
def picture(name: Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{32}\.(jpg|png|webp)$")], user: User = Depends(office)):
    path = settings.upload_dir / name
    if not path.is_file():
        raise HTTPException(404, "Picture not found.")
    return FileResponse(path, headers={"Cache-Control": "private, max-age=86400"})

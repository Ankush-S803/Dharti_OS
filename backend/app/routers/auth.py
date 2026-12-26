"""Sign up, sign in and sign out."""
import secrets
from datetime import timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..models import Farmer, LoginAttempt, Message, Otp, User, Village
from ..security import MAX_TRIES, current_user, end_session, hash_password, now, password_ok, sha, start_session, too_many_tries
from ..services.common import get_or_404

router = APIRouter(prefix="/api/auth", tags=["Sign in"])
Phone = Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^[6-9]\d{9}$")]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=60)]
Password = Annotated[str, StringConstraints(min_length=8, max_length=128)]


class Login(BaseModel):
    phone: Phone
    password: Annotated[str, StringConstraints(min_length=1, max_length=128)]


class SignUp(BaseModel):
    name: Name
    phone: Phone
    password: Password
    village_id: int


class Verify(BaseModel):
    phone: Phone
    code: Annotated[str, StringConstraints(pattern=r"^\d{6}$")]


class Demo(BaseModel):
    role: Literal["owner", "staff", "operator", "mechanic", "farmer"]


def me(u: User) -> dict:
    return {"id": u.id, "name": u.name, "phone": u.phone, "role": u.role, "farmer_id": u.farmer_id}


@router.get("/me")
def who(user: User = Depends(current_user)):
    return me(user)


@router.post("/login")
def login(body: Login, request: Request, response: Response, db: Session = Depends(get_db)):
    if too_many_tries(db, body.phone):
        raise HTTPException(429, "Too many wrong tries. Wait 15 minutes and try again.")
    user = db.scalar(select(User).where(User.phone == body.phone, User.active))
    if not password_ok(user and user.password_hash, body.password):
        db.add(LoginAttempt(phone=body.phone))
        db.commit()
        raise HTTPException(401, "Wrong mobile number or password.")
    db.execute(delete(LoginAttempt).where(LoginAttempt.phone == body.phone))
    return me(user) | start_session(db, request, response, user)


@router.post("/demo")
def demo(body: Demo, request: Request, response: Response, db: Session = Depends(get_db)):
    if not settings.demo_mode:
        raise HTTPException(404, "Demo accounts are switched off.")
    user = db.scalar(select(User).where(User.role == body.role, User.active).order_by(User.id).limit(1))
    if not user:
        raise HTTPException(404, "Load the sample data first.")
    return me(user) | start_session(db, request, response, user)


@router.post("/signup")
def signup(body: SignUp, db: Session = Depends(get_db)):
    """Farmers sign up with a mobile number. The code proves the number is theirs."""
    get_or_404(db, Village, body.village_id, "Village")
    if db.scalar(select(User.id).where(User.phone == body.phone)):
        raise HTTPException(409, "This number already has an account. Sign in instead.")
    code = f"{secrets.randbelow(10**6):06d}"
    db.merge(Otp(phone=body.phone, code_hash=sha(body.phone + code), attempts=0, expires_at=now() + timedelta(minutes=10),
                 payload={"name": body.name, "village_id": body.village_id, "password_hash": hash_password(body.password)}))
    db.add(Message(phone=body.phone, kind="code", body=f"धरती एग्री रेंटल्स: आपका कोड {code} है। 10 मिनट तक चलेगा।"))
    return {"sent": True, "demo_code": code if settings.demo_mode else None}


@router.post("/verify")
def verify(body: Verify, request: Request, response: Response, db: Session = Depends(get_db)):
    otp = db.scalar(select(Otp).where(Otp.phone == body.phone).with_for_update())
    if not otp and db.scalar(select(User.id).where(User.phone == body.phone)):         # weak signal: the first answer was lost on the way
        raise HTTPException(409, "Your account is ready. Sign in with your number and password.")
    if not otp or otp.expires_at < now() or otp.attempts >= MAX_TRIES:
        raise HTTPException(410, "This code has expired. Ask for a new one.")
    if not secrets.compare_digest(otp.code_hash, sha(body.phone + body.code)):
        otp.attempts += 1
        db.commit()
        raise HTTPException(422, "That code is not right. Check the message.")
    p = otp.payload
    farmer = db.scalar(select(Farmer).where(Farmer.phone == body.phone))       # already a customer: keep their history
    if not farmer:
        farmer = Farmer(name=p["name"], phone=body.phone, village_id=p["village_id"])
        db.add(farmer)
        db.flush()
    user = User(name=farmer.name, phone=body.phone, password_hash=p["password_hash"], role="farmer", farmer_id=farmer.id)
    db.add(user)
    db.delete(otp)
    db.flush()
    return me(user) | start_session(db, request, response, user)


@router.post("/logout")
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    end_session(db, request, response)
    return {"ok": True}

"""Sign up, sign in and sign out."""
import secrets
from datetime import timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy import delete, or_, select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..models import Farmer, LoginAttempt, Message, Otp, User, Village
from ..security import MAX_TRIES, current_user, end_session, hash_password, now, password_ok, sha, start_session, too_many_tries
from ..services import fresh
from ..services.common import get_or_404

router = APIRouter(prefix="/api/auth", tags=["Sign in"])
Phone = Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^[6-9]\d{9}$")]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=60)]
Password = Annotated[str, StringConstraints(min_length=8, max_length=128)]


class Login(BaseModel):
    login: Annotated[str, StringConstraints(strip_whitespace=True, to_upper=True, min_length=4, max_length=10, pattern=r"^[A-Za-z0-9]+$")]     # mobile number or login ID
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


class NewPassword(BaseModel):
    old: Annotated[str, StringConstraints(min_length=1, max_length=128)]
    new: Password


def me(u: User) -> dict:
    return {"id": u.id, "login_id": u.login_id, "name": u.name, "phone": u.phone, "role": u.role, "farmer_id": u.farmer_id}


@router.get("/me")
def who(user: User = Depends(current_user)):
    return me(user)


@router.post("/login")
def login(body: Login, request: Request, response: Response, db: Session = Depends(get_db, scope="function")):
    if too_many_tries(db, body.login):
        raise HTTPException(429, "Too many wrong tries. Wait 15 minutes and try again.")
    user = db.scalar(select(User).where(or_(User.phone == body.login, User.login_id == body.login), User.active))
    if not password_ok(user and user.password_hash, body.password):
        db.add(LoginAttempt(phone=body.login))
        db.commit()
        raise HTTPException(401, "Wrong mobile number, login ID or password.")
    db.execute(delete(LoginAttempt).where(LoginAttempt.phone == body.login))
    return me(user) | start_session(db, request, response, user)


@router.post("/demo")
def demo(body: Demo, request: Request, response: Response, db: Session = Depends(get_db, scope="function")):
    """One tap opens a sample person's account. A real business has no sample data, so this never works there."""
    user = db.scalar(select(User).where(User.role == body.role, User.active).order_by(User.id).limit(1)) if fresh.is_sample(db) else None
    if not user:
        raise HTTPException(404, "Demo accounts are switched off.")
    return me(user) | start_session(db, request, response, user)


@router.post("/password")
def change_password(body: NewPassword, db: Session = Depends(get_db, scope="function"), user: User = Depends(current_user)):
    if too_many_tries(db, user.phone):
        raise HTTPException(429, "Too many wrong tries. Wait 15 minutes and try again.")
    if not password_ok(user.password_hash, body.old):
        db.add(LoginAttempt(phone=user.phone))
        db.commit()
        raise HTTPException(422, "The old password is not right.")
    user.password_hash = hash_password(body.new)
    return {"ok": True}


@router.post("/signup")
def signup(body: SignUp, request: Request, response: Response, db: Session = Depends(get_db, scope="function")):
    """Farmers make their own account. When messages can reach the number, a code proves it is theirs.
    Without a message service, only a number we have never seen gets an account, so nobody can open another farmer's khata.
    """
    get_or_404(db, Village, body.village_id, "Village")
    if db.scalar(select(User.id).where(User.phone == body.phone)):
        raise HTTPException(409, "This number already has an account. Sign in instead.")
    p = {"name": body.name, "village_id": body.village_id, "password_hash": hash_password(body.password)}
    if not settings.reaches(body.phone):
        if db.scalar(select(Farmer.id).where(Farmer.phone == body.phone)):
            raise HTTPException(409, "This number is already a customer. Ask the office for your login.")
        user = _new_farmer(db, body.phone, p)
        return {"code_sent": False, **me(user), **start_session(db, request, response, user)}
    code = f"{secrets.randbelow(10**6):06d}"
    db.merge(Otp(phone=body.phone, code_hash=sha(body.phone + code), attempts=0, expires_at=now() + timedelta(minutes=10), payload=p))
    db.add(Message(phone=body.phone, kind="code", body=f"धरती एग्री रेंटल्स: आपका कोड {code} है। 10 मिनट तक चलेगा।"))
    return {"code_sent": True}


def _new_farmer(db: Session, phone: str, p: dict) -> User:
    farmer = db.scalar(select(Farmer).where(Farmer.phone == phone))            # already a customer: keep their history
    if not farmer:
        farmer = Farmer(name=p["name"], phone=phone, village_id=p["village_id"])
        db.add(farmer)
        db.flush()
    user = User(name=farmer.name, phone=phone, password_hash=p["password_hash"], role="farmer", farmer_id=farmer.id)
    db.add(user)
    db.flush()
    return user


@router.post("/verify")
def verify(body: Verify, request: Request, response: Response, db: Session = Depends(get_db, scope="function")):
    otp = db.scalar(select(Otp).where(Otp.phone == body.phone).with_for_update())
    if not otp and db.scalar(select(User.id).where(User.phone == body.phone)):         # weak signal: the first answer was lost on the way
        raise HTTPException(409, "Your account is ready. Sign in with your number and password.")
    if not otp or otp.expires_at < now() or otp.attempts >= MAX_TRIES:
        raise HTTPException(410, "This code has expired. Ask for a new one.")
    if not secrets.compare_digest(otp.code_hash, sha(body.phone + body.code)):
        otp.attempts += 1
        db.commit()
        raise HTTPException(422, "That code is not right. Check the message.")
    user = _new_farmer(db, body.phone, otp.payload)
    db.delete(otp)
    db.flush()
    return me(user) | start_session(db, request, response, user)


@router.post("/logout")
def logout(request: Request, response: Response, db: Session = Depends(get_db, scope="function")):
    end_session(db, request, response)
    return {"ok": True}

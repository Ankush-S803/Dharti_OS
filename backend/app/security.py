"""Passwords, login sessions and roles. Every permission is checked here, on the server."""
import hashlib
import secrets
from datetime import datetime, timedelta

from argon2 import PasswordHasher
from argon2.exceptions import Argon2Error, InvalidHashError
from fastapi import Depends, HTTPException, Request, Response
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from .config import TZ, settings
from .db import get_db
from .models import LoginAttempt, LoginSession, User

COOKIE = "dharti_session"
MAX_TRIES, TRY_WINDOW = 5, timedelta(minutes=15)
_hasher = PasswordHasher()
_DUMMY = _hasher.hash("nobody")        # so a wrong number takes as long as a wrong password


def now() -> datetime:
    return datetime.now(TZ)


def sha(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def password_ok(stored: str | None, password: str) -> bool:
    try:
        return _hasher.verify(stored or _DUMMY, password) and stored is not None
    except (Argon2Error, InvalidHashError):
        return False


def too_many_tries(db: Session, phone: str) -> bool:
    n = db.scalar(select(func.count()).select_from(LoginAttempt).where(LoginAttempt.phone == phone, LoginAttempt.at > now() - TRY_WINDOW))
    return n >= MAX_TRIES


def _token(request: Request) -> str:
    """Browsers send a cookie. The Android app sends the same secret in a header."""
    kind, _, value = request.headers.get("authorization", "").partition(" ")
    return value.strip() if kind.lower() == "bearer" else request.cookies.get(COOKIE, "")


def start_session(db: Session, request: Request, response: Response, user: User) -> dict:
    token = secrets.token_urlsafe(32)
    db.execute(delete(LoginSession).where(LoginSession.expires_at < now()))
    db.add(LoginSession(token_hash=sha(token), user_id=user.id, expires_at=now() + timedelta(hours=settings.session_hours)))
    if request.headers.get("x-dharti-app") == "1":         # scripts on a web page can never read the cookie; only the app gets the secret itself
        return {"token": token}
    response.set_cookie(COOKIE, token, max_age=settings.session_hours * 3600, httponly=True, samesite="lax", secure=settings.cookie_secure)
    return {}


def end_session(db: Session, request: Request, response: Response) -> None:
    db.execute(delete(LoginSession).where(LoginSession.token_hash == sha(_token(request))))
    response.delete_cookie(COOKIE)


def current_user(request: Request, db: Session = Depends(get_db, scope="function")) -> User:
    token = _token(request)
    row = token and db.get(LoginSession, sha(token))
    if not row or row.expires_at < now() or not row.user.active:
        raise HTTPException(401, "Please sign in.")
    return row.user


def allow(*roles: str):
    """The owner may do everything except act as a farmer or an operator in the field."""
    def check(user: User = Depends(current_user)) -> User:
        if user.role in roles or (user.role == "owner" and not set(roles) <= {"farmer", "operator"}):
            return user
        raise HTTPException(403, "Your account can't do this.")
    return check


office = allow("staff")
owner = allow("owner")
workshop = allow("staff", "mechanic")

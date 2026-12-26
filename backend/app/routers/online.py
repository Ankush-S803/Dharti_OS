"""Paying a bill online, messages from Razorpay and WhatsApp, and the Android app download."""
import hmac
import json
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, PlainTextResponse
from pydantic import BaseModel, Field as F, StringConstraints
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import SessionLocal, get_db
from ..models import Invoice, OnlinePayment
from ..services import calls, online, whatsapp
from ..services.common import get_or_404

router = APIRouter(prefix="/api", tags=["Online payment and WhatsApp"])
Token = Annotated[str, StringConstraints(min_length=20, max_length=48)]
OnlineId = Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{32}$")]


class Start(BaseModel):
    amount: Annotated[Decimal, F(gt=0, le=10_000_000, decimal_places=2)] | None = None      # empty means everything that is left


class Practice(BaseModel):
    result: Literal["paid", "failed"]


def out(o: OnlinePayment) -> dict:
    return {"id": o.id, "amount": o.amount, "status": o.status, "provider": o.provider, "url": o.url, "reference": o.reference,
            "bill": o.invoice.number, "token": o.invoice.token, "farmer": o.invoice.farmer.name}


@router.post("/public/bill/{token}/online", status_code=201)
def pay_online(token: Token, body: Start, db: Session = Depends(get_db, scope="function")):
    inv = db.scalar(select(Invoice).where(Invoice.token == token))
    if inv is None:
        raise HTTPException(404, "Bill not found. Check the link.")
    o = online.start(db, inv, body.amount)
    return {"id": o.id, "url": o.url, "provider": o.provider}


@router.get("/public/online/{online_id}")
def online_status(online_id: OnlineId, db: Session = Depends(get_db, scope="function")):
    return out(online.check(db, get_or_404(db, OnlinePayment, online_id, "Payment")))


@router.post("/public/online/{online_id}/practice")
def practice(online_id: OnlineId, body: Practice, db: Session = Depends(get_db, scope="function")):
    """Only for the practice page. A real Razorpay payment can never be finished here."""
    o = get_or_404(db, OnlinePayment, online_id, "Payment")
    if o.provider != "practice" or not settings.practice_payment:
        raise HTTPException(403, "This payment can only be finished on the payment page.")
    return out(online.finish(db, o.id, body.result == "paid", f"PRACTICE-{o.id[:8].upper()}"))


async def _signed_json(request: Request, check, header: str) -> dict:
    body = await request.body()
    if len(body) > 1_000_000 or not check(body, request.headers.get(header, "")):
        raise HTTPException(403, "Signature does not match.")
    try:
        event = json.loads(body)
    except ValueError as e:
        raise HTTPException(400, "Not valid JSON.") from e
    if not isinstance(event, dict):
        raise HTTPException(400, "Not valid JSON.")
    return event


def _save(work, event: dict) -> None:
    with SessionLocal.begin() as db:
        work(db, event)


@router.post("/webhooks/razorpay")
async def razorpay_webhook(request: Request):
    await run_in_threadpool(_save, online.webhook, await _signed_json(request, online.signed, "x-razorpay-signature"))
    return {"ok": True}


@router.get("/webhooks/whatsapp", response_class=PlainTextResponse)
def whatsapp_check(request: Request):
    """Meta calls this once when you save the webhook address."""
    q = request.query_params
    if not settings.whatsapp_verify_token or q.get("hub.mode") != "subscribe" or q.get("hub.verify_token") != settings.whatsapp_verify_token:
        raise HTTPException(403, "The verify token does not match.")
    return q.get("hub.challenge", "")[:200]


@router.post("/webhooks/whatsapp")
async def whatsapp_webhook(request: Request):
    await run_in_threadpool(_save, whatsapp.receive, await _signed_json(request, whatsapp.signed, "x-hub-signature-256"))
    return {"ok": True}


@router.api_route("/webhooks/call/{secret}", methods=["GET", "POST"])
async def call_webhook(secret: str, request: Request):
    """Exotel and Twilio call this address when someone rings. The secret in the address proves it is them."""
    if len(settings.call_secret) < 16 or not hmac.compare_digest(secret.encode(), settings.call_secret.encode()):
        raise HTTPException(403, "The address is not right.")
    said = dict(request.query_params)
    if request.method == "POST":
        said |= {k: v for k, v in (await request.form(max_fields=60, max_files=0)).items() if isinstance(v, str)}
    await run_in_threadpool(_save, calls.event, said)
    return PlainTextResponse("<Response></Response>", media_type="text/xml")          # an empty answer both services accept


@router.get("/public/app")
def app_info():
    """For the 'Get the app' page."""
    f = settings.apk_file
    return {"apk": f.is_file(), "size_mb": round(f.stat().st_size / 1e6, 1) if f.is_file() else None, "address": settings.public_url or None}


@router.get("/public/app/Dharti.apk")
def app_file():
    if not settings.apk_file.is_file():
        raise HTTPException(404, "The app file is not here yet.")
    return FileResponse(settings.apk_file, media_type="application/vnd.android.package-archive", filename="Dharti.apk")

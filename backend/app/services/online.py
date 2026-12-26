"""Online payment with Razorpay payment links. PRACTICE_PAYMENT=true gives testers a page where no money moves.

A payment is written in the khata only after the gateway itself confirms it, never because a browser says so.
"""
import hashlib
import hmac
import secrets
from datetime import timedelta
from decimal import Decimal

import httpx
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..models import Invoice, OnlinePayment, Payment
from ..security import now
from . import billing

API = "https://api.razorpay.com/v1"


def provider() -> str | None:
    if settings.razorpay_key_id and settings.razorpay_key_secret:
        return "razorpay"
    return "practice" if settings.practice_payment else None


def _ask(method: str, path: str, **kw) -> dict:
    try:
        r = httpx.request(method, API + path, auth=(settings.razorpay_key_id, settings.razorpay_key_secret), timeout=12, **kw)
        r.raise_for_status()
        return r.json()
    except (httpx.HTTPError, ValueError) as e:
        raise HTTPException(502, "The payment service is not answering. Try again, or pay by cash or UPI.") from e


def start(db: Session, inv: Invoice, amount: Decimal | None) -> OnlinePayment:
    kind, left = provider(), inv.total - inv.paid
    if kind is None:
        raise HTTPException(404, "Online payment is not switched on.")
    if left <= 0:
        raise HTTPException(409, "This bill is already paid.")
    amount = left if amount is None else amount
    if amount > left:
        raise HTTPException(422, f"Only ₹{left:,.2f} is left on this bill.")
    if amount < 1:
        raise HTTPException(422, "The smallest online payment is ₹1.")
    same = db.scalar(select(OnlinePayment).where(OnlinePayment.invoice_id == inv.id, OnlinePayment.amount == amount, OnlinePayment.provider == kind, OnlinePayment.status == "waiting",
                                                 OnlinePayment.created_at > now() - timedelta(hours=12)).order_by(OnlinePayment.created_at.desc()).limit(1))
    if same:                                                    # pressed again: open the same page, so nobody pays twice
        return same
    o = OnlinePayment(id=secrets.token_hex(16), invoice_id=inv.id, amount=amount, provider=kind, url="")
    if kind == "practice":
        o.url = f"/pay/{o.id}"
    else:
        body = {"amount": int(amount * 100), "currency": "INR", "reference_id": o.id, "description": f"Bill {inv.number}",
                "customer": {"name": inv.farmer.name, "contact": f"+91{inv.farmer.phone}"}, "notify": {"sms": False, "email": False}, "reminder_enable": False}
        if settings.public_url.startswith("https://"):
            body |= {"callback_url": f"{settings.public_url.rstrip('/')}/bill/{inv.token}", "callback_method": "get"}
        link = _ask("POST", "/payment_links", json=body)
        o.provider_id, o.url = link["id"], link["short_url"]
    db.add(o)
    db.flush()
    return o


def finish(db: Session, online_id: str, paid: bool, reference: str) -> OnlinePayment:
    """Safe to call many times: the row lock and the payment's own id let the money count only once."""
    o = db.scalar(select(OnlinePayment).where(OnlinePayment.id == online_id).with_for_update().execution_options(populate_existing=True))
    if o is None:
        raise HTTPException(404, "Payment not found.")
    if o.status == "paid" or (not paid and o.status == "failed"):
        return o
    o.status, o.reference, o.done_at = "paid" if paid else "failed", reference, now()
    if paid:
        inv = db.scalar(select(Invoice).where(Invoice.id == o.invoice_id).with_for_update().execution_options(populate_existing=True))
        part = min(o.amount, inv.total - inv.paid)              # the farmer may have paid cash while the payment page was open
        if part > 0:
            billing.pay(db, inv.id, part, "online", reference, f"online-{o.id}", None)
        if o.amount > part:
            billing.extra(db, inv, o.amount - part, reference)
    db.flush()
    return o


def check(db: Session, o: OnlinePayment) -> OnlinePayment:
    """Ask Razorpay directly. This works on a laptop too, where their webhook cannot reach us."""
    if o.provider != "razorpay" or o.status != "waiting" or not settings.razorpay_key_id:
        return o
    link = _ask("GET", f"/payment_links/{o.provider_id}")
    return _apply(db, o.id, link) or o


def _apply(db: Session, online_id: str, link: dict) -> OnlinePayment | None:
    if link.get("status") == "paid":
        done = next((p for p in link.get("payments") or [] if p.get("status") == "captured"), {})
        return finish(db, online_id, True, done.get("payment_id") or link["id"])
    if link.get("status") in ("cancelled", "expired"):
        return finish(db, online_id, False, link["id"])
    return None


def signed(body: bytes, signature: str) -> bool:
    if not settings.razorpay_webhook_secret:
        return False
    good = hmac.new(settings.razorpay_webhook_secret.encode(), body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(good.encode(), signature.encode())


def webhook(db: Session, event: dict) -> None:
    link = event.get("payload", {}).get("payment_link", {}).get("entity", {})
    o = db.scalar(select(OnlinePayment).where(OnlinePayment.provider_id == link.get("id"))) if link.get("id") else None
    if o:
        paid_with = event["payload"].get("payment", {}).get("entity", {}).get("id")
        _apply(db, o.id, {**link, "payments": [{"status": "captured", "payment_id": paid_with}] if paid_with else link.get("payments")})


def upi_link(inv: Invoice) -> str | None:
    """Opens PhonePe, Google Pay, Paytm or any UPI app with the amount filled in. Staff confirm it in their bank app."""
    from urllib.parse import quote
    left = inv.total - inv.paid
    if not settings.upi_id or left <= 0:
        return None
    return f"upi://pay?pa={quote(settings.upi_id, safe='@.-_')}&pn={quote(settings.upi_name)}&am={left:.2f}&cu=INR&tn={quote('Bill ' + inv.number.replace('/', '-'))}"

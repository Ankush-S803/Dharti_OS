"""Online payment, WhatsApp and the Android app's login. The outside services are replaced by small fakes."""
import hashlib
import hmac
import json
import threading
import uuid
from decimal import Decimal

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.config import settings
from app.db import SessionLocal
from app.models import Farmer, Invoice, KhataEntry, Message, OnlinePayment, Payment, Request
from app.services import billing, whatsapp
from app.services.money import Line

from conftest import PASSWORD, PHONES


def ok(r, code=200):
    assert r.status_code == code, r.text
    return r.json()


@pytest.fixture
def bill(client):
    """A new unpaid bill of ₹1,250.50."""
    client()
    with SessionLocal.begin() as db:
        farmer = db.scalars(select(Farmer).order_by(Farmer.id).offset(5)).first()
        inv = billing._create(db, farmer, [Line("Rotavator", Decimal("1"), "hour", Decimal("1250.50"), Decimal("1250.50"))], None, billing.today())
        return inv.id, inv.token


def state(bill_id):
    with SessionLocal() as db:
        inv = db.get(Invoice, bill_id)
        lines = db.scalar(select(func.coalesce(func.sum(KhataEntry.credit), 0)).where(KhataEntry.invoice_id == bill_id))
        return inv.paid, db.scalar(select(func.count()).select_from(Payment).where(Payment.invoice_id == bill_id)), lines


def test_practice_payment_pays_the_bill_once(client, bill):
    c, (bill_id, token) = client(), bill
    page = ok(c.get(f"/api/public/bill/{token}"))
    assert page["online"] == "practice" and page["upi_link"] is None
    started = ok(c.post(f"/api/public/bill/{token}/online", json={}), 201)
    assert ok(c.post(f"/api/public/bill/{token}/online", json={}), 201)["id"] == started["id"]          # pressed twice
    codes = []
    go = lambda: codes.append(TestClient(c.app).post(f"/api/public/online/{started['id']}/practice", json={"result": "paid"}).status_code)
    threads = [threading.Thread(target=go) for _ in range(4)]
    [t.start() for t in threads], [t.join() for t in threads]
    assert codes == [200] * 4
    assert state(bill_id) == (Decimal("1250.50"), 1, Decimal("1250.50"))
    assert ok(c.get(f"/api/public/online/{started['id']}"))["status"] == "paid"
    page = ok(c.get(f"/api/public/bill/{token}"))
    assert page["state"] == "paid" and page["online"] is None and page["payments"][0]["method"] == "online"
    assert c.post(f"/api/public/bill/{token}/online", json={}).status_code == 409


def test_failed_part_and_wrong_amounts(client, bill):
    c, (bill_id, token) = client(), bill
    for amount in (0, -5, 0.5, 1250.51, "10.999"):
        assert c.post(f"/api/public/bill/{token}/online", json={"amount": amount}).status_code == 422
    a = ok(c.post(f"/api/public/bill/{token}/online", json={"amount": 500}), 201)["id"]
    assert ok(c.post(f"/api/public/online/{a}/practice", json={"result": "failed"}))["status"] == "failed"
    assert state(bill_id)[0] == 0
    b = ok(c.post(f"/api/public/bill/{token}/online", json={"amount": 500}), 201)["id"]
    assert a != b
    ok(c.post(f"/api/public/online/{b}/practice", json={"result": "paid"}))
    assert state(bill_id)[0] == 500
    assert c.get("/api/public/online/" + "0" * 32).status_code == 404
    assert c.post(f"/api/public/bill/{'x' * 24}/online", json={}).status_code == 404


def test_cash_taken_while_the_payment_page_was_open_is_not_lost(client, bill):
    c, (bill_id, token) = client(), bill
    o = ok(c.post(f"/api/public/bill/{token}/online", json={}), 201)["id"]
    ok(client("staff").post(f"/api/bills/{bill_id}/pay", json={"amount": 1000, "method": "cash", "client_id": uuid.uuid4().hex}), 201)
    ok(c.post(f"/api/public/online/{o}/practice", json={"result": "paid"}))
    paid, count, khata = state(bill_id)
    assert (paid, count, khata) == (Decimal("1250.50"), 2, Decimal("2250.50"))         # the extra ₹1,000 is the farmer's credit


@pytest.fixture
def razorpay(monkeypatch):
    """Stands in for api.razorpay.com."""
    links = {}

    def fake(method, url, auth, timeout, json=None):
        assert auth == ("rzp_test_x", "secret")
        if method == "POST":
            link = {"id": f"plink_{uuid.uuid4().hex[:12]}", "short_url": "https://rzp.io/i/test", "status": "created", "sent": json}
            links[link["id"]] = link
        else:
            link = links[url.rsplit("/", 1)[1]]
        return httpx.Response(200, json=link, request=httpx.Request(method, url))
    monkeypatch.setattr("app.services.online.httpx.request", fake)
    monkeypatch.setattr(settings, "razorpay_key_id", "rzp_test_x")
    monkeypatch.setattr(settings, "razorpay_key_secret", "secret")
    monkeypatch.setattr(settings, "razorpay_webhook_secret", "hook")
    return links


def test_razorpay_link_and_status_check(client, bill, razorpay):
    c, (bill_id, token) = client(), bill
    o = ok(c.post(f"/api/public/bill/{token}/online", json={}), 201)
    assert o["url"] == "https://rzp.io/i/test"
    link = next(iter(razorpay.values()))
    assert link["sent"]["amount"] == 125050 and link["sent"]["reference_id"] == o["id"]                 # Razorpay counts in paise
    assert c.post(f"/api/public/online/{o['id']}/practice", json={"result": "paid"}).status_code == 403  # no free payments
    assert ok(c.get(f"/api/public/online/{o['id']}"))["status"] == "waiting"
    link |= {"status": "paid", "payments": [{"status": "captured", "payment_id": "pay_1"}]}
    assert ok(c.get(f"/api/public/online/{o['id']}"))["status"] == "paid"
    assert state(bill_id)[:2] == (Decimal("1250.50"), 1)


def test_razorpay_webhook_needs_a_true_signature(client, bill, razorpay):
    c, (bill_id, token) = client(), bill
    ok(c.post(f"/api/public/bill/{token}/online", json={}), 201)
    link = next(iter(razorpay.values()))
    body = json.dumps({"event": "payment_link.paid", "payload": {"payment_link": {"entity": {"id": link["id"], "status": "paid"}}, "payment": {"entity": {"id": "pay_2"}}}}).encode()
    sign = hmac.new(b"hook", body, hashlib.sha256).hexdigest()
    for bad in ("", "0" * 64, "é"):
        assert c.post("/api/webhooks/razorpay", content=body, headers={"x-razorpay-signature": bad.encode()}).status_code == 403
    assert state(bill_id)[0] == 0
    for _ in range(2):                                                                                 # Razorpay may send it twice
        ok(c.post("/api/webhooks/razorpay", content=body, headers={"x-razorpay-signature": sign}))
    assert state(bill_id)[:2] == (Decimal("1250.50"), 1)


def test_payment_service_down_gives_a_clear_answer(client, bill, razorpay, monkeypatch):
    def down(*a, **k):
        raise httpx.ConnectError("no network")
    monkeypatch.setattr("app.services.online.httpx.request", down)
    r = client().post(f"/api/public/bill/{bill[1]}/online", json={})
    assert r.status_code == 502 and "not answering" in r.json()["detail"]
    with SessionLocal() as db:
        assert not db.scalar(select(OnlinePayment.id).where(OnlinePayment.invoice_id == bill[0]))


def test_upi_qr_has_the_right_amount(client, bill, monkeypatch):
    monkeypatch.setattr(settings, "upi_id", "dharti@testbank")
    link = ok(client().get(f"/api/public/bill/{bill[1]}"))["upi_link"]
    assert link.startswith("upi://pay?pa=dharti@testbank&") and "am=1250.50" in link and "cu=INR" in link


# ---------- WhatsApp ----------
def incoming(client, value, secret=b"app-secret"):
    body = json.dumps({"object": "whatsapp_business_account", "entry": [{"changes": [{"field": "messages", "value": value}]}]}).encode()
    return client().post("/api/webhooks/whatsapp", content=body, headers={"x-hub-signature-256": "sha256=" + hmac.new(secret, body, hashlib.sha256).hexdigest()})


def test_whatsapp_message_becomes_a_request_once(client, monkeypatch):
    monkeypatch.setattr(settings, "whatsapp_app_secret", "app-secret")
    monkeypatch.setattr(settings, "whatsapp_verify_token", "my words")
    q = {"hub.mode": "subscribe", "hub.verify_token": "my words", "hub.challenge": "12345"}
    r = client().get("/api/webhooks/whatsapp", params=q)
    assert (r.status_code, r.text) == (200, "12345")
    assert client().get("/api/webhooks/whatsapp", params={**q, "hub.verify_token": "wrong"}).status_code == 403
    msg = {"from": "919876500099", "id": f"wamid.{uuid.uuid4().hex}", "type": "text", "text": {"body": "kal 5 bigha me gehu ke liye seed drill chahiye"}}
    assert incoming(client, {"messages": [msg]}, b"wrong").status_code == 403
    ok(incoming(client, {"messages": [msg]})), ok(incoming(client, {"messages": [msg]}))
    ok(incoming(client, {"messages": [{"from": "14155550100", "id": "wamid.us", "type": "text", "text": {"body": "hi"}}, {"from": "919876500099", "id": f"wamid.{uuid.uuid4().hex}", "type": "audio"}]}))
    with SessionLocal() as db:
        rows = db.scalars(select(Request).where(Request.phone == "9876500099").order_by(Request.id)).all()
    assert [r.channel for r in rows] == ["whatsapp"] * 2 and rows[1].raw_text == "[audio]"
    assert rows[0].parsed["service"] == "seed_drill" and rows[0].parsed["area_value"] == 5


def test_whatsapp_sending_retries_ticks_and_template(client, monkeypatch):
    client()
    for k, v in {"whatsapp_token": "t", "whatsapp_phone_id": "1", "whatsapp_allowed": "+91 9876500099", "whatsapp_app_secret": "app-secret", "whatsapp_template": "dharti_update"}.items():
        monkeypatch.setattr(settings, k, v)
    sent, answers = [], []

    def meta(request):
        sent.append(json.loads(request.content))
        return answers.pop(0)
    http = httpx.Client(transport=httpx.MockTransport(meta))
    m = Message(phone="9876500099", kind="booked", body="नमस्ते\nटोकन 5", status="queued")
    answers += [httpx.Response(503)]
    whatsapp.deliver(m, http)
    assert m.status == "queued" and m.tries == 1 and m.next_try_at                                      # busy: try again later
    answers += [httpx.Response(400, json={"error": {"code": 131047, "message": "Re-engagement message"}}), httpx.Response(200, json={"messages": [{"id": "wamid.out"}]})]
    whatsapp.deliver(m, http)
    assert m.status == "sent" and sent[-1]["type"] == "template" and "\n" not in sent[-1]["template"]["components"][0]["parameters"][0]["text"]
    answers += [httpx.Response(401, json={"error": {"code": 190, "message": "Token expired"}})]
    bad = Message(phone="9876500099", kind="booked", body="x", status="queued")
    whatsapp.deliver(bad, http)
    assert bad.status == "failed" and bad.error == "Token expired"
    other, before = Message(phone="6000000001", kind="booked", body="x", status="queued"), len(sent)
    whatsapp.deliver(other, http)
    assert other.channel == "simulator" and len(sent) == before                                         # sample farmers never get a real message
    with SessionLocal.begin() as db:
        db.add(m)
    for s in ("read", "delivered"):                                                                     # ticks can arrive in the wrong order
        ok(incoming(client, {"statuses": [{"id": "wamid.out", "status": s}]}))
    with SessionLocal() as db:
        assert db.scalar(select(Message.status).where(Message.provider_id == "wamid.out")) == "read"


# ---------- Android app ----------
def test_the_app_signs_in_with_a_token_and_browsers_never_see_it(client, app):
    who = {"login": PHONES["operator"], "password": PASSWORD}
    web = TestClient(app).post("/api/auth/login", json=who)
    assert "token" not in web.json() and "httponly" in web.headers["set-cookie"].lower()
    phone = TestClient(app)
    r = phone.post("/api/auth/login", json=who, headers={"X-Dharti-App": "1"})
    token = ok(r)["token"]
    assert "set-cookie" not in r.headers
    auth = {"Authorization": f"Bearer {token}"}
    assert phone.get("/api/auth/me").status_code == 401
    assert ok(phone.get("/api/auth/me", headers=auth))["role"] == "operator"
    ok(phone.get("/api/operator/jobs", headers=auth))
    assert phone.get("/api/dashboard", headers=auth).status_code == 403
    ok(phone.post("/api/auth/logout", json={}, headers=auth))
    assert phone.get("/api/auth/me", headers=auth).status_code == 401


def test_app_download(client, tmp_path, monkeypatch):
    f = tmp_path / "Dharti.apk"
    monkeypatch.setattr(settings, "apk_file", f)
    assert ok(client().get("/api/public/app"))["apk"] is False
    assert client().get("/api/public/app/Dharti.apk").status_code == 404
    f.write_bytes(b"PK" + b"0" * 100)
    assert ok(client().get("/api/public/app"))["apk"] is True
    assert client().get("/api/public/app/Dharti.apk").headers["content-type"] == "application/vnd.android.package-archive"

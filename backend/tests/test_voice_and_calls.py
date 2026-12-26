"""Voice notes, missed calls and fresh sample dates. The outside services are replaced by small fakes."""
import base64
import uuid
from datetime import timedelta
from pathlib import Path

import httpx
import pytest
from sqlalchemy import func, select, text

from app import seed
from app.config import settings
from app.db import SessionLocal
from app.models import Allocation, Booking, Message, Request, Setting, ToolLoan
from app.security import now
from app.services import calls, fresh, speech, voice
from app.services.common import today

from test_online import incoming, ok

OGG = (Path(__file__).parent / "voice/hindi.ogg").read_bytes()
SAID = "अमेरिकी राष्ट्रपति जॉर्ज डब्ल्यू बुश ने घोषणा का स्वागत किया"
needs_model = pytest.mark.skipif(not speech.ready(), reason="The speech model is not on this computer. Run setup.ps1.")


def data(raw):
    return "data:audio/ogg;base64," + base64.b64encode(raw).decode()


def row(phone):
    with SessionLocal() as db:
        return db.scalars(select(Request).where(Request.phone == phone).order_by(Request.id.desc())).first()


def listen(http=None):
    while voice.next_one(http):
        pass


@needs_model
def test_a_recording_becomes_words_and_can_be_played(client):
    c = client("staff")
    made = ok(c.post("/api/requests/voice", json={"phone": "9876500201", "audio": data(OGG)}), 201)
    listen()
    shown = next(r for r in ok(c.get("/api/requests?status=new"))["rows"] if r["id"] == made["id"])
    assert shown["voice"] == "heard" and shown["audio"] and shown["text"] == SAID and shown["read"]["service"]
    r = c.get(f"/api/requests/{made['id']}/audio")
    assert r.content == OGG and r.headers["content-type"] == "audio/ogg"
    assert client("farmer").get(f"/api/requests/{made['id']}/audio").status_code == 403


def test_bad_recordings_are_refused(client):
    c = client("staff")
    for raw in (b"hello", b"", b"OggS" + b"\0" * 400, b"\xff\xd8\xff" + b"\0" * 100):
        assert c.post("/api/requests/voice", json={"phone": "9876500202", "audio": data(raw)}).status_code == 422
    assert c.post("/api/requests/voice", json={"phone": "9876500202", "audio": data(b"x" * 5_000_001)}).status_code == 422
    assert c.post("/api/requests/voice", json={"phone": "9876500202", "audio": "%%%"}).status_code == 422
    assert c.get("/api/requests/999999/audio").status_code == 404
    assert row("9876500202") is None


def test_without_the_speech_model_staff_can_still_play_it(client, monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "speech_model", tmp_path)
    made = ok(client("staff").post("/api/requests/voice", json={"phone": "9876500203", "audio": data(OGG)}), 201)
    listen()
    assert row("9876500203").voice_state == "no_model"
    assert client("staff").get(f"/api/requests/{made['id']}/audio").status_code == 200


@needs_model
def test_whatsapp_voice_note_is_fetched_and_heard(client, monkeypatch):
    monkeypatch.setattr(settings, "whatsapp_app_secret", "app-secret")
    monkeypatch.setattr(settings, "whatsapp_token", "secret-token")
    msg = {"from": "919876500204", "id": f"wamid.{uuid.uuid4().hex}", "type": "audio", "audio": {"id": "1234567890", "voice": True}}
    ok(incoming(client, {"messages": [msg]})), ok(incoming(client, {"messages": [msg]}))
    seen, link = [], ["https://evil.example/x"]

    def meta(request):
        seen.append((request.url.host, request.headers.get("authorization")))
        return httpx.Response(200, json={"url": link[0]}) if request.url.host == "graph.facebook.com" else httpx.Response(200, content=OGG)
    http = httpx.Client(transport=httpx.MockTransport(meta))
    listen(http)
    assert [h for h, _ in seen] == ["graph.facebook.com"] and row("9876500204").voice_state == "waiting"          # the key went nowhere else; it tries again later
    link[0] = "https://lookaside.fbsbx.com/whatsapp/1"
    with SessionLocal.begin() as db:
        db.execute(text("UPDATE request SET voice_next_at = now() WHERE phone = '9876500204'"))
    listen(http)
    r = row("9876500204")
    assert seen[-1] == ("lookaside.fbsbx.com", "Bearer secret-token")
    assert (r.channel, r.voice_state, r.raw_text) == ("voice", "heard", SAID)


def test_a_broken_link_gives_up_in_the_end(client, monkeypatch):
    client()
    with SessionLocal.begin() as db:
        db.add(Request(channel="voice", phone="9876500205", media="12345", voice_state="waiting"))
    http = httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(500)))
    for _ in range(voice.MAX_TRIES):
        with SessionLocal.begin() as db:
            db.execute(text("UPDATE request SET voice_next_at = NULL WHERE phone = '9876500205'"))
        listen(http)
    assert row("9876500205").voice_state == "failed"


def test_rude_mishearings_are_never_shown():
    assert speech.farm_words("मुझे पाँच एकड़ खेत चुदवाना है फ्रैक्चर भेजो") == "मुझे पाँच एकड़ खेत जुतवाना है ट्रैक्टर भेजो"
    assert speech.farm_words("खेत की चुदाई") == "खेत की जुताई" and speech.farm_words("चुनाव चौदह") == "चुनाव चौदह"


@pytest.mark.parametrize("written, phone", [("+91 98260 12345", "9826012345"), ("09826012345", "9826012345"), ("9826012345", "9826012345"), ("00919826012345", "9826012345"), ("+14155550100", None), ("", None), ("Private", None), ("0522 400 123", None)])
def test_phone_numbers(written, phone):
    assert calls.indian(written) == phone


def test_missed_calls_from_the_office_phone(client):
    c, at = client("staff"), now().isoformat()
    one = {"id": f"{uuid.uuid4().int % 10**13}-7", "number": "+919876500206", "at": at}
    assert ok(c.post("/api/requests/calls", json={"calls": [one, {**one, "id": "1111111-8", "number": "Private"}]}), 201)["new"] == 1
    assert ok(c.post("/api/requests/calls", json={"calls": [one]}), 201)["new"] == 0                    # sent twice
    assert ok(c.post("/api/requests/calls", json={"calls": [{**one, "id": "2222222-9"}]}), 201)["new"] == 0          # rang again a minute later
    r = row("9876500206")
    assert r.channel == "missed_call" and r.status == "new"
    with SessionLocal() as db:
        assert db.scalar(select(func.count()).select_from(Message).where(Message.phone == "9876500206")) == 1
    ok(c.post(f"/api/requests/{r.id}/close", json={}))
    assert ok(c.post("/api/requests/calls", json={"calls": [{**one, "id": "3333333-9"}]}), 201)["new"] == 1          # already called back, so this is a new one
    assert client("farmer").post("/api/requests/calls", json={"calls": [one]}).status_code == 403


def test_call_service_webhook(client, monkeypatch):
    c, secret = client(), "a-long-secret-1234"
    url = f"/api/webhooks/call/{secret}"
    assert c.get(url).status_code == 403                                                                # off until a secret is set
    monkeypatch.setattr(settings, "call_secret", secret)
    assert c.get("/api/webhooks/call/wrong").status_code == 403
    exotel = {"CallSid": uuid.uuid4().hex, "CallFrom": "09876500207", "CallType": "call-attempt", "Direction": "incoming"}
    for _ in range(2):
        assert "<Response>" in c.get(url, params=exotel).text
    twilio = {"CallSid": uuid.uuid4().hex, "From": "+919876500208", "CallStatus": "no-answer", "Direction": "inbound"}
    assert c.post(url, data=twilio).status_code == 200
    for more in ({"CallStatus": "completed"}, {"CallStatus": "ringing"}, {"CallStatus": "no-answer", "Direction": "outbound-api"}, {"CallStatus": "no-answer", "From": "+14155550100"}):
        assert c.post(url, data={**twilio, "CallSid": uuid.uuid4().hex, "From": "+919876500209", **more}).status_code == 200
    with SessionLocal() as db:
        assert db.scalar(select(func.count()).select_from(Request).where(Request.phone.in_(["9876500207", "9876500208"]), Request.channel == "missed_call")) == 2
    assert row("9876500209") is None


@needs_model
def test_a_message_left_after_the_beep(client, monkeypatch):
    monkeypatch.setattr(settings, "call_secret", "a-long-secret-1234")
    url, sid = "/api/webhooks/call/a-long-secret-1234", uuid.uuid4().hex
    say = {"CallSid": sid, "From": "+919876500210", "CallStatus": "no-answer", "Direction": "inbound"}
    client().post(url, data=say)
    client().post(url, data={**say, "CallStatus": "completed", "RecordingUrl": "https://evil.example/a.mp3"})
    assert row("9876500210").media is None
    client().post(url, data={**say, "CallStatus": "completed", "RecordingUrl": "https://recordings.exotel.com/a.mp3"})
    listen(httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(200, content=OGG))))
    with SessionLocal() as db:
        got = db.scalars(select(Request).where(Request.phone == "9876500210")).all()
    assert len(got) == 1 and got[0].channel == "voice" and got[0].raw_text == SAID


@pytest.mark.parametrize("link, good", [("https://api.exotel.com/a", True), ("https://exotel.com/a", True), ("http://api.exotel.com/a", False), ("https://exotel.com.evil.io/a", False), ("https://notexotel.com/a", False), ("https://127.0.0.1/a", False), ("https://exotel.com:8443/a", False), ("https://exotel.com@evil.io/a", False)])
def test_recordings_only_come_from_the_call_service(link, good):
    assert calls.allowed(link) is good


def test_sample_dates_move_forward_and_real_data_never_does(client):
    client()
    with SessionLocal() as db:
        assert fresh.roll(db) == 0                                                                      # no mark: a real business
        db.add(Setting(key=fresh.MARK, value=today().toordinal() - 3, label="x", unit="hidden"))
        db.flush()
        def jobs():
            db.expire_all()
            return {b.id: (b.planned_start, b.wanted_on, b.ticket_no) for b in db.scalars(select(Booking).where(Booking.status == "scheduled"))}
        held = lambda: {a.id: a.during.lower for a in db.scalars(select(Allocation).join(Booking).where(Booking.status == "scheduled", Allocation.status == "held"))}
        loans = {x.id: x.due_on for x in db.scalars(select(ToolLoan).where(ToolLoan.returned_on.is_(None)))}
        before, slots, on = jobs(), held(), timedelta(days=3)
        assert fresh.roll(db) == 3
        after, slots_after = jobs(), held()
        assert after == {k: (s + on, w + on, t) for k, (s, w, t) in before.items()}
        assert slots_after == {k: v + on for k, v in slots.items()}
        assert {x.id: x.due_on for x in db.scalars(select(ToolLoan).where(ToolLoan.returned_on.is_(None)))} == {k: v + on for k, v in loans.items()}
        assert fresh.roll(db) == 0                                                                      # only once a day
        db.rollback()


def test_the_hidden_mark_is_not_a_setting(client):
    with SessionLocal.begin() as db:
        fresh.mark(db)
    try:
        assert all(s["key"] != fresh.MARK for s in ok(client("owner").get("/api/team"))["settings"])
        assert client("owner").put(f"/api/settings/{fresh.MARK}", json={"value": 1}).status_code == 404
    finally:
        with SessionLocal.begin() as db:
            db.delete(db.get(Setting, fresh.MARK))

"""Hindi messages to farmers. Saved in the same transaction as the change, then sent by the worker."""
from datetime import datetime
from decimal import Decimal

from sqlalchemy.orm import Session

from ..config import TZ
from ..models import Booking, Farmer, Invoice, Message, Request, ToolLoan

SIGN = "— धरती एग्री रेंटल्स"
MONTHS = ["जनवरी", "फ़रवरी", "मार्च", "अप्रैल", "मई", "जून", "जुलाई", "अगस्त", "सितंबर", "अक्टूबर", "नवंबर", "दिसंबर"]


def day(d) -> str:
    return f"{d.day} {MONTHS[d.month - 1]}"


def clock(t: datetime) -> str:
    t = t.astimezone(TZ)
    part = "सुबह" if t.hour < 12 else "दोपहर" if t.hour < 16 else "शाम"
    return f"{day(t)}, {part} {t.hour % 12 or 12}:{t.minute:02d} बजे"


def num(v: Decimal) -> str:
    return f"{v:,.2f}".rstrip("0").rstrip(".")


def rs(v: Decimal) -> str:
    """Rupees the Indian way: 1,24,800 or 4,207.50."""
    whole, paise = f"{v:.2f}".split(".")
    head, tail = whole[:-3], whole[-3:]
    while head:
        head, tail = head[:-2], f"{head[-2:]},{tail}"
    return tail + (f".{paise}" if paise != "00" else "")


def send(db: Session, farmer: Farmer, kind: str, body: str) -> None:
    first = farmer.name.split()[0]
    db.add(Message(farmer_id=farmer.id, phone=farmer.phone, kind=kind, body=f"नमस्ते {first} जी, {body}\n{SIGN}"))


SLOTS = {"morning": ", सुबह 6 से 10 बजे", "midday": ", सुबह 10 से दोपहर 2 बजे", "afternoon": ", दोपहर 2 से शाम 6 बजे"}
NO_MACHINE = "अभी कोई मशीन खाली नहीं है। मशीन खाली होते ही हम आपको फोन करेंगे।"


def booked(db: Session, b: Booking) -> None:
    send(db, b.farmer, "booked", f"आपकी {b.service.name_hi} बुकिंग मिल गई है। टोकन {b.ticket_no}। दिन: {day(b.wanted_on)}{SLOTS.get(b.slot, '')}। खेत: {num(b.area_acres)} एकड़। समय तय होते ही हम बताएँगे।")


def scheduled(db: Session, b: Booking) -> None:
    send(db, b.farmer, "scheduled", f"आपकी {b.service.name_hi} बुकिंग पक्की है। टोकन {b.ticket_no}, {clock(b.planned_start)}। खेत: {num(b.area_acres)} एकड़।")


def moved(db: Session, b: Booking) -> None:
    send(db, b.farmer, "moved", f"आपकी {b.service.name_hi} का नया समय {clock(b.planned_start)} है। टोकन {b.ticket_no} वही रहेगा।")


def delayed(db: Session, b: Booking, why: str) -> None:
    reason = {"rain": "बारिश के कारण", "breakdown": "मशीन खराब होने के कारण"}[why]
    send(db, b.farmer, "delayed", f"{reason} आपके काम में देर होगी। आपका टोकन {b.ticket_no} सुरक्षित है। नया समय जल्द बताएँगे।")


def cancelled(db: Session, b: Booking) -> None:
    send(db, b.farmer, "cancelled", f"आपकी {b.service.name_hi} बुकिंग (टोकन {b.ticket_no}) रद्द कर दी गई है।" + (f" {b.cancel_note}" if b.cancel_note else ""))


def request_closed(db: Session, r: Request) -> None:
    """Someone who called may not be a saved farmer yet, so this goes to the number."""
    name = f" {r.farmer.name.split()[0]} जी" if r.farmer else ""
    db.add(Message(farmer_id=r.farmer_id, phone=r.phone, kind="cancelled", body=f"नमस्ते{name}, {r.close_note}\n{SIGN}"))


def billed(db: Session, inv: Invoice) -> None:
    send(db, inv.farmer, "bill", f"बिल {inv.number}: ₹{rs(inv.total)}। {day(inv.due_on)} तक नकद या UPI से दे सकते हैं।")


def reminder(db: Session, inv: Invoice) -> None:
    send(db, inv.farmer, "reminder", f"बिल {inv.number} के ₹{rs(inv.total - inv.paid)} बाकी हैं। सुविधा हो तो नकद या UPI से जमा कर दें।")


def paid(db: Session, inv: Invoice, amount: Decimal) -> None:
    left = inv.total - inv.paid
    send(db, inv.farmer, "paid", f"₹{rs(amount)} मिल गए। " + (f"बाकी ₹{rs(left)}।" if left else "पूरा भुगतान हो गया, धन्यवाद।"))


def tool_late(db: Session, loan: ToolLoan, late: int) -> None:
    send(db, loan.farmer, "tool_late", f"{loan.tool.code} {late} दिन देर से है। कृपया लौटा दें, रोज़ ₹{rs(loan.day_rate)} जुड़ रहे हैं।")


def straw_reaper(db: Session, b: Booking) -> None:
    send(db, b.farmer, "straw", "कटाई पूरी हुई। नरवाई न जलाएँ: इससे एक साल की किसान सम्मान निधि और MSP रुक सकती है। भूसा बनाने के लिए स्ट्रॉ रीपर बुक करें।")

"""Bills, payments and the khata (credit book)."""
import secrets
from datetime import date, timedelta
from decimal import Decimal

from fastapi import HTTPException
from sqlalchemy import func, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..models import Farmer, Invoice, InvoiceLine, JobLog, KhataEntry, Payment, ToolLoan, User, invoice_seq
from . import messages
from ..security import now
from .common import at, audit, setting, today
from .events import announce
from .money import Line, ToolReturn, billable_hours, job_lines, rupees

HOW = {"cash": "Cash", "upi": "UPI", "online": "Online payment"}


def _create(db: Session, farmer: Farmer, lines: list[Line], booking_id: int | None, issued: date) -> Invoice:
    due = issued + timedelta(days=int(setting(db, "bill_due_days")))
    if farmer.crop_sale_on and farmer.crop_sale_on > due:       # many farmers pay after selling the crop
        due = farmer.crop_sale_on
    inv = Invoice(number=f"DH/{issued.year}/{db.scalar(invoice_seq):05d}", token=secrets.token_urlsafe(18), farmer_id=farmer.id, booking_id=booking_id,
                  issued_on=issued, due_on=due, total=sum((x.amount for x in lines), Decimal(0)), farmer=farmer, paid=Decimal(0))
    inv.lines = [InvoiceLine(description=x.description, qty=x.qty, unit=x.unit, rate=x.rate, amount=x.amount) for x in lines]
    db.add(inv)
    db.flush()
    if inv.total > 0:
        db.add(KhataEntry(farmer_id=farmer.id, debit=inv.total, credit=Decimal(0), note=f"Bill {inv.number}", invoice_id=inv.id, at=at(issued, 18) if issued < today() else now()))
    messages.billed(db, inv)
    announce(db, "bills", "dashboard", "messages")
    return inv


def make_bill(db: Session, job: JobLog, issued: date | None = None) -> Invoice:
    """The bill is worked out from the field record, never typed in."""
    b, s, f = job.booking, job.booking.service, job.booking.farmer
    if s.unit == "hour":
        qty = billable_hours(job.meter_start, job.meter_end, sum(p.minutes for p in job.pauses if not p.billable))
    else:
        qty = job.area_acres
    lines = job_lines(f"{s.name}, {b.field.name} ({f.village.name})", s.unit, s.rate, qty, f.group and f.group.name, f.group.discount_pct if f.group else Decimal(0))
    return _create(db, f, lines, b.id, issued or today())


def make_tool_bill(db: Session, loan: ToolLoan, r: ToolReturn, issued: date | None = None) -> Invoice:
    late = f", {r.late_days} late" if r.late_days else ""
    lines = [Line(f"{loan.tool.code} rent ({r.days} days{late})", Decimal(r.days), "day", loan.day_rate, r.rent)]
    if r.extra_damage:
        lines.append(Line("Damage above the deposit", Decimal(1), "item", r.extra_damage, r.extra_damage))
    return _create(db, loan.farmer, lines, None, issued or today())


def pay(db: Session, invoice_id: int, amount: Decimal, method: str, reference: str | None, client_id: str, user: User | None) -> Payment:
    inv = db.scalar(select(Invoice).where(Invoice.id == invoice_id).with_for_update())
    if inv is None:
        raise HTTPException(404, "Bill not found.")
    if old := db.scalar(select(Payment).where(Payment.client_id == client_id)):
        return old                                             # the button was pressed twice
    left = inv.total - inv.paid
    if amount > left:
        raise HTTPException(422, f"Only ₹{left:,.2f} is left on this bill.")
    p = Payment(client_id=client_id, invoice_id=inv.id, amount=rupees(amount), method=method, reference=reference, received_by=user and user.id)
    db.add(p)
    inv.paid += p.amount
    try:
        db.flush()
    except IntegrityError as e:
        raise HTTPException(409, "This payment is already saved.") from e
    db.add(KhataEntry(farmer_id=inv.farmer_id, debit=Decimal(0), credit=p.amount, note=f"{HOW[method]} for {inv.number}", invoice_id=inv.id, payment_id=p.id))
    messages.paid(db, inv, p.amount)
    audit(db, user, "received a payment", "invoice", inv.id, amount=str(p.amount), method=method)
    announce(db, "bills", "dashboard", "messages")
    return p


def balance(db: Session, farmer_id: int) -> Decimal:
    return db.scalar(select(func.coalesce(func.sum(KhataEntry.debit - KhataEntry.credit), 0)).where(KhataEntry.farmer_id == farmer_id))


def extra(db: Session, inv: Invoice, amount: Decimal, reference: str) -> None:
    """Money that came in for a bill already paid. It stays in the khata as the farmer's credit, never lost."""
    db.add(KhataEntry(farmer_id=inv.farmer_id, debit=Decimal(0), credit=amount, note=f"Extra paid online for {inv.number}, credit for next time", invoice_id=inv.id))
    audit(db, None, "got extra money online", "invoice", inv.id, amount=str(amount), reference=reference)


def remind(db: Session, inv: Invoice) -> None:
    if inv.paid >= inv.total:
        raise HTTPException(409, "This bill is already paid.")
    if inv.last_reminded_on == today():
        raise HTTPException(409, "A reminder was already sent today.")
    inv.last_reminded_on = today()
    messages.reminder(db, inv)
    announce(db, "messages", "bills")


def daily_reminders(db: Session) -> int:
    """Once a day: unpaid bills past their date, at most once a week each, and late tools."""
    week_ago = today() - timedelta(days=7)
    if not db.scalar(text("SELECT pg_try_advisory_xact_lock(7711)")):
        return 0
    bills = db.scalars(select(Invoice).where(Invoice.paid < Invoice.total, Invoice.due_on < today(), func.coalesce(Invoice.last_reminded_on, date(2000, 1, 1)) <= week_ago).limit(200)).all()
    for inv in bills:
        remind(db, inv)
    return len(bills)

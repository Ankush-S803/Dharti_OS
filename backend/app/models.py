"""Every table in Dharti OS."""
from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal

from geoalchemy2 import Geography
from sqlalchemy import (BigInteger, Boolean, CheckConstraint, Computed, Date, DateTime, ForeignKey, Identity,
                        Index, Integer, Numeric, Sequence, String, Text, func, text)
from sqlalchemy.dialects.postgresql import JSONB, TSTZRANGE, ExcludeConstraint, Range
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

Money = Numeric(12, 2)


class Base(DeclarativeBase):
    type_annotation_map = {
        datetime: DateTime(timezone=True), Decimal: Money, str: Text, dict: JSONB, list: JSONB,
    }


def pk() -> Mapped[int]:
    return mapped_column(BigInteger, Identity(always=False), primary_key=True)


def fk(target: str, **kw) -> Mapped[int]:
    return mapped_column(ForeignKey(target), index=True, **kw)


def now_col() -> Mapped[datetime]:
    return mapped_column(server_default=func.now())


# ---------- people ----------
LOGIN_ID = ("CASE role WHEN 'owner' THEN 'OWN' WHEN 'staff' THEN 'OFF' WHEN 'operator' THEN 'OPR' WHEN 'mechanic' THEN 'MEC' ELSE 'FRM' END "
            "|| CASE WHEN id < 1000 THEN right('000' || id::text, 3) ELSE id::text END")


class User(Base):
    __tablename__ = "app_user"
    id: Mapped[int] = pk()
    login_id: Mapped[str] = mapped_column(Text, Computed(LOGIN_ID, persisted=True), unique=True)     # OWN001, OFF002, OPR003: made by the database
    name: Mapped[str]
    phone: Mapped[str] = mapped_column(String(10), unique=True)
    password_hash: Mapped[str]
    role: Mapped[str]
    active: Mapped[bool] = mapped_column(server_default=text("true"))
    farmer_id: Mapped[int | None] = mapped_column(ForeignKey("farmer.id"), unique=True)
    resource_id: Mapped[int | None] = mapped_column(ForeignKey("resource.id"), unique=True)
    created_at: Mapped[datetime] = now_col()
    __table_args__ = (
        CheckConstraint("role IN ('owner','staff','operator','mechanic','farmer')", name="ck_user_role"),
        CheckConstraint("phone ~ '^[6-9][0-9]{9}$'", name="ck_user_phone"),
    )


class LoginSession(Base):
    __tablename__ = "login_session"
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[int] = fk("app_user.id")
    expires_at: Mapped[datetime]
    user: Mapped[User] = relationship()


class Otp(Base):
    __tablename__ = "otp"
    phone: Mapped[str] = mapped_column(String(10), primary_key=True)
    code_hash: Mapped[str] = mapped_column(String(64))
    payload: Mapped[dict]
    attempts: Mapped[int] = mapped_column(server_default=text("0"))
    expires_at: Mapped[datetime]


class LoginAttempt(Base):
    __tablename__ = "login_attempt"
    id: Mapped[int] = pk()
    phone: Mapped[str] = mapped_column(String(10), index=True)
    at: Mapped[datetime] = now_col()


class Village(Base):
    __tablename__ = "village"
    id: Mapped[int] = pk()
    name: Mapped[str] = mapped_column(Text, unique=True)
    name_hi: Mapped[str]
    lat: Mapped[float]
    lng: Mapped[float]
    acres_per_bigha: Mapped[Decimal] = mapped_column(Numeric(6, 4))
    __table_args__ = (CheckConstraint("acres_per_bigha > 0 AND acres_per_bigha < 2", name="ck_bigha"),)


class FarmerGroup(Base):
    __tablename__ = "farmer_group"
    id: Mapped[int] = pk()
    name: Mapped[str] = mapped_column(Text, unique=True)
    leader: Mapped[str]


class Farmer(Base):
    __tablename__ = "farmer"
    id: Mapped[int] = pk()
    name: Mapped[str]
    phone: Mapped[str] = mapped_column(String(10), unique=True)
    village_id: Mapped[int] = fk("village.id")
    group_id: Mapped[int | None] = mapped_column(ForeignKey("farmer_group.id"), index=True)
    crop_sale_on: Mapped[date | None]
    created_at: Mapped[datetime] = now_col()
    village: Mapped[Village] = relationship()
    group: Mapped[FarmerGroup | None] = relationship()
    fields: Mapped[list[Field]] = relationship(back_populates="farmer", order_by="Field.id")
    __table_args__ = (CheckConstraint("phone ~ '^[6-9][0-9]{9}$'", name="ck_farmer_phone"),)


class Field(Base):
    __tablename__ = "field"
    id: Mapped[int] = pk()
    farmer_id: Mapped[int] = fk("farmer.id")
    name: Mapped[str]
    area_acres: Mapped[Decimal] = mapped_column(Numeric(8, 3))
    entered_value: Mapped[Decimal] = mapped_column(Numeric(8, 2))
    entered_unit: Mapped[str]
    area_source: Mapped[str] = mapped_column(server_default="told")
    boundary = mapped_column(Geography("POLYGON", srid=4326, spatial_index=False), nullable=True)
    farmer: Mapped[Farmer] = relationship(back_populates="fields")
    __table_args__ = (
        CheckConstraint("area_acres > 0 AND area_acres <= 200", name="ck_field_area"),
        CheckConstraint("entered_unit IN ('acre','bigha','gps')", name="ck_field_unit"),
    )


# ---------- machines and the calendar ----------
class MachineType(Base):
    """Tractor, seed drill, and whatever the business buys next. New types are rows, not code."""
    __tablename__ = "machine_type"
    code: Mapped[str] = mapped_column(Text, primary_key=True)
    name: Mapped[str] = mapped_column(Text, unique=True)
    name_hi: Mapped[str]
    engine: Mapped[bool]                               # drives itself and has an hour meter; the others are pulled by a tractor
    __table_args__ = (CheckConstraint("code ~ '^[a-z][a-z0-9_]{1,39}$' AND code <> 'operator'", name="ck_type_code"),)


class Service(Base):
    __tablename__ = "service"
    code: Mapped[str] = mapped_column(Text, primary_key=True)
    name: Mapped[str]
    name_hi: Mapped[str]
    unit: Mapped[str]                                  # hour, acre or day
    rate: Mapped[Decimal]
    needs: Mapped[list]                                # resource kinds one job uses
    acres_per_hour: Mapped[Decimal] = mapped_column(Numeric(6, 2))
    active: Mapped[bool] = mapped_column(server_default=text("true"))      # off: nobody can book it, old bookings stay
    __table_args__ = (CheckConstraint("rate >= 0", name="ck_service_rate"), CheckConstraint("acres_per_hour > 0", name="ck_service_speed"))


class Resource(Base):
    """A machine or an operator: anything that can only be in one place at a time."""
    __tablename__ = "resource"
    id: Mapped[int] = pk()
    kind: Mapped[str] = mapped_column(Text, index=True)            # a machine type's code, or "operator"
    name: Mapped[str] = mapped_column(Text, unique=True)
    status: Mapped[str] = mapped_column(server_default="active")
    meter: Mapped[Decimal] = mapped_column(Numeric(10, 1), server_default=text("0"))
    litres_per_hour: Mapped[Decimal | None] = mapped_column(Numeric(5, 2))
    __table_args__ = (
        CheckConstraint("kind ~ '^[a-z][a-z0-9_]{1,39}$'", name="ck_resource_kind"),
        CheckConstraint("status IN ('active','down','retired')", name="ck_resource_status"),
    )


ticket_seq = Sequence("booking_ticket_seq", metadata=Base.metadata)


class Booking(Base):
    __tablename__ = "booking"
    id: Mapped[int] = pk()
    ticket_no: Mapped[int] = mapped_column(BigInteger, ticket_seq, server_default=ticket_seq.next_value(), unique=True)
    farmer_id: Mapped[int] = fk("farmer.id")
    field_id: Mapped[int] = fk("field.id")
    service_code: Mapped[str] = mapped_column(ForeignKey("service.code"), index=True)
    crop: Mapped[str]
    area_acres: Mapped[Decimal] = mapped_column(Numeric(8, 3))
    wanted_on: Mapped[date]
    slot: Mapped[str] = mapped_column(Text, server_default="any")          # the part of the day the farmer asked for
    status: Mapped[str] = mapped_column(Text, server_default="waiting", index=True)
    queue_rank: Mapped[Decimal | None] = mapped_column(Numeric(14, 4))   # only set by an owner override
    override_reason: Mapped[str | None]
    fair_start: Mapped[datetime | None]
    planned_start: Mapped[datetime | None]
    planned_end: Mapped[datetime | None]
    parent_id: Mapped[int | None] = mapped_column(ForeignKey("booking.id"))
    note: Mapped[str | None]
    cancel_reason: Mapped[str | None]
    cancel_note: Mapped[str | None]                    # the words the office sent to the farmer
    created_at: Mapped[datetime] = now_col()
    farmer: Mapped[Farmer] = relationship()
    field: Mapped[Field] = relationship()
    service: Mapped[Service] = relationship()
    job: Mapped[JobLog | None] = relationship(back_populates="booking", uselist=False)
    __table_args__ = (
        CheckConstraint("status IN ('waiting','scheduled','in_progress','done','cancelled')", name="ck_booking_status"),
        CheckConstraint("area_acres > 0", name="ck_booking_area"),
        CheckConstraint("slot IN ('any','morning','midday','afternoon')", name="ck_booking_slot"),
        CheckConstraint("cancel_reason IN ('no_machine','farmer','other')", name="ck_booking_cancel"),
        Index("ix_booking_planned", "planned_start"),
    )


class Allocation(Base):
    """Who or what is busy, and when. The database refuses any overlap."""
    __tablename__ = "allocation"
    id: Mapped[int] = pk()
    booking_id: Mapped[int | None] = mapped_column(ForeignKey("booking.id"), index=True)
    resource_id: Mapped[int] = fk("resource.id")
    during: Mapped[Range[datetime]] = mapped_column(TSTZRANGE)     # travel + work
    status: Mapped[str] = mapped_column(server_default="held")
    reason: Mapped[str | None]                                    # leave, repair
    resource: Mapped[Resource] = relationship()
    booking: Mapped[Booking | None] = relationship()
    __table_args__ = (
        CheckConstraint("NOT isempty(during)", name="ck_allocation_not_empty"),
        CheckConstraint("status IN ('held','done','released')", name="ck_allocation_status"),
        CheckConstraint("booking_id IS NOT NULL OR reason IS NOT NULL", name="ck_allocation_owner"),
        ExcludeConstraint(("resource_id", "="), ("during", "&&"), name="no_double_booking", using="gist",
                          where=text("status <> 'released'")),
    )


class Plan(Base):
    """A proposed schedule. Nothing changes until staff approve it."""
    __tablename__ = "plan"
    id: Mapped[int] = pk()
    data: Mapped[dict]
    created_by: Mapped[int] = mapped_column(ForeignKey("app_user.id"))
    created_at: Mapped[datetime] = now_col()
    applied_at: Mapped[datetime | None]


# ---------- requests ----------
class Request(Base):
    __tablename__ = "request"
    id: Mapped[int] = pk()
    channel: Mapped[str]
    phone: Mapped[str] = mapped_column(String(10), index=True)
    farmer_id: Mapped[int | None] = mapped_column(ForeignKey("farmer.id"), index=True)
    raw_text: Mapped[str | None]
    parsed: Mapped[dict | None]
    status: Mapped[str] = mapped_column(Text, server_default="new", index=True)
    close_reason: Mapped[str | None]
    close_note: Mapped[str | None]
    booking_id: Mapped[int | None] = mapped_column(ForeignKey("booking.id"))
    external_id: Mapped[str | None] = mapped_column(Text, unique=True)       # WhatsApp's own id, so a repeat is not saved twice
    media: Mapped[str | None]                          # where the voice note waits: WhatsApp's media id, or the call service's link
    audio: Mapped[str | None]                          # the saved recording
    voice_state: Mapped[str | None]
    voice_tries: Mapped[int] = mapped_column(server_default="0")
    voice_next_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = now_col()
    farmer: Mapped[Farmer | None] = relationship()
    booking: Mapped[Booking | None] = relationship()
    __table_args__ = (
        CheckConstraint("channel IN ('call','missed_call','whatsapp','voice','walk_in','portal')", name="ck_request_channel"),
        CheckConstraint("status IN ('new','booked','closed')", name="ck_request_status"),
        CheckConstraint("close_reason IN ('no_machine','farmer','other')", name="ck_request_close"),
        CheckConstraint("voice_state IN ('waiting','heard','silent','no_model','failed')", name="ck_request_voice"),
        Index("ix_request_voice_waiting", "id", postgresql_where=text("voice_state = 'waiting'")),
    )


# ---------- field work ----------
class JobLog(Base):
    __tablename__ = "job_log"
    id: Mapped[int] = pk()
    booking_id: Mapped[int] = mapped_column(ForeignKey("booking.id"), unique=True)
    operator_id: Mapped[int] = fk("resource.id")
    machine_id: Mapped[int] = fk("resource.id")        # the machine that earns: drill, harvester, reaper or tractor
    engine_id: Mapped[int] = fk("resource.id")         # the machine with the hour meter: tractor or harvester
    started_at: Mapped[datetime]
    ended_at: Mapped[datetime | None]
    meter_start: Mapped[Decimal] = mapped_column(Numeric(10, 1))
    meter_end: Mapped[Decimal | None] = mapped_column(Numeric(10, 1))
    area_acres: Mapped[Decimal | None] = mapped_column(Numeric(8, 3))
    area_source: Mapped[str | None]
    photo: Mapped[str | None]
    signature: Mapped[str | None]
    confirmed_name: Mapped[str | None]
    confirmed_at: Mapped[datetime | None]
    booking: Mapped[Booking] = relationship(back_populates="job")
    operator: Mapped[Resource] = relationship(foreign_keys=[operator_id])
    machine: Mapped[Resource] = relationship(foreign_keys=[machine_id])
    engine: Mapped[Resource] = relationship(foreign_keys=[engine_id])
    pauses: Mapped[list[JobPause]] = relationship(back_populates="job", order_by="JobPause.id")
    __table_args__ = (
        CheckConstraint("meter_end IS NULL OR meter_end >= meter_start", name="ck_job_meter"),
        CheckConstraint("area_acres IS NULL OR area_acres > 0", name="ck_job_area"),
    )


class JobPause(Base):
    __tablename__ = "job_pause"
    id: Mapped[int] = pk()
    job_id: Mapped[int] = fk("job_log.id")
    reason: Mapped[str]
    minutes: Mapped[int]
    billable: Mapped[bool]
    job: Mapped[JobLog] = relationship(back_populates="pauses")
    __table_args__ = (
        CheckConstraint("minutes > 0 AND minutes <= 720", name="ck_pause_minutes"),
        CheckConstraint("reason IN ('stuck','rain','breakdown','farmer')", name="ck_pause_reason"),
    )


class DieselFill(Base):
    __tablename__ = "diesel_fill"
    id: Mapped[int] = pk()
    resource_id: Mapped[int] = fk("resource.id")
    booking_id: Mapped[int | None] = mapped_column(ForeignKey("booking.id"), index=True)
    litres: Mapped[Decimal] = mapped_column(Numeric(7, 2))
    amount: Mapped[Decimal]
    filled_at: Mapped[datetime] = now_col()
    user_id: Mapped[int] = mapped_column(ForeignKey("app_user.id"))
    resource: Mapped[Resource] = relationship()
    __table_args__ = (CheckConstraint("litres > 0 AND litres <= 400 AND amount >= 0", name="ck_diesel"),)


# ---------- small tools ----------
class Tool(Base):
    __tablename__ = "tool"
    id: Mapped[int] = pk()
    code: Mapped[str] = mapped_column(Text, unique=True)
    kind: Mapped[str]
    condition: Mapped[str] = mapped_column(server_default="good")
    status: Mapped[str] = mapped_column(server_default="in_store")
    __table_args__ = (
        CheckConstraint("kind ~ '^[a-z][a-z0-9_]{1,39}$'", name="ck_tool_kind"),
        CheckConstraint("status IN ('in_store','out','repair')", name="ck_tool_status"),
        CheckConstraint("condition IN ('good','worn','damaged')", name="ck_tool_condition"),
    )


class ToolLoan(Base):
    __tablename__ = "tool_loan"
    id: Mapped[int] = pk()
    tool_id: Mapped[int] = fk("tool.id")
    farmer_id: Mapped[int] = fk("farmer.id")
    out_on: Mapped[date]
    due_on: Mapped[date]
    returned_on: Mapped[date | None]
    condition_out: Mapped[str]
    condition_in: Mapped[str | None]
    damage_note: Mapped[str | None]
    day_rate: Mapped[Decimal]
    deposit: Mapped[Decimal]
    late_days: Mapped[int | None]
    damage: Mapped[Decimal | None]
    refund: Mapped[Decimal | None]
    invoice_id: Mapped[int | None] = mapped_column(ForeignKey("invoice.id"))
    tool: Mapped[Tool] = relationship()
    farmer: Mapped[Farmer] = relationship()
    __table_args__ = (
        CheckConstraint("due_on >= out_on", name="ck_loan_dates"),
        Index("one_open_loan_per_tool", "tool_id", unique=True, postgresql_where=text("returned_on IS NULL")),
    )


# ---------- workshop ----------
class ServiceRule(Base):
    __tablename__ = "service_rule"
    id: Mapped[int] = pk()
    kind: Mapped[str] = mapped_column(Text, unique=True)
    name: Mapped[str]
    every_hours: Mapped[int]
    __table_args__ = (CheckConstraint("every_hours > 0", name="ck_rule_hours"),)


class ServiceLog(Base):
    __tablename__ = "service_log"
    id: Mapped[int] = pk()
    resource_id: Mapped[int] = fk("resource.id")
    done_on: Mapped[date]
    meter: Mapped[Decimal] = mapped_column(Numeric(10, 1))
    cost: Mapped[Decimal]
    note: Mapped[str | None]


class SparePart(Base):
    __tablename__ = "spare_part"
    id: Mapped[int] = pk()
    name: Mapped[str] = mapped_column(Text, unique=True)
    fits: Mapped[str]
    stock: Mapped[int]
    min_stock: Mapped[int]
    unit_cost: Mapped[Decimal]
    __table_args__ = (CheckConstraint("stock >= 0 AND min_stock >= 0", name="ck_part_stock"),)


class Breakdown(Base):
    __tablename__ = "breakdown"
    id: Mapped[int] = pk()
    resource_id: Mapped[int] = fk("resource.id")
    booking_id: Mapped[int | None] = mapped_column(ForeignKey("booking.id"))
    note: Mapped[str]
    reported_by: Mapped[int] = mapped_column(ForeignKey("app_user.id"))
    reported_at: Mapped[datetime] = now_col()
    fixed_at: Mapped[datetime | None]
    cost: Mapped[Decimal | None]
    part_id: Mapped[int | None] = mapped_column(ForeignKey("spare_part.id"))
    resource: Mapped[Resource] = relationship()


# ---------- money ----------
invoice_seq = Sequence("invoice_no_seq", metadata=Base.metadata)


class Invoice(Base):
    __tablename__ = "invoice"
    id: Mapped[int] = pk()
    number: Mapped[str] = mapped_column(Text, unique=True)
    token: Mapped[str] = mapped_column(String(48), unique=True)       # private link for the farmer
    farmer_id: Mapped[int] = fk("farmer.id")
    booking_id: Mapped[int | None] = mapped_column(ForeignKey("booking.id"), unique=True)
    issued_on: Mapped[date]
    due_on: Mapped[date]
    total: Mapped[Decimal]
    paid: Mapped[Decimal] = mapped_column(server_default=text("0"))
    last_reminded_on: Mapped[date | None]
    farmer: Mapped[Farmer] = relationship()
    booking: Mapped[Booking | None] = relationship()
    lines: Mapped[list[InvoiceLine]] = relationship(order_by="InvoiceLine.id")
    payments: Mapped[list[Payment]] = relationship(order_by="Payment.id")
    __table_args__ = (CheckConstraint("total >= 0 AND paid >= 0 AND paid <= total", name="ck_invoice_paid"),)


class InvoiceLine(Base):
    __tablename__ = "invoice_line"
    id: Mapped[int] = pk()
    invoice_id: Mapped[int] = fk("invoice.id")
    description: Mapped[str]
    qty: Mapped[Decimal] = mapped_column(Numeric(10, 3))
    unit: Mapped[str]
    rate: Mapped[Decimal]
    amount: Mapped[Decimal]


class Payment(Base):
    __tablename__ = "payment"
    id: Mapped[int] = pk()
    client_id: Mapped[str] = mapped_column(String(64), unique=True)
    invoice_id: Mapped[int] = fk("invoice.id")
    amount: Mapped[Decimal]
    method: Mapped[str]
    reference: Mapped[str | None]
    received_at: Mapped[datetime] = now_col()
    received_by: Mapped[int | None] = mapped_column(ForeignKey("app_user.id"))       # empty when the farmer paid online
    __table_args__ = (
        CheckConstraint("amount > 0", name="ck_payment_amount"),
        CheckConstraint("method IN ('cash','upi','online')", name="ck_payment_method"),
        CheckConstraint("method = 'online' OR received_by IS NOT NULL", name="ck_payment_receiver"),
    )


class OnlinePayment(Base):
    """One try to pay a bill online. It becomes a Payment only after the gateway says the money came."""
    __tablename__ = "online_payment"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    invoice_id: Mapped[int] = fk("invoice.id")
    amount: Mapped[Decimal]
    provider: Mapped[str]
    provider_id: Mapped[str | None] = mapped_column(Text, unique=True)
    url: Mapped[str]
    status: Mapped[str] = mapped_column(Text, server_default="waiting")
    reference: Mapped[str | None]
    created_at: Mapped[datetime] = now_col()
    done_at: Mapped[datetime | None]
    invoice: Mapped[Invoice] = relationship()
    __table_args__ = (
        CheckConstraint("amount > 0", name="ck_online_amount"),
        CheckConstraint("provider IN ('razorpay','practice')", name="ck_online_provider"),
        CheckConstraint("status IN ('waiting','paid','failed')", name="ck_online_status"),
    )


class KhataEntry(Base):
    """The credit book. A database trigger blocks every edit and delete."""
    __tablename__ = "khata_entry"
    id: Mapped[int] = pk()
    farmer_id: Mapped[int] = fk("farmer.id")
    at: Mapped[datetime] = now_col()
    debit: Mapped[Decimal] = mapped_column(server_default=text("0"))
    credit: Mapped[Decimal] = mapped_column(server_default=text("0"))
    note: Mapped[str]
    invoice_id: Mapped[int | None] = mapped_column(ForeignKey("invoice.id"))
    payment_id: Mapped[int | None] = mapped_column(ForeignKey("payment.id"))
    __table_args__ = (CheckConstraint("(debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0)", name="ck_khata_side"),)


class OperatorPay(Base):
    __tablename__ = "operator_pay"
    id: Mapped[int] = pk()
    operator_id: Mapped[int] = fk("resource.id")
    job_id: Mapped[int] = mapped_column(ForeignKey("job_log.id"), unique=True)
    earned_on: Mapped[date]
    hours: Mapped[Decimal] = mapped_column(Numeric(6, 2))
    rate: Mapped[Decimal]
    amount: Mapped[Decimal]
    paid_on: Mapped[date | None]
    operator: Mapped[Resource] = relationship()


class LoanEmi(Base):
    __tablename__ = "loan_emi"
    id: Mapped[int] = pk()
    resource_id: Mapped[int] = fk("resource.id")
    due_on: Mapped[date]
    amount: Mapped[Decimal]
    paid_on: Mapped[date | None]
    resource: Mapped[Resource] = relationship()


class SubsidyClaim(Base):
    __tablename__ = "subsidy_claim"
    id: Mapped[int] = pk()
    resource_id: Mapped[int] = fk("resource.id")
    scheme: Mapped[str]
    machine_cost: Mapped[Decimal]
    pct: Mapped[Decimal] = mapped_column(Numeric(5, 2))
    status: Mapped[str]
    history: Mapped[list]
    resource: Mapped[Resource] = relationship()
    __table_args__ = (CheckConstraint("status IN ('documents','submitted','inspected','approved','received')", name="ck_subsidy_status"),)


# ---------- everything else ----------
class SyncAction(Base):
    """Every action from an operator's phone. The id is made on the phone, so a repeat is ignored."""
    __tablename__ = "sync_action"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("app_user.id"))
    result: Mapped[dict]
    at: Mapped[datetime] = now_col()


class RainDay(Base):
    __tablename__ = "rain_day"
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    mm: Mapped[Decimal] = mapped_column(Numeric(6, 1))


class RainForecast(Base):
    """The weather service's chance of rain for the coming days. Replaced several times a day."""
    __tablename__ = "rain_forecast"
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    mm: Mapped[Decimal] = mapped_column(Numeric(6, 1))
    chance: Mapped[int]
    made_at: Mapped[datetime]


class Message(Base):
    """Outbox: written in the same transaction as the change it announces, sent by a worker."""
    __tablename__ = "message"
    id: Mapped[int] = pk()
    farmer_id: Mapped[int | None] = mapped_column(ForeignKey("farmer.id"), index=True)
    phone: Mapped[str] = mapped_column(String(10))
    kind: Mapped[str]
    body: Mapped[str]
    status: Mapped[str] = mapped_column(server_default="queued")
    channel: Mapped[str] = mapped_column(server_default="simulator")
    error: Mapped[str | None]
    provider_id: Mapped[str | None] = mapped_column(Text, index=True)          # WhatsApp's id, to match "delivered" and "read"
    tries: Mapped[int] = mapped_column(server_default="0")
    next_try_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = now_col()
    sent_at: Mapped[datetime | None]
    __table_args__ = (Index("ix_message_queued", "id", postgresql_where=text("status = 'queued'")),)


class Setting(Base):
    __tablename__ = "setting"
    key: Mapped[str] = mapped_column(Text, primary_key=True)
    value: Mapped[Decimal] = mapped_column(Numeric(12, 4))
    label: Mapped[str]
    unit: Mapped[str]


class AuditLog(Base):
    __tablename__ = "audit_log"
    id: Mapped[int] = pk()
    user_id: Mapped[int | None] = mapped_column(ForeignKey("app_user.id"))
    action: Mapped[str]
    entity: Mapped[str]
    entity_id: Mapped[int | None] = mapped_column(BigInteger)
    detail: Mapped[dict | None]
    at: Mapped[datetime] = now_col()
    user: Mapped[User | None] = relationship()

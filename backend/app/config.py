"""All settings come from environment variables or backend/.env."""
from pathlib import Path
from zoneinfo import ZoneInfo

from pydantic import AliasChoices, Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND = Path(__file__).resolve().parent.parent
TZ = ZoneInfo("Asia/Kolkata")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND / ".env", extra="ignore")

    database_url: str = "postgresql+psycopg://dharti@127.0.0.1:5544/dharti"
    sample_data: bool = False       # python -m app.start fills an empty database with a made-up business
    practice_payment: bool = False  # a payment page where no money moves, only for testing

    # The first account of a new business. Used once, when there is no owner yet.
    owner_name: str = "Owner"
    owner_phone: str = ""
    owner_password: str = ""

    session_hours: int = 72
    cookie_secure: bool = False     # set true when served over HTTPS
    upload_dir: Path = BACKEND / "uploads"
    web_dist: Path = BACKEND.parent / "web" / "dist"

    # Leave both empty to use the built-in phone simulator
    whatsapp_token: str = ""
    whatsapp_phone_id: str = ""
    whatsapp_allowed: str = ""      # comma-separated numbers, or * for everyone; other numbers only show in Messages
    whatsapp_verify_token: str = "" # any words you choose; type the same ones in Meta's webhook page
    whatsapp_app_secret: str = ""   # proves that an incoming message really came from Meta
    whatsapp_template: str = ""     # approved template with one {{1}}, for people who have not written in 24 hours

    # Online payment. With no keys, a bill still shows the UPI QR below.
    razorpay_key_id: str = ""
    razorpay_key_secret: str = ""
    razorpay_webhook_secret: str = ""
    upi_id: str = ""                # your own UPI ID. Bills then show a QR that opens any UPI app
    upi_name: str = "Dharti Agri Rentals"

    # Voice notes are turned into words on this computer. Without the model they can still be played.
    speech_model: Path = Path.home() / ".dharti" / "speech" / "hi"

    # Missed calls from a call service such as Exotel or Twilio: https://your-address/api/webhooks/call/<this secret>
    call_secret: str = ""           # at least 16 letters and numbers
    call_user: str = ""             # only if the service asks for a sign-in to fetch recordings
    call_password: str = ""
    call_recording_hosts: str = "exotel.com,exotel.in,twilio.com"

    public_url: str = Field("", validation_alias=AliasChoices("PUBLIC_URL", "RENDER_EXTERNAL_URL"))          # address other phones use, for example http://192.168.1.5:8000 (start.ps1 -Share sets it)
    apk_file: Path = BACKEND.parent / "download" / "Dharti.apk"

    @field_validator("database_url")
    @classmethod
    def our_driver(cls, url: str) -> str:
        """Hosting services write postgres:// or postgresql://"""
        return "postgresql+psycopg://" + url.split("://", 1)[1] if url.startswith(("postgres://", "postgresql://")) else url

    @property
    def whatsapp_numbers(self) -> set[str]:
        return {n.strip()[-10:] for n in self.whatsapp_allowed.split(",") if n.strip()}

    def reaches(self, phone: str) -> bool:
        """Can this number get a real message? Sample farmers have made-up numbers, so it is never assumed."""
        return bool(self.whatsapp_token and self.whatsapp_phone_id and (self.whatsapp_allowed.strip() == "*" or phone in self.whatsapp_numbers))

    @property
    def recording_hosts(self) -> list[str]:
        return [h.strip().lower() for h in self.call_recording_hosts.split(",") if h.strip()]


settings = Settings()

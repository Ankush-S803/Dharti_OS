"""Time slots, machine types that can grow, cancel messages, login IDs and the live rain forecast. The group rate is gone.

The first migration makes the tables from the models as they are today, so on a new database these already exist.
"""
from alembic import op

from app.models import LOGIN_ID

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def rule(table: str, name: str, check: str) -> None:
    op.execute(f"ALTER TABLE {table} DROP CONSTRAINT IF EXISTS {name}")
    op.execute(f"ALTER TABLE {table} ADD CONSTRAINT {name} CHECK ({check})")


def upgrade():
    op.execute("ALTER TABLE farmer_group DROP COLUMN IF EXISTS discount_pct")

    op.execute("CREATE TABLE IF NOT EXISTS machine_type (code text PRIMARY KEY, name text NOT NULL UNIQUE, name_hi text NOT NULL, engine boolean NOT NULL)")
    rule("machine_type", "ck_type_code", "code ~ '^[a-z][a-z0-9_]{1,39}$' AND code <> 'operator'")
    # A business that is already running keeps its four kinds of machine
    op.execute("""INSERT INTO machine_type SELECT * FROM (VALUES ('tractor', 'Tractor', 'ट्रैक्टर', true), ('seed_drill', 'Seed drill', 'सीड ड्रिल', false),
                  ('harvester', 'Combine harvester', 'कंबाइन हार्वेस्टर', true), ('straw_reaper', 'Straw reaper', 'स्ट्रॉ रीपर', false)) AS t
                  WHERE EXISTS (SELECT 1 FROM service) ON CONFLICT DO NOTHING""")
    rule("resource", "ck_resource_kind", "kind ~ '^[a-z][a-z0-9_]{1,39}$'")
    rule("resource", "ck_resource_status", "status IN ('active','down','retired')")
    rule("tool", "ck_tool_kind", "kind ~ '^[a-z][a-z0-9_]{1,39}$'")
    op.execute("ALTER TABLE service ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true")
    rule("service", "ck_service_speed", "acres_per_hour > 0")

    op.execute("ALTER TABLE booking ADD COLUMN IF NOT EXISTS slot text NOT NULL DEFAULT 'any', ADD COLUMN IF NOT EXISTS cancel_reason text, ADD COLUMN IF NOT EXISTS cancel_note text, DROP COLUMN IF EXISTS is_demo_rush")
    rule("booking", "ck_booking_slot", "slot IN ('any','morning','midday','afternoon')")
    rule("booking", "ck_booking_cancel", "cancel_reason IN ('no_machine','farmer','other')")
    op.execute("ALTER TABLE request ADD COLUMN IF NOT EXISTS close_reason text, ADD COLUMN IF NOT EXISTS close_note text")
    rule("request", "ck_request_close", "close_reason IN ('no_machine','farmer','other')")

    op.execute(f"ALTER TABLE app_user ADD COLUMN IF NOT EXISTS login_id text GENERATED ALWAYS AS ({LOGIN_ID}) STORED")
    op.execute("ALTER TABLE app_user ALTER COLUMN login_id SET NOT NULL")
    op.execute("ALTER TABLE app_user DROP CONSTRAINT IF EXISTS app_user_login_id_key")
    op.execute("ALTER TABLE app_user ADD CONSTRAINT app_user_login_id_key UNIQUE (login_id)")

    op.execute("CREATE TABLE IF NOT EXISTS rain_forecast (day date PRIMARY KEY, mm numeric(6,1) NOT NULL, chance integer NOT NULL, made_at timestamptz NOT NULL)")


def downgrade():
    op.execute("DROP TABLE rain_forecast")
    op.execute("ALTER TABLE app_user DROP COLUMN login_id")
    op.execute("ALTER TABLE request DROP COLUMN close_reason, DROP COLUMN close_note")
    op.execute("ALTER TABLE booking DROP COLUMN slot, DROP COLUMN cancel_reason, DROP COLUMN cancel_note, ADD COLUMN is_demo_rush boolean NOT NULL DEFAULT false")
    op.execute("ALTER TABLE service DROP COLUMN active")
    op.execute("ALTER TABLE service DROP CONSTRAINT ck_service_speed")
    op.execute("DROP TABLE machine_type")
    op.execute("ALTER TABLE farmer_group ADD COLUMN discount_pct numeric(5,2) NOT NULL DEFAULT 0")

"""Online payment, and WhatsApp delivery status.

The first migration makes the tables from the models as they are today, so on a new database these already exist.
"""
from alembic import op

from app.models import Base

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade():
    Base.metadata.tables["online_payment"].create(op.get_bind(), checkfirst=True)
    op.execute("ALTER TABLE request ADD COLUMN IF NOT EXISTS external_id text")
    op.execute("ALTER TABLE request DROP CONSTRAINT IF EXISTS request_external_id_key, ADD CONSTRAINT request_external_id_key UNIQUE (external_id)")
    op.execute("ALTER TABLE message ADD COLUMN IF NOT EXISTS provider_id text, ADD COLUMN IF NOT EXISTS tries integer NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS next_try_at timestamptz")
    op.execute("CREATE INDEX IF NOT EXISTS ix_message_provider_id ON message (provider_id)")
    op.execute("ALTER TABLE payment ALTER COLUMN received_by DROP NOT NULL")
    op.execute("ALTER TABLE payment DROP CONSTRAINT IF EXISTS ck_payment_method, DROP CONSTRAINT IF EXISTS ck_payment_receiver")
    op.execute("ALTER TABLE payment ADD CONSTRAINT ck_payment_method CHECK (method IN ('cash','upi','online'))")
    op.execute("ALTER TABLE payment ADD CONSTRAINT ck_payment_receiver CHECK (method = 'online' OR received_by IS NOT NULL)")


def downgrade():
    op.execute("DROP TABLE IF EXISTS online_payment")
    op.execute("ALTER TABLE message DROP COLUMN provider_id, DROP COLUMN tries, DROP COLUMN next_try_at")
    op.execute("ALTER TABLE request DROP COLUMN external_id")

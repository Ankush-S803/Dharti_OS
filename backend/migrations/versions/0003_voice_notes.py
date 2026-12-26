"""Voice notes: the recording, where to fetch it, and how far the listening is.

The first migration makes the tables from the models as they are today, so on a new database these already exist.
"""
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("ALTER TABLE request ADD COLUMN IF NOT EXISTS audio text, ADD COLUMN IF NOT EXISTS media text, ADD COLUMN IF NOT EXISTS voice_state text, "
               "ADD COLUMN IF NOT EXISTS voice_tries integer NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS voice_next_at timestamptz")
    op.execute("ALTER TABLE request DROP CONSTRAINT IF EXISTS ck_request_voice")
    op.execute("ALTER TABLE request ADD CONSTRAINT ck_request_voice CHECK (voice_state IN ('waiting','heard','silent','no_model','failed'))")
    op.execute("CREATE INDEX IF NOT EXISTS ix_request_voice_waiting ON request (id) WHERE voice_state = 'waiting'")


def downgrade():
    op.execute("ALTER TABLE request DROP COLUMN audio, DROP COLUMN media, DROP COLUMN voice_state, DROP COLUMN voice_tries, DROP COLUMN voice_next_at")

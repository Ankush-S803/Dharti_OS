"""First version of every table, plus the rules PostgreSQL enforces itself.

Later changes go in new files:  alembic revision --autogenerate -m "what changed"
"""
from alembic import op

from app.models import Base

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade():
    op.execute("CREATE EXTENSION IF NOT EXISTS btree_gist")      # needed by the no_double_booking rule
    op.execute("CREATE EXTENSION IF NOT EXISTS postgis")         # field shapes and areas
    Base.metadata.create_all(op.get_bind())

    # The khata is a book: lines are added, never changed or removed.
    op.execute("""
        CREATE FUNCTION khata_is_permanent() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          RAISE EXCEPTION 'Khata entries cannot be changed. Add a new entry instead.' USING ERRCODE = 'integrity_constraint_violation';
        END $$""")
    op.execute("CREATE TRIGGER khata_no_change BEFORE UPDATE OR DELETE ON khata_entry FOR EACH ROW EXECUTE FUNCTION khata_is_permanent()")


def downgrade():
    op.execute("DROP TRIGGER IF EXISTS khata_no_change ON khata_entry")
    op.execute("DROP FUNCTION IF EXISTS khata_is_permanent")
    Base.metadata.drop_all(op.get_bind())

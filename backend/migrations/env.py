from alembic import context

from app.db import engine
from app.models import Base

SYSTEM = {"spatial_ref_sys"}


def include(obj, name, kind, reflected, compare_to):
    return not (kind == "table" and name in SYSTEM)


connection = context.config.attributes.get("connection")
if connection is not None:
    context.configure(connection=connection, target_metadata=Base.metadata, include_object=include)
    with context.begin_transaction():
        context.run_migrations()
else:
    with engine.connect() as con:
        context.configure(connection=con, target_metadata=Base.metadata, include_object=include)
        with context.begin_transaction():
            context.run_migrations()

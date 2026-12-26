"""Dharti OS backend.  Run:  python -m uvicorn app.main:app --port 8000"""
import asyncio
import logging
import threading
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy.exc import IntegrityError

from .config import settings
from .routers import assets, auth, field, insight, machines, money, office, online, public, schedule
from .services import events, rain, reader, speech, voice, worker

log = logging.getLogger("dharti")


def warm():
    """Load the models now, so the first person to open a page does not wait."""
    reader._model(), rain._models(), rain.report()
    if speech.ready():
        speech._model()


@asynccontextmanager
async def lifespan(app: FastAPI):
    stop = threading.Event()
    threads = [threading.Thread(target=events.listen, args=(asyncio.get_running_loop(), stop), daemon=True), threading.Thread(target=worker.run, args=(stop,), daemon=True),
               threading.Thread(target=voice.run, args=(stop,), daemon=True)]
    for t in threads:
        t.start()
    threading.Thread(target=warm, daemon=True).start()
    yield
    stop.set()


app = FastAPI(title="Dharti OS API", version="1.0.0", lifespan=lifespan)
for module in (auth, office, schedule, field, assets, machines, money, insight, public, online):
    app.include_router(module.router)


@app.exception_handler(RequestValidationError)
async def bad_input(request: Request, e: RequestValidationError):
    """One plain sentence, plus which field is wrong so the form can point at it."""
    first = e.errors()[0]
    where = [str(x) for x in first["loc"] if x not in ("body", "query", "path")]
    msg = first["msg"].removeprefix("Value error, ")
    return JSONResponse({"detail": f"{where[-1].replace('_', ' ').capitalize()}: {msg}" if where else msg, "field": where[-1] if where else None}, 422)


@app.exception_handler(IntegrityError)
async def refused(request: Request, e: IntegrityError):
    """The database is the last guard. If a rule there says no, the person gets a clear answer."""
    log.warning("Database refused %s: %s", request.url.path, e.orig)
    clash = getattr(e.orig, "sqlstate", None) == "23P01"
    return JSONResponse({"detail": "That machine or operator is already booked at that time." if clash else "This clashes with something already saved. Refresh and try again."}, 409)


@app.middleware("http")
async def safe_headers(request: Request, call_next):
    r = await call_next(request)
    r.headers.setdefault("X-Content-Type-Options", "nosniff")
    r.headers.setdefault("X-Frame-Options", "DENY")
    r.headers.setdefault("Referrer-Policy", "same-origin")
    return r


@app.get("/api/health", tags=["Public and farmer"])
def health():
    return {"ok": True}


if settings.web_dist.is_dir():          # after `npm run build`, one server runs the whole product
    app.mount("/assets", StaticFiles(directory=settings.web_dist / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def web(path: str):
        if path.startswith("api/"):
            raise HTTPException(404, "Not found.")
        f = (settings.web_dist / path).resolve()
        return FileResponse(f if f.is_file() and f.is_relative_to(settings.web_dist.resolve()) else settings.web_dist / "index.html")

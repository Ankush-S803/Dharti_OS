"""Turns a Hindi voice note into words, on this computer. No recording is sent to any outside service."""
import json
import re
import uuid
from functools import lru_cache
from pathlib import Path

from fastapi import HTTPException

from ..config import settings

RATE, LONGEST, BIGGEST = 16000, 180, 5_000_000                  # samples a second, seconds, bytes
KINDS = {"ogg": ("ogg", "audio/ogg"), "matroska,webm": ("webm", "audio/webm"), "mov,mp4,m4a,3gp,3g2,mj2": ("m4a", "audio/mp4"),
         "mp3": ("mp3", "audio/mpeg"), "wav": ("wav", "audio/wav"), "aac": ("aac", "audio/aac"), "amr": ("amr", "audio/amr")}
TYPES = {ext: mime for ext, mime in KINDS.values()}

# "जुतवाना" (to get a field ploughed) is not in the model's word list, so it hears the nearest word it knows, and some of those are rude
MISHEARD = [(re.compile(rf"(?<!\S){wrong}"), right) for wrong, right in (
    ("चु[दड]वा", "जुतवा"), ("चु[दड]ा", "जुता"), ("चु[दड]", "जुत"), ("चो[दड]", "जोत"), ("(?:फ्रैक्चर|ट्रैक्टर्स|टैक्टर|ट्रेक्टर)(?!\\S)", "ट्रैक्टर"), ("(?:बिगहा|विघा|वीघा|बीगा)(?!\\S)", "बीघा"))]


def farm_words(heard: str) -> str:
    for wrong, right in MISHEARD:
        heard = wrong.sub(right, heard)
    return heard


def ready() -> bool:
    return (settings.speech_model / "am" / "final.mdl").is_file()


@lru_cache(maxsize=1)
def _model():
    import vosk
    vosk.SetLogLevel(-1)
    return vosk.Model(str(settings.speech_model))


def folder() -> Path:
    return settings.upload_dir / "voice"


def save(raw: bytes) -> str:
    """Accepts only small, real sound files. The file name is ours, never the sender's."""
    import io

    import av
    if len(raw) > BIGGEST:
        raise HTTPException(422, "Send a voice note under 5 MB.")
    try:
        with av.open(io.BytesIO(raw)) as sound:
            ext = KINDS[sound.format.name][0]
            next(sound.decode(audio=0))
    except (av.FFmpegError, KeyError, IndexError, StopIteration, ValueError) as e:
        raise HTTPException(422, "The voice note could not be opened.") from e
    folder().mkdir(parents=True, exist_ok=True)
    name = f"{uuid.uuid4().hex}.{ext}"
    (folder() / name).write_bytes(raw)
    return name


def hear(name: str) -> str:
    """The words in a saved voice note. Empty when nobody speaks."""
    import av
    import vosk
    ear, parts, done = vosk.KaldiRecognizer(_model(), RATE), [], 0
    with av.open(folder() / name) as sound:
        shape = av.AudioResampler("s16", "mono", RATE)
        for frame in sound.decode(audio=0):
            for piece in shape.resample(frame):
                if ear.AcceptWaveform(piece.to_ndarray().tobytes()):
                    parts.append(json.loads(ear.Result())["text"])
                done += piece.samples
            if done > LONGEST * RATE:
                break
    parts.append(json.loads(ear.FinalResult())["text"])
    return farm_words(" ".join(p for p in parts if p).strip())[:1000]

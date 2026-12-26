"""Reads a Hindi, Hinglish or English message and suggests a booking. Staff always confirm it."""
import re
import unicodedata
from datetime import date, timedelta
from functools import lru_cache

import joblib

from ..config import BACKEND

NUMBER = r"(\d+(?:[.,]\d+)?)"
UNITS = {"bigha": r"(?:bigha|bigah|beegha|bega|बीघा|बिघा|बीघे)", "acre": r"(?:acres?|ekad|akad|एकड़|एकड)"}
WORDS = {"ek": 1, "do": 2, "teen": 3, "tin": 3, "char": 4, "chaar": 4, "paanch": 5, "panch": 5, "chhe": 6, "chhah": 6, "che": 6, "saat": 7, "sat": 7, "aath": 8, "ath": 8, "nau": 9, "das": 10, "gyarah": 11, "barah": 12, "pandrah": 15, "bees": 20, "pachis": 25, "tees": 30,
         "डेढ़": 1.5, "ढाई": 2.5, "dedh": 1.5, "dhai": 2.5, "आधा": 0.5, "आधे": 0.5, "aadha": 0.5}
WORDS |= {w: n for n, words in enumerate("""एक|दो|तीन|चार|पांच पाँच पाच|छह छः छे छ|सात|आठ|नौ|दस|ग्यारह|बारह बारा|तेरह|चौदह|पंद्रह पन्द्रह|सोलह|सत्रह|अठारह अट्ठारह|उन्नीस|बीस|इक्कीस|बाईस बाइस|तेईस तेइस|चौबीस|पच्चीस|छब्बीस|सत्ताईस सत्ताइस|अट्ठाईस अट्ठाइस|उनतीस|तीस|इकतीस|बत्तीस|तैंतीस|चौंतीस|पैंतीस|छत्तीस|सैंतीस|अड़तीस|उनतालीस|चालीस|इकतालीस|बयालीस|तैंतालीस|चवालीस|पैंतालीस|छियालीस|सैंतालीस|अड़तालीस|उनचास|पचास""".split("|"), 1) for w in words.split()}
CROPS = {
    "Soybean": r"soy\w*|सोया[\u0900-\u097f]*", "Wheat": r"gehu\w*|gehun|wheat|गेहूं|गेहूँ|गेंहू", "Gram": r"chana|gram|चना|चने",
    "Maize": r"makk?a|maize|corn|मक्का|मक्के", "Garlic": r"lahsun|garlic|लहसुन", "Onion": r"pyaj|pyaaz|onion|प्याज",
}
MONTHS = {
    "jan": 1, "feb": 2, "mar": 3, "apr": 4, "may": 5, "jun": 6, "jul": 7, "aug": 8, "sep": 9, "oct": 10, "nov": 11, "dec": 12,
    "जनवरी": 1, "फरवरी": 2, "मार्च": 3, "अप्रैल": 4, "मई": 5, "जून": 6, "जुलाई": 7, "अगस्त": 8, "सितंबर": 9, "अक्टूबर": 10, "नवंबर": 11, "दिसंबर": 12,
}
DEVANAGARI_DIGITS = str.maketrans("०१२३४५६७८९", "0123456789")

WORDS = {unicodedata.normalize("NFC", w): n for w, n in WORDS.items()}
# "बारह बीघा" is 12 bigha, "साढ़े चार एकड़" is 4.5 acres, "12 जून" is also said as "बारह जून"
SPOKEN = re.compile(rf"(?:^|(?<=\s))((?:{unicodedata.normalize('NFC', 'साढ़े')}|साढे|sadhe|saadhe)\s+)?({'|'.join(sorted(WORDS, key=len, reverse=True))})(?=\s+(?:{UNITS['bigha']}|{UNITS['acre']}|{'|'.join(MONTHS)}))")


@lru_cache(maxsize=1)
def _model():
    return joblib.load(BACKEND / "app/ml/artifacts/messages.joblib")


def _has(pattern: str, text: str) -> bool:
    # \b does not work next to Hindi vowel signs, so look for spaces or edges instead
    return re.search(rf"(?:^|[\s,.]){pattern}(?=$|[\s,.?!])", text) is not None


def _date(text: str, today: date) -> date | None:
    month = "|".join(sorted(MONTHS, key=len, reverse=True))
    m = re.search(rf"(\d{{1,2}})\s*(?:st|nd|rd|th)?\s*({month})", text)
    if m:
        for year in (today.year, today.year + 1):
            try:
                found = date(year, MONTHS[m[2]], int(m[1]))
            except ValueError:
                return None
            if found >= today:
                return found
    if _has(r"(?:parso|parson|परसों|परसो|day after tomorrow)", text):
        return today + timedelta(days=2)
    if _has(r"(?:kal|कल|tomorrow)", text):
        return today + timedelta(days=1)
    if _has(r"(?:aaj|aj|आज|today)", text):
        return today
    if _has(r"(?:agle hafte|agle hafta|अगले हफ्ते|next week)", text):
        return today + timedelta(days=7)
    return None


def read(message: str, today: date) -> dict:
    model, text = _model(), message.lower().translate(DEVANAGARI_DIGITS)
    odds = model.predict_proba([message])[0]
    best = odds.argmax()
    text = SPOKEN.sub(lambda m: str(WORDS[m[2]] + 0.5 if m[1] else WORDS[m[2]]), unicodedata.normalize("NFC", text))
    area = unit = None
    for name, pattern in UNITS.items():
        m = re.search(rf"{NUMBER}\s*{pattern}", text)
        if m:
            area, unit = float(m[1].replace(",", ".")), name
            break
    crop = next((c for c, pattern in CROPS.items() if _has(f"(?:{pattern})", text)), None)
    when = _date(text, today)
    return {
        "service": str(model.classes_[best]), "sure": round(float(odds[best]), 3),
        "area_value": area, "area_unit": unit, "crop": crop, "wanted_on": when.isoformat() if when else None,
    }

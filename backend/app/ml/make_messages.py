"""Builds the training messages for the message reader.

These are generated from phrases, not real farmer messages. The test set
(data/message_test.tsv) was written by hand separately and is never used for training.
"""
import random

PHRASES = {
    "rotavator": [
        "rotavator chahiye", "rotavator bhej do", "rotavator chalana hai", "rota marna hai", "rotary chahiye",
        "khet ki jutai karni hai", "jutai karwana hai", "khet jotna hai", "tractor chahiye", "tractor bhejna",
        "khet taiyar karna hai", "mitti palatna hai", "mitti bareek karni hai", "zameen taiyar karwani hai",
        "need rotavator", "send tractor", "plough the field", "tractor for ploughing", "till my land", "prepare the soil",
        "रोटावेटर चाहिए", "रोटावेटर भेजो", "रोटा मारना है", "रोटावेटर चलाना है", "खेत की जुताई करनी है", "जुताई करवाना है",
        "खेत जोतना है", "ट्रैक्टर चाहिए", "ट्रैक्टर भेज दो", "खेत तैयार करना है", "मिट्टी पलटनी है", "मिट्टी भुरभुरी करना है",
    ],
    "seed_drill": [
        "seed drill chahiye", "seed drill bhej do", "buwai karni hai", "buwai karwana hai", "bovni karna hai", "boni karni hai",
        "beej bona hai", "{crop} bona hai", "{crop} ki buwai", "{crop} ki bovni karni hai", "beej dalne ki machine chahiye",
        "need seed drill", "send seed drill", "sowing {crop}", "sow the seeds", "sowing machine", "drill for sowing",
        "सीड ड्रिल चाहिए", "सीड ड्रिल भेजो", "बुवाई करनी है", "बुवाई करवाना है", "बोवनी करना है", "बोनी करनी है",
        "बीज बोना है", "{crop} बोना है", "{crop} की बुवाई", "{crop} की बोवनी", "बीज डालने की मशीन चाहिए",
    ],
    "harvester": [
        "harvester chahiye", "harvester bhej do", "combine chahiye", "combine harvester bhejo", "katai karni hai",
        "{crop} ki katai karwana hai", "{crop} katna hai", "{crop} katwana hai", "fasal pak gayi", "fasal katni hai",
        "katne ki machine chahiye", "need harvester", "send combine", "harvest the {crop}", "{crop} is ready to cut",
        "हार्वेस्टर चाहिए", "हार्वेस्टर भेजो", "कंबाइन चाहिए", "कंबाइन मशीन भेजो", "कटाई करनी है", "{crop} की कटाई करवाना है",
        "{crop} काटना है", "{crop} कटवाना है", "फसल पक गई है", "फसल काटनी है", "काटने की मशीन चाहिए",
    ],
    "straw_reaper": [
        "straw reaper chahiye", "straw reaper bhejo", "reaper chahiye", "bhusa banana hai", "bhusa banwana hai",
        "bhusa nikalna hai", "bhusa machine chahiye", "narwai saaf karni hai", "narwai hatana hai", "parali saaf karna hai",
        "katai ho gayi ab bhusa banana hai", "gehu kat gaya reaper bhejo", "dantal hatana hai",
        "need straw reaper", "make bhusa", "clear the stubble", "remove crop residue", "reaper after harvest",
        "स्ट्रॉ रीपर चाहिए", "स्ट्रॉ रीपर भेजो", "रीपर चाहिए", "भूसा बनाना है", "भूसा बनवाना है", "भूसा निकालना है",
        "भूसा मशीन चाहिए", "नरवाई साफ करनी है", "नरवाई हटाना है", "पराली साफ करना है", "कटाई हो गई अब भूसा बनाना है", "गेहूं कट गया रीपर भेजो",
    ],
    "small_tool": [
        "sprayer chahiye", "battery sprayer chahiye", "spray pump chahiye", "spray machine do", "dawai chhidakna hai",
        "dawa dalni hai", "keede lag gaye", "safed makkhi lagi hai", "keetnashak chhidakna hai", "water pump chahiye",
        "pani ka pump chahiye", "motor pump chahiye", "sinchai karni hai", "khet me pani dena hai", "pump kiraye par chahiye",
        "need sprayer", "battery sprayer on rent", "spray for insects", "need water pump", "pump for irrigation",
        "स्प्रेयर चाहिए", "बैटरी स्प्रेयर चाहिए", "स्प्रे पंप चाहिए", "दवाई छिड़कनी है", "दवा डालनी है", "कीड़े लग गए हैं",
        "सफेद मक्खी लगी है", "छिड़काव करना है", "पानी का पंप चाहिए", "पानी की मोटर चाहिए", "सिंचाई करनी है", "खेत में पानी देना है",
    ],
    "other": [
        "bill bhej do", "mera bill kitna hai", "kitna paisa baki hai", "hisab dekhna hai", "payment kar diya", "paise baad me dunga",
        "upi kar diya hai", "mera number kab aayega", "token kitna hai", "operator kab aayega", "abhi tak koi nahi aaya",
        "booking cancel karna hai", "namaste", "ram ram", "dhanyavaad", "accha kaam hua", "theek hai", "rate kya hai",
        "kitna charge hai", "office kab khulega", "phone karna", "deposit wapas chahiye", "barish kab hogi", "bill galat hai",
        "send my bill", "how much do i owe", "cancel my booking", "when is my turn", "thanks", "hello", "what is the rate", "call me",
        "बिल भेज दो", "मेरा बिल कितना है", "कितना पैसा बाकी है", "हिसाब देखना है", "पेमेंट कर दिया", "पैसे बाद में दूंगा",
        "मेरा नंबर कब आएगा", "टोकन कितना है", "ऑपरेटर कब आएगा", "बुकिंग कैंसिल करना है", "नमस्कार", "राम राम", "धन्यवाद",
        "अच्छा काम हुआ", "ठीक है", "रेट क्या है", "कितना चार्ज है", "फोन करना", "डिपॉजिट वापस चाहिए", "बारिश कब होगी", "बिल गलत है",
    ],
}
LATIN = {
    "crop": ["soyabean", "soybean", "gehu", "wheat", "chana", "makka", "maize"],
    "before": ["", "", "bhaiya", "namaste", "bhai", "please", "hello", "mujhe", "hamko", "kal", "parso", "sir"],
    "after": ["", "", "kal", "parso", "jaldi", "kal subah", "urgent", "{n} bigha", "{n} acre", "{n} bigha khet hai",
              "{n} acre ke liye", "tomorrow", "on monday", "agle hafte", "{n} june ko", "for {n} acres"],
}
HINDI = {
    "crop": ["सोयाबीन", "गेहूं", "गेहूँ", "चना", "मक्का"],
    "before": ["", "", "भैया", "नमस्ते", "भाई", "मुझे", "हमको", "कल", "परसों"],
    "after": ["", "", "कल", "परसों", "जल्दी", "कल सुबह", "{n} बीघा", "{n} एकड़", "{n} बीघा खेत है", "{n} एकड़ के लिए", "अगले हफ्ते", "{n} जून को"],
}


def typo(text: str, rng: random.Random) -> str:
    """The small spelling slips people make on a phone keyboard."""
    if len(text) < 6 or rng.random() > 0.35:
        return text
    i = rng.randrange(1, len(text) - 2)
    kind = rng.random()
    if kind < 0.4:
        return text[:i] + text[i + 1:]
    if kind < 0.7:
        return text[:i] + text[i] + text[i:]
    return text[:i] + text[i + 1] + text[i] + text[i + 2:]


def build(per_class: int = 1500, seed: int = 7) -> tuple[list[str], list[str]]:
    rng, texts, labels = random.Random(seed), [], []
    for label, phrases in PHRASES.items():
        for _ in range(per_class):
            phrase = rng.choice(phrases)
            words = HINDI if any("\u0900" <= c <= "\u097f" for c in phrase) else LATIN
            plain = label == "other" or rng.random() < 0.1
            parts = [rng.choice(words["before"]), phrase, "" if plain else rng.choice(words["after"])]
            text = " ".join(p for p in parts if p).format(crop=rng.choice(words["crop"]), n=rng.randint(1, 25))
            texts.append(typo(text, rng))
            labels.append(label)
    return texts, labels

"""Which language a text is in, so that the voice pronounces it the right way."""

import re

# The languages the voices were trained on.
LANGUAGES = frozenset(
    "en ko ja ar bg cs da de el es et fi fr hi hr hu id it lt lv nl pl pt ro ru sk sl sv tr uk vi".split()
)
SCRIPTS = (
    ("ko", re.compile("[\uac00-\ud7af\u1100-\u11ff]")),
    ("ja", re.compile("[\u3040-\u30ff]")),
    ("zh", re.compile("[\u4e00-\u9fff]")),
    ("bn", re.compile("[\u0980-\u09ff]")),
    ("hi", re.compile("[\u0900-\u097f]")),
    ("ar", re.compile("[\u0600-\u06ff]")),
    ("el", re.compile("[\u0370-\u03ff]")),
    ("ru", re.compile("[\u0400-\u04ff]")),
)
# Letters that Urdu has and Arabic does not; the same for Ukrainian and Bulgarian next to Russian.
URDU = re.compile("[\u0679\u0688\u0691\u06ba\u06be\u06c1\u06d2\u06cc\u06a9\u06af\u067e\u0686]")
UKRAINIAN = re.compile("[\u0456\u0457\u0454\u0491]", re.I)
RUSSIAN = re.compile("[\u044b\u044d\u0451]", re.I)
# Short words that nearly every sentence of a language contains.
COMMON = {
    "en": "the and is of to in that it you for with this are was have not on be your",
    "hu": "a az és hogy nem egy is van meg ez de ha csak már vagy mint lesz volt ki el",
    "es": "el la de que y en los se del las un por con una su para es al lo no",
    "fr": "le la de et les des en un une du que est pour qui dans sur pas au ce il vous",
    "pt": "o a de que e do da em um para com não uma os no se na por mais as você",
    "de": "der die und in den von zu das mit sich des auf für ist im dem nicht ein eine",
    "it": "il di che e la un a per non in una sono mi ho si lo ma ti le con del",
    "nl": "de het een en van ik te dat die in is niet op zijn aan met voor er",
    "pl": "i w nie na się z do to że jest o jak ale po co tak za od",
    "cs": "a se v na je že to s z do o jsem ale tak po jako už",
    "sk": "a sa v na je že to s z do o som ale tak po ako už",
    "ro": "de și în a la cu pe care nu un o este din mai să se",
    "hr": "i je u na da se za od su s ne to što kao koji",
    "sl": "in je v na da se za so z ne to kot ki pa",
    "sv": "och att det i en på är som för av med den till inte ett",
    "da": "og at det i en på er som for af med den til ikke et",
    "fi": "ja on ei se että hän oli mutta niin kuin tai myös ole",
    "et": "ja on ei see et ta oli aga kui ka või ning",
    "lt": "ir yra ne kad tai su į iš kaip bet ar jis",
    "lv": "un ir ne ka tas ar uz no kā bet vai par",
    "tr": "ve bir bu da de için ne ile çok gibi ama var daha",
    "id": "yang dan di itu dengan untuk tidak ini dari dalam akan pada adalah",
    "vi": "và là của có không được một cho với trong này người những",
}
COMMON = {language: frozenset(words.split()) for language, words in COMMON.items()}
# Letters that point to one language even in a text of two words.
TELLING = (
    ("hu", re.compile("[őű]", re.I)),
    ("es", re.compile("[ñ¿¡]", re.I)),
    ("pt", re.compile("[ãõ]", re.I)),
    ("de", re.compile("ß")),
    ("pl", re.compile("[łżźśćńąę]", re.I)),
    ("cs", re.compile("[řěů]", re.I)),
    ("tr", re.compile("[ğı]", re.I)),
    ("vi", re.compile("[ơưđạảấầẩậắằặẹẻẽếềểệỉịọỏốồổộớờởợụủứừửựỳỵỷỹ]", re.I)),
)


def guess_language(text, hint="en"):
    """The most likely language of a text. The hint, such as the language of the app, decides a tie."""
    letters = max(1, len(re.findall(r"[^\W\d_]", text)))
    for language, script in SCRIPTS:
        # Japanese mixes its own signs with Chinese ones, so a few of them are enough.
        if len(script.findall(text)) / letters > (0.05 if language == "ja" else 0.4):
            if language == "ar" and len(URDU.findall(text)) / letters > 0.04:
                return "ur"
            if language == "ru" and UKRAINIAN.search(text) and not RUSSIAN.search(text):
                return "uk"
            if language == "ru" and hint == "bg" and not RUSSIAN.search(text):
                return "bg"
            return language
    words = re.findall(r"[^\W\d_]+", text.lower())
    scores = {
        language: sum(word in common for word in words) / max(1, len(words))
        for language, common in COMMON.items()
    }
    for language, letters_of_it in TELLING:
        if letters_of_it.search(text):
            scores[language] += 0.12
    if hint in scores:
        scores[hint] += 0.05
    best = max(scores, key=scores.get)
    return best if scores[best] > 0 else "en"

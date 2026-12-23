"""Rule-based Gurmukhi -> Shahmukhi transliteration (for showing Punjabi transcripts in the script
Pakistani Punjabi speakers read). Approximate: short vowels are dropped, as in normal Shahmukhi writing."""

CONSONANTS = {
    "ਕ": "ک", "ਖ": "کھ", "ਗ": "گ", "ਘ": "گھ", "ਙ": "ن", "ਚ": "چ", "ਛ": "چھ", "ਜ": "ج", "ਝ": "جھ", "ਞ": "ن",
    "ਟ": "ٹ", "ਠ": "ٹھ", "ਡ": "ڈ", "ਢ": "ڈھ", "ਣ": "ݨ", "ਤ": "ت", "ਥ": "تھ", "ਦ": "د", "ਧ": "دھ", "ਨ": "ن",
    "ਪ": "پ", "ਫ": "پھ", "ਬ": "ب", "ਭ": "بھ", "ਮ": "م", "ਯ": "ی", "ਰ": "ر", "ਲ": "ل", "ਵ": "و", "ੜ": "ڑ",
    "ਸ": "س", "ਹ": "ہ", "ਸ਼": "ش", "ਖ਼": "خ", "ਗ਼": "غ", "ਜ਼": "ز", "ਫ਼": "ف", "ਲ਼": "ل",
}
NUKTA = {"ਸ": "ਸ਼", "ਖ": "ਖ਼", "ਗ": "ਗ਼", "ਜ": "ਜ਼", "ਫ": "ਫ਼", "ਲ": "ਲ਼"}
INDEPENDENT = {"ਅ": "ا", "ਆ": "آ", "ਇ": "ا", "ਈ": "ای", "ਉ": "ا", "ਊ": "او", "ਏ": "اے", "ਐ": "اے", "ਓ": "او", "ਔ": "او"}
MATRA = {"ਾ": "ا", "ਿ": "", "ੀ": "ی", "ੁ": "", "ੂ": "و", "ੇ": "ی", "ੈ": "ی", "ੋ": "و", "ੌ": "و", "੍": "", "ੱ": ""}
DIGITS = str.maketrans("੦੧੨੩੪੫੬੭੮੯", "۰۱۲۳۴۵۶۷۸۹")


def gurmukhi_to_shahmukhi(text: str) -> str:
    out: list[str] = []
    chars = list(text.translate(DIGITS))
    i = 0
    while i < len(chars):
        c = chars[i]
        nxt = chars[i + 1] if i + 1 < len(chars) else ""
        if c in NUKTA and nxt == "਼":
            c, i = NUKTA[c], i + 1
            nxt = chars[i + 1] if i + 1 < len(chars) else ""
        end_of_word = not nxt or not ("਀" <= nxt <= "੿")
        if c in CONSONANTS:
            out.append(CONSONANTS[c])
        elif c in INDEPENDENT:
            out.append(INDEPENDENT[c])
        elif c in ("ੇ", "ੈ") and end_of_word:
            out.append("ے")
        elif c in MATRA:
            out.append(MATRA[c])
        elif c in ("ਂ", "ੰ"):
            out.append("ں" if end_of_word else "ن")
        elif c == "਼":
            pass
        else:
            out.append(c)
        i += 1
    return "".join(out)

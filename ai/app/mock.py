"""Mock engine: runs with no models and no internet (tests, CI, laptops without the 8 GB of models).

* Text injection replaces speech-to-text.
* Translation uses a fixed phrasebook (mock_phrases.json) of the demo/test sentences in each language;
  English text passes through unchanged.
* Intent uses a small rule-based parser that covers the common phrasings of every catalogue action.
It produces the same response shape as the real engine, so the Node API cannot tell the difference.
"""
import json
import re
import unicodedata

from . import config
from .translate import DIGITS, is_english

PHRASES_PATH = config.ROOT / "app" / "mock_phrases.json"


def _norm(s: str) -> str:
    s = unicodedata.normalize("NFKC", s).translate(DIGITS)
    return re.sub(r"[\s‌‏.,!?؟۔،]+", " ", s).strip()


_PHRASES = {lang: {_norm(k): v for k, v in table.items()} for lang, table in json.loads(PHRASES_PATH.read_text(encoding="utf-8")).items() if not lang.startswith("_")}


def mock_translate(text: str, lang: str) -> dict:
    t = text.translate(DIGITS).strip()
    if is_english(t):
        return {"english": t, "model": "mock-passthrough"}
    hit = _PHRASES.get(lang, {}).get(_norm(t))
    if hit is None:
        return {"english": "", "model": "mock-phrasebook (no match)"}
    return {"english": hit, "model": "mock-phrasebook"}


# ------------------------------------------------------------------ rule-based English parser
NUM_WORDS = {"zero": 0, "a": 1, "an": 1, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9,
             "ten": 10, "eleven": 11, "twelve": 12, "fifteen": 15, "twenty": 20, "thirty": 30, "forty": 40, "fifty": 50, "hundred": 100}


def words_to_numbers(s: str) -> str:
    s = re.sub(r"(?<=\d),(?=\d{3})", "", s)
    s = re.sub(r"\b(\d+(?:\.\d+)?)\s*(k|thousand)\b", lambda m: str(int(float(m.group(1)) * 1000)), s, flags=re.I)
    s = re.sub(r"\b(\d+(?:\.\d+)?)\s*(lakh|lac)\b", lambda m: str(int(float(m.group(1)) * 100000)), s, flags=re.I)
    def spell(m: re.Match) -> str:
        n = NUM_WORDS[m.group(1).lower()]
        mult = {"thousand": 1000, "hundred": 100, "lakh": 100000}.get((m.group(2) or "").lower(), 1)
        return str(n * mult)
    return re.sub(r"\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty)\s*(thousand|hundred|lakh)?\b", spell, s, flags=re.I)


NAME = r"([A-Z][a-z]+(?: [A-Z][a-z]+)?)"
AMOUNT = r"(?:rs\.?\s*|rupees\s*)?(\d+)(?:\s*(?:rs|rupees))?"
UNITS = r"(?:packets?|packs?|kg|kilos?|grams?|litres?|liters?|metres?|meters?|dozens?|boxes|box|bags?|bottles?|pieces?|pcs|suits?)"
EXPENSES = ["rent", "electricity", "gas", "water", "salary", "transport", "repair", "food", "phone"]


def _p(type_: str, **params) -> dict:
    return {"type": type_, "params": params}


def _clause(c: str, last_name: str | None) -> tuple[dict | None, str | None]:
    low = c.lower()
    name_of = lambda m, i=1: m.group(i) if m and m.group(i) and m.group(i).lower() not in ("he", "she", "they", "i") else last_name  # noqa: E731
    if re.search(r"\b(weather|joke|cricket|song|movie|news|hello|how are you)\b", low):
        return _p("unrelated"), last_name
    if m := re.search(r"(?:who|which customers?) (?:has not|hasn't|have not|haven't|didn't|did not) paid|pending dues|who owes|dues", low):
        return _p("report.pending_dues"), last_name
    if m := re.search(r"best customer(?:s)?(?: (?:this|of the) (week|month))?", low):
        return _p("report.best_customer", period=m.group(1) or "month"), last_name
    if re.search(r"(stock|inventory) report|low stock|what is in stock|how much stock", low):
        return _p("report.inventory"), last_name
    if re.search(r"summary|how was (?:the )?(?:day|business)", low):
        return _p("report.daily_summary", date="yesterday" if "yesterday" in low else "today"), last_name
    if re.search(r"(?:sales|sold|sell)\b.*\b(today|yesterday)|(today|yesterday)'?s? sales", low):
        return _p("report.daily_sales", date="yesterday" if "yesterday" in low else "today"), last_name
    if m := re.search(r"(?i:remind|send (?:a )?reminder to) " + NAME, c):
        return _p("reminder.send", customerName=m.group(1)), m.group(1)
    if m := re.search(r"(?:add|new) customer " + NAME + r"(?:.*?(\+?\d[\d -]{9,}))?", c, re.I):
        return _p("customer.create", name=m.group(1), phone=(m.group(2) or "").replace(" ", "").replace("-", "") or None), m.group(1)
    if m := re.search(r"(?:add|new) supplier " + NAME + r"(?:.*?(\+?\d[\d -]{9,}))?", c, re.I):
        return _p("supplier.create", name=m.group(1), phone=(m.group(2) or "").replace(" ", "").replace("-", "") or None), last_name
    for e in EXPENSES:
        if e in low and re.search(r"\b(bill|paid|expense|spent)\b", low) and (m := re.search(r"(\d+)", low)) and not re.search(r"\b[A-Z][a-z]+ (?:has )?paid", c):
            return _p("expense.record", category=e, amount=int(m.group(1)), note=None), last_name
    if m := re.search(r"(?i:give|gave) ([A-Z][a-z]+(?: (?!Rs\b|Rupees\b)[A-Z][a-z]+)?)(?:\s+(?i:a))?\s+(?:(?i:rs\.?)\s*)?(\d+)\s*(?:(?i:rupees)\s*)?(?i:off|discount)", c):
        return _p("invoice.discount", customerName=m.group(1), amount=int(m.group(2)), invoiceNumber=None), m.group(1)
    # Sending / transferring / giving money TO a person (English + common Roman Urdu phrasing).
    if m := re.search(r"(?i:send|transfer|pay|give)\s+" + AMOUNT + r"\s+(?i:to|for)\s+" + NAME + r"(?:.*?(\+?\d[\d -]{9,}))?", c):
        method = next((w for w in ("easypaisa", "jazzcash", "bank", "cash") if w in low), None)
        phone = re.sub(r"[\s-]", "", m.group(3)) if m.group(3) else None
        return _p("payment.send", customerName=m.group(2), amount=int(m.group(1)), phone=phone, method=method, note=None), m.group(2)
    if m := re.search(r"(?i:send|transfer|pay|give)\s+" + NAME + r"\s+" + AMOUNT + r"(?:.*?(\+?\d[\d -]{9,}))?", c):
        if not re.search(r"\b(?:off|discount)\b", low):
            method = next((w for w in ("easypaisa", "jazzcash", "bank", "cash") if w in low), None)
            phone = re.sub(r"[\s-]", "", m.group(3)) if m.group(3) else None
            return _p("payment.send", customerName=m.group(1), amount=int(m.group(2)), phone=phone, method=method, note=None), m.group(1)
    if m := re.search(NAME + r"\s+(?i:ko)\s+" + AMOUNT + r"\s*(?i:bhej|bhejo|bhej do|de|de do|send|transfer)(?:\s+(?i:do))?(?:.*?(\+?\d[\d -]{9,}))?", c):
        method = next((w for w in ("easypaisa", "jazzcash", "bank", "cash") if w in low), None)
        phone = re.sub(r"[\s-]", "", m.group(3)) if m.group(3) else None
        return _p("payment.send", customerName=m.group(1), amount=int(m.group(2)), phone=phone, method=method, note=None), m.group(1)
    if m := re.search(r"(?:" + NAME + r"|\b[Hh]e|\b[Ss]he)\s+(?:has\s+)?(?:paid|gave(?: me)?)\s+(?:me\s+)?" + AMOUNT, c):
        method = next((w for w in ("easypaisa", "jazzcash", "bank", "cash") if w in low), None)
        n = name_of(m)
        return _p("payment.record", customerName=n, amount=int(m.group(2)), method=method), n
    if m := re.search(r"bought (\d+) " + UNITS + r"? ?(?:of )?([a-z ]+?) from " + NAME + r"(?: at| for)? " + AMOUNT, c, re.I):
        return _p("purchase.record", supplierName=m.group(3), items=[{"productName": m.group(2).strip(), "qty": int(m.group(1)), "unitCost": int(m.group(4))}]), last_name
    if m := re.search(r"(?:" + NAME + r"|\b[Hh]e|\b[Ss]he)\s+(?:bought|took|purchased)\s+(?:(\d+)\s+" + UNITS + r"?\s*(?:of\s+)?|an?\s+|one\s+)?([a-z ]+?)(?:\s+(?:for|at)\s+" + AMOUNT + r"(?:\s+each)?)?$", c):
        n = name_of(m)
        price = int(m.group(4)) if m.group(4) else None
        qty = int(m.group(2)) if m.group(2) else 1
        unit_price = (price // qty if price and "each" not in low and qty > 1 else price)
        return _p("invoice.create", customerName=n, items=[{"productName": m.group(3).strip(), "qty": qty, "unitPrice": unit_price}]), n
    if m := re.search(r"sold\s+(?:(\d+)\s+" + UNITS + r"?\s*(?:of\s+)?|an?\s+)?([a-z ]+?)\s+to\s+" + NAME + r"(?:\s+(?:for|at)\s+" + AMOUNT + r")?", c):
        qty = int(m.group(1)) if m.group(1) else 1
        return _p("invoice.create", customerName=m.group(3), items=[{"productName": m.group(2).strip(), "qty": qty, "unitPrice": int(m.group(4)) if m.group(4) else None}]), m.group(3)
    if m := re.search(r"(?:add|received|got)\s+(\d+)\s+" + UNITS + r"?\s*(?:of\s+)?([a-z ]+?)(?:\s+(?:at|for)\s+" + AMOUNT + r"(?:\s+each)?)?$", low):
        return _p("stock.add", productName=m.group(2).strip(), qty=int(m.group(1)), unitPrice=int(m.group(3)) if m.group(3) else None), last_name
    if m := re.search(r"(\d+)\s+" + UNITS + r"?\s*(?:of\s+)?([a-z ]+?)\s+(?:got |were |are )?(?:damaged|broken|expired|lost|used)", low):
        return _p("stock.reduce", productName=m.group(2).strip(), qty=int(m.group(1)), reason="damaged"), last_name
    if m := re.search(r"(?:only\s+)?(\d+)\s+" + UNITS + r"?\s*(?:of\s+)?([a-z ]+?)\s+(?:left|remaining) in stock|set (?:the )?stock of ([a-z ]+?) to (\d+)", low):
        if m.group(3):
            return _p("stock.adjust", productName=m.group(3).strip(), qty=int(m.group(4))), last_name
        return _p("stock.adjust", productName=m.group(2).strip(), qty=int(m.group(1))), last_name
    if m := re.search(r"(?:price of|change (?:the )?price of) ([a-z ]+?) (?:is|to) " + AMOUNT, low):
        return _p("product.update", productName=m.group(1).strip(), price=int(m.group(2)), newName=None, unit=None), last_name
    if m := re.search(r"(?:how much|how many) ([a-z ]+?) (?:is |are )?(?:left|in stock)|stock of ([a-z ]+)", low):
        return _p("product.search", query=(m.group(1) or m.group(2)).strip()), last_name
    if m := re.search(r"(?:last bill|bill) of " + NAME + r"|" + NAME + r"'s (?:last )?bill", c):
        n = m.group(1) or m.group(2)
        return _p("invoice.get", invoiceNumber=None, customerName=n), n
    if m := re.search(r"\b(INV-\d{6})\b", c, re.I):
        return _p("invoice.get", invoiceNumber=m.group(1).upper(), customerName=None), last_name
    if re.search(r"\b(delete|refund|loan|salary slip|tax|gst|order online)\b", low):
        return _p("unsupported", request=c), last_name
    return None, last_name


def mock_intent(english: str, context: dict | None = None) -> dict:
    text = words_to_numbers(english).strip()
    if context and context.get("actions"):
        return {"intent": _fill_from_answer(context, text), "model": "mock-rules"}
    # A correction replaces the previous number: "for 1200, no sorry, 1500" -> 1500
    text = re.sub(r"(\d+)(?:\s*rupees)?,?\s*(?:no|sorry|no sorry|I mean|I meant)[,\s]+(?:I mean[t]?\s+)?(?:rs\.?\s*)?(\d+)", r"\2", text, flags=re.I)
    clauses = [c.strip(" ,") for c in re.split(r"(?:\.\s+|\s*;\s*|,?\s+and\s+(?=(?:he|she|[A-Z][a-z]+|add|remind|give|who|what|how|show)\b))", text) if c.strip(" ,.")]
    actions, last_name = [], None
    for c in clauses:
        a, last_name = _clause(c.rstrip("."), last_name)
        if a:
            actions.append(a)
    if not actions:
        actions = [_p("unsupported", request=english[:200])]
    return {"intent": {"actions": actions[:5]}, "model": "mock-rules"}


def _fill_from_answer(context: dict, answer: str) -> dict:
    """Clarification answers in mock mode: put the first number / name from the answer into the missing slot."""
    actions = json.loads(json.dumps(context["actions"]))
    num = re.search(r"\d+", answer)
    name = re.search(NAME, answer)
    for path in context.get("missing", []):
        for a in actions:
            target, key = a["params"], path
            if "." in path:   # items[0].unitPrice
                arr, rest = path.split("[", 1)
                idx, key = rest.split("].", 1)
                target = a["params"].get(arr, [{}])[int(idx)]
            if key in ("amount", "unitPrice", "unitCost", "qty", "price") and num:
                target[key] = int(num.group(0))
            elif name and key.lower().endswith("name"):
                target[key] = name.group(1)
            elif key == "phone" and num:
                target[key] = re.sub(r"\D", "", answer)
    return {"actions": actions}

"""Stage 3: intent extraction, English request -> {"actions": [...]} following the catalogue's JSON Schema.

LlmIntent: Qwen2.5-1.5B-Instruct (PyTorch, CPU). The prompt is generated from the catalogue schema exported
by the Node API. The model's output is NOT trusted: the Node API validates it strictly (stage 4).
"""
import json
import threading

from . import config


def load_schema() -> dict:
    return json.loads(config.SCHEMA_PATH.read_text(encoding="utf-8"))


def describe_catalogue(schema: dict) -> str:
    lines = []
    for variant in schema["properties"]["actions"]["items"]["anyOf"]:
        t = variant["properties"]["type"]["const"]
        params = variant["properties"]["params"]["properties"]
        ps = []
        for name, p in params.items():
            desc = p.get("description", "")
            enum = next((a.get("enum") for a in p.get("anyOf", []) if "enum" in a), None)
            if p.get("type") == "array":
                inner = ", ".join(p["items"]["properties"])
                ps.append(f"{name}: list of {{{inner}}}")
            else:
                ps.append(f"{name}" + (f" (one of {', '.join(enum)})" if enum else f" ({desc})" if desc else ""))
        lines.append(f"- {t}: {variant.get('description', '')}. params: {'; '.join(ps) if ps else 'none'}")
    return "\n".join(lines)


RULES = """You convert ONE request from a shop owner (translated to English) into JSON. Reply with JSON only: {"actions": [...]}.
Every request is new and independent.
Rules:
1. Use only the action types listed below. One action per thing the owner asks for (at most 5).
2. Include every param of the action. Use null for anything the owner did not say. NEVER invent names, prices, amounts or suppliers.
3. Amounts are whole rupees as numbers: "12,000" or "twelve thousand" -> 12000.
4. If the owner corrects a value ("700, sorry, 900"), output only the corrected value and nothing about the mistake.
5. "<person> bought/took X" means a CUSTOMER bought from this shop = invoice.create (never purchase.record).
   For unitPrice: "at 900 each" / "900 per kg" -> unitPrice: 900.
   "3 kg rice for 900" (total price given for the quantity) -> divide total by qty: unitPrice: 300.
   Money a customer gives/pays to this shop = payment.record.
   Sending, giving, transferring, or paying money TO a person/customer (e.g. "send 500 to Ali", "give 500 to Ali", "transfer 500 to Ali via JazzCash", "pay Ali 500", "make a receipt of 500 for Ali", "Ali ko 500 bhej do") = payment.send (include phone if said, NEVER mark sending/transferring/giving money to a person as unrelated or unsupported!).
   If the owner asks to add a customer without a phone number, still output customer.create with phone: null so the app asks for the mobile number.
   Only "I/we bought ... FROM <supplier>" = purchase.record.
   Stock simply arriving = stock.add. Bills the owner pays (rent, electricity, gas, wages) = expense.record.
6. Questions (sales, dues, stock, best customer, bills, finding someone, checking someone's account/balance) = the matching query action.
7. Prefer a matching business action whenever the request could reasonably be a shop operation. Only a business request truly absent from the list (e.g. booking flights, income tax filing) = unsupported. Only clearly non-business chat (weather, jokes, songs) = unrelated.
   Never return an empty list.
8. qty is 1 when the owner says "a", "an" or "one" item.
Actions:
"""

# Examples deliberately use other names/products than the evaluation set (eval/testset.json).
EXAMPLES = [
    ("Kashif took two shirts at 900 each and gave 1000.",
     {"actions": [
         {"type": "invoice.create", "params": {"customerName": "Kashif", "items": [{"productName": "shirt", "qty": 2, "unitPrice": 900}]}},
         {"type": "payment.record", "params": {"customerName": "Kashif", "amount": 1000, "method": None}}]}),
    ("Nadia bought a mobile cover.",
     {"actions": [{"type": "invoice.create", "params": {"customerName": "Nadia", "items": [{"productName": "mobile cover", "qty": 1, "unitPrice": None}]}}]}),
    ("Got 30 bottles of shampoo from Faisal Traders for 250 each.",
     {"actions": [{"type": "purchase.record", "params": {"supplierName": "Faisal Traders", "items": [{"productName": "shampoo", "qty": 30, "unitCost": 250}]}}]}),
    ("Usman paid 700, sorry, 900 through JazzCash.",
     {"actions": [{"type": "payment.record", "params": {"customerName": "Usman", "amount": 900, "method": "jazzcash"}}]}),
    ("Send 500 rupees to Hamna.",
     {"actions": [{"type": "payment.send", "params": {"customerName": "Hamna", "amount": 500, "phone": None, "method": None, "note": None}}]}),
    ("Transfer 1500 to Zara on 03001234567 via EasyPaisa.",
     {"actions": [{"type": "payment.send", "params": {"customerName": "Zara", "amount": 1500, "phone": "03001234567", "method": "easypaisa", "note": None}}]}),
    ("How much soap is left?", {"actions": [{"type": "product.search", "params": {"query": "soap"}}]}),
    ("Gas bill 2200 paid.", {"actions": [{"type": "expense.record", "params": {"category": "gas", "amount": 2200, "note": None}}]}),
    ("Book a flight to Lahore.", {"actions": [{"type": "unsupported", "params": {"request": "book a flight"}}]}),
    ("Play a song.", {"actions": [{"type": "unrelated", "params": {}}]}),
]


def system_prompt(schema: dict) -> str:
    ex = "\n".join(f"Request: {q}\nJSON: {json.dumps(a)}" for q, a in EXAMPLES)
    return RULES + describe_catalogue(schema) + "\n\nExamples:\n" + ex


def build_user_message(english: str, context: dict | None) -> str:
    if not context:
        return f"Request: {english}"
    return (
        "Earlier the owner asked for these actions (JSON): " + json.dumps(context.get("actions", []), ensure_ascii=False)
        + "\nThe app asked: " + str(context.get("question", ""))
        + "\nThe owner now answers: " + english
        + "\nReturn the complete actions with the answer filled in."
    )


def first_json_object(text: str):
    """The model is asked for JSON only; take the first balanced {...} and parse it."""
    start = text.find("{")
    depth, in_str, esc = 0, False, False
    for i, ch in enumerate(text[start:] if start >= 0 else "", start):
        if in_str:
            esc = (ch == "\\") and not esc
            if ch == '"' and not esc:
                in_str = False
            continue
        if ch == '"':
            in_str = True
        elif ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                return json.loads(text[start:i + 1])
    raise ValueError("no JSON object")


class LlmIntent:
    """Qwen2.5-1.5B-Instruct with PyTorch on the CPU, greedy decoding.

    The system prompt and examples are the same for every request, so their key/value cache is
    computed once at start-up and copied for each request: only the owner's sentence is processed.
    """

    def __init__(self):
        import torch
        from transformers import AutoModelForCausalLM, AutoTokenizer, DynamicCache

        path = config.model_path(config.LLM_REPO)
        if not path:
            raise RuntimeError("LLM not downloaded (run scripts/download_models.py)")
        torch.set_num_threads(config.THREADS)
        self.torch = torch
        self.schema = load_schema()
        self.tok = AutoTokenizer.from_pretrained(path, local_files_only=True)
        self.model = AutoModelForCausalLM.from_pretrained(path, dtype=torch.bfloat16, local_files_only=True).eval()   # bf16 halves memory (about 3.1 GB); the laptop cannot commit the 6 GB FP32 needs
        self.prefix_messages = [{"role": "system", "content": system_prompt(self.schema)}]
        prefix_text = self.tok.apply_chat_template(self.prefix_messages, tokenize=False)
        self.prefix_ids = self.tok(prefix_text, return_tensors="pt").input_ids
        self.prefix_cache = DynamicCache()
        with torch.inference_mode():
            self.model(self.prefix_ids, past_key_values=self.prefix_cache, use_cache=True, logits_to_keep=1)   # only the cache is needed
        self.lock = threading.Lock()

    def extract(self, english: str, context: dict | None = None) -> dict:
        import copy
        messages = self.prefix_messages + [{"role": "user", "content": build_user_message(english, context)}]
        text = self.tok.apply_chat_template(messages, tokenize=False, add_generation_prompt=True)
        ids = self.tok(text, return_tensors="pt").input_ids
        n = self.prefix_ids.shape[1]
        reuse = ids.shape[1] > n and bool((ids[0, :n] == self.prefix_ids[0]).all())
        with self.lock, self.torch.inference_mode():
            out = self.model.generate(
                ids, attention_mask=self.torch.ones_like(ids), max_new_tokens=400, do_sample=False,
                past_key_values=copy.deepcopy(self.prefix_cache) if reuse else None,
                pad_token_id=self.tok.eos_token_id,
            )
        reply = self.tok.decode(out[0, ids.shape[1]:], skip_special_tokens=True)
        try:
            data = first_json_object(reply)
        except (ValueError, json.JSONDecodeError):
            data = {"_raw": reply[:2000]}   # returned as-is; the Node API rejects it
        if data.get("actions") == []:
            data = {"actions": [{"type": "unrelated", "params": {}}]}   # nothing actionable was asked
        return {"intent": data, "model": config.model_tag(config.LLM_REPO)}

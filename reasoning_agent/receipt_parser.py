"""Turns one order-receipt email into a structured receipt (one small Claude call per new email).

Runs when a receipt arrives, before the daily agent run, so the daily call only
reads prepared data. Output: {"is_receipt", "merchant", "kind", "items", "total_usd"};
the email's own timestamp becomes received_at.
"""

from __future__ import annotations

import json

PARSER_MODEL = "claude-haiku-5-5"

PARSER_PROMPT = """You read one email and decide whether it is an order receipt (food delivery, takeout, coffee shop, bakery, store). If it is, extract the merchant (the restaurant or shop, not the delivery app), whether it is a takeout/delivery meal ("takeout") or another purchase ("purchase"), each ordered item as it is written (keep size words such as "large"), and the total in US dollars. If it is not a receipt, set is_receipt to false and leave the other fields empty."""

SCHEMA = {
    "type": "object",
    "properties": {
        "is_receipt": {"type": "boolean"},
        "merchant": {"type": "string"},
        "kind": {"type": "string", "enum": ["takeout", "purchase", "none"]},
        "items": {"type": "array", "items": {"type": "string"}},
        "total_usd": {"type": "number"},
    },
    "required": ["is_receipt", "merchant", "kind", "items", "total_usd"],
    "additionalProperties": False,
}


class ReceiptParseError(RuntimeError):
    pass


class ReceiptParser:
    def __init__(self, api_key=None, model=PARSER_MODEL, client=None):
        self.model = model
        self._client = client
        self.api_key = api_key

    def _client_(self):
        if self._client is None:
            import anthropic

            self._client = anthropic.Anthropic(api_key=self.api_key) if self.api_key else anthropic.Anthropic()
        return self._client

    def parse(self, sender, subject, body, received_at):
        """Structured receipt dict, or None if the email is not a receipt."""
        resp = self._client_().messages.create(
            model=self.model,
            max_tokens=2000,
            output_config={"effort": "low", "format": {"type": "json_schema", "schema": SCHEMA}},
            system=PARSER_PROMPT,
            messages=[{"role": "user", "content": f"From: {sender}\nSubject: {subject}\n\n{body[:20000]}"}],
        )
        if resp.stop_reason in ("refusal", "max_tokens"):
            raise ReceiptParseError(f"stop_reason={resp.stop_reason}")
        text = next((b.text for b in resp.content if b.type == "text"), None)
        if not text:
            raise ReceiptParseError("no text block")
        r = json.loads(text)
        if not r["is_receipt"] or not r["items"]:
            return None
        return {"received_at": received_at, "from": sender, "merchant": r["merchant"],
                "kind": "takeout" if r["kind"] == "takeout" else None, "items": r["items"],
                "total_usd": r["total_usd"]}

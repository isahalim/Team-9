"""Card transactions from Plaid (POST /transactions/sync): merchant, amount, date. No item lists.

Plaid gives the merchant (restaurant) name, never what she ordered. The name is
used only to sort a purchase into a category; it never appears in anything she
sees (GR content rule: never name what she bought or ordered).

authorized_datetime is UTC and often null. When present it is converted to her
time zone; when null the purchase has no time, so the time-of-day rules
(know_16, afternoon caffeine) cannot use it.

One Plaid access token per linked account; the token store gives it to us.
https://plaid.com/docs/api/products/transactions/#transactionssync
"""

from __future__ import annotations

import re
from datetime import date, datetime
from zoneinfo import ZoneInfo

from ..http_client import HttpClient
from ..streams import Purchase, StreamAdapter

PLAID_HOSTS = {"sandbox": "https://sandbox.plaid.com", "production": "https://production.plaid.com"}


class PlaidPurchases(StreamAdapter):
    name = "purchases"
    CAFFEINE = ("STARBUCKS", "COFFEE", "CAFE", "DUNKIN", "PEET", "BLUE BOTTLE", "ESPRESSO")
    ALCOHOL = ("LIQUOR", "WINE", "SPIRITS", "BREWERY", "TAPROOM", "SPEC'S", "TOTAL WINE", "BINNY")
    BAR = re.compile(r"\b(PUB|TAVERN|SALOON|BREWPUB|BEER GARDEN|WINE BAR|COCKTAIL BAR|COCKTAIL LOUNGE)\b")
    SWEET = ("INSOMNIA", "BOBA", "DONUT", "CANDY", "BAKERY", "ICE CREAM", "CRUMBL", "GELATO", "SWEETS")

    def __init__(self, client_id, secret, access_token, env="sandbox", http=None, timezone="UTC"):
        self.tz = ZoneInfo(timezone)
        self.url = PLAID_HOSTS[env] + "/transactions/sync"
        self.auth = {"client_id": client_id, "secret": secret, "access_token": access_token}
        self.http = http or HttpClient()
        self._rows = None  # one sync per run; the daily job reads a few windows from it

    def classify(self, p):
        name = (p.get("name") or "").upper()
        detailed = ((p.get("personal_finance_category") or {}).get("detailed") or "")
        if "MEMBERSHIP" in name or "DASHPASS" in name or detailed.startswith("GENERAL_SERVICES"):
            return "subscription"
        if any(k in name for k in self.ALCOHOL) or "BEER_WINE_AND_LIQUOR" in detailed or self.BAR.search(name):
            return "alcohol"
        if any(k in name for k in self.CAFFEINE) or detailed == "FOOD_AND_DRINK_COFFEE":
            return "caffeine"
        if any(k in name for k in self.SWEET):
            return "sweet"
        if detailed == "FOOD_AND_DRINK_GROCERIES":
            return "grocery"
        if detailed.startswith("FOOD_AND_DRINK"):
            return "food_delivery" if p.get("payment_channel") == "online" else "other"
        return "other"

    def _sync(self):
        """All transactions, paging with the cursor. Production would store the cursor and rows per user."""
        rows, cursor = {}, None
        while True:
            body = dict(self.auth, count=500, **({"cursor": cursor} if cursor else {}))
            r = self.http.post_json(self.url, body)
            for t in r.get("added", []) + r.get("modified", []):
                rows[t["transaction_id"]] = t
            for t in r.get("removed", []):
                rows.pop(t["transaction_id"], None)
            cursor = r.get("next_cursor")
            if not r.get("has_more"):
                return list(rows.values())

    def fetch(self, start, end):
        if self._rows is None:
            self._rows = self._sync()
        out = []
        for p in self._rows:
            bought = date.fromisoformat((p.get("authorized_date") or p["date"])[:10])  # the purchase date
            if not start <= bought <= end:
                continue
            t = p.get("authorized_datetime")
            local = datetime.fromisoformat(t.replace("Z", "+00:00")).astimezone(self.tz) if t else None
            out.append(Purchase(bought, p.get("merchant_name") or p.get("name"), float(p["amount"]),
                                self.classify(p), local.replace(tzinfo=None) if local else None))
        return sorted(out, key=lambda x: x.day)

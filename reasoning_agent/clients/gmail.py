"""Order receipts from Gmail (gmail.readonly), structured by receipt_parser.py.

    GET https://gmail.googleapis.com/gmail/v1/users/me/messages?q=...
    GET https://gmail.googleapis.com/gmail/v1/users/me/messages/{id}?format=full

The OAuth access token comes from her Google sign-in (gmail.readonly is a
restricted scope: it needs Google's CASA security review before launch).
Each message is parsed once; pass a dict-like `cache` that persists to keep it
that way across runs.
"""

from __future__ import annotations

import base64
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from ..http_client import HttpClient
from ..streams import GmailReceipts, StreamAdapter

GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me/messages"
RECEIPT_QUERY = ('(subject:(receipt OR order OR "your order") OR from:(doordash.com OR ubereats.com OR '
                 'grubhub.com OR toasttab.com OR squareup.com))')


def _text(payload):
    """Plain-text body of a Gmail message payload (falls back to HTML)."""
    parts, plain, html = [payload], [], []
    while parts:
        p = parts.pop()
        parts.extend(p.get("parts") or [])
        data = (p.get("body") or {}).get("data")
        if data:
            txt = base64.urlsafe_b64decode(data + "==").decode(errors="replace")
            (plain if p.get("mimeType") == "text/plain" else html).append(txt)
    return "\n".join(plain or html)


class GmailReceiptsClient(StreamAdapter):
    name = "gmail_receipts"

    def __init__(self, access_token, parser, tz="UTC", http=None, cache=None):
        self.tz = ZoneInfo(tz)  # receipt times in her local time (the timing rules use local hours)
        self.headers = {"Authorization": f"Bearer {access_token}"}
        self.parser = parser
        self.http = http or HttpClient()
        self.cache = cache if cache is not None else {}  # message id -> parsed receipt or None

    def _receipts(self, start, end):
        q = f"{RECEIPT_QUERY} after:{start:%Y/%m/%d} before:{(end + timedelta(days=1)):%Y/%m/%d}"
        ids, token = [], None
        while True:
            r = self.http.get_json(GMAIL, self.headers, {"q": q, "maxResults": 100,
                                                         **({"pageToken": token} if token else {})})
            ids += [m["id"] for m in r.get("messages", [])]
            token = r.get("nextPageToken")
            if not token:
                break
        out = []
        for mid in ids:
            if mid not in self.cache:
                m = self.http.get_json(f"{GMAIL}/{mid}", self.headers, {"format": "full"})
                hdr = {h["name"].lower(): h["value"] for h in m["payload"].get("headers", [])}
                when = datetime.fromtimestamp(int(m["internalDate"]) / 1000, tz=self.tz).isoformat()
                self.cache[mid] = self.parser.parse(hdr.get("from", ""), hdr.get("subject", ""),
                                                    _text(m["payload"]), when)
            if self.cache[mid]:
                out.append(self.cache[mid])
        return out

    def fetch(self, start, end):
        return GmailReceipts(self._receipts(start, end)).fetch(start, end)

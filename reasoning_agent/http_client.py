"""Small JSON-over-HTTPS helper used by every API client (stdlib only).

Retries network errors and 429/5xx with exponential backoff. Tests swap it for
a fake with the same two methods.
"""

from __future__ import annotations

import json
import time
import urllib.error
import urllib.parse
import urllib.request


class HttpError(RuntimeError):
    def __init__(self, status, url, body=""):
        super().__init__(f"HTTP {status} for {url}: {body[:300]}")
        self.status = status


class HttpClient:
    def __init__(self, timeout=20, retries=3, backoff=1.0):
        self.timeout, self.retries, self.backoff = timeout, retries, backoff

    def get_json(self, url, headers=None, params=None):
        if params:
            url = f"{url}?{urllib.parse.urlencode(params, doseq=True)}"
        return self._send(urllib.request.Request(url, headers=headers or {}, method="GET"))

    def post_json(self, url, body, headers=None):
        h = {"Content-Type": "application/json", **(headers or {})}
        return self._send(urllib.request.Request(url, data=json.dumps(body).encode(), headers=h, method="POST"))

    def _send(self, req):
        for attempt in range(self.retries + 1):
            try:
                with urllib.request.urlopen(req, timeout=self.timeout) as r:
                    return json.loads(r.read() or b"null")
            except urllib.error.HTTPError as e:
                body = e.read().decode(errors="replace")
                if e.code in (429, 500, 502, 503, 504) and attempt < self.retries:
                    time.sleep(self.backoff * 2 ** attempt)
                    continue
                raise HttpError(e.code, req.full_url, body) from e
            except urllib.error.URLError:
                if attempt < self.retries:
                    time.sleep(self.backoff * 2 ** attempt)
                    continue
                raise

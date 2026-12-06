"""Daily weather from the Apple WeatherKit REST API (forecastDaily data set).

    GET https://weatherkit.apple.com/api/v1/weather/{language}/{lat}/{lon}
        ?dataSets=forecastDaily&dailyStart=...&dailyEnd=...&timezone=...

Auth is a short-lived ES256 JWT signed with the WeatherKit key from the Apple
developer account (needs PyJWT with cryptography: pip install "pyjwt[crypto]").
https://developer.apple.com/documentation/weatherkitrestapi
"""

from __future__ import annotations

import time
from datetime import date, datetime, timedelta
from pathlib import Path

from ..http_client import HttpClient
from ..streams import StreamAdapter, Weather

BASE = "https://weatherkit.apple.com/api/v1/weather"


def weatherkit_token(team_id, service_id, key_id, private_key_pem, ttl=1800):
    import jwt  # PyJWT

    now = int(time.time())
    return jwt.encode({"iss": team_id, "iat": now, "exp": now + ttl, "sub": service_id}, private_key_pem,
                      algorithm="ES256", headers={"kid": key_id, "id": f"{team_id}.{service_id}"})


class WeatherKitClient(StreamAdapter):
    name = "weather"

    def __init__(self, lat, lon, timezone, token_provider, http=None, language="en"):
        self.url = f"{BASE}/{language}/{lat}/{lon}"
        self.timezone = timezone
        self.token_provider = token_provider  # () -> JWT string
        self.http = http or HttpClient()

    @classmethod
    def from_config(cls, cfg, lat, lon, timezone, http=None):
        pem = Path(cfg.weatherkit_private_key_path).read_text() if cfg.weatherkit_private_key_path else ""
        return cls(lat, lon, timezone,
                   lambda: weatherkit_token(cfg.weatherkit_team_id, cfg.weatherkit_service_id,
                                            cfg.weatherkit_key_id, pem), http)

    def fetch(self, start, end):
        r = self.http.get_json(self.url, {"Authorization": f"Bearer {self.token_provider()}"},
                               {"dataSets": "forecastDaily", "timezone": self.timezone,
                                "dailyStart": f"{start.isoformat()}T00:00:00Z",
                                "dailyEnd": f"{(end + timedelta(days=1)).isoformat()}T00:00:00Z"})
        out = []
        for w in (r or {}).get("forecastDaily", {}).get("days", []):
            day = date.fromisoformat(w["forecastStart"][:10])
            if not start <= day <= end:
                continue
            dt = w.get("daytimeForecast") or {}
            out.append(Weather(day, w.get("conditionCode", ""), dt.get("cloudCover"), w.get("precipitationChance"),
                               w.get("temperatureMax"),
                               datetime.fromisoformat(w["sunset"]) if w.get("sunset") else None))
        return out

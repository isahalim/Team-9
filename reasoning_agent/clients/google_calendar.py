"""Busy times from Google Calendar (Calendar API v3, events.list on her primary calendar).

    GET https://www.googleapis.com/calendar/v3/calendars/primary/events
        ?timeMin=...&timeMax=...&singleEvents=true&orderBy=startTime&timeZone=...

OAuth scope: https://www.googleapis.com/auth/calendar.readonly (the persona
source catalog's google_calendar_api). The token store gives her access token;
refreshing it is the token store's job.
https://developers.google.com/calendar/api/v3/reference/events/list

No knowledge rule reads calendar data. The agent uses it only to move the
day's nudge out of a meeting (GR R3 quiet hours "plus work hours"). Only start
and end times are kept: never titles, attendees or locations (GR privacy:
minimum detail).
"""

from __future__ import annotations

from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

from ..http_client import HttpClient
from ..streams import BusyEvent, StreamAdapter

URL = "https://www.googleapis.com/calendar/v3/calendars/primary/events"


class GoogleCalendarBusy(StreamAdapter):
    name = "calendar"

    def __init__(self, access_token, timezone="UTC", http=None):
        self.headers = {"Authorization": f"Bearer {access_token}"}
        self.tz = ZoneInfo(timezone)
        self.timezone = timezone
        self.http = http or HttpClient()

    def fetch(self, start, end):
        t0 = datetime.combine(start, time.min, self.tz)
        t1 = datetime.combine(end + timedelta(days=1), time.min, self.tz)
        params = {"timeMin": t0.isoformat(), "timeMax": t1.isoformat(), "singleEvents": "true",
                  "orderBy": "startTime", "timeZone": self.timezone, "maxResults": 250}
        out = []
        while True:
            r = self.http.get_json(URL, self.headers, params) or {}
            for e in r.get("items", []):
                if self._busy(e):
                    s = datetime.fromisoformat(e["start"]["dateTime"]).astimezone(self.tz).replace(tzinfo=None)
                    f = datetime.fromisoformat(e["end"]["dateTime"]).astimezone(self.tz).replace(tzinfo=None)
                    out.append(BusyEvent(s, f))
            if not r.get("nextPageToken"):
                return sorted(out, key=lambda b: b.start)
            params = dict(params, pageToken=r["nextPageToken"])

    @staticmethod
    def _busy(e):
        if e.get("status") == "cancelled" or e.get("transparency") == "transparent":
            return False  # cancelled, or marked "free"
        if "dateTime" not in (e.get("start") or {}):
            return False  # all-day events (holidays, out of office) don't block a time
        me = next((a for a in e.get("attendees", []) if a.get("self")), None)
        return not (me and me.get("responseStatus") == "declined")

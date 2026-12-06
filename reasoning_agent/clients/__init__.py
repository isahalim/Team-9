"""API clients, one per data source. Each turns its API's format into the plain
records in streams.py, behind StreamAdapter.fetch(start, end).

health_api.py  the CycleTune backend: HealthKit samples synced by the iOS app,
               in-app check-ins and the onboarding profile
plaid.py       card transactions (Plaid /transactions/sync)
google_calendar.py  busy times from Google Calendar (only to time the nudge)
weatherkit.py  daily forecast (Apple WeatherKit REST API)
"""

from .google_calendar import GoogleCalendarBusy
from .health_api import (CheckinsClient, HealthApiClient, HealthKitActivity, HealthKitPeriods, HealthKitSleep,
                         HealthKitSymptoms, fetch_profile)
from .plaid import PlaidPurchases
from .weatherkit import WeatherKitClient

__all__ = ["CheckinsClient", "GoogleCalendarBusy", "HealthApiClient", "HealthKitActivity", "HealthKitPeriods",
           "HealthKitSleep", "HealthKitSymptoms", "PlaidPurchases", "WeatherKitClient", "fetch_profile"]

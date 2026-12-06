"""The service entry point: builds one user's data streams from the APIs, runs the
agent for a day, stores the plan, and handles her answer.

    from reasoning_agent.service import ReasoningService
    svc = ReasoningService()
    plan = svc.run_daily("user_123", date.today())          # what to show her today
    shown = svc.handle_answer("user_123", date.today(), "yes", chosen_tip="tip_12")

Command line (same thing, prints JSON):

    python -m reasoning_agent run --user-id user_123 [--date 2026-12-06]
    python -m reasoning_agent answer --user-id user_123 --answer yes [--tip tip_12]

Per-user secrets (her Plaid access token and Gmail OAuth access token) come from
TokenStore. Here it reads {data_dir}/tokens/{user_id}.json; swap it for the real
secret store.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Optional

from .agent import DayPlan, ReasoningAgent
from .clients import (CheckinsClient, GmailReceiptsClient, HealthApiClient, HealthKitActivity, HealthKitPeriods,
                      HealthKitSleep, HealthKitSymptoms, PlaidPurchases, WeatherKitClient, fetch_profile)
from .config import AgentConfig, ServiceConfig, load_dotenv
from .memory import JsonFilePersonalMemory
from .receipt_parser import ReceiptParser
from .streams import StreamAdapter, UserStreams


class EmptyStream(StreamAdapter):
    """A source she hasn't connected: no records."""

    def fetch(self, start, end):
        return []


class _JsonDir:
    def __init__(self, folder):
        self.folder = Path(folder)

    def _path(self, *parts):
        p = self.folder.joinpath(*parts)
        p.parent.mkdir(parents=True, exist_ok=True)
        return p

    def read(self, *parts, default=None):
        p = self.folder.joinpath(*parts)
        return json.loads(p.read_text()) if p.exists() else default

    def write(self, data, *parts):
        self._path(*parts).write_text(json.dumps(data, indent=2, default=str))


class TokenStore(_JsonDir):
    """{"plaid_access_token": ..., "gmail_access_token": ...} per user."""

    def get(self, user_id):
        return self.read("tokens", f"{user_id}.json", default={})


@dataclass
class UserData:
    streams: UserStreams
    history_start: date
    onboarding_start: Optional[date]


def build_user_data(user_id, cfg: ServiceConfig, agent_cfg: AgentConfig, tokens: dict,
                    http=None, parser=None, receipt_cache=None) -> UserData:
    """Wire every API client for one user. A source she hasn't connected gives no records."""
    api = HealthApiClient(cfg.health_api_url, cfg.health_api_token, http)
    profile, account = fetch_profile(api, user_id)
    purchases = []
    if tokens.get("plaid_access_token"):
        purchases.append(PlaidPurchases(cfg.plaid_client_id, cfg.plaid_secret, tokens["plaid_access_token"],
                                        cfg.plaid_env, http))
    if tokens.get("gmail_access_token"):
        parser = parser or ReceiptParser(agent_cfg.anthropic_api_key, cfg.receipt_parser_model)
        purchases.append(GmailReceiptsClient(tokens["gmail_access_token"], parser, profile.timezone, http,
                                             receipt_cache))
    loc = account.get("location") or {}
    weather = (WeatherKitClient.from_config(cfg, loc["lat"], loc["lon"], profile.timezone, http)
               if loc.get("lat") is not None and cfg.weatherkit_team_id else EmptyStream())
    streams = UserStreams(
        profile=profile,
        sleep=HealthKitSleep(api, user_id),
        activity=HealthKitActivity(api, user_id),
        symptoms=HealthKitSymptoms(api, user_id),
        period_flow=HealthKitPeriods(api, user_id),
        purchases=purchases,
        weather=weather,
        checkins=CheckinsClient(api, user_id),
    )
    return UserData(streams, account.get("joined_on") or date.today(), account.get("last_period_start"))


def plan_to_dict(plan: DayPlan) -> dict:
    """What the app needs to show today, plus what handle_answer needs later."""
    return {
        "user_id": plan.user_id, "day": plan.day.isoformat(), "slot": plan.slot,
        "rule_id": plan.rule_id, "question": plan.question, "message": plan.message,
        "delivery_time": plan.delivery_time, "variant": plan.variant,
        "tip_ids": plan.tip_ids, "tips": plan.tips,
        "reasoner": plan.reasoner, "reasoning": plan.reasoning, "post_check": plan.post_check,
    }


def plan_from_dict(d: dict) -> DayPlan:
    return DayPlan(date.fromisoformat(d["day"]), d["user_id"], d["slot"], rule_id=d["rule_id"],
                   question=d["question"], variant=d.get("variant"), tip_ids=d["tip_ids"], tips=d["tips"],
                   message=d.get("message"), delivery_time=d.get("delivery_time"))


class ReasoningService:
    def __init__(self, service_config: Optional[ServiceConfig] = None, agent_config: Optional[AgentConfig] = None,
                 http=None, parser=None, memory=None, tokens=None):
        load_dotenv()
        self.cfg = service_config or ServiceConfig()
        self.agent_cfg = agent_config or AgentConfig()
        self.store = _JsonDir(self.cfg.data_dir)
        self.tokens = tokens or TokenStore(self.cfg.data_dir)
        memory = memory or JsonFilePersonalMemory(self.store._path("personal_memory.json"))
        self.agent = ReasoningAgent(memory=memory, config=self.agent_cfg)
        self.http, self.parser = http, parser

    def run_daily(self, user_id: str, day: Optional[date] = None) -> dict:
        day = day or date.today()
        cache = self.store.read("receipts", f"{user_id}.json", default={})
        data = build_user_data(user_id, self.cfg, self.agent_cfg, self.tokens.get(user_id), self.http,
                               self.parser, cache)
        plan = self.agent.run_day(data.streams, day, data.history_start, data.onboarding_start)
        self.store.write(cache, "receipts", f"{user_id}.json")  # each receipt email is parsed once
        out = plan_to_dict(plan)
        self.store.write(out, "plans", user_id, f"{day.isoformat()}.json")
        return out

    def handle_answer(self, user_id: str, day: date, answer: Optional[str], chosen_tip: Optional[str] = None) -> dict:
        saved = self.store.read("plans", user_id, f"{day.isoformat()}.json")
        if not saved:
            raise LookupError(f"no plan stored for {user_id} on {day}")
        res = self.agent.answer(plan_from_dict(saved), answer, chosen_tip)
        return {"shown": res.shown, "logged": res.logged}

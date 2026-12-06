"""Settings for the reasoning agent service. Everything comes from environment
variables (or a .env file next to this one; see .env.example)."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

PKG_DIR = Path(__file__).resolve().parent
REPO_ROOT = PKG_DIR.parent
KNOWLEDGE_PATH = REPO_ROOT / "Literature_Memory" / "reasoning_knowledge.json"
TIPS_PATH = REPO_ROOT / "Literature_Memory" / "tips.json"

MODEL = "claude-opus-5-5"


def load_dotenv(path=PKG_DIR / ".env"):
    """Minimal .env loader (KEY=value lines). Real environment variables win."""
    p = Path(path)
    if not p.exists():
        return
    for line in p.read_text().splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            k, v = line.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def _env(name, default=None):
    return os.environ.get(name, default)


def _env_bool(name, default=False):
    v = os.environ.get(name)
    if v is None:
        return default
    return v.strip().lower() in ("1", "true", "yes", "on")


@dataclass
class AgentConfig:
    """How the agent decides. Behavior settings agreed with the team."""

    # "claude" (the real call) or "rules" (the deterministic rule-based reasoner, no API call).
    reasoner: str = field(default_factory=lambda: _env("CYCLETUNE_REASONER", "claude"))
    model: str = field(default_factory=lambda: _env("CYCLETUNE_MODEL", MODEL))
    effort: str = field(default_factory=lambda: _env("CYCLETUNE_EFFORT", "medium"))
    anthropic_api_key: str = field(default_factory=lambda: _env("ANTHROPIC_API_KEY", ""))
    # If the Claude call fails (network, refusal, bad output), use the rule-based
    # choice for that day instead of sending nothing.
    fallback_to_rules: bool = field(default_factory=lambda: _env_bool("CYCLETUNE_FALLBACK_TO_RULES", True))
    # Tips that are not yet expert-verified stay out unless this is on (tip_filter's demo flag).
    allow_unverified_tips: bool = field(default_factory=lambda: _env_bool("CYCLETUNE_ALLOW_UNVERIFIED_TIPS", False))
    # The same rule is not asked again within this many days (habituation; tunable).
    rule_cooldown_days: int = 5
    # Days of history needed before baseline-based rules may fire.
    min_baseline_days: int = 7
    # The nudge caps (one prompt a day, 3 nudges in 7 days, never two days in a row,
    # quiet hours) are GR nudge rules R1-R10 in Guardrail_Memory/guardrails.json,
    # and what her "No" answers mute is decided by Personal_Memory (PC). Not set here.
    # "Has your period started?" is asked at most every N days, and not at all
    # when a period import (HealthKit / wearable) is already logging her periods.
    period_question_every_days: int = 3


@dataclass
class ServiceConfig:
    """Where the data comes from and where state is kept."""

    health_api_url: str = field(default_factory=lambda: _env("CYCLETUNE_API_URL", ""))
    health_api_token: str = field(default_factory=lambda: _env("CYCLETUNE_API_TOKEN", ""))
    plaid_client_id: str = field(default_factory=lambda: _env("PLAID_CLIENT_ID", ""))
    plaid_secret: str = field(default_factory=lambda: _env("PLAID_SECRET", ""))
    plaid_env: str = field(default_factory=lambda: _env("PLAID_ENV", "sandbox"))
    weatherkit_team_id: str = field(default_factory=lambda: _env("WEATHERKIT_TEAM_ID", ""))
    weatherkit_service_id: str = field(default_factory=lambda: _env("WEATHERKIT_SERVICE_ID", ""))
    weatherkit_key_id: str = field(default_factory=lambda: _env("WEATHERKIT_KEY_ID", ""))
    weatherkit_private_key_path: str = field(default_factory=lambda: _env("WEATHERKIT_PRIVATE_KEY_PATH", ""))
    # Per-user OAuth / Plaid tokens and daily plans live here (JSON files; swap for the real stores).
    # Personal memory is not here: it lives in Personal_Memory/users/ (CYCLETUNE_PERSONAL_MEMORY_DIR).
    data_dir: Path = field(default_factory=lambda: Path(_env("CYCLETUNE_DATA_DIR", str(PKG_DIR / "data"))))

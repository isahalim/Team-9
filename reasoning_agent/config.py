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
    # Two "no" answers to a rule within this window mutes it for the window.
    mute_after_nos_days: int = 14
    # Days of history needed before baseline-based rules may fire.
    min_baseline_days: int = 7
    # Nudge frequency cap: at most this many nudges in any 7 days, and never two
    # days in a row. The know_06 escalation is exempt.
    max_nudges_per_week: int = 3
    allow_consecutive_nudges: bool = False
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
    receipt_parser_model: str = field(default_factory=lambda: _env("CYCLETUNE_RECEIPT_MODEL", "claude-haiku-5-5"))
    # Per-user OAuth / Plaid tokens and personal memory live here (JSON files; swap for the real stores).
    data_dir: Path = field(default_factory=lambda: Path(_env("CYCLETUNE_DATA_DIR", str(PKG_DIR / "data"))))

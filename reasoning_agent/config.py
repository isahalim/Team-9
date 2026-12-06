"""Settings for the reasoning agent. Everything can be set by env var."""

import os
from dataclasses import dataclass, field
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
KNOWLEDGE_PATH = REPO_ROOT / "Literature_Memory" / "reasoning_knowledge.json"
TIPS_PATH = REPO_ROOT / "Literature_Memory" / "tips.json"
PERSONA_DIR = REPO_ROOT / "Persona-data-to-ingest"

MODEL = "claude-opus-5-5"


def _env_bool(name, default=False):
    v = os.environ.get(name)
    if v is None:
        return default
    return v.strip().lower() in ("1", "true", "yes", "on")


@dataclass
class AgentConfig:
    # "mock" (offline, rule-based, no API key) or "claude" (real API call).
    # Set CYCLETUNE_REASONER=claude, or pass --live to the demo.
    reasoner: str = field(default_factory=lambda: os.environ.get("CYCLETUNE_REASONER", "mock"))
    model: str = field(default_factory=lambda: os.environ.get("CYCLETUNE_MODEL", MODEL))
    effort: str = field(default_factory=lambda: os.environ.get("CYCLETUNE_EFFORT", "medium"))
    # If the live call fails (no key, network, refusal), fall back to the mock
    # so the demo never stops. Turn off in production to surface errors.
    fallback_to_mock: bool = field(default_factory=lambda: _env_bool("CYCLETUNE_FALLBACK_TO_MOCK", True))
    # Demo mode keeps tips that are not yet expert-verified (tip_filter demo flag).
    demo_tips: bool = field(default_factory=lambda: _env_bool("CYCLETUNE_DEMO_TIPS", True))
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

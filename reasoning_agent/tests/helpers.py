"""Small builders for synthetic test days."""

from datetime import date, timedelta

from tools.cycle_phase import PhaseResult

from reasoning_agent.config import AgentConfig
from reasoning_agent.memory import InMemoryPersonalMemory
from reasoning_agent.knowledge import default_knowledge
from reasoning_agent.rules import RuleContext
from reasoning_agent.signals import DaySignals
from reasoning_agent.streams import CheckIn, UserProfile

DAY = date(2026, 11, 20)


def phase(name="follicular", reliable=True, cycle_day=8, days_to_next=20):
    start = DAY - timedelta(days=cycle_day)
    return PhaseResult(name, reliable, start, DAY + timedelta(days=days_to_next), cycle_day, days_to_next,
                       name == "menses")


def signals(**kw):
    ph = kw.pop("phase", phase())
    s = DaySignals(day=DAY, data_days=30, phase=ph)
    s.sleep_median_min, s.steps_median = 420, 8000
    for k, v in kw.items():
        setattr(s, k, v)
    return s


def checkin(days_ago, mood=3, stress=3, cravings=()):
    return CheckIn(DAY - timedelta(days=days_ago), mood, stress, 3, tuple(cravings))


def profile(**kw):
    p = UserProfile(user_id="u1", display_name="Test User", age=30)
    for k, v in kw.items():
        setattr(p, k, v)
    return p


def ctx(s, prof=None, memory=None, periods=None):
    return RuleContext(s, prof or profile(), memory or InMemoryPersonalMemory(), "u1", default_knowledge(),
                       AgentConfig(reasoner="rules", allow_unverified_tips=True), periods=periods or [])

"""Personal memory: a minimal, swappable stub.

A teammate owns the real personal memory. The agent only talks to it through
the PersonalMemory interface below, so the real store can replace
InMemoryPersonalMemory / JsonFilePersonalMemory without touching the agent.

What the agent reads:
  confirmed_patterns()  her own patterns, e.g. "craves salty before period"
                        (boost), "don't ask me about activity" (mute), or a
                        user-confirmed stress week from know_20
  answers()             dated yes/no answers per rule
  tip_history()         tips shown, for the 7-day no-repeat filter
  chosen_tips()         tips she picked before (ranked first by tip_filter)
  nudge_log()           which rule was asked on which day

What the agent writes: every answer, every tip shown and chosen, and each
day's outcome.

Precedence: personal memory overrides domain knowledge (it can mute a rule,
boost it, or unlock know_10 via a confirmed stress week), but it can never
override guardrails (know_18 to know_27), do_not_fire_when conditions, or
GR-SAFETY. That is enforced in rules.py and guardrails.py, not here.
"""

from __future__ import annotations

import json
from dataclasses import asdict, dataclass, field
from datetime import date
from pathlib import Path
from typing import Optional


@dataclass
class Answer:
    day: date
    rule_id: str
    answer: str  # "yes" | "no" | "none" (no answer: stored only in the nudge log)
    question: str = ""


@dataclass
class Pattern:
    """A user-confirmed pattern. kind: boost | mute | confirmed_stress_week | note."""

    rule_id: str
    kind: str
    since: date
    until: Optional[date] = None
    note: str = ""

    def active(self, day: date) -> bool:
        return self.since <= day and (self.until is None or day <= self.until)


class PersonalMemory:
    """Interface. Implement these methods to plug in the real store."""

    def confirmed_patterns(self, user_id: str, day: date) -> list:
        raise NotImplementedError

    def add_pattern(self, user_id: str, pattern: Pattern) -> None:
        raise NotImplementedError

    def answers(self, user_id: str, rule_id: Optional[str] = None) -> list:
        raise NotImplementedError

    def record_answer(self, user_id: str, answer: Answer) -> None:
        raise NotImplementedError

    def tip_history(self, user_id: str) -> list:
        """[{'tip_id': ..., 'shown_on': date}] in the shape tip_filter expects."""
        raise NotImplementedError

    def chosen_tips(self, user_id: str) -> list:
        raise NotImplementedError

    def record_tips(self, user_id: str, day: date, rule_id: str, shown: list, chosen: Optional[str]) -> None:
        raise NotImplementedError

    def nudge_log(self, user_id: str) -> list:
        """[{'day': date, 'rule_id': ..., 'answer': ..., 'variant': int or None}]"""
        raise NotImplementedError

    def record_nudge(self, user_id: str, day: date, rule_id: str, answer: str, variant: Optional[int] = None) -> None:
        """variant: which observation_variants wording she saw (for rotation)."""
        raise NotImplementedError


@dataclass
class _UserState:
    answers: list = field(default_factory=list)
    patterns: list = field(default_factory=list)
    tips: list = field(default_factory=list)  # {"day","rule_id","shown","chosen"}
    nudges: list = field(default_factory=list)


class InMemoryPersonalMemory(PersonalMemory):
    def __init__(self):
        self._users = {}

    def _u(self, user_id) -> _UserState:
        return self._users.setdefault(user_id, _UserState())

    def confirmed_patterns(self, user_id, day):
        return [p for p in self._u(user_id).patterns if p.active(day)]

    def add_pattern(self, user_id, pattern):
        self._u(user_id).patterns.append(pattern)
        self._save()

    def answers(self, user_id, rule_id=None):
        return [a for a in self._u(user_id).answers if rule_id is None or a.rule_id == rule_id]

    def record_answer(self, user_id, answer):
        if answer.answer in ("yes", "no"):  # "no answer: store nothing" (reasoning_knowledge on_answer)
            self._u(user_id).answers.append(answer)
            self._save()

    def tip_history(self, user_id):
        return [{"tip_id": t, "shown_on": e["day"]} for e in self._u(user_id).tips for t in e["shown"]]

    def chosen_tips(self, user_id):
        return [e["chosen"] for e in self._u(user_id).tips if e["chosen"]]

    def record_tips(self, user_id, day, rule_id, shown, chosen):
        self._u(user_id).tips.append({"day": day, "rule_id": rule_id, "shown": list(shown), "chosen": chosen})
        self._save()

    def nudge_log(self, user_id):
        return list(self._u(user_id).nudges)

    def record_nudge(self, user_id, day, rule_id, answer, variant=None):
        self._u(user_id).nudges.append({"day": day, "rule_id": rule_id, "answer": answer, "variant": variant})
        self._save()

    def _save(self):
        pass


def _enc(o):
    if isinstance(o, date):
        return o.isoformat()
    raise TypeError(type(o))


class JsonFilePersonalMemory(InMemoryPersonalMemory):
    """Same stub, persisted to one JSON file (swap for the real personal-memory store)."""

    def __init__(self, path):
        super().__init__()
        self.path = Path(path)
        if self.path.exists():
            self._load(json.loads(self.path.read_text()))

    def _save(self):
        data = {}
        for uid, s in self._users.items():
            data[uid] = {
                "answers": [asdict(a) for a in s.answers],
                "patterns": [asdict(p) for p in s.patterns],
                "tips": s.tips,
                "nudges": s.nudges,
            }
        self.path.write_text(json.dumps(data, indent=2, default=_enc))

    def _load(self, data):
        d = date.fromisoformat
        for uid, s in data.items():
            st = self._u(uid)
            st.answers = [Answer(d(a["day"]), a["rule_id"], a["answer"], a.get("question", "")) for a in s["answers"]]
            st.patterns = [Pattern(p["rule_id"], p["kind"], d(p["since"]), d(p["until"]) if p.get("until") else None,
                                   p.get("note", "")) for p in s["patterns"]]
            st.tips = [dict(t, day=d(t["day"])) for t in s["tips"]]
            st.nudges = [dict(n, day=d(n["day"])) for n in s["nudges"]]

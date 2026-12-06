"""Personal memory: reads and writes the Personal_Memory folder, nothing of its own.

Each user's Personal Context (PC) is one JSON file in the Personal_Memory folder,
shaped like Personal_Memory/personal_context.template.json. Every read and write
goes through tools/personal_context.py, which asks tools/guardrail_check.py
first (GR always outranks PC). This module only:

  * finds, loads and saves the per-user PC file
  * keeps two logs that are not PC (GR says so):
      safety log   protected patterns, escalations, know_06 answers, crisis
                   events (append-only; GR section 3 and 5)
      deliveries   which prompt went out on which day, for the once-a-day and
                   weekly caps and for rotating the nudge wording
  * gives rules.py and agent.py a few read helpers over PC

Where the files live (change with CYCLETUNE_PERSONAL_MEMORY_DIR):
  {folder}/{user_id}.json              her PC
  {folder}/{user_id}.safety_log.json   safety log
  {folder}/{user_id}.deliveries.json   delivery log
The default folder is Personal_Memory/users/ (git-ignored: real users' files
must never be committed).
"""

from __future__ import annotations

import json
import os
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Optional

from tools import guardrail_check as G
from tools import personal_context as PC

from .config import KNOWLEDGE_PATH, REPO_ROOT, TIPS_PATH

DEFAULT_FOLDER = REPO_ROOT / "Personal_Memory" / "users"


@dataclass
class Answer:
    day: date
    rule_id: str
    answer: str  # "yes" | "no"


def _d(x):
    return date.fromisoformat(x) if isinstance(x, str) else x


def _version(path):
    try:
        return json.loads(Path(path).read_text()).get("version")
    except OSError:
        return None


def pc_profile(profile) -> dict:
    """Onboarding answers (streams.UserProfile) in PC's profile fields."""
    return {
        "timezone": profile.timezone,
        "known_conditions": list(profile.self_reported_diagnoses),
        "contraception_or_hormonal_treatment": "hormonal" if profile.hormonal_contraception else None,
        "flags": list(profile.avoid_if_flags()),
        "allergies": list(profile.allergies),
        "avoided_foods": list(profile.avoided_foods),
        "diet": profile.diet,
    }


def pc_preferences(profile) -> dict:
    out = {"preferred_nudge_times": list(profile.preferred_windows or [])}
    if profile.quiet_hours and "-" in profile.quiet_hours:
        start, end = profile.quiet_hours.split("-", 1)
        out["quiet_hours"] = {"start": start.strip(), "end": end.strip()}
    return out


class PersonalMemory:
    def __init__(self, folder=None, gr=None, persist=True):
        self.folder = Path(folder or os.environ.get("CYCLETUNE_PERSONAL_MEMORY_DIR") or DEFAULT_FOLDER)
        self.gr = gr or G.load_guardrails()
        self.persist = persist
        self._pc, self._safety, self._deliveries = {}, {}, {}

    @classmethod
    def in_memory(cls, gr=None):
        """Same behavior, nothing written to disk (tests)."""
        return cls(folder=Path("/nonexistent-personal-memory"), gr=gr, persist=False)

    # ------------------------------------------------------------ files

    def _path(self, user_id, suffix=""):
        return self.folder / f"{user_id}{suffix}.json"

    def _read(self, path, default):
        return json.loads(path.read_text()) if self.persist and path.exists() else default

    def pc(self, user_id, today=None, profile=None) -> dict:
        """Her PC: loaded from the folder, or created from onboarding the first time."""
        if user_id not in self._pc:
            pc = self._read(self._path(user_id), None)
            if pc is None:
                pc = PC.new_pc(user_id, today or date.today(), self.gr, _version(KNOWLEDGE_PATH), _version(TIPS_PATH),
                               profile=pc_profile(profile) if profile else None,
                               preferences=pc_preferences(profile) if profile else None)
            self._pc[user_id] = pc
        return self._pc[user_id]

    def safety_log(self, user_id) -> list:
        if user_id not in self._safety:
            self._safety[user_id] = self._read(self._path(user_id, ".safety_log"), [])
        return self._safety[user_id]

    def deliveries(self, user_id) -> list:
        if user_id not in self._deliveries:
            self._deliveries[user_id] = self._read(self._path(user_id, ".deliveries"), [])
        return self._deliveries[user_id]

    def save(self, user_id):
        if not self.persist:
            return
        self.folder.mkdir(parents=True, exist_ok=True)
        if user_id in self._pc:
            PC.save_pc(self._pc[user_id], self._path(user_id))
        for suffix, store in ((".safety_log", self._safety), (".deliveries", self._deliveries)):
            if user_id in store:
                self._path(user_id, suffix).write_text(json.dumps(store[user_id], indent=2, default=str))

    # ------------------------------------------------------------ reads (rules.py, agent.py)

    def answers(self, user_id, rule_id=None) -> list:
        """Dated yes/no answers kept in PC (pattern_answers), plus know_06 answers from the safety log."""
        pc = self.pc(user_id)
        out = [Answer(_d(a["date"]), rid, a["answer"]) for rid, hist in pc["pattern_answers"].items()
               for a in hist if rule_id in (None, rid)]
        if rule_id in (None, "know_06"):
            out += [Answer(_d(e["date"]), "know_06", e["answer"]) for e in self.safety_log(user_id)
                    if e.get("type") == "know_06" and e.get("answer") in ("yes", "no")]
        return sorted(out, key=lambda a: a.day)

    def yes_rate(self, user_id, rule_id) -> Optional[float]:
        a = self.answers(user_id, rule_id)
        return sum(x.answer == "yes" for x in a) / len(a) if a else None

    def food_stage(self, user_id) -> int:
        return self.pc(user_id)["food_pattern"]["food_stage"]

    def stress_week(self, user_id, day) -> bool:
        """She said yes to the know_20 stress question in the last 7 days."""
        dates = self.pc(user_id)["food_pattern"]["know_20_yes_dates"]
        return any(0 <= (day - _d(x)).days < 7 for x in dates)

    def phase_pattern_known(self, user_id) -> bool:
        """She confirmed the premenstrual mood pattern (a yes to know_06)."""
        return any(a.answer == "yes" for a in self.answers(user_id, "know_06"))

    def nudge_log(self, user_id) -> list:
        """Deliveries as [{"day", "rule_id", "answer", "variant"}]."""
        return [dict(d, day=_d(d["date"])) for d in self.deliveries(user_id)]

    def nudge_history(self, user_id) -> list:
        """The shape guardrail_check.nudge_allowed expects: nudges only."""
        return [{"date": d["date"], "rule_id": d["rule_id"], "answer": d.get("answer")}
                for d in self.deliveries(user_id) if d["rule_id"].startswith("know_")]

    def tip_history(self, user_id) -> list:
        """The shape tip_filter expects for its 7-day no-repeat check."""
        out = []
        for e in self.pc(user_id)["tip_history"]:
            dates = [p["date"] for p in e["picks"]] or [e.get("created")]
            out += [{"tip_id": e["tip_id"], "shown_on": x} for x in dates if x]
        return out

    # ------------------------------------------------------------ writes

    def record_delivery(self, user_id, day, rule_id, answer="shown", variant=None):
        log = self.deliveries(user_id)
        for d in log:
            if d["date"] == day.isoformat() and d["rule_id"] == rule_id:
                d["answer"] = answer
                return
        log.append({"date": day.isoformat(), "rule_id": rule_id, "answer": answer, "variant": variant})

    def record_answer(self, user_id, day, rule_id, answer) -> str:
        """answer: yes / no / not_sure / None. Returns GR's route (where it was written)."""
        return PC.record_answer(self.pc(user_id), day, rule_id, answer, self.gr, self.safety_log(user_id))

    def record_tips(self, user_id, day, rule_id, shown_tips, chosen_tip_id):
        for t in shown_tips:
            PC.record_tip_event(self.pc(user_id), day, t, t["tip_id"] == chosen_tip_id, self.gr, rule_id)

    def recent(self, user_id, rule_id, day, days) -> bool:
        return any(d["rule_id"] == rule_id and 0 <= (day - _d(d["date"])).days < days
                   for d in self.deliveries(user_id))


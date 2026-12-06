"""Domain knowledge memory: reasoning_knowledge.json and tips.json, read-only."""

import json
from dataclasses import dataclass
from functools import lru_cache

from tools.tip_filter import load_tips

from .config import KNOWLEDGE_PATH, TIPS_PATH

CONFIDENCE_RANK = {"High": 0, "Medium": 1, "Low": 2}


def confidence_level(rule):
    """'High (individual trials low quality)' -> 'High'."""
    return (rule.get("confidence") or "Low").split(" ")[0]


@dataclass
class Knowledge:
    raw: dict
    rules: dict  # id -> rule
    tips: list
    tips_by_id: dict

    @property
    def policy(self):
        return self.raw["global_policy"]

    def nudge_rules(self):
        return {k: r for k, r in self.rules.items() if r.get("nudge")}

    def guardrails(self):
        return {k: r for k, r in self.rules.items() if r["type"] == "guardrail"}

    def background(self):
        return {k: r for k, r in self.rules.items() if r["type"] == "background"}

    def question(self, rule_id):
        return self.rules[rule_id]["nudge"]["question"]


def load_knowledge(knowledge_path=KNOWLEDGE_PATH, tips_path=TIPS_PATH):
    with open(knowledge_path, encoding="utf-8") as f:
        raw = json.load(f)
    rules = {r["id"]: r for r in raw["Domain_knowledge"]}
    tips = load_tips(tips_path)
    return Knowledge(raw, rules, tips, {t["tip_id"]: t for t in tips})


@lru_cache(maxsize=1)
def default_knowledge():
    return load_knowledge()

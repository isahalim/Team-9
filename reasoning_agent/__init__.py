"""CycleTune reasoning agent.

One pass per user per day:
  streams (adapters) -> signals and deviations from her baseline -> rule matching
  (reasoning_knowledge.json) -> tip pre-filter (tools/tip_filter.py)
  -> ONE reasoner call (Claude Opus 5.5, or the offline mock)
  -> post-checks and guardrails -> nudge, answer handling, personal memory.

Run the demo:  python3 -m reasoning_agent.demo --persona maya
"""

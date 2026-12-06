"""CycleTune reasoning agent.

One pass per user per day:
  API clients (clients/) -> signals and deviations from her baseline -> rule matching
  (reasoning_knowledge.json) -> tip pre-filter (tools/tip_filter.py)
  -> ONE Claude call (Opus 5.5; rule-based fallback if it fails)
  -> guardrail checks -> today's prompt, answer handling, personal memory.

Entry point: service.ReasoningService, or `python -m reasoning_agent run --user-id ...`.
"""

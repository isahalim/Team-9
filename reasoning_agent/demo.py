"""Demo runner: simulate a persona day by day and print the nudges.

    python3 -m reasoning_agent.demo --persona maya            # offline mock reasoner
    python3 -m reasoning_agent.demo --persona denise --only-prompts
    python3 -m reasoning_agent.demo --persona maya --live     # real Claude Opus 5.5 call per day
    python3 -m reasoning_agent.demo --persona maya --json out.json

Her taps (yes / no / no answer, and which tip she picks) are simulated from the
persona's latent_ground_truth, which the agent itself never reads. That keeps
the agent honest: it only sees what the app could observe.
"""

from __future__ import annotations

import argparse
import json
import random
import textwrap
from collections import Counter
from datetime import timedelta

from .agent import ReasoningAgent, delivery_time
from .config import AgentConfig
from .memory import InMemoryPersonalMemory
from .simulator import onboarding_period_start, persona_streams, simulate_answer

def run(persona="maya", live=False, only_prompts=False, checkins="scheduled", days=None, seed=7, out=None,
        width=100):
    cfg = AgentConfig(reasoner="claude" if live else AgentConfig().reasoner)
    memory = InMemoryPersonalMemory()
    agent = ReasoningAgent(memory=memory, config=cfg)
    streams, src = persona_streams(persona)
    rng = random.Random(seed)
    p = streams.profile
    onboarding = onboarding_period_start(src)  # the date she types at onboarding (simulated)

    end = src.end if not days else min(src.end, src.start + timedelta(days=days - 1))
    print(f"\nCycleTune reasoning agent - {p.display_name} ({p.age}), {src.start} to {end}")
    print(f"reasoner: {agent.reasoner.name} ({cfg.model if live else 'offline mock'}), "
          f"check-ins: {checkins}, nudges delivered at {delivery_time(p)}")
    print("-" * width)

    shown_checkins = set()
    log, slots, by_rule, answers, calls = [], Counter(), Counter(), Counter(), 0
    d = src.start
    while d <= end:
        filt = None if checkins == "all" else set(shown_checkins)
        plan = agent.run_day(streams, d, src.start, onboarding, filt)
        if plan.slot == "checkin" and src.source(d, "cycletune_checkin"):
            shown_checkins.add(d)
        calls += plan.reasoner is not None
        slots[plan.slot or "none"] += 1
        ph = plan.signals.phase
        cd = f"day {ph.cycle_day + 1:>2}" if ph.cycle_day is not None else "day  ?"
        phase = ph.phase + ("" if ph.reliable or ph.phase == "menses" else "?")
        head = f"{d} {d.strftime('%a')}  {cd} {phase:<12}"
        entry = {"date": d.isoformat(), "slot": plan.slot, "phase": ph.phase, "phase_reliable": ph.reliable,
                 "candidates": [c.rule_id for c in plan.candidates], "reasoner": plan.reasoner}
        if plan.slot == "nudge":
            ans, chosen = simulate_answer(src, plan, rng)
            res = agent.answer(plan, ans, chosen)
            by_rule[plan.rule_id] += 1
            answers[ans or "none"] += 1
            r = agent.knowledge.rules[plan.rule_id]
            print(f"{head} NUDGE {plan.rule_id} ({r['confidence'].split(' ')[0]}) @ {plan.delivery_time}  "
                  f"\"{plan.question}\"")
            print(f"{'':>30}her tap: {ans or 'no answer'}")
            for line in res.shown:
                mark = "*" if chosen and any(t['tip_id'] == chosen and line in (t['text'], t['safety_tags'].get('alternative')) for t in plan.tips) else "-"
                print(textwrap.fill(line, width, initial_indent=" " * 30 + f"{mark} ", subsequent_indent=" " * 32))
            print(textwrap.fill(f"why [{plan.reasoner}]: {plan.reasoning}", width, initial_indent=" " * 30,
                                subsequent_indent=" " * 30))
            if plan.post_check:
                print(" " * 30 + "post-check: " + "; ".join(plan.post_check))
            entry.update(rule_id=plan.rule_id, question=plan.question, tip_ids=plan.tip_ids, answer=ans,
                         chosen_tip=chosen, shown=res.shown, reasoning=plan.reasoning, post_check=plan.post_check)
        elif plan.slot == "safety":
            print(f"{head} SAFETY {plan.reasoning}")
            print(textwrap.fill(plan.message, width, initial_indent=" " * 30, subsequent_indent=" " * 30))
            entry.update(message=plan.message, reason=plan.reasoning)
        elif not only_prompts or plan.slot:
            extra = ""
            if plan.deferred:
                extra = f"  (matched but held: {', '.join(c.rule_id for c in plan.deferred)})"
            elif "*" in plan.blocked:
                extra = f"  ({plan.blocked['*']})"
            label = {"period_question": "\"Has your period started?\"", "checkin": "mood + stress check-in",
                     None: "quiet day"}[plan.slot]
            print(f"{head} {label}{extra}")
        log.append(entry)
        d += timedelta(days=1)

    total = (end - src.start).days + 1
    print("-" * width)
    print(f"{total} days: {slots['nudge']} nudges, {slots['checkin']} check-ins, {slots['period_question']} period "
          f"questions, {slots['safety']} safety messages, {slots['none']} quiet days")
    print(f"nudges by rule: {dict(sorted(by_rule.items()))}")
    print(f"her answers: yes {answers['yes']}, no {answers['no']}, no answer {answers['none']}")
    print(f"reasoner calls: {calls} ({calls / total:.2f} per day)")
    if out:
        with open(out, "w") as f:
            json.dump(log, f, indent=2)
        print(f"log written to {out}")
    return log


def food_tips_preview(persona="maya", day=None):
    """Show the know_28 food tips filled from her own takeout receipts (as if stage 2 were unlocked)."""
    from .knowledge import default_knowledge
    from .takeout import fill_context, takeout_slots

    streams, src = persona_streams(persona)
    day = day or src.end
    orders = [b for b in streams.fetch_purchases(day - timedelta(days=31), day - timedelta(days=1))
              if b.category == "takeout"]
    sv = takeout_slots(orders, day)
    tips = [t for t in default_knowledge().tips if t["rule_id"] == "know_28"]
    filled = {t["tip_id"]: t for t in fill_context(tips, sv)}
    print(f"\nknow_28 food tips for {streams.profile.display_name} on {day} (preview; stage 2 not required)")
    print(f"from her receipts, last 30 days: {sv or 'no takeout receipts'}")
    for t in tips:
        f = filled.get(t["tip_id"])
        print(f"  {t['tip_id']} [{t['evidence_basis']}, from {t['adapted_from']}] "
              + (f'"{f["text"]}"' if f else f"dropped: needs {', '.join(t['context_slots'])}"))


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--persona", default="maya", help="maya or denise")
    ap.add_argument("--live", action="store_true", help="call Claude Opus 5.5 (needs credentials)")
    ap.add_argument("--only-prompts", action="store_true", help="hide quiet days")
    ap.add_argument("--checkins", choices=["scheduled", "all"], default="scheduled",
                    help="scheduled: the agent only sees check-ins on days the scheduler offered one")
    ap.add_argument("--days", type=int, default=None)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--json", dest="out", default=None)
    ap.add_argument("--food-tips", action="store_true", help="preview know_28 food tips from her receipts")
    a = ap.parse_args(argv)
    if a.food_tips:
        return food_tips_preview(a.persona)
    run(a.persona, a.live, a.only_prompts, a.checkins, a.days, a.seed, a.out)


if __name__ == "__main__":
    main()

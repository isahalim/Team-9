"""The simulated user's side: what she types at onboarding and how she taps on a nudge.

Reads the persona's hidden ground truth (latent_ground_truth, cycle_ground_truth).
Only the demo runner calls this, to play the user. The agent never sees it.
"""

from datetime import date


def onboarding_period_start(src):
    """What she types at onboarding: her last period start before the app's first day."""
    gt = src.user_data.get("cycle_ground_truth", {}).get("cycles", [])
    return date.fromisoformat(gt[0]["cycle_start"]) if gt else None


# rule -> (latent field, comparison, threshold) used only to fake her answer
ANSWER_MODEL = {
    "know_01": ("late_luteal", None, None),
    "know_03": ("true_mood_1to5", "<", 3.4),
    "know_04": ("cramps_today", None, None),
    "know_06": ("true_mood_1to5", "<", 3.6),
    "know_07": ("true_energy_1to5", "<", 3.2),
    "know_08": ("true_mood_1to5", "<", 3.4),
    "know_09": ("true_energy_1to5", "<", 3.3),
    "know_10": ("true_stress_1to5", ">", 3.3),
    "know_12": ("true_mood_1to5", "<", 3.3),
    "know_13": ("true_energy_1to5", "<", 3.5),
    "know_14": ("true_mood_1to5", "<", 3.4),
    "know_15": ("true_energy_1to5", "<", 3.3),
    "know_20": ("true_stress_1to5", ">", 3.0),
    "know_28": ("true_stress_1to5", ">", 3.0),
}


def simulate_answer(src, plan, rng):
    """Her tap, from the simulator's ground truth. Returns (answer, chosen_tip)."""
    rec = src.records.get(plan.day, {})
    lat = rec.get("latent_ground_truth", {})
    open_rate = src.persona.get("nudge_receptivity", {}).get("baseline_open_rate", 0.75)
    if rng.random() > open_rate:
        return None, None
    field_, op, thr = ANSWER_MODEL.get(plan.rule_id, (None, None, None))
    if field_ == "late_luteal":
        yes = bool(lat.get("cycle", {}).get("late_luteal_premenstrual"))
    elif field_ == "cramps_today":
        yes = any(s.get("sampleType", "").endswith("AbdominalCramps")
                  for s in rec.get("sources", {}).get("apple_healthkit", {}).get("category_samples", []))
    elif field_ in lat and lat[field_] is not None:
        yes = lat[field_] < thr if op == "<" else lat[field_] > thr
    else:
        yes = rng.random() < 0.5
    if not yes:
        return "no", None
    chosen = plan.tip_ids[0] if plan.tip_ids and rng.random() < 0.7 else (plan.tip_ids[1:2] or [None])[0]
    return "yes", chosen

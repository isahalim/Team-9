"""Her own takeout context, for the adapted_literature food tips (know_28).

A food tip may name a restaurant or a menu item only if it comes from her own
receipts: the restaurant she orders from most, and items she has actually
ordered there. That keeps tips true to her (no "fried chicken" if she orders
burgers) and true to the menu (an item she has bought there exists there),
without a live menu lookup. If a slot can't be filled from her receipts, the
tip is dropped for today.

Item words are matched with simple keyword lists. A production version would
use a menu database or a lookup agent; the demo doesn't need one.
"""

from collections import Counter
from datetime import timedelta
import re

LOOKBACK_DAYS = 30

# Items worth suggesting as "a pick you've had there before" (never framed as diet food).
LIGHTER = ("salad", "grilled", "soup", "veggie", "vegetable", "broth", "steamed", "edamame", "fruit",
           "apple slices", "side greens")
SWEET_DRINK = ("cola", "soda", "coke", "sprite", "lemonade", "milkshake", "shake", "sweet tea", "boba",
               "frappe", "fanta", "dr pepper")
# Drinks that are not a main dish (so never her "usual_item").
DRINKS_NOT_MAINS = ("wine", "beer", "seltzer", "vodka", "tequila", "whiskey", "gin", "rum", "cocktail",
                    "margarita", "sake", "soju", "water", "coffee", "tea")
SIZE = re.compile(r"\blarge\b", re.I)


def _clean(item):
    """'large fries (L)' -> 'large fries'."""
    return re.sub(r"\s*\(.*?\)", "", item).strip()


def _has(item, words):
    """Whole words (plurals allowed), so 'ginger' is not gin."""
    t = item.lower()
    return any(re.search(rf"\b{re.escape(w)}(e?s)?\b", t) for w in words)


def takeout_slots(orders, day, lookback=LOOKBACK_DAYS):
    """orders: Purchases with category 'takeout' and items. Returns slot values (or {})."""
    recent = [o for o in orders if day - timedelta(days=lookback) <= o.day < day and o.items]
    if not recent:
        return {}
    restaurant, n = Counter(o.merchant for o in recent).most_common(1)[0]
    items = Counter(_clean(i) for o in recent if o.merchant == restaurant for i in o.items)
    if not items:
        return {}
    slots = {"restaurant": restaurant, "restaurant_orders_30d": n}
    mains = [i for i, _ in items.most_common() if not _has(i, SWEET_DRINK + LIGHTER + DRINKS_NOT_MAINS)]
    if mains:
        slots["usual_item"] = SIZE.sub("", mains[0]).strip()
    lighter = [i for i, _ in items.most_common() if _has(i, LIGHTER) and not SIZE.search(i)]
    if lighter:
        slots["lighter_item"] = lighter[0]
    drinks = [i for i, _ in items.most_common() if _has(i, SWEET_DRINK)]
    if drinks:
        slots["sweet_drink"] = SIZE.sub("", drinks[0]).strip()
    large = [i for i, _ in items.most_common() if SIZE.search(i) and not _has(i, SWEET_DRINK)]
    if large:
        slots["large_item"] = SIZE.sub("", large[0]).strip()
    return slots


def fill_context(tips, slots):
    """Fill {slot} placeholders in tips that need her takeout context; drop tips that can't be filled."""
    out = []
    for t in tips:
        need = t.get("context_slots") or []
        if not need:
            out.append(t)
            continue
        if not all(k in slots for k in need):
            continue
        t = dict(t)
        t["text"] = t["text"].format(**{k: slots[k] for k in need})
        t["context_used"] = {k: slots[k] for k in need}
        out.append(t)
    return out

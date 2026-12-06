"""python -m reasoning_agent run|answer ...  (see service.py)"""

import argparse
import json
from datetime import date

from .service import ReasoningService


def main(argv=None):
    ap = argparse.ArgumentParser(prog="python -m reasoning_agent")
    sub = ap.add_subparsers(dest="cmd", required=True)
    run = sub.add_parser("run", help="decide today's prompt for one user")
    run.add_argument("--user-id", required=True)
    run.add_argument("--date", type=date.fromisoformat, default=None)
    ans = sub.add_parser("answer", help="record her answer to the day's nudge")
    ans.add_argument("--user-id", required=True)
    ans.add_argument("--date", type=date.fromisoformat, default=None)
    ans.add_argument("--answer", choices=["yes", "no", "not_sure", "none"], required=True)
    ans.add_argument("--tip", default=None)
    a = ap.parse_args(argv)
    svc = ReasoningService()
    if a.cmd == "run":
        out = svc.run_daily(a.user_id, a.date)
    else:
        out = svc.handle_answer(a.user_id, a.date or date.today(), None if a.answer == "none" else a.answer, a.tip)
    print(json.dumps(out, indent=2, default=str))


if __name__ == "__main__":
    main()

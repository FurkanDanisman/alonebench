"""Play AloneBench yourself in the terminal (human baseline). Saves your run to results/runs/human__<name>/.

uv run python scripts/play.py --seed 1000 --name furkan
"""

import argparse
import json
from pathlib import Path

from alonebench.sim import LETTERS, Game
from alonebench.text import SYSTEM_PROMPT, render_user_prompt

ROOT = Path(__file__).resolve().parents[1]

p = argparse.ArgumentParser()
p.add_argument("--seed", type=int, default=1000)
p.add_argument("--name", default="human")
a = p.parse_args()

g = Game(a.seed)
journal = ""
print(SYSTEM_PROMPT.split("Reply in exactly")[0])
while not g.done:
    print("\n" + "=" * 80 + "\n" + render_user_prompt(g, journal))
    c = ""
    while c not in LETTERS[: len(g.current["options"])]:
        c = input("\nChoice (A-D, or J to edit journal): ").strip().upper()
        if c == "J":
            journal = input("Journal: ").strip()
    rec = g.step(LETTERS.index(c))
    print("\n>>> " + rec["outcome"] + (" " + " ".join(rec["notes"]) if rec["notes"] else ""))
print(
    f"\nYou survived {g.days_survived} days."
    + (f" Cause of death: {g.s.cause}." if g.s.cause else " You made it through the year!")
)
out = ROOT / "results" / "runs" / f"human__{a.name}" / f"seed{a.seed}.json"
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(
    json.dumps(
        {
            "agent": f"Human ({a.name})",
            "model": f"human/{a.name}",
            "seed": a.seed,
            "days_survived": g.days_survived,
            "survived_year": g.s.alive,
            "cause": g.s.cause,
            "n_turns": len(g.history),
            "turns": g.history,
        }
    )
)

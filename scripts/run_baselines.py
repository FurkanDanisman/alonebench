"""Run the reference policies on the evaluation seeds and save logs in the same format as LLM runs."""

import argparse
import json
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from alonebench.policies import heuristic_policy, make_oracle, random_policy, run_policy

ROOT = Path(__file__).resolve().parents[1]
EVAL_SEED_BASE = 1000


def run(args):
    name, seed = args
    pol = {"random": random_policy, "heuristic": heuristic_policy, "oracle": make_oracle(6, 30)}[name]
    g = run_policy(seed, pol, policy_seed=seed)
    res = {
        "agent": {"random": "Random", "heuristic": "Expert heuristic", "oracle": "Oracle (lookahead)"}[name],
        "model": f"baseline/{name}",
        "seed": seed,
        "days_survived": g.days_survived,
        "survived_year": g.s.alive,
        "cause": g.s.cause,
        "n_turns": len(g.history),
        "invalid_replies": 0,
        "cost_usd": 0.0,
        "turns": g.history,
    }
    out = ROOT / "results" / "runs" / f"baseline__{name}" / f"seed{seed}.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(res))
    return name, seed, g.days_survived, g.s.cause


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--seeds", type=int, default=10)
    p.add_argument("--policies", nargs="*", default=["random", "heuristic", "oracle"])
    a = p.parse_args()
    jobs = [(n, EVAL_SEED_BASE + i) for n in a.policies for i in range(a.seeds)]
    with ProcessPoolExecutor() as ex:
        for name, seed, days, cause in ex.map(run, jobs):
            print(f"{name:10s} seed {seed}: {days} days ({cause or 'survived'})")

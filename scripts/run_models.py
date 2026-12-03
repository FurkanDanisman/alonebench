"""Run every model in models.json on the evaluation seeds, under a hard budget cap.

    uv run python scripts/run_models.py --budget 20 --seeds 5 --per-model-cap 2
    uv run python scripts/run_models.py --models anthropic/claude-haiku-5.5 --seeds 1   # pilot

Completed runs are skipped, so the script can be stopped and resumed.
"""

import argparse
import asyncio
from pathlib import Path

import httpx

from alonebench.llm import Budget, api_key, load_specs, run_llm

EVAL_SEED_BASE = 1000  # calibration used seeds 0-99; evaluation seeds are disjoint
ROOT = Path(__file__).resolve().parents[1]


def slug(model_id: str) -> str:
    return model_id.replace("/", "__")


async def main(args):
    specs = load_specs(ROOT / "models.json")
    if args.models:
        specs = [s for s in specs if s.id in args.models]
    budget = Budget(args.budget, ROOT / "results" / "spend_ledger.jsonl", per_model_cap=args.per_model_cap)
    print(f"Spent so far: ${budget.spent:.2f} of ${budget.cap:.2f}")
    seeds = [EVAL_SEED_BASE + i for i in range(args.seeds)]
    sem = asyncio.Semaphore(args.concurrency)
    headers = {"Authorization": f"Bearer {api_key()}", "X-Title": "AloneBench"}

    async with httpx.AsyncClient(headers=headers) as client:

        async def one(spec, seed):
            out = ROOT / "results" / "runs" / slug(spec.id) / f"seed{seed}.json"
            if out.exists():
                return
            async with sem:
                if budget.exhausted(reserve=args.reserve, model=spec.id):
                    print(f"SKIP {spec.label} seed {seed}: budget cap reached")
                    return
                # don't start a run that would likely push this model over its cap
                done = sorted((ROOT / "results" / "runs" / slug(spec.id)).glob("seed*.json"))
                if done and args.per_model_cap is not None:
                    import json as _json

                    avg = sum(_json.loads(f.read_text())["cost_usd"] for f in done) / len(done)
                    if budget.by_model.get(spec.id, 0.0) + avg > args.per_model_cap:
                        print(
                            f"SKIP {spec.label} seed {seed}: next run would exceed ${args.per_model_cap:.2f} model cap"
                        )
                        return
                try:
                    res = await run_llm(client, spec, seed, budget, out)
                    print(
                        f"{spec.label:24s} seed {seed}: {res['days_survived']:3d} days "
                        f"({res['cause'] or 'survived'}), ${res['cost_usd']:.3f}, invalid={res['invalid_replies']} | total ${budget.spent:.2f}"
                    )
                except Exception as e:  # keep the other runs going
                    print(f"FAIL {spec.label} seed {seed}: {e}")

        # seed-major order: every model gets seed 1000 before any model gets seed 1001,
        # so if the budget runs out we still have balanced data
        await asyncio.gather(
            *(
                one(spec, seed)
                for i, seed in enumerate(seeds)
                for spec in specs
                if spec.max_seeds is None or i < spec.max_seeds
            )
        )
    print(f"Done. Total spent: ${budget.spent:.2f}")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--budget", type=float, default=20.0)
    p.add_argument("--reserve", type=float, default=0.30, help="stop launching runs when this close to the cap")
    p.add_argument("--seeds", type=int, default=5)
    p.add_argument("--per-model-cap", type=float, default=2.0, help="max USD per model across all its runs")
    p.add_argument("--concurrency", type=int, default=10)
    p.add_argument("--models", nargs="*")
    asyncio.run(main(p.parse_args()))

"""Command-line interface.

alonebench run --model openai/gpt-6-luna                         # via OpenRouter (OPENROUTER_API_KEY)
alonebench run --model gpt-4.1-mini --base-url https://api.openai.com/v1 --api-key-env OPENAI_API_KEY
alonebench run --model llama3.1 --base-url http://localhost:11434/v1 --api-key-env NONE   # Ollama
alonebench score results/runs
alonebench play
alonebench prompt
"""

from __future__ import annotations

import argparse
import asyncio
import json
import math
import os
import statistics
import sys
from collections import Counter
from pathlib import Path

from .env import EVAL_SEEDS


def _load_dotenv() -> None:
    for p in (Path.cwd() / ".env",):
        if p.exists():
            for line in p.read_text().splitlines():
                if "=" in line and not line.strip().startswith("#"):
                    k, v = line.split("=", 1)
                    os.environ.setdefault(k.strip(), v.strip().strip('"'))


def _slug(s: str) -> str:
    return s.replace("/", "__").replace(":", "_")


def cmd_run(a) -> None:
    import httpx

    from .llm import OPENROUTER_BASE, Budget, ModelSpec, run_llm

    _load_dotenv()
    base = a.base_url or OPENROUTER_BASE
    key_env = a.api_key_env or ("OPENROUTER_API_KEY" if "openrouter.ai" in base else "OPENAI_API_KEY")
    key = "" if key_env.upper() == "NONE" else os.environ.get(key_env, "")
    if key_env.upper() != "NONE" and not key:
        sys.exit(
            f"Set {key_env} (environment variable or a line in ./.env), or pass --api-key-env NONE for local servers."
        )
    spec = ModelSpec(
        id=a.model,
        label=a.label or a.model,
        reasoning={"effort": a.reasoning, "exclude": True} if a.reasoning != "none" else None,
        temperature=a.temperature,
        max_tokens=a.max_tokens,
        base_url=base,
        price_in=a.price_in,
        price_out=a.price_out,
    )
    seeds = a.seed_list or EVAL_SEEDS[: a.seeds]
    out_dir = Path(a.out) / _slug(spec.label)
    out_dir.mkdir(parents=True, exist_ok=True)
    budget = Budget(a.max_cost, Path(a.out) / f"{_slug(spec.label)}.ledger.jsonl")
    headers = {"X-Title": "AloneBench"}
    if key:
        headers["Authorization"] = f"Bearer {key}"

    async def main():
        sem = asyncio.Semaphore(a.concurrency)
        async with httpx.AsyncClient(headers=headers) as client:

            async def one(seed):
                out = out_dir / f"seed{seed}.json"
                if out.exists():
                    print(f"seed {seed}: already done, skipping")
                    return
                async with sem:
                    if budget.exhausted():
                        print(f"seed {seed}: skipped, --max-cost reached")
                        return
                    try:
                        r = await run_llm(client, spec, seed, budget, out)
                        print(
                            f"seed {seed}: {r['days_survived']} days ({r['cause'] or 'survived the year'}), ${r['cost_usd']:.3f}, invalid replies {r['invalid_replies']}"
                        )
                    except Exception as e:
                        print(f"seed {seed}: FAILED: {e}")

            await asyncio.gather(*(one(s) for s in seeds))

    print(f"AloneBench: {spec.label} on seeds {seeds} via {base}")
    asyncio.run(main())
    _summarize([out_dir])


def _summarize(dirs: list[Path]) -> None:
    rows = []
    for d in dirs:
        runs = [json.loads(f.read_text()) for f in sorted(d.glob("seed*.json"))]
        if not runs:
            continue
        days = [r["days_survived"] for r in runs]
        n = len(days)
        se = statistics.stdev(days) / math.sqrt(n) if n > 1 else float("nan")
        causes = Counter(r["cause"] or "survived" for r in runs)
        cost = sum(r.get("cost_usd", 0) for r in runs)
        rows.append(
            (statistics.mean(days), runs[0]["agent"], n, se, sum(r["survived_year"] for r in runs), causes, cost)
        )
    if not rows:
        print("No runs found.")
        return
    print(f"\n{'agent':32s} {'runs':>4s} {'mean days':>10s} {'± SE':>6s} {'full year':>9s}  {'cost':>7s}  causes")
    for mean, agent, n, se, surv, causes, cost in sorted(rows, reverse=True):
        print(f"{agent[:32]:32s} {n:4d} {mean:10.1f} {se:6.1f} {surv:5d}/{n:<3d}  ${cost:6.2f}  {dict(causes)}")
    print("\nCompare with the leaderboard at https://alonebench.onrender.com (official seeds: 1000-1004).")


def cmd_score(a) -> None:
    root = Path(a.dir)
    dirs = [p for p in sorted(root.iterdir()) if p.is_dir()] if not list(root.glob("seed*.json")) else [root]
    _summarize(dirs)


def cmd_play(a) -> None:
    from .env import AloneBench
    from .sim import LETTERS

    env = AloneBench(seed=a.seed, agent=f"Human ({a.name})")
    print(env.system_prompt.split("Reply in exactly")[0])
    journal = ""
    while not env.done:
        print("\n" + "=" * 80 + "\n" + env.prompt)
        c = ""
        n = len(env.options)
        while c not in LETTERS[:n]:
            c = input("\nChoice (A-D, or J to edit journal): ").strip().upper()
            if c == "J":
                journal = input("Journal: ").strip()
        rec = env.act(c, journal=journal)
        print("\n>>> " + rec["outcome"] + (" " + " ".join(rec["notes"]) if rec["notes"] else ""))
    print(
        f"\nYou survived {env.days_survived} days."
        + (f" Cause of death: {env.cause}." if env.cause else " You made it through the year!")
    )
    path = env.save(Path(a.out) / _slug(f"human__{a.name}") / f"seed{a.seed}.json", model=f"human/{a.name}")
    print(f"Saved your run to {path}")


def cmd_prompt(a) -> None:
    from .env import AloneBench

    env = AloneBench(seed=a.seed)
    print("=== SYSTEM ===\n" + env.system_prompt + "\n\n=== DAY 1 ===\n" + env.prompt)


def main(argv=None) -> None:
    p = argparse.ArgumentParser(
        prog="alonebench", description="AloneBench: how many days can an AI agent survive alone in the boreal forest?"
    )
    sub = p.add_subparsers(dest="cmd", required=True)

    r = sub.add_parser("run", help="run a model on the benchmark seeds")
    r.add_argument("--model", required=True, help="model name as your API expects it, e.g. openai/gpt-6-luna")
    r.add_argument("--base-url", help="OpenAI-compatible base URL (default: OpenRouter)")
    r.add_argument("--api-key-env", help="name of the env var holding your key (NONE for local servers)")
    r.add_argument("--label", help="display name for results (default: model name)")
    r.add_argument("--seeds", type=int, default=5, help="number of official seeds to run (default 5 = full benchmark)")
    r.add_argument("--seed-list", type=int, nargs="*", help="explicit seeds instead of the official ones")
    r.add_argument("--temperature", type=float, default=0.7)
    r.add_argument("--max-tokens", type=int, default=4000)
    r.add_argument(
        "--reasoning",
        default="low",
        choices=["none", "low", "medium", "high"],
        help="OpenRouter reasoning effort (default low)",
    )
    r.add_argument(
        "--price-in", type=float, help="USD per 1M input tokens, for cost tracking if the API doesn't report cost"
    )
    r.add_argument("--price-out", type=float, help="USD per 1M output tokens")
    r.add_argument("--max-cost", type=float, default=5.0, help="stop starting new runs past this spend (USD)")
    r.add_argument("--concurrency", type=int, default=5)
    r.add_argument("--out", default="alonebench_results")
    r.set_defaults(func=cmd_run)

    s = sub.add_parser("score", help="summarize result files")
    s.add_argument("dir", nargs="?", default="alonebench_results")
    s.set_defaults(func=cmd_score)

    pl = sub.add_parser("play", help="play it yourself in the terminal")
    pl.add_argument("--seed", type=int, default=1000)
    pl.add_argument("--name", default="me")
    pl.add_argument("--out", default="alonebench_results")
    pl.set_defaults(func=cmd_play)

    pr = sub.add_parser("prompt", help="print exactly what the agent sees on day 1")
    pr.add_argument("--seed", type=int, default=1000)
    pr.set_defaults(func=cmd_prompt)

    a = p.parse_args(argv)
    a.func(a)


if __name__ == "__main__":
    main()

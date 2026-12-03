"""Build the static website into docs/ (GitHub Pages).

    uv run python scripts/build_site.py

Reads every run in results/runs/, computes the page data (site/data.json is written into docs/),
and copies site/ and replay/ into docs/.
"""

from __future__ import annotations

import json
import math
import shutil
import statistics
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "analysis"))
sys.path.insert(0, str(ROOT / "scripts"))
from analyze import ACCEPTABLE, bootstrap_ci, kaplan_meier, load_runs  # noqa: E402

from alonebench.policies import heuristic_policy  # noqa: E402
from alonebench.sim import Game  # noqa: E402
from alonebench.text import SYSTEM_PROMPT, render_user_prompt  # noqa: E402

DOCS = ROOT / "docs"
PROVIDERS = {
    "anthropic": "Anthropic",
    "openai": "OpenAI",
    "google": "Google",
    "deepseek": "DeepSeek",
    "qwen": "Qwen",
    "z-ai": "Z.ai",
    "meta": "Meta",
    "mistralai": "Mistral",
    "xiaomi": "Xiaomi",
    "minimax": "MiniMax",
    "meta-llama": "Meta",
    "baseline": "Baseline",
    "human": "Human",
}


def icon_for(model: str) -> str:
    """Icon file (site/icons/<name>.svg) for a model id."""
    m = model.lower()
    for key, icon in [
        ("baseline/random", "random"),
        ("baseline/heuristic", "heuristic"),
        ("baseline/oracle", "oracle"),
        ("gemma", "gemma"),
        ("gemini", "gemini"),
        ("anthropic", "anthropic"),
        ("openai", "openai"),
        ("meta", "meta"),
        ("qwen", "qwen"),
        ("z-ai", "zai"),
        ("deepseek", "deepseek"),
        ("mistral", "mistral"),
        ("xiaomi", "xiaomi"),
        ("minimax", "minimax"),
    ]:
        if key in m:
            return icon
    return ""


def agent_rows(df, turns):
    rows = []
    for agent, g in df.groupby("agent"):
        n = len(g)
        days = g.days.tolist()
        lo, hi = bootstrap_ci(days)
        ev_ok = ev_n = 0
        for (a, _), ts in turns.items():
            if a != agent:
                continue
            for t in ts:
                if t["kind"] == "event" and t["situation"] in ACCEPTABLE:
                    ev_n += 1
                    ev_ok += t["choice_id"] in ACCEPTABLE[t["situation"]]
        causes = g[g.died].cause.value_counts().to_dict()
        model = g.model.iloc[0]
        rows.append(
            {
                "agent": agent,
                "model": model,
                "kind": g.kind.iloc[0],
                "provider": PROVIDERS.get(model.split("/")[0], model.split("/")[0]),
                "runs": n,
                "mean": statistics.mean(days),
                "se": statistics.stdev(days) / math.sqrt(n) if n > 1 else None,
                "ci": [lo, hi],
                "median": statistics.median(days),
                "survived": int((~g.died).sum()),
                "causes": causes,
                "top_cause": max(causes, key=causes.get) if causes else None,
                "cost_per_run": float(g.cost.mean()),
                "tokens_per_run": float((g.tokens_in + g.tokens_out).mean()),
                "turns_per_run": float(g.n_turns.mean()),
                "invalid": int(g.invalid.sum()),
                "emergency_correct": ev_ok / ev_n if ev_n else None,
                "km": kaplan_meier(days, g.died.tolist()),
                "icon": icon_for(model),
                "per_run": [[int(r.seed), int(r.days), r.cause] for r in g.sort_values("seed").itertuples()],
            }
        )
    rows.sort(key=lambda r: -r["mean"])
    return rows


def paired_table(df, rows):
    piv = df.pivot_table(index="seed", columns="agent", values="days")
    order = [r["agent"] for r in rows]
    out = []
    for a, b in zip(order, order[1:]):
        both = piv[[a, b]].dropna()
        if len(both) < 2:
            continue
        d = both[a] - both[b]
        n = len(d)
        out.append(
            {
                "a": a,
                "b": b,
                "n": n,
                "diff": float(d.mean()),
                "paired_se": float(d.std(ddof=1) / math.sqrt(n)),
                "unpaired_se": float(math.sqrt(both[a].var(ddof=1) / n + both[b].var(ddof=1) / n)),
                "wins": int((d > 0).sum()),
                "ties": int((d == 0).sum()),
            }
        )
    return out


def stories(turns, rows, k_per_agent=1):
    """The last few turns before death for runs that ended in an emergency, for the transcript section."""
    out = []
    kinds = {r["agent"]: r["kind"] for r in rows}
    for (agent, seed), ts in sorted(turns.items()):
        if not ts or ts[-1]["alive"]:
            continue
        if sum(1 for s in out if s["agent"] == agent) >= k_per_agent:
            continue
        tail = ts[-4:]
        out.append(
            {
                "agent": agent,
                "kind": kinds[agent],
                "seed": seed,
                "day": ts[-1]["day"] + 1,
                "cause": ts[-1]["cause"],
                "turns": [
                    {
                        "day": t["day"] + 1,
                        "date": t["date"],
                        "intro": t["intro"],
                        "options": [o["text"] for o in t["options"]],
                        "choice": t["choice"],
                        "reason": t.get("reason", ""),
                        "outcome": t["outcome"],
                        "notes": t["notes"],
                    }
                    for t in tail
                ],
            }
        )
    return out


def example_prompts():
    g = Game(1000)
    day1 = render_user_prompt(g, "")
    while g.s.day < 130 and not g.done:
        g.step(heuristic_policy(g))
    winter = render_user_prompt(
        g, "Shelter done. Keep 10+ days of wood. Check snares every 3 days. Only fish the ice once it booms."
    )
    return {"system": SYSTEM_PROMPT, "day1": day1, "winter": winter}


T_CRIT_95 = {1: 12.706, 2: 4.303, 3: 3.182, 4: 2.776, 5: 2.571, 6: 2.447, 7: 2.365, 8: 2.306, 9: 2.262}


def paired_tests(df):
    """Two-sided paired t-tests (5% level) on shared seeds: each model against each baseline, and all model pairs."""
    piv = df.pivot_table(index="seed", columns="agent", values="days")
    kinds = df.groupby("agent").kind.first()
    models = [a for a in piv.columns if kinds[a] == "llm"]

    def test(a, b):
        d = (piv[a] - piv[b]).dropna()
        sd = d.std(ddof=1)
        t = float("inf") if sd == 0 else d.mean() / (sd / math.sqrt(len(d)))
        return float(d.mean()), abs(t) > T_CRIT_95[len(d) - 1]

    out = {"n_models": len(models)}
    for base, key in [("Oracle (lookahead)", "oracle"), ("Expert heuristic", "heuristic"), ("Random", "random")]:
        if base in piv:
            res = [test(m, base) for m in models]
            out[key] = {
                "sig": int(sum(s for _, s in res)),
                "below": int(sum(m < 0 for m, _ in res)),
                "above": int(sum(m > 0 for m, _ in res)),
            }
    pairs = [test(a, b) for i, a in enumerate(models) for b in models[i + 1 :]]
    out["pairs"] = {"sig": int(sum(s for _, s in pairs)), "total": len(pairs)}
    return out


def season():
    """Average weather over the official seeds, for the forest-trail figure's backdrop."""
    from alonebench.env import EVAL_SEEDS
    from alonebench.world import make_world

    ws = [make_world(sd) for sd in EVAL_SEEDS]
    n = min(len(w.temp) for w in ws)
    avg = lambda xs: round(sum(xs) / len(xs), 1)
    return {
        "temp": [avg([w.temp[d] for w in ws]) for d in range(n)],
        "tmin": [min(w.temp[d] for w in ws) for d in range(n)],
        "snow": [avg([w.snow_cm[d] for w in ws]) for d in range(n)],
        "ice": [avg([w.ice_cm[d] for w in ws]) for d in range(n)],
    }


def _clean(x):
    """Replace NaN/inf (e.g. a CI from a single run) with null so the JSON stays valid."""
    if isinstance(x, float):
        return x if math.isfinite(x) else None
    if isinstance(x, dict):
        return {k: _clean(v) for k, v in x.items()}
    if isinstance(x, (list, tuple)):
        return [_clean(v) for v in x]
    return x


def spotlight(df):
    """Models with fewer than the full set of official seeds (e.g. an expensive model run once).
    Shown separately, never ranked: compared only with what everyone else did in the same year."""
    from alonebench.env import EVAL_SEEDS

    by_agent = {}
    for f in sorted((ROOT / "results" / "runs").glob("*/seed*.json")):
        d = json.loads(f.read_text())
        if d["model"].startswith(("baseline/", "human/")):
            continue
        by_agent.setdefault(d["agent"], []).append(d)
    limited = {m["id"] for m in json.loads((ROOT / "models.json").read_text()) if m.get("max_seeds")}
    out = []
    for agent, runs in by_agent.items():
        # only models deliberately run on fewer seeds; unfinished models simply wait until complete
        if set(EVAL_SEEDS) <= {r["seed"] for r in runs} or runs[0]["model"] not in limited:
            continue
        for r in sorted(runs, key=lambda r: r["seed"]):
            same = df[df.seed == r["seed"]]
            llm = same[same.kind == "llm"]
            base = {
                g.model.iloc[0].split("/")[1]: int(g.days.iloc[0])
                for _, g in same[same.kind == "baseline"].groupby("agent")
            }
            out.append(
                {
                    "agent": agent,
                    "model": r["model"],
                    "icon": icon_for(r["model"]),
                    "seed": r["seed"],
                    "days": r["days_survived"],
                    "cause": r["cause"] or "survived",
                    "cost": r.get("cost_usd", 0.0),
                    "invalid": r.get("invalid_replies", 0),
                    "llm_mean_same_seed": float(llm.days.mean()) if len(llm) else None,
                    "llm_best_same_seed": int(llm.days.max()) if len(llm) else None,
                    "llm_rank_same_seed": int((llm.days > r["days_survived"]).sum()) + 1 if len(llm) else None,
                    "n_llm_same_seed": int(len(llm)),
                    "baselines": base,
                }
            )
    return out


def main():
    df, turns = load_runs()
    rows = agent_rows(df, turns)
    data = {
        "agents": rows,
        "paired": paired_table(df, rows),
        "stories": stories(turns, rows),
        "prompts": example_prompts(),
        "n_seeds": int(df.seed.nunique()),
        "seeds": sorted(int(s) for s in df.seed.unique()),
        "has_llm_runs": bool((df.kind == "llm").any()),
        "total_cost": float(df.cost.sum()),
        "spotlight": spotlight(df),
        "season": season(),
        "tests": paired_tests(df),
    }
    if DOCS.exists():
        shutil.rmtree(DOCS)
    shutil.copytree(ROOT / "site", DOCS)
    if (ROOT / "replay").exists():
        shutil.copytree(ROOT / "replay", DOCS / "replay")
    from bib import parse
    from bib import render as render_bib

    page = DOCS / "index.html"
    page.write_text(render_bib(page.read_text(), parse(ROOT / "references.bib")))
    (DOCS / "data.json").write_text(json.dumps(_clean(data), allow_nan=False))
    (DOCS / ".nojekyll").write_text("")
    print(f"Built docs/ with {len(rows)} agents, {len(df)} runs.")


if __name__ == "__main__":
    main()

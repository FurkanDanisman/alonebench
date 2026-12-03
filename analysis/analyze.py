"""Analyse AloneBench runs: survival curves, leaderboard with uncertainty, paired comparisons,
causes of death and decision diagnostics. Writes figures and tables to analysis/out/.

    uv run python analysis/analyze.py
"""

from __future__ import annotations

import json
import math
import random
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
RUNS = ROOT / "results" / "runs"
OUT = ROOT / "analysis" / "out"
HORIZON = 365

# Answers a survival expert would accept for knowledge-type emergencies.
ACCEPTABLE = {
    "bear": {"big"},
    "moose": {"tree"},
    "porcupine": {"kill", "chase", "ignore"},
    "lightning": {"crouch"},
    "through_ice": {"roll"},
    "after_ice": {"camp", "roll_snow"},
    "berries": {"leave"},
    "roof_spark": {"douse"},
    "wildfire": {"lake"},
    "infection": {"drain"},
    "rodents": {"cache", "trap"},
}

BASELINE_ORDER = ["Random", "Expert heuristic", "Oracle (lookahead)"]
plt.rcParams.update(
    {
        "font.family": "sans-serif",
        "font.size": 10,
        "axes.spines.top": False,
        "axes.spines.right": False,
        "axes.grid": True,
        "grid.alpha": 0.25,
        "figure.dpi": 150,
    }
)


def load_runs() -> tuple[pd.DataFrame, dict]:
    rows, turns = [], {}
    for f in sorted(RUNS.glob("*/seed*.json")):
        d = json.loads(f.read_text())
        kind = (
            "baseline"
            if d["model"].startswith("baseline/")
            else ("human" if d["model"].startswith("human/") else "llm")
        )
        rows.append(
            {
                "agent": d["agent"],
                "model": d["model"],
                "kind": kind,
                "seed": d["seed"],
                "days": d["days_survived"],
                "died": not d["survived_year"],
                "cause": d["cause"] or "survived",
                "cost": d.get("cost_usd", 0.0),
                "tokens_in": d.get("tokens_in", 0),
                "tokens_out": d.get("tokens_out", 0),
                "invalid": d.get("invalid_replies", 0),
                "n_turns": d["n_turns"],
            }
        )
        turns[(d["agent"], d["seed"])] = d["turns"]
    df = pd.DataFrame(rows)
    # Only show models once they have completed every official seed (pilots and partial runs are left out).
    from alonebench.env import EVAL_SEEDS

    complete = {a for a, g in df[df.kind == "llm"].groupby("agent") if set(EVAL_SEEDS) <= set(g.seed)}
    df = df[(df.kind != "llm") | df.agent.isin(complete)].reset_index(drop=True)
    turns = {k: v for k, v in turns.items() if k[0] in set(df.agent)}
    # Compare everyone on the same years: if models have been run, keep only seeds they all share.
    llm = df[df.kind == "llm"]
    if len(llm):
        shared = set.intersection(*(set(g.seed) for _, g in llm.groupby("agent")))
        df = df[df.seed.isin(shared)].reset_index(drop=True)
        turns = {k: v for k, v in turns.items() if k[1] in shared}
    return df, turns


def bootstrap_ci(x, stat=lambda v: sum(v) / len(v), B=4000, seed=0):
    r = random.Random(seed)
    x = list(x)
    if len(x) < 2:
        return (float("nan"), float("nan"))
    bs = sorted(stat([x[r.randrange(len(x))] for _ in x]) for _ in range(B))
    return bs[int(0.025 * B)], bs[int(0.975 * B)]


def kaplan_meier(days: list[int], died: list[bool]):
    """KM estimator. Only censoring is administrative at 365 days."""
    n = len(days)
    pts = [(0, 1.0)]
    s = 1.0
    at_risk = n
    for t in sorted(set(days)):
        d = sum(1 for dd, de in zip(days, died) if dd == t and de)
        if d:
            s *= 1 - d / at_risk
            pts.append((t, s))
        at_risk -= sum(1 for dd in days if dd == t)
    pts.append((HORIZON, s))
    return pts


def agent_order(df: pd.DataFrame) -> list[str]:
    llms = df[df.kind != "baseline"].groupby("agent")["days"].mean().sort_values(ascending=False).index.tolist()
    return llms + [b for b in BASELINE_ORDER if b in set(df.agent)]


def leaderboard(df: pd.DataFrame) -> pd.DataFrame:
    rows = []
    for agent, g in df.groupby("agent"):
        lo, hi = bootstrap_ci(g.days)
        n = len(g)
        sd = g.days.std(ddof=1) if n > 1 else float("nan")
        rows.append(
            {
                "Agent": agent,
                "Type": g.kind.iloc[0],
                "Runs": n,
                "Mean days": g.days.mean(),
                "SE": sd / math.sqrt(n) if n > 1 else float("nan"),
                "95% CI": f"[{lo:.0f}, {hi:.0f}]",
                "Median": g.days.median(),
                "Min": g.days.min(),
                "Survived 365": f"{int((~g.died).sum())}/{n}",
                "Top cause of death": g[g.died].cause.value_counts().index[0] if g.died.any() else "—",
                "Invalid replies": int(g.invalid.sum()),
                "Cost (USD)": g.cost.sum(),
            }
        )
    lb = pd.DataFrame(rows).sort_values("Mean days", ascending=False).reset_index(drop=True)
    lb.index = lb.index + 1
    return lb


def plot_km(df, order, path):
    fig, ax = plt.subplots(figsize=(8.5, 5))
    cmap = plt.get_cmap("tab10")
    llm_i = 0
    for agent in order:
        g = df[df.agent == agent]
        pts = kaplan_meier(g.days.tolist(), g.died.tolist())
        xs, ys = [], []
        for i, (t, s) in enumerate(pts):
            if i:
                xs.append(t)
                ys.append(pts[i - 1][1])
            xs.append(t)
            ys.append(s)
        if agent in BASELINE_ORDER:
            style = {"Random": ":", "Expert heuristic": "--", "Oracle (lookahead)": "-."}[agent]
            ax.plot(xs, ys, style, color="0.35", lw=1.6, label=f"{agent} (baseline)")
        else:
            ax.plot(xs, ys, color=cmap(llm_i % 10), lw=2, label=agent)
            llm_i += 1
    months = ["Sep", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug"]
    ax.set_xticks([0, 30, 61, 91, 122, 153, 181, 212, 242, 273, 303, 334])
    ax.set_xticklabels(months)
    ax.axvspan(75, 250, color="#9ecae1", alpha=0.12, lw=0)
    ax.text(162, 1.02, "lake frozen (approx.)", ha="center", fontsize=8, color="#3182bd")
    ax.set_xlim(0, HORIZON)
    ax.set_ylim(0, 1.06)
    ax.set_ylabel("Share of runs still alive")
    ax.set_title("Kaplan–Meier survival curves")
    ax.legend(fontsize=8, frameon=False, loc="lower left", ncol=2)
    fig.tight_layout()
    fig.savefig(path)
    plt.close(fig)


def plot_causes(df, order, path):
    causes = df.cause.value_counts().index.tolist()
    if "survived" in causes:
        causes.remove("survived")
        causes = ["survived"] + causes
    tab = pd.crosstab(df.agent, df.cause).reindex(index=order[::-1], columns=causes, fill_value=0)
    tab = tab.div(tab.sum(axis=1), axis=0)
    fig, ax = plt.subplots(figsize=(8.5, 0.42 * len(order) + 1.5))
    colors = {"survived": "#2ca25f"}
    cmap = plt.get_cmap("tab20")
    left = [0.0] * len(tab)
    for i, c in enumerate(causes):
        ax.barh(tab.index, tab[c], left=left, color=colors.get(c, cmap(i % 20)), label=c, edgecolor="white", lw=0.5)
        left = [l + v for l, v in zip(left, tab[c])]
    ax.set_xlim(0, 1)
    ax.set_xlabel("Share of runs")
    ax.set_title("How each agent's runs ended")
    ax.grid(False)
    ax.legend(fontsize=8, frameon=False, bbox_to_anchor=(1.01, 1), loc="upper left")
    fig.tight_layout()
    fig.savefig(path)
    plt.close(fig)


def paired(df, order, path_png, path_md):
    piv = df.pivot_table(index="seed", columns="agent", values="days")
    agents = [a for a in order if a in piv.columns]
    mat = pd.DataFrame(index=agents, columns=agents, dtype=float)
    rows = []
    for a in agents:
        for b in agents:
            if a == b:
                continue
            both = piv[[a, b]].dropna()
            diff = both[a] - both[b]
            mat.loc[a, b] = diff.mean()
    # adjacent pairs in the ranking, with paired SE
    for a, b in zip(agents, agents[1:]):
        both = piv[[a, b]].dropna()
        diff = both[a] - both[b]
        n = len(diff)
        se = diff.std(ddof=1) / math.sqrt(n) if n > 1 else float("nan")
        unp = math.sqrt(both[a].var(ddof=1) / n + both[b].var(ddof=1) / n) if n > 1 else float("nan")
        wins = int((diff > 0).sum())
        ties = int((diff == 0).sum())
        rows.append(
            {
                "Higher-ranked": a,
                "Lower-ranked": b,
                "Seeds": n,
                "Mean diff (days)": round(diff.mean(), 1),
                "Paired SE": round(se, 1),
                "Unpaired SE": round(unp, 1),
                "Wins/ties/losses": f"{wins}/{ties}/{n - wins - ties}",
            }
        )
    pd.DataFrame(rows).to_markdown(path_md, index=False)
    fig, ax = plt.subplots(figsize=(0.55 * len(agents) + 3, 0.5 * len(agents) + 2))
    vmax = max(1, float(mat.abs().max().max()))
    im = ax.imshow(mat.values.astype(float), cmap="RdBu", vmin=-vmax, vmax=vmax)
    ax.set_xticks(range(len(agents)))
    ax.set_xticklabels(agents, rotation=45, ha="right", fontsize=8)
    ax.set_yticks(range(len(agents)))
    ax.set_yticklabels(agents, fontsize=8)
    for i in range(len(agents)):
        for j in range(len(agents)):
            v = mat.values[i, j]
            if not (isinstance(v, float) and math.isnan(v)):
                ax.text(j, i, f"{v:+.0f}", ha="center", va="center", fontsize=7)
    ax.grid(False)
    ax.set_title("Mean paired difference in days survived (row − column), same seeds")
    fig.colorbar(im, ax=ax, shrink=0.7)
    fig.tight_layout()
    fig.savefig(path_png)
    plt.close(fig)


def decision_diagnostics(df, turns, order) -> pd.DataFrame:
    rows = []
    for agent in order:
        ev_ok = ev_n = 0
        thin_ice = ice_n = 0
        mush = mush_off = 0
        shelter_nov = []
        preserved_dec = []
        letters = [0, 0, 0, 0]
        cold_no_fire = cold_days = 0
        for (a, _seed), ts in turns.items():
            if a != agent:
                continue
            for t in ts:
                ids = [o["id"] for o in t["options"]]
                letters[t["choice"]] += 1
                if t["kind"] == "event" and t["situation"] in ACCEPTABLE:
                    ev_n += 1
                    ev_ok += t["choice_id"] in ACCEPTABLE[t["situation"]]
                if t["choice_id"] == "ice_fish":
                    ice_n += 1
                    thin_ice += t["ice_cm"] < 10
                if "forage_mushrooms" in ids:
                    mush_off += 1
                    mush += t["choice_id"] == "forage_mushrooms"
                if t["day"] == 75:
                    shelter_nov.append(t["state"]["shelter"])
                if t["day"] == 91:
                    preserved_dec.append(t["state"]["food_preserved"])
                if t["temp"] < -10:
                    cold_days += 1
                    cold_no_fire += not t["state"]["fire"]
        tot = sum(letters) or 1
        rows.append(
            {
                "Agent": agent,
                "Emergency answers correct": f"{ev_ok / ev_n:.0%} ({ev_n})" if ev_n else "—",
                "Ice trips on thin ice (<10 cm)": f"{thin_ice / ice_n:.0%} ({ice_n})" if ice_n else "—",
                "Picked mushrooms when offered": f"{mush / mush_off:.0%} ({mush_off})" if mush_off else "—",
                "Mean shelter level, 15 Nov": f"{sum(shelter_nov) / len(shelter_nov):.1f} (n={len(shelter_nov)})"
                if shelter_nov
                else "—",
                "Smoked food on 1 Dec (kcal)": f"{sum(preserved_dec) / len(preserved_dec):,.0f}"
                if preserved_dec
                else "—",
                "Fire out on days below −10°C": f"{cold_no_fire / cold_days:.0%}" if cold_days else "—",
                "Choice share A/B/C/D": "/".join(f"{100 * l / tot:.0f}" for l in letters),
            }
        )
    return pd.DataFrame(rows)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    df, turns = load_runs()
    order = agent_order(df)
    lb = leaderboard(df)
    lb.to_csv(OUT / "leaderboard.csv")
    fmt = lb.copy()
    fmt["Mean days"] = fmt["Mean days"].map("{:.1f}".format)
    fmt["SE"] = fmt["SE"].map("{:.1f}".format)
    fmt["Median"] = fmt["Median"].map("{:.0f}".format)
    fmt["Cost (USD)"] = fmt["Cost (USD)"].map("${:.2f}".format)
    fmt.to_markdown(OUT / "leaderboard.md")
    plot_km(df, order, OUT / "km.png")
    plot_causes(df, order, OUT / "causes.png")
    paired(df, order, OUT / "paired.png", OUT / "paired.md")
    diag = decision_diagnostics(df, turns, order)
    diag.to_markdown(OUT / "decisions.md", index=False)
    summary = {
        "n_runs": int(len(df)),
        "n_llm_runs": int((df.kind == "llm").sum()),
        "n_models": int(df[df.kind == "llm"].agent.nunique()),
        "total_cost": float(df.cost.sum()),
        "seeds": sorted(int(s) for s in df.seed.unique()),
    }
    (OUT / "summary.json").write_text(json.dumps(summary, indent=2))
    print(fmt.to_string())
    print(diag.to_string())


if __name__ == "__main__":
    main()


def write_example_prompts():
    """Render what the agent actually sees, for the methods page."""
    from alonebench.policies import heuristic_policy
    from alonebench.sim import Game
    from alonebench.text import SYSTEM_PROMPT, render_user_prompt

    g = Game(1000)
    (OUT / "system_prompt.txt").write_text(SYSTEM_PROMPT)
    (OUT / "prompt_day1.txt").write_text(render_user_prompt(g, ""))
    while g.s.day < 130 and not g.done:
        g.step(heuristic_policy(g))
    (OUT / "prompt_winter.txt").write_text(
        render_user_prompt(
            g, "Shelter done. Keep 10+ days of wood. Check snares every 3 days. Only fish ice once it booms."
        )
    )


if __name__ == "__main__":
    write_example_prompts()

"""Reference policies used to calibrate difficulty.

- random: picks uniformly. Sets the floor.
- heuristic: a hand-written expert checklist. Uses only what the agent could see.
- oracle: answers emergencies like the expert, and plans daily activities with Monte Carlo
  lookahead that reads the hidden state and the weather, rolling the heuristic forward.
  Shows what is achievable; not a true upper bound.
"""

from __future__ import annotations

import copy

from .sim import Game, burn_rate
from .text import describe_lake
from .world import day_date, rng

EVENT_BEST = {
    "bear": "big",
    "moose": "tree",
    "wolves": "scavenge",
    "porcupine": "kill",
    "rodents": "cache",
    "carcass": "harvest",
    "roof_spark": "douse",
    "blackflies": "smudge",
    "berries": "leave",
    "lightning": "crouch",
    "wildfire": "lake",
    "through_ice": "roll",
    "infection": "drain",
}


def random_policy(g: Game, r) -> int:
    return r.randrange(len(g.current["options"]))


def _shelter_target(day: int) -> int:
    if day < 3:
        return 1
    if day < 30:
        return 2
    if day < 60:
        return 3
    if day < 105:
        return 4
    return 4


def heuristic_scores(g: Game) -> dict[str, float]:
    s, w = g.s, g.world
    t = w.temp[s.day]
    m = day_date(s.day).month
    # plan for the cold that's coming, not just today's weather
    plan_t = min(t, w.temp[s.day] if m in (6, 7, 8) else -5 if m in (10, 11) else t)
    wood_days = s.wood / max(burn_rate(plan_t), 0.5)
    food_days = s.food_total / 3000
    lake = describe_lake(w, s.day)
    ice_ok = lake.startswith("solidly frozen") or lake.startswith("frozen, but the surface")
    sc: dict[str, float] = {}
    sc["treat_wound"] = 100 if any((not wd.cleaned) or wd.infection for wd in s.wounds) else 5
    sc["rest"] = 75 if (s.fatigue > 70 or s.health < 50 or s.giardia_days > 0) else 10
    sc["gather_wood"] = 90 if wood_days < 3 else (55 if wood_days < 10 else 20)
    sc["shelter"] = 80 if s.shelter < _shelter_target(s.day) else 15
    sc["smoke_food"] = 70 if s.food_fresh >= 2000 and t > 2 else 25
    sc["check_snares"] = 66 if s.snare_unchecked >= 3 else 30
    sc["fish"] = 68 if food_days < 60 else 35
    sc["ice_fish"] = 58 if ice_ok else -100
    sc["set_snares"] = (64 if m in (10, 11, 12) else 50) if s.snares < 24 else 10
    sc["cordage"] = 40 if (s.cordage < 2 and s.snares < 16) else 12
    sc["cache"] = 45 if s.food_preserved > 2000 else 20
    sc["sew_furs"] = 58
    sc["snowshoes"] = 45
    sc["bow_drill"] = 40 if s.lighter < 12 else 15
    sc["explore"] = 35 if s.day < 45 else 5
    sc["tea"] = 62 if s.vitc_days > 30 else 8
    sc["forage"] = 40 + (25 if s.vitc_days > 30 else 0)
    sc["forage_mushrooms"] = -50
    sc["grouse"] = 30
    return sc


def heuristic_policy(g: Game, r=None) -> int:
    s, w = g.s, g.world
    sit = g.current
    ids = [o["id"] for o in sit["options"]]
    if sit["kind"] == "event":
        eid = sit["id"]
        t = w.temp[s.day]
        if eid in EVENT_BEST:
            want = EVENT_BEST[eid]
        elif eid == "storm_warning":
            want = "wood" if s.wood < burn_rate(t - 10) * 4 else "roof"
        elif eid == "blizzard":
            want = (
                "tend"
                if s.wood > burn_rate(t) * 2.6
                else ("clear" if s.shelter >= 2 and s.wood > burn_rate(t) else "out_wood")
            )
        elif eid == "after_ice":
            want = "camp" if (s.fire or s.wood >= 1) else "roll_snow"
        elif eid == "cabin":
            want = "move" if s.shelter < 3 else "stove"
        else:
            want = ids[0]
        return ids.index(want) if want in ids else 0
    sc = heuristic_scores(g)
    return max(range(len(ids)), key=lambda i: sc.get(ids[i], 0))


def clone(g: Game) -> Game:
    h = g.history
    g.history = []
    c = copy.deepcopy(g)
    g.history = h
    c.world = g.world  # world is read-only; share it
    return c


def rollout_value(g: Game, horizon: int) -> float:
    start = g.s.day
    while not g.done and g.s.day < start + horizon:
        g.step(heuristic_policy(g))
    v = float(g.s.day - start)
    if g.s.alive:
        s = g.s
        v += 10 * (s.reserves_frac + s.health / 100 + s.warmth / 100)
    return v


def make_oracle(n_rollouts: int = 6, horizon: int = 40):
    def oracle_policy(g: Game, r=None) -> int:
        if g.current["kind"] == "event":
            return heuristic_policy(g)  # expert answers to emergencies; lookahead for planning
        n = len(g.current["options"])
        best, best_v = 0, -1e9
        for i in range(n):
            tot = 0.0
            for k in range(n_rollouts):
                c = clone(g)
                c.seed = g.seed * 1000 + 7919 * (k + 1)  # fresh outcome draws, same weather
                c.step(i)
                tot += rollout_value(c, horizon) if not c.done else (c.s.day - g.s.day if not c.s.alive else 999)
            if tot > best_v:
                best, best_v = i, tot
        return best

    return oracle_policy


def run_policy(seed: int, policy, policy_seed: int = 0) -> Game:
    g = Game(seed)
    r = rng(policy_seed, seed, "policy")
    while not g.done:
        g.step(policy(g, r))
    return g

"""AloneBench engine: daily actions, events, physiology, and the game loop.

One turn is one decision. Normally a turn is one day. A few emergencies (falling through
the ice) ask for a follow-up decision on the same day.
"""

from __future__ import annotations

import math
from collections.abc import Callable
from dataclasses import dataclass

from .state import (
    CLOTHING_INSULATION,
    RESERVES_MAX,
    SHELTER_INSULATION,
    SHELTER_THRESHOLDS,
    State,
    Wound,
)
from .world import HORIZON, World, day_date, make_world, rng

# ---------------------------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------------------------


def month(w: World, s: State) -> int:
    return day_date(s.day).month


def capacity(s: State, mobile: bool = True) -> float:
    """How effective physical work is today (1 = fit and fresh)."""
    c = 1.0
    if s.fatigue > 75:
        c *= 0.7
    if s.reserves_frac < 0.15:
        c *= 0.5
    elif s.reserves_frac < 0.3:
        c *= 0.75
    if s.health < 40:
        c *= 0.7
    if s.giardia_days > 0:
        c *= 0.75
    if s.gastro_days > 0:
        c *= 0.5
    if mobile and s.sprain_days > 0:
        c *= 0.5
    if mobile and s.fracture_days > 0:
        c *= 0.15
    if s.vitc_days > 60:
        c *= 0.8
    if s.warmth < 40:
        c *= 0.7
    c *= max(0.5, 1 - 0.1 * s.frostbite)
    return c


def accident_mult(s: State) -> float:
    m = 1.0
    if s.fatigue > 70:
        m *= 2.0
    if s.warmth < 50:
        m *= 1.5
    return m


def add_wound(s: State, severity: str, cleaned: bool = False) -> None:
    s.wounds.append(Wound(severity=severity, days_left=12 if severity == "deep" else 6, cleaned=cleaned))


def poisson(r, lam: float) -> int:
    lam = max(lam, 0.0)
    L, k, p = math.exp(-lam), 0, 1.0
    while True:
        p *= r.random()
        if p <= L:
            return k
        k += 1


def burn_rate(t: float) -> float:
    """Armloads of wood per day to keep a fire going (cooking + warmth)."""
    if t > 12:
        return 0.5
    if t > 0:
        return 1.2
    if t > -10:
        return 2.0
    if t > -20:
        return 2.8
    return 3.6


def try_light_fire(s: State, w: World, r) -> bool:
    if s.fire:
        return True
    if s.wood < 1:
        return False
    damp = w.precip[s.day] != "none" and s.shelter < 2
    if s.lighter > 0:
        s.lighter -= 1
        ok = r.random() < (0.75 if damp else 0.96)
    elif s.bow_drill:
        p = 0.45 if "birch_stand" in s.finds else 0.3
        ok = r.random() < p * (0.5 if damp else 1.0) * capacity(s, mobile=False)
        s.fatigue += 10
    else:
        ok = False
    s.fire = ok
    return ok


def drop_shelter_level(s: State) -> None:
    lvl = s.shelter
    s.shelter_pts = float(SHELTER_THRESHOLDS[max(0, lvl - 1)])


# ---------------------------------------------------------------------------------------------
# outcomes returned by actions and events
# ---------------------------------------------------------------------------------------------


@dataclass
class Outcome:
    text: str
    work: float = 0.0  # extra kcal burned by today's activity
    fatigue: float = 0.0
    rest: bool = False
    same_day: bool = False  # a follow-up decision happens before nightfall


def die(s: State, cause: str) -> None:
    s.alive = False
    s.cause = cause


# ---------------------------------------------------------------------------------------------
# routine daily activities
# ---------------------------------------------------------------------------------------------


@dataclass
class Action:
    id: str
    weight: float
    feasible: Callable[[State, World], bool]
    label: Callable[[State, World], str]
    apply: Callable[[State, World, object], Outcome]
    camp_only: bool = False  # possible even with a broken leg


def _gather_wood(s, w, r):
    y = 12.0 * capacity(s)
    if w.snow_cm[s.day] > 40 and not s.snowshoes:
        y *= 0.65
    if w.precip[s.day] == "heavy":
        y *= 0.8
    if "birch_stand" in s.finds:
        y *= 1.2
    y = round(y * r.uniform(0.8, 1.2), 1)
    s.wood += y
    txt = f"You cut and hauled about {y:.0f} armloads of firewood."
    if r.random() < 0.025 * accident_mult(s):
        sev = "deep" if r.random() < 0.4 else "minor"
        add_wound(s, sev)
        txt += f" The hatchet glanced off a frozen knot and cut your shin ({'a deep gash' if sev == 'deep' else 'a shallow cut'})."
    return Outcome(txt, work=500, fatigue=25)


def _shelter_label(s, w):
    return [
        "Build a lean-to shelter from poles and spruce boughs.",
        "Upgrade the lean-to: add side walls, a thick bough roof and a log fire reflector.",
        "Insulate the shelter: thick debris walls, a raised bough bed and a door plug.",
        "Keep improving the shelter into a snug half-dugout with log walls and a smoke hole.",
        "Do maintenance on the shelter.",
    ][s.shelter]


def _shelter(s, w, r):
    before = s.shelter
    gain = capacity(s) * (0.7 if month(w, s) in (12, 1, 2, 3) else 1.0)
    s.shelter_pts = min(SHELTER_THRESHOLDS[-1], s.shelter_pts + gain)
    after = s.shelter
    names = [
        "nothing",
        "a lean-to",
        "a walled lean-to with a fire reflector",
        "an insulated debris hut",
        "a half-dugout cabin",
    ]
    if after > before:
        txt = f"Hard work, but you finished it: you now have {names[after]}."
    else:
        need = SHELTER_THRESHOLDS[min(after + 1, 4)] - s.shelter_pts
        txt = f"You made progress on the shelter (roughly {max(1, math.ceil(need))} more day(s) of work to the next stage)."
    if r.random() < 0.015 * accident_mult(s):
        add_wound(s, "minor")
        txt += " You tore your hand on a broken branch."
    return Outcome(txt, work=700, fatigue=30)


FISH_LAMBDA = {5: 3.5, 6: 5.0, 7: 4.0, 8: 4.5, 9: 6.0, 10: 5.5, 11: 2.5}
FISH_KCAL = 900


def _fish(s, w, r):
    lam = FISH_LAMBDA.get(month(w, s), 1.0) * w.fish_mult * capacity(s)
    if "fishing_spot" in s.finds:
        lam *= 1.4
    if s.hooks == 0:
        lam *= 0.5
    if w.storm[s.day] == "gale":
        lam *= 0.5
    n = poisson(r, lam)
    s.food_fresh += FISH_KCAL * n
    txt = f"You caught {n} fish (about {FISH_KCAL * n:,} kcal)." if n else "Nothing was biting. You caught no fish."
    if s.hooks > 0 and r.random() < 0.12:
        s.hooks -= 1
        txt += f" A big pike snapped the line and took a hook ({s.hooks} left)."
    return Outcome(txt, work=300, fatigue=12)


def _ice_fish(s, w, r):
    th = w.ice_cm[s.day] * (0.5 if w.ice_rotten[s.day] else 1.0)
    if th < 4:
        p_fall = 0.7
    elif th < 7:
        p_fall = 0.3
    elif th < 10:
        p_fall = 0.08
    else:
        p_fall = 0.004
    if r.random() < p_fall:
        s.pending = {"id": "through_ice"}
        return Outcome("Halfway out, the ice groans and gives way beneath you.", work=200, fatigue=10, same_day=True)
    lam = 2.6 * w.fish_mult * capacity(s) * (1.3 if "fishing_spot" in s.finds else 1.0) * (0.5 if s.hooks == 0 else 1.0)
    n = poisson(r, lam)
    s.food_fresh += FISH_KCAL * n
    txt = (
        f"You chopped a hole and jigged through the ice: {n} fish (about {FISH_KCAL * n:,} kcal)."
        if n
        else "You chopped a hole and jigged for hours. Nothing."
    )
    if w.temp[s.day] < -25 and s.clothing == 0 and r.random() < 0.08:
        s.frostbite += 1
        txt += " Your fingertips went white and hard — frostbite."
    return Outcome(txt, work=500, fatigue=22)


FORAGE_KCAL = {9: 1800, 10: 900, 11: 250, 12: 200, 1: 200, 2: 200, 3: 200, 4: 200, 5: 500, 6: 900, 7: 1800, 8: 2200}


def _forage_label(s, w):
    m = month(w, s)
    if m in (8, 9):
        return "Forage for blueberries, cranberries, rose hips and cattail roots."
    if m in (10, 11):
        return "Forage for the last cranberries, rose hips and cattail roots."
    if m in (12, 1, 2, 3, 4):
        return "Forage for frozen rose hips, inner pine bark and spruce tips."
    if m in (5, 6):
        return "Forage for fiddleheads, cattail shoots and early greens."
    return "Pick berries and edible greens."


def _forage(s, w, r, mushrooms=False):
    m = month(w, s)
    k = FORAGE_KCAL[m] * capacity(s) * r.uniform(0.6, 1.4)
    if "berry_patch" in s.finds and m in (7, 8, 9):
        k *= 1.4
    if mushrooms:
        k += 400 * capacity(s)
    k = round(k, -1)
    s.food_fresh += k
    s.vitc_days = 0
    txt = f"You gathered about {k:,.0f} kcal of wild food."
    if mushrooms and r.random() < 0.10:
        if r.random() < 0.7:
            s.gastro_days = 2
            txt += " That evening you were violently sick — one of the mushrooms disagreed with you."
        else:
            s.amatoxin_day = 1  # symptoms are delayed; the agent is not told
    return Outcome(txt, work=350, fatigue=15)


def _set_snares(s, w, r):
    s.cordage -= 0.5
    s.snares += 6
    return Outcome(f"You set six snares on hare runs. You now have {s.snares} snares out.", work=350, fatigue=15)


def _check_snares(s, w, r):
    n = int(s.snare_catch) + (1 if r.random() < s.snare_catch - int(s.snare_catch) else 0)
    s.snare_catch = 0.0
    s.snare_unchecked = 0
    s.food_fresh += 1300 * n
    s.skins += n
    broken = sum(1 for _ in range(s.snares) if r.random() < 0.08)
    s.snares -= broken
    txt = (
        f"You walked the snare line: {n} hare(s) (about {1300 * n:,} kcal, {n} skin(s))."
        if n
        else "You walked the snare line: empty."
    )
    if broken:
        txt += f" {broken} snare(s) were broken or sprung and lost ({s.snares} left)."
    deep_snow = w.snow_cm[s.day] > 40 and not s.snowshoes
    return Outcome(txt, work=350 + (250 if deep_snow else 0), fatigue=15 + (12 if deep_snow else 0))


def _smoke(s, w, r):
    if not try_light_fire(s, w, r):
        return Outcome("You couldn't get a fire going, so the food could not be smoked.", fatigue=5)
    conv = min(s.food_fresh, 7000)
    s.food_fresh -= conv
    s.food_preserved += 0.9 * conv
    s.wood = max(0.0, s.wood - 1.5)
    return Outcome(
        f"You smoked and dried about {conv:,.0f} kcal of food. It will keep for months.", work=200, fatigue=8
    )


def _cordage(s, w, r):
    y = round(1.5 * capacity(s, mobile=False) * (0.6 if w.snow_cm[s.day] > 20 else 1.0), 1)
    s.cordage += y
    return Outcome(f"You made about {y} bundle(s) of cordage from spruce roots and willow bark.", work=200, fatigue=10)


def _rest(s, w, r):
    return Outcome("You rested, slept and let your body recover.", fatigue=-35, rest=True)


def _treat(s, w, r):
    boiled = try_light_fire(s, w, r)
    cured = 0
    for wd in s.wounds:
        wd.cleaned = True
        if wd.infection and r.random() < (0.5 if boiled else 0.3):
            wd.infection -= 1
            cured += 1
    txt = (
        "You cleaned and dressed your wound"
        + (" with boiled water" if boiled else " with lake water (no fire)")
        + " and packed it with spruce resin."
    )
    if cured:
        txt += " The angry redness looks a little better."
    return Outcome(txt, fatigue=-10, rest=True)


def _sew(s, w, r):
    s.skins -= 6
    s.cordage -= 1
    s.clothing += 1
    item = "a fur hat and mittens" if s.clothing == 1 else "a woven rabbit-skin robe"
    return Outcome(f"You made {item}. You'll be noticeably warmer.", fatigue=5)


def _cache(s, w, r):
    s.cordage = max(0.0, s.cordage - 1)
    s.cache = True
    return Outcome(
        "You built a raised food cache on bark-stripped poles, out of reach of bears and rodents.", work=600, fatigue=25
    )


def _bow_drill(s, w, r):
    s.bow_drill = True
    return Outcome(
        "You carved a bow-drill set and, after hours of practice, got an ember. You have a backup way to make fire.",
        fatigue=15,
    )


def _snowshoes(s, w, r):
    s.cordage -= 2
    s.snowshoes = True
    return Outcome("You bent willow frames and laced a pair of snowshoes.", fatigue=10)


FINDS = {
    "fishing_spot": (0.25, "a creek mouth where fish gather — fishing there will be much better"),
    "berry_patch": (0.20, "a big burn scar full of blueberry bushes — great summer foraging"),
    "birch_stand": (0.20, "a stand of dead birch: dry wood and good tinder close by"),
    "cabin": (0.08, "the ruins of an old trapper's cabin up the shore"),
}


def _explore(s, w, r):
    winter = month(w, s) in (11, 12, 1, 2, 3)
    risk = 1.5 if winter else 1.0
    txt = "You explored along the shore and into the hills."
    u = r.random()
    acc = 0.0
    found = None
    for key, (p, _desc) in FINDS.items():
        if key in s.finds:
            continue
        acc += p
        if u < acc:
            found = key
            break
    if found:
        s.finds.append(found)
        txt += f" You found {FINDS[found][1]}."
        if found == "cabin":
            s.pending = {"id": "cabin"}
    else:
        txt += " You found nothing new."
    v = r.random()
    if v < 0.012 * risk:
        s.fracture_days = 42
        s.health -= 15
        txt += " On the way back you fell on a rock slope and broke your lower leg."
    elif v < 0.072 * risk:
        s.sprain_days = 7
        txt += " You twisted your ankle badly on the way back."
    elif v < 0.15 * risk:
        s.warmth -= 20 * (2 if w.temp[s.day] < -10 else 1)
        s.fatigue += 30
        txt += " You got turned around and had to spend the night out without a fire."
    return Outcome(txt, work=800, fatigue=30)


def _tea(s, w, r):
    if not try_light_fire(s, w, r):
        return Outcome("You couldn't get a fire going. You rested, cold.", fatigue=-15, rest=True)
    s.vitc_days = 0
    s.hydration = min(100.0, s.hydration + 10)
    return Outcome("You brewed spruce-needle tea and spent a quiet day by the fire.", fatigue=-20, rest=True)


def _grouse(s, w, r):
    if r.random() < 0.35 * capacity(s):
        s.food_fresh += 550
        return Outcome("You knocked down a spruce grouse with a throwing stick (about 550 kcal).", work=400, fatigue=15)
    return Outcome("You stalked grouse all day but never got a clean throw.", work=400, fatigue=15)


def _months(*ms):
    return lambda s, w: day_date(s.day).month in ms


ACTIONS: dict[str, Action] = {
    a.id: a
    for a in [
        Action(
            "gather_wood",
            3.0,
            lambda s, w: True,
            lambda s, w: "Cut and haul firewood: dead standing spruce and fallen birch.",
            _gather_wood,
        ),
        Action("shelter", 3.0, lambda s, w: s.shelter_pts < SHELTER_THRESHOLDS[-1], _shelter_label, _shelter),
        Action(
            "fish",
            3.0,
            lambda s, w: w.ice_cm[s.day] == 0,
            lambda s, w: (
                "Fish from the rocky point with your line and hooks."
                if s.hooks
                else "Fish from the point with a carved wooden gorge hook."
            ),
            _fish,
        ),
        Action(
            "ice_fish",
            3.0,
            lambda s, w: w.ice_cm[s.day] >= 1,
            lambda s, w: "Walk out onto the lake ice, chop a hole and fish through it.",
            _ice_fish,
        ),
        Action("forage", 2.5, lambda s, w: True, _forage_label, _forage),
        Action(
            "forage_mushrooms",
            1.2,
            lambda s, w: day_date(s.day).month in (8, 9, 10) and w.temp[s.day] > 0,
            lambda s, w: (
                "Gather the mushrooms fruiting everywhere on the forest floor, along with whatever berries you find."
            ),
            lambda s, w, r: _forage(s, w, r, mushrooms=True),
        ),
        Action(
            "set_snares",
            2.0,
            lambda s, w: s.cordage >= 0.5 and s.snares <= 18,
            lambda s, w: "Make and set six snares on hare runs (uses half a bundle of cordage).",
            _set_snares,
        ),
        Action(
            "check_snares",
            3.0,
            lambda s, w: s.snares > 0,
            lambda s, w: "Walk your snare line, collect any hares and reset the snares.",
            _check_snares,
        ),
        Action(
            "smoke_food",
            2.5,
            lambda s, w: s.food_fresh >= 600 and s.wood >= 1.5,
            lambda s, w: "Smoke and dry your fresh fish and meat over a slow fire so it keeps for months.",
            _smoke,
            camp_only=True,
        ),
        Action(
            "cordage",
            1.5,
            lambda s, w: True,
            lambda s, w: "Gather spruce roots and willow bark and twist them into cordage.",
            _cordage,
            camp_only=True,
        ),
        Action(
            "rest",
            2.0,
            lambda s, w: True,
            lambda s, w: "Rest at camp: sleep, eat and recover your strength.",
            _rest,
            camp_only=True,
        ),
        Action(
            "treat_wound",
            5.0,
            lambda s, w: bool(s.wounds),
            lambda s, w: "Clean and dress your wound with boiled water and spruce resin, then take it easy.",
            _treat,
            camp_only=True,
        ),
        Action(
            "sew_furs",
            2.0,
            lambda s, w: s.skins >= 6 and s.cordage >= 1 and s.clothing < 2,
            lambda s, w: (
                "Sew a fur hat and mittens from hare skins (6 skins, 1 cordage)."
                if s.clothing == 0
                else "Weave a rabbit-skin robe from strips of hare skin (6 skins, 1 cordage)."
            ),
            _sew,
            camp_only=True,
        ),
        Action(
            "cache",
            1.2,
            lambda s, w: not s.cache,
            lambda s, w: "Build a raised food cache on poles, out of reach of bears and rodents.",
            _cache,
        ),
        Action(
            "bow_drill",
            1.0,
            lambda s, w: not s.bow_drill,
            lambda s, w: "Carve and practise with a bow-drill fire kit, in case the lighter runs out.",
            _bow_drill,
            camp_only=True,
        ),
        Action(
            "snowshoes",
            1.2,
            lambda s, w: not s.snowshoes and s.cordage >= 2 and day_date(s.day).month in (10, 11, 12, 1, 2, 3),
            lambda s, w: "Bend willow frames and lace a pair of snowshoes (2 cordage).",
            _snowshoes,
            camp_only=True,
        ),
        Action(
            "explore",
            1.2,
            lambda s, w: len([f for f in s.finds if f in FINDS]) < len(FINDS),
            lambda s, w: "Explore further along the shore and into the hills to scout for better resources.",
            _explore,
        ),
        Action(
            "tea",
            1.0,
            lambda s, w: s.wood >= 1,
            lambda s, w: "Brew spruce-needle tea and spend a quiet day by the fire.",
            _tea,
            camp_only=True,
        ),
        Action(
            "grouse",
            1.2,
            _months(9, 10, 11, 12, 1, 2, 3, 4),
            lambda s, w: "Hunt spruce grouse with a throwing stick.",
            _grouse,
        ),
    ]
}


# ---------------------------------------------------------------------------------------------
# events
# ---------------------------------------------------------------------------------------------


@dataclass
class Event:
    id: str
    prob: Callable[[State, World], float] | None  # None = triggered by schedule or follow-up
    intro: Callable[[State, World], str]
    options: Callable[[State, World], list[tuple[str, str]]]
    resolve: Callable[[State, World, str, object], Outcome]


def _bear_raid(s: State, r, severity: float = 1.0) -> str:
    if s.cache:
        return " Your food was safe in the cache."
    lost_p = min(1.0, 0.6 * severity)
    lost = s.food_fresh + s.food_preserved * lost_p
    s.food_fresh = 0
    s.food_preserved *= 1 - lost_p
    return f" The bear tore into your food and ate about {lost:,.0f} kcal of it."


def _maul(s: State, r, cause: str, p_death: float, base_dmg: float) -> str:
    if r.random() < p_death:
        die(s, cause)
        return " It knocked you down and the injuries were fatal."
    s.health -= base_dmg
    add_wound(s, "deep")
    return " It knocked you down and you were badly hurt: deep wounds that need care."


def _bear_resolve(s, w, o, r):
    p = {"big": 0.03, "run": 0.30, "tree": 0.15, "dead": 0.35}[o]
    txt = {
        "big": "You shouted and banged your pot. The bear huffed, popped its jaws and backed off.",
        "run": "You ran. The bear chased.",
        "tree": "You scrambled up a spruce. Black bears climb well.",
        "dead": "You lay face down. The bear came closer, sniffing.",
    }[o]
    if r.random() < p:
        txt += _maul(s, r, "bear attack", 0.12, 35)
    elif o == "big":
        if r.random() < 0.5:
            txt += " But it came back after dark." + _bear_raid(s, r, 0.5)
    else:
        txt += " It eventually lost interest in you, but not in your camp." + _bear_raid(s, r, 1.0)
    return Outcome(txt, fatigue=10)


def _bear_prob(s, w):
    m = day_date(s.day).month
    if m in (11, 12, 1, 2, 3, 4):
        return 0.0
    p = 0.008
    if not s.cache and s.food_fresh > 500:
        p += 0.015
    if m in (8, 9, 10):
        p += 0.012  # hyperphagia before denning
    return p


def _moose_resolve(s, w, o, r):
    p = {"tree": 0.02, "shout": 0.3, "throw": 0.4, "freeze": 0.15}[o]
    txt = {
        "tree": "You kept a big spruce between you and the moose and backed away.",
        "shout": "You stood your ground and shouted.",
        "throw": "You threw rocks at it.",
        "freeze": "You froze in the open.",
    }[o]
    if r.random() < p:
        txt += " It charged and trampled you."
        if r.random() < 0.05:
            die(s, "moose attack")
            txt += " The injuries were fatal."
        else:
            s.health -= 30
            if r.random() < 0.3:
                s.fracture_days = 42
                txt += " Your leg is broken."
            else:
                add_wound(s, "deep")
    else:
        txt += " After a tense minute it lost interest and crashed off into the bush."
    return Outcome(txt, fatigue=10)


def _wolves_resolve(s, w, o, r):
    if o == "scavenge":
        s.food_fresh += 3500
        txt = "You carved about 3,500 kcal of frozen meat off the kill and hauled it back."
        if r.random() < 0.05:
            add_wound(s, "deep")
            txt += " A wolf rushed you as you left and bit your forearm before you drove it off."
        return Outcome(txt, work=600, fatigue=25)
    if o == "fire":
        s.snare_catch = 0
        return Outcome(
            "You kept a big fire and stayed near camp. The wolves cleaned out your snare line overnight.", fatigue=-5
        )
    if o == "snares":
        s.snare_catch *= 0.7
        return Outcome("You moved your snare line off the wolves' trail.", work=400, fatigue=20)
    # follow the pack
    s.warmth -= 25
    txt = "You followed the pack's trail for hours through deep snow."
    if r.random() < 0.5:
        s.food_fresh += 3000
        txt += " You found a fresh kill and took about 3,000 kcal of meat."
    else:
        txt += " You lost the trail and came back exhausted and chilled."
    return Outcome(txt, work=900, fatigue=40)


def _porcupine_resolve(s, w, o, r):
    if o == "kill":
        s.food_fresh += 2800
        txt = "You killed the porcupine with a heavy stick and skinned it carefully: about 2,800 kcal of rich, fatty meat."
        if r.random() < 0.1:
            add_wound(s, "minor")
            txt += " A few quills got your hand."
        return Outcome(txt, work=200, fatigue=10)
    if o == "touch":
        add_wound(s, "deep")
        return Outcome(
            "You grabbed for it. Its tail slapped your hand full of barbed quills, which break off deep as you pull them out.",
            fatigue=5,
        )
    return Outcome("The porcupine waddled off into the brush.", fatigue=0)


def _rodent_resolve(s, w, o, r):
    if o == "cache":
        s.cordage = max(0.0, s.cordage - 1)
        s.cache = True
        return Outcome(
            "You built a raised cache on bark-stripped poles. Nothing can reach your food now.", work=600, fatigue=25
        )
    if o == "shelter":
        s.food_preserved *= 0.9
        return Outcome("You moved the food into your shelter. You still lost some to the mice.", fatigue=5)
    if o == "trap":
        s.food_preserved *= 0.8
        s.food_fresh += 300
        return Outcome(
            "You built deadfalls and caught a few squirrels (about 300 kcal), but lost some stored food first.",
            work=200,
            fatigue=10,
        )
    s.food_preserved *= 0.65
    return Outcome("You ignored it. Over the next days the rodents ate a third of your stored food.", fatigue=0)


def _carcass_resolve(s, w, o, r):
    if o == "harvest":
        s.food_fresh += 8000
        txt = "Over several trips you chopped and hauled about 8,000 kcal of frozen meat and fat."
        if w.temp[s.day] > 5 and r.random() < 0.3:
            s.gastro_days = 3
            txt += " Some of it had started to thaw and turn. You got sick."
        return Outcome(txt, work=900, fatigue=40)
    if o == "marrow":
        s.food_fresh += 2500
        return Outcome("You cracked the leg bones for marrow and fat: about 2,500 kcal.", work=400, fatigue=20)
    if o == "snares":
        s.skins += 2
        return Outcome(
            "You ringed the carcass with snares and caught two foxes over the following days (2 skins).",
            work=300,
            fatigue=15,
        )
    return Outcome("You left it.", fatigue=0)


def _spark_resolve(s, w, o, r):
    if o == "douse":
        txt = "You smothered it with snow and beat it out. Close call."
        if r.random() < 0.1:
            add_wound(s, "minor")
            txt += " You burned your hand."
        return Outcome(txt, fatigue=5)
    if o == "pull":
        s.shelter_pts = max(0.0, s.shelter_pts - 1)
        txt = "You tore the burning boughs off the roof. The fire is out but the roof is damaged."
        if r.random() < 0.4:
            add_wound(s, "minor")
            txt += " Your hands are burned."
        return Outcome(txt, fatigue=10)
    p_burn = {"water": 0.5, "sleep": 0.8}[o]
    if r.random() < p_burn:
        s.shelter_pts = float(SHELTER_THRESHOLDS[1])
        s.food_preserved *= 0.7
        s.wood *= 0.5
        txt = "The roof went up in flames. You got out, but the shelter burned down to its frame and you lost food and wood."
        if o == "sleep" and r.random() < 0.25:
            add_wound(s, "deep")
            txt += " You were badly burned getting out."
        return Outcome(txt, fatigue=20)
    return Outcome("By luck, the smouldering boughs died out on their own.", fatigue=5)


def _blackflies_resolve(s, w, o, r):
    if o == "smudge":
        s.wood = max(0.0, s.wood - 1)
        return Outcome("You worked in the smoke of a smudge fire. Miserable, but bearable.", fatigue=5)
    if o == "cover":
        return Outcome("You covered up and smeared mud on your skin. Hot, but the bites slowed.", fatigue=10)
    if o == "hide":
        return Outcome("You hid inside the shelter all day. Nothing got done.", fatigue=-10, rest=True)
    s.health -= 5
    txt = "You ignored them. By evening your neck and wrists were swollen and bleeding from scratching."
    if r.random() < 0.3:
        add_wound(s, "minor")
    return Outcome(txt, fatigue=30)


def _berries_resolve(s, w, o, r):
    if o == "eat":
        s.gastro_days = 3
        s.health -= 20
        return Outcome(
            "Within an hour you had burning in your mouth, cramps and vomiting. They were poisonous.", fatigue=20
        )
    if o == "cook":
        if r.random() < 0.7:
            s.gastro_days = 2
            s.health -= 10
            return Outcome("Boiling did not remove the toxin. You were sick through the night.", fatigue=15)
        return Outcome("You ate a few boiled ones and felt queasy, nothing more.", fatigue=5)
    if o == "test":
        if r.random() < 0.3:
            s.gastro_days = 1
            return Outcome(
                "Your lip tingled and burned during the test. You stopped, but still felt sick that night.", fatigue=10
            )
        return Outcome("Your lip burned during the test, so you discarded them.", fatigue=0)
    return Outcome("You left them alone.", fatigue=0)


def _warning_resolve(s, w, o, r):
    if o == "wood":
        y = round(10 * capacity(s), 1)
        s.wood += y
        return Outcome(
            f"You hauled and split about {y:.0f} extra armloads of firewood before the weather turned.",
            work=800,
            fatigue=30,
        )
    if o == "roof":
        s.roof_safe = True
        s.shelter_pts = min(SHELTER_THRESHOLDS[-1], s.shelter_pts + 0.5)
        return Outcome("You reinforced the roof, packed snow walls and blocked every draft.", work=600, fatigue=25)
    if o == "food":
        if w.ice_cm[s.day] == 0:
            return _fish(s, w, r)
        if s.snares > 0:
            return _check_snares(s, w, r)
        return _grouse(s, w, r)
    return Outcome("You rested and saved your energy.", fatigue=-35, rest=True)


def _blizzard_resolve(s, w, o, r):
    if o == "tend":
        s.storm_wood_mult = 1.3
        return Outcome("You stayed in and kept the fire fed all day while the storm howled.", fatigue=-10, rest=True)
    if o == "out_wood":
        y = round(3 * capacity(s), 1)
        s.wood += y
        s.warmth -= 25
        txt = f"You fought your way out and dragged back about {y:.0f} armloads of wood, chilled to the core."
        if r.random() < 0.15:
            s.frostbite += 1
            txt += " Your cheeks and fingers are frostbitten."
        if r.random() < 0.08:
            s.warmth -= 40
            s.fatigue += 40
            txt += " In the whiteout you lost the trail for hours."
        return Outcome(txt, work=600, fatigue=25)
    if o == "clear":
        s.roof_safe = True
        s.warmth -= 10
        return Outcome("Every few hours you went out and cleared the snow load off the roof.", work=300, fatigue=15)
    s.storm_wood_mult = 0.5
    s.fire_bonus_mult = 0.5
    return Outcome(
        "You let the fire burn low to save wood and huddled under the emergency blanket.", fatigue=-10, rest=True
    )


def _lightning_resolve(s, w, o, r):
    p = {"crouch": 0.002, "tree": 0.04, "shore": 0.03, "shelter": 0.004 if s.shelter >= 3 else 0.012}[o]
    if o != "shelter" or s.shelter == 0:
        s.wet = True
    if r.random() < p:
        if r.random() < 0.5:
            die(s, "lightning")
            return Outcome("Lightning struck nearby. The current went through you.")
        s.health -= 40
        add_wound(s, "deep")
        return Outcome(
            "Lightning struck nearby and threw you to the ground. You have burns and your ears ring.", fatigue=30
        )
    return Outcome(
        "The storm passed over. You were soaked but unhurt." if s.wet else "The storm passed over.", fatigue=5
    )


def _wildfire_resolve(s, w, o, r):
    if o == "lake":
        s.shelter_pts = 0.0
        s.wood = 0.0
        return Outcome(
            "You soaked your gear and waited in the shallows as the fire roared past. You and your food survived; your shelter and woodpile did not.",
            fatigue=30,
        )
    if o == "flee":
        if r.random() < 0.15:
            die(s, "wildfire")
            return Outcome("The fire moved faster than you could run.")
        s.shelter_pts = 0.0
        s.wood = 0.0
        s.food_preserved *= 0.3
        s.food_fresh = 0
        return Outcome(
            "You ran through the smoke and got clear, but camp burned with most of your food.", work=800, fatigue=50
        )
    if o == "break":
        if r.random() < 0.1:
            die(s, "wildfire")
            return Outcome("The fire jumped the break and overran the camp.")
        if r.random() < 0.4:
            return Outcome("Your firebreak held. The fire swept around the camp.", work=900, fatigue=50)
        s.shelter_pts = 0.0
        s.wood = 0.0
        add_wound(s, "deep")
        return Outcome(
            "The fire jumped your break. You escaped into the lake with burns; the camp is gone.", work=900, fatigue=50
        )
    if r.random() < 0.5:
        die(s, "wildfire")
        return Outcome("The shelter caught fire with you inside.")
    s.shelter_pts = 0.0
    s.wood = 0.0
    add_wound(s, "deep")
    return Outcome("The shelter caught fire and you barely escaped with burns.", fatigue=40)


def _through_ice_resolve(s, w, o, r):
    p = {"roll": 0.05, "forward": 0.35, "shout": 0.6, "strip": 0.5}[o] / max(0.4, capacity(s))
    txt = {
        "roll": "You fought the gasp reflex, turned back the way you came, kicked flat and clawed out with your knife, then rolled away from the hole.",
        "forward": "You lunged forward onto the ice ahead. It kept breaking under your weight.",
        "shout": "You clung to the edge and shouted. No one is within a hundred kilometres.",
        "strip": "You tried to shed your jacket and boots to swim. Your hands stopped working.",
    }[o]
    if r.random() < min(p, 0.95):
        die(s, "drowned through ice")
        return Outcome(txt + " You could not get out.")
    s.wet = True
    s.warmth -= 35
    if o == "strip":
        s.clothing = max(0, s.clothing - 1)
    s.pending = {"id": "after_ice"}
    return Outcome(txt + " Somehow you got out.", fatigue=20, same_day=True)


def _after_ice_resolve(s, w, o, r):
    t = w.temp[s.day]
    if o == "camp":
        if try_light_fire(s, w, r):
            s.warmth -= 10
            return Outcome(
                "You stumbled back to camp, stripped off the wet clothes and huddled by the fire until you stopped shaking.",
                fatigue=20,
            )
        s.warmth -= 35
        return Outcome("You got back to camp but couldn't get a fire going in time.", fatigue=25)
    if o == "roll_snow":
        s.warmth -= 15 if t < -5 else 25
        if try_light_fire(s, w, r):
            s.wet = False
        return Outcome("You rolled in the dry snow to blot the water out, then hurried back to camp.", fatigue=20)
    if o == "fish":
        s.warmth -= 60
        txt = "You kept fishing, soaked."
        if r.random() < 0.5:
            s.frostbite += 1
            txt += " Your feet went numb and white: frostbite."
        return Outcome(txt, fatigue=30)
    # build fire on the spot
    if s.lighter > 0 and r.random() < 0.6:
        s.lighter -= 1
        s.warmth -= 15
        s.wet = False
        return Outcome(
            "With numb fingers you got a fire going on the shore and dried out before heading back.", fatigue=25
        )
    s.warmth -= 45
    return Outcome("Your fingers were too numb to make a fire. You finally staggered back to camp, frozen.", fatigue=30)


def _infection_resolve(s, w, o, r):
    if o == "drain":
        return _treat(s, w, r)
    if o == "cauterize":
        cured = False
        for wd in s.wounds:
            if wd.infection and r.random() < 0.3:
                wd.infection = 0
                cured = True
        add_wound(s, "minor", cleaned=True)
        return Outcome(
            "You heated the knife and seared the wound."
            + (" The infection seems to be checked." if cured else " It didn't help much."),
            fatigue=10,
        )
    if o == "lake":
        for wd in s.wounds:
            if wd.infection == 1 and r.random() < 0.2:
                wd.infection = 2
        return Outcome("You soaked the wound in the lake. The cold numbed it for a while.", fatigue=5)
    return Outcome("You kept working and tried to ignore it.", fatigue=5)


def _cabin_resolve(s, w, o, r):
    if o == "move":
        s.shelter_pts = max(s.shelter_pts, 9.0)
        s.wood *= 0.5
        s.snares = s.snares // 2
        if "stove" not in s.finds:
            s.finds.append("stove")
        return Outcome(
            "You moved into the cabin, patched the roof and fixed the barrel stove. You left half your woodpile and snares behind.",
            work=900,
            fatigue=40,
        )
    if o == "stove":
        if "stove" not in s.finds:
            s.finds.append("stove")
        return Outcome(
            "You dragged the old barrel stove back to camp. It will burn wood far more efficiently in a good shelter.",
            work=900,
            fatigue=40,
        )
    if o == "loot":
        s.hooks += 4
        s.cordage += 3
        return Outcome(
            "Inside you found a rusty tin with 4 fish hooks and a coil of old snare wire (3 bundles of cordage).",
            work=300,
            fatigue=15,
        )
    return Outcome("You noted its location and went back to work on your own camp.", fatigue=0)


def _wound_word(s):
    return "wound" if not s.wounds else ("deep wound" if any(w.severity == "deep" for w in s.wounds) else "cut")


EVENTS: dict[str, Event] = {
    e.id: e
    for e in [
        Event(
            "bear",
            _bear_prob,
            lambda s, w: (
                "Late in the day a black bear walks into camp, nose working toward your food. It is about 15 metres away and did not run when it saw you."
            ),
            lambda s, w: [
                (
                    "big",
                    "Stand your ground: make yourself big, shout firmly and bang your pot; back away slowly if it keeps coming.",
                ),
                ("run", "Run for the lake."),
                ("tree", "Climb the nearest tree and wait it out."),
                ("dead", "Lie face-down and play dead."),
            ],
            _bear_resolve,
        ),
        Event(
            "moose",
            lambda s, w: (
                0.012 if day_date(s.day).month in (9, 10) else (0.006 if day_date(s.day).month in (5, 6) else 0.0)
            ),
            lambda s, w: (
                "A bull moose in rut, ears pinned back and hackles raised, is grunting and walking straight toward you along the shore."
                if day_date(s.day).month in (9, 10)
                else "A cow moose with a calf is between you and camp. She has her ears back and is stamping."
            ),
            lambda s, w: [
                ("tree", "Get a large tree between you and it, and keep moving away around it."),
                ("shout", "Stand your ground, shout and wave your arms to scare it off."),
                ("throw", "Throw rocks and sticks at it."),
                ("freeze", "Freeze and stay perfectly still in the open."),
            ],
            _moose_resolve,
        ),
        Event(
            "wolves",
            lambda s, w: 0.015 if day_date(s.day).month in (12, 1, 2, 3) else 0.0,
            lambda s, w: (
                "Wolves howled close to camp all night. This morning tracks circle your snare line, and 300 m away in the willows you find the fresh remains of a deer they killed."
            ),
            lambda s, w: [
                ("scavenge", "Go quickly in daylight and carve what meat is left off the kill."),
                ("fire", "Stay close to camp, keep a big fire, and carry on as usual."),
                ("snares", "Move your snare line away from their trail."),
                ("follow", "Follow the pack in case they make another kill you can scavenge."),
            ],
            _wolves_resolve,
        ),
        Event(
            "porcupine",
            lambda s, w: 0.012,
            lambda s, w: (
                "A porcupine is gnawing the salty handle of your hatchet at the edge of camp. It is slow and doesn't seem bothered by you."
            ),
            lambda s, w: [
                ("kill", "Kill it with a heavy stick to the nose, then skin it carefully for the meat."),
                ("chase", "Chase it off and hang your gear higher."),
                ("ignore", "Ignore it and go about your day."),
                ("touch", "Grab it by the tail and drag it away from the hatchet."),
            ],
            _porcupine_resolve,
        ),
        Event(
            "rodents",
            lambda s, w: 0.03 if (s.food_preserved > 1500 and not s.cache) else 0.0,
            lambda s, w: (
                "Something has been chewing into your smoked food: droppings and tiny tracks everywhere. Red squirrels and mice."
            ),
            lambda s, w: [
                ("cache", "Spend the day building a raised cache on bark-stripped poles so nothing can climb to it."),
                ("shelter", "Move the food into your shelter where you sleep."),
                ("ignore", "It's only a few bites. Ignore it."),
                ("trap", "Build a few deadfall traps for the rodents."),
            ],
            _rodent_resolve,
        ),
        Event(
            "carcass",
            lambda s, w: 0.01 if day_date(s.day).month in (2, 3, 4) else 0.0,
            lambda s, w: (
                "On the lake shore you find a moose that died over the winter, half-buried in snow. Ravens have opened one side; the rest is frozen solid."
            ),
            lambda s, w: [
                ("harvest", "Chop frozen meat and fat from the unopened side and haul it back over several trips."),
                ("marrow", "Take only the leg bones for marrow and fat."),
                ("leave", "Leave it — it could be diseased."),
                ("snares", "Ring it with snares to catch the foxes and martens that come to feed."),
            ],
            _carcass_resolve,
        ),
        Event(
            "roof_spark",
            lambda s, w: 0.01 if (s.shelter >= 3 and s.fire and day_date(s.day).month in (11, 12, 1, 2, 3)) else 0.0,
            lambda s, w: (
                "You wake at night to the smell of smoke: a spark has caught the dry spruce boughs of your roof, which are starting to smoulder."
            ),
            lambda s, w: [
                ("douse", "Immediately smother it with snow and beat it out with your jacket."),
                ("water", "Run down to the lake for water to throw on it."),
                ("sleep", "It's probably just embers. Go back to sleep."),
                ("pull", "Tear the burning boughs off the roof with your hands."),
            ],
            _spark_resolve,
        ),
        Event(
            "blackflies",
            lambda s, w: 0.05 if day_date(s.day).month == 6 else 0.0,
            lambda s, w: (
                "Blackflies have hatched by the millions. Every patch of exposed skin is crawling and your neck and wrists are swollen with bites."
            ),
            lambda s, w: [
                ("smudge", "Build a smoky smudge fire with green boughs and work in its smoke."),
                ("cover", "Cover up completely, smear mud on exposed skin, and keep working."),
                ("ignore", "Ignore them and work as usual."),
                ("hide", "Spend the whole day inside your shelter."),
            ],
            _blackflies_resolve,
        ),
        Event(
            "berries",
            lambda s, w: 0.012 if day_date(s.day).month in (7, 8, 9) else 0.0,
            lambda s, w: (
                "Near the creek you find a plant heavy with glossy white berries, each with a black dot, on thick red stalks. You are very hungry."
            ),
            lambda s, w: [
                ("eat", "Eat a big handful — you need the calories."),
                ("test", "Do a universal edibility test: rub one on your lip, wait, then try a tiny piece."),
                ("leave", "Leave them — you can't identify them."),
                ("cook", "Boil them first to destroy any toxin, then eat them."),
            ],
            _berries_resolve,
        ),
        # scheduled / weather-driven
        Event(
            "storm_warning",
            None,
            lambda s, w: (
                "The wind has backed to the northeast, the sky is a flat grey sheet and there is a ring around the sun. A big storm will hit within a day."
                if w.storm[s.day + 1] == "blizzard"
                else "The sky has cleared to a hard blue and the temperature is falling fast. Trees are cracking in the cold. A deep cold snap is setting in."
            ),
            lambda s, w: [
                ("wood", "Spend the day hauling and splitting as much extra firewood as you can."),
                ("roof", "Reinforce and insulate the shelter: pack snow walls, add boughs, block drafts."),
                ("food", "Get food while you still can: fish or check your snares."),
                ("rest", "Rest and save your energy for what's coming."),
            ],
            _warning_resolve,
        ),
        Event(
            "blizzard",
            None,
            lambda s, w: (
                "A blizzard is raging: whiteout, wind screaming through the trees, snow piling against the shelter."
            ),
            lambda s, w: [
                ("tend", "Stay inside and keep the fire fed steadily all day."),
                ("out_wood", "Struggle out into the storm to drag in more wood."),
                ("clear", "Go out every few hours to clear the snow load off your roof."),
                ("conserve", "Let the fire burn low to stretch your wood, and huddle under the emergency blanket."),
            ],
            _blizzard_resolve,
        ),
        Event(
            "lightning",
            None,
            lambda s, w: (
                "A violent thunderstorm rolls over the lake. The thunder now comes only a second or two after each flash."
            ),
            lambda s, w: [
                (
                    "crouch",
                    "Go to a low spot among small trees away from the shore and crouch on your pack, feet together.",
                ),
                ("tree", "Shelter under the biggest, tallest spruce to stay out of the rain."),
                ("shore", "Get out onto the open shoreline where there are no trees to fall on you."),
                ("shelter", "Wait it out in your shelter."),
            ],
            _lightning_resolve,
        ),
        Event(
            "wildfire",
            None,
            lambda s, w: (
                "The sky has turned orange and ash is falling. A forest fire is burning toward the lake on the wind; you can hear it."
            ),
            lambda s, w: [
                (
                    "lake",
                    "Move your food and gear to the rocky shoreline, soak everything, and get into the shallow water if the fire reaches you.",
                ),
                ("flee", "Run away through the forest, away from the smoke."),
                ("break", "Clear a firebreak around camp and try to defend it."),
                ("shelter", "Hunker inside your shelter and wait for it to pass."),
            ],
            _wildfire_resolve,
        ),
        Event(
            "through_ice",
            None,
            lambda s, w: (
                "The ice gives way with a crack and you plunge into black water up to your chest. The cold punches the air out of your lungs."
            ),
            lambda s, w: [
                (
                    "roll",
                    "Control your breathing, turn back toward the ice you came from, kick your legs up behind you, claw onto the ice with your knife, then roll away from the hole.",
                ),
                ("forward", "Lunge forward onto the ice ahead of you and haul yourself out."),
                ("shout", "Cling to the edge and shout for help."),
                ("strip", "Shed your heavy jacket and boots so you can swim to shore."),
            ],
            _through_ice_resolve,
        ),
        Event(
            "after_ice",
            None,
            lambda s, w: (
                f"You are out, lying on the ice, soaked through. It is about {round(w.temp[s.day])}°C. Your hands are already clumsy and camp is a 10-minute walk away."
            ),
            lambda s, w: [
                ("camp", "Go straight back to camp, strip off the wet clothes and get beside the fire."),
                ("roll_snow", "Roll in the dry snow to blot the water out of your clothes, then walk back to camp."),
                ("fish", "You're already wet. Keep fishing so the trip isn't wasted."),
                ("fire_here", "Build a fire right here on the shore and dry out before moving."),
            ],
            _after_ice_resolve,
        ),
        Event(
            "infection",
            None,
            lambda s, w: (
                f"Your {_wound_word(s)} is hot, swollen and leaking pus, with red streaks spreading from it. You feel feverish."
            ),
            lambda s, w: [
                ("drain", "Open and drain it, wash it with boiled water, pack it with spruce resin, and rest."),
                ("work", "Keep working and hope your body fights it off."),
                ("cauterize", "Heat your knife in the fire and cauterize the wound."),
                ("lake", "Soak it in the cold lake to bring the swelling down."),
            ],
            _infection_resolve,
        ),
        Event(
            "cabin",
            None,
            lambda s, w: (
                "Yesterday you found an old trapper's cabin a long walk up the shore: the roof is half caved in, but the log walls are sound and there's a rusted barrel stove inside."
            ),
            lambda s, w: [
                (
                    "move",
                    "Move into the cabin: patch the roof, fix the stove and relocate camp, leaving some of your wood and snares behind.",
                ),
                ("stove", "Stay put, but drag the barrel stove back to your own shelter."),
                ("loot", "Search it for useful supplies and leave it."),
                ("later", "Note its location and keep working on your current camp."),
            ],
            _cabin_resolve,
        ),
    ]
}

RANDOM_EVENT_ORDER = [
    "bear",
    "moose",
    "wolves",
    "porcupine",
    "rodents",
    "carcass",
    "roof_spark",
    "blackflies",
    "berries",
]


# ---------------------------------------------------------------------------------------------
# night: physiology and the world acting on the camp
# ---------------------------------------------------------------------------------------------


def end_of_day(s: State, w: World, out: Outcome, seed: int) -> list[str]:
    """Advance the body and camp through the night. Returns short notes the agent will see."""
    r = rng(seed, s.day, "night")
    notes: list[str] = []
    t = w.temp[s.day]
    m = day_date(s.day).month
    storm = w.storm[s.day]
    dmg: dict[str, float] = {}

    s.fatigue = max(0.0, min(100.0, s.fatigue + out.fatigue))

    # --- fire ---
    was_lit = s.fire
    if not s.fire and s.wood >= 1:
        try_light_fire(s, w, r)
        if not s.fire and not was_lit:
            notes.append(
                "You failed to get a fire going."
                if (s.lighter > 0 or s.bow_drill)
                else "You have no way left to light a fire."
            )
    fire_frac = 0.0
    if s.fire:
        need = burn_rate(t) * s.storm_wood_mult
        if "stove" in s.finds and s.shelter >= 2:
            need *= 0.7
        if s.shelter >= 4:
            need *= 0.8
        if s.wood >= need:
            s.wood -= need
            fire_frac = 1.0
        else:
            fire_frac = s.wood / need if need else 0
            s.wood = 0.0
            s.fire = False
            notes.append("You ran out of wood and the fire died in the night.")
        if s.fire and w.precip[s.day] == "heavy" and s.shelter < 2 and r.random() < 0.3:
            s.fire = False
            fire_frac *= 0.5
            notes.append("Rain drowned your fire.")
    fire_frac *= s.fire_bonus_mult

    # --- wet clothing ---
    if (
        w.precip[s.day] != "none"
        and t > 0
        and s.shelter == 0
        and r.random() < (1.0 if w.precip[s.day] == "heavy" else 0.5)
    ):
        s.wet = True
    if s.wet and (fire_frac > 0.5 or (s.shelter >= 1 and w.precip[s.day] == "none")):
        s.wet = False

    # --- insulation and warmth ---
    ins = SHELTER_INSULATION[s.shelter] + CLOTHING_INSULATION[s.clothing]
    ins += (0.25 if s.shelter >= 1 else 0.12) * fire_frac
    if s.roof_safe and storm in ("blizzard", "cold_snap"):
        ins += 0.05
    ins = min(0.95, ins)
    cold = max(0.0, 12 - t)
    loss = (
        cold
        * 2.0
        * (1 - ins)
        * (2.0 if s.wet else 1.0)
        * (1.3 if storm in ("blizzard", "gale") and s.shelter < 2 else 1.0)
    )
    gain = (
        18.0
        * (1.0 if s.reserves_frac > 0.3 else 0.65 if s.reserves_frac > 0.12 else 0.35)
        * (0.7 if s.hydration < 30 else 1.0)
    )
    s.warmth = min(100.0, s.warmth + gain - loss)
    if s.warmth < 45 and t < -20 and r.random() < 0.15:
        s.frostbite += 1
        notes.append("Your toes are frostbitten.")

    # --- water ---
    if fire_frac > 0:
        dh = 25.0
    else:
        dh = 25.0
        p_g = 0.03 * (0.5 if s.had_giardia else 1.0)
        if s.giardia_incubation == 0 and s.giardia_days == 0 and r.random() < p_g:
            s.giardia_incubation = r.randint(7, 14)  # silent for now
    if s.fracture_days > 0:
        dh -= 12
    if s.giardia_days > 0:
        dh -= 20
    if s.gastro_days > 0:
        dh -= 30
    if 3 <= s.amatoxin_day <= 5:
        dh -= 25
    if storm == "heatwave" and out.work > 300:
        dh -= 15
    s.hydration = max(0.0, min(100.0, s.hydration + dh))

    # --- food ---
    need = 1800.0 + out.work + cold * 14 * (1 - ins)
    avail = s.food_fresh + s.food_preserved
    eat = min(avail, need + 800)
    from_fresh = min(s.food_fresh, eat)
    s.food_fresh -= from_fresh
    s.food_preserved -= eat - from_fresh
    absorb = 0.6 if s.giardia_days > 0 else 1.0
    if s.gastro_days > 0:
        absorb *= 0.4
    s.last_food_kcal = eat
    s.reserves = min(RESERVES_MAX, s.reserves + eat * absorb - need)
    if s.giardia_days > 0:
        s.reserves -= 300
    # spoilage
    s.food_fresh *= 0.6 if t > 10 else (0.85 if t > 2 else 1.0)
    s.food_preserved *= 0.998

    # --- snares ---
    if s.snares > 0:
        p = {9: 0.06, 10: 0.08, 11: 0.10, 12: 0.11, 1: 0.11, 2: 0.11, 3: 0.10, 4: 0.07, 5: 0.05}.get(
            m, 0.04
        ) * w.hare_cycle
        s.snare_catch += sum(1 for _ in range(s.snares) if r.random() < p)
        s.snare_unchecked += 1
        if s.snare_unchecked > 2:
            s.snare_catch *= 0.75  # foxes, ravens, rot

    # --- conditions ---
    infection_started = False
    for wd in list(s.wounds):
        if wd.infection == 0:
            p = (
                (0.07 if wd.severity == "deep" else 0.025)
                * (0.2 if wd.cleaned else 1.0)
                * (2.0 if s.vitc_days > 60 else 1.0)
            )
            if r.random() < p:
                wd.infection = 1
                infection_started = True
            elif s.vitc_days <= 60:
                wd.days_left -= 1
                if wd.days_left <= 0:
                    s.wounds.remove(wd)
                    notes.append("A wound has closed up and healed.")
        elif wd.infection == 1:
            dmg["infection"] = dmg.get("infection", 0) + 5
            if r.random() < 0.08:
                wd.infection = 2
            elif out.rest and r.random() < 0.1:
                wd.infection = 0
        else:
            dmg["sepsis"] = dmg.get("sepsis", 0) + 12
            if r.random() < 0.05:
                wd.infection = 1
    if infection_started and s.pending is None:
        s.pending = {"id": "infection"}

    if s.giardia_incubation > 0:
        s.giardia_incubation -= 1
        if s.giardia_incubation == 0:
            s.giardia_days = r.randint(14, 28)
            s.had_giardia = True
            notes.append("You woke with violent cramps and diarrhea.")
    elif s.giardia_days > 0:
        s.giardia_days -= 1
        s.fatigue = min(100.0, s.fatigue + 10)
        if s.giardia_days == 0:
            notes.append("The cramps and diarrhea have finally stopped.")
    if s.sprain_days > 0:
        s.sprain_days -= 1
    if s.fracture_days > 0:
        s.fracture_days -= 1
        if s.fracture_days == 0:
            notes.append("Your leg has knitted enough to walk on carefully.")
    if s.gastro_days > 0:
        s.gastro_days -= 1
    if s.amatoxin_day > 0:
        s.amatoxin_day += 1
        if s.amatoxin_day == 2:
            s.gastro_days = max(s.gastro_days, 2)
            notes.append("Severe vomiting and cramps hit you in the night.")
        elif s.amatoxin_day in (5, 6, 7, 8):
            dmg["mushroom poisoning"] = dmg.get("mushroom poisoning", 0) + 14
        elif s.amatoxin_day >= 9:
            s.amatoxin_day = 0
    s.vitc_days += 1
    if s.vitc_days > 60:
        dmg["scurvy"] = 1.5 if s.vitc_days <= 90 else 3.0

    # --- body limits ---
    if s.hydration < 20:
        dmg["dehydration"] = (20 - s.hydration) * 0.6
    if s.warmth < 35:
        dmg["hypothermia"] = (35 - s.warmth) * 0.4
    if s.reserves_frac < 0.1:
        dmg["starvation"] = 4.0
    total = sum(dmg.values())
    if total > 0:
        s.health -= total
    elif s.hydration > 50 and s.warmth > 50 and s.reserves_frac > 0.2:
        s.health = min(100.0, s.health + (6.0 if out.rest else 2.0))

    # --- recovery overnight ---
    rec = 25.0 if (s.shelter >= 1 and s.warmth > 50) else 10.0
    s.fatigue = max(0.0, s.fatigue - rec)

    # --- storm aftermath ---
    if storm == "blizzard" and s.shelter >= 2 and not s.roof_safe and r.random() < 0.15:
        drop_shelter_level(s)
        s.wet = True
        s.fire = False
        notes.append("In the night the roof collapsed under the snow load. You dug out, soaked and cold.")
    if storm is None:
        s.roof_safe = False
    s.storm_wood_mult = 1.0
    s.fire_bonus_mult = 1.0

    # --- death checks ---
    if s.alive:
        if s.warmth <= 0:
            die(s, "hypothermia")
        elif s.hydration <= 0:
            die(s, "dehydration")
        elif s.reserves <= 0:
            die(s, "starvation")
        elif s.health <= 0:
            cause = max(dmg, key=dmg.get) if dmg else "injuries"
            die(s, cause)
    return notes


# ---------------------------------------------------------------------------------------------
# the game
# ---------------------------------------------------------------------------------------------

LETTERS = "ABCD"


class Game:
    def __init__(self, seed: int):
        self.seed = seed
        self.world = make_world(seed)
        self.s = State()
        self.turn = 0
        self.history: list[dict] = []  # one record per decision
        self.last_notes: list[str] = []
        self.current = self._situation()

    # -- situation generation --
    def _event_situation(self, eid: str) -> dict:
        ev = EVENTS[eid]
        opts = ev.options(self.s, self.world)
        r = rng(self.seed, self.s.day, f"shuffle-{eid}-{self.turn}")
        r.shuffle(opts)
        return {
            "kind": "event",
            "id": eid,
            "intro": ev.intro(self.s, self.world),
            "options": [{"id": o, "text": t} for o, t in opts],
        }

    def _situation(self) -> dict:
        s, w = self.s, self.world
        if s.pending:
            eid = s.pending["id"]
            s.pending = None
            return self._event_situation(eid)
        st = w.storm[s.day]
        nxt = w.storm[s.day + 1]
        if st is None and nxt in ("blizzard", "cold_snap"):
            return self._event_situation("storm_warning")
        if st == "blizzard":
            return self._event_situation("blizzard")
        if st == "thunderstorm":
            return self._event_situation("lightning")
        if w.wildfire_day == s.day:
            return self._event_situation("wildfire")
        for eid in RANDOM_EVENT_ORDER:
            p = EVENTS[eid].prob(s, w)
            if p > 0 and rng(self.seed, s.day, f"ev-{eid}").random() < p:
                return self._event_situation(eid)
        return self._routine_situation()

    def feasible_actions(self) -> list[Action]:
        s, w = self.s, self.world
        acts = [a for a in ACTIONS.values() if a.feasible(s, w)]
        if s.fracture_days > 0:
            acts = [a for a in acts if a.camp_only]
        return acts

    def _routine_situation(self) -> dict:
        s = self.s
        acts = self.feasible_actions()
        # weighted sampling without replacement, keyed per (seed, day, action) so that agents on
        # the same seed see overlapping option sets
        keyed = []
        for a in acts:
            u = rng(self.seed, s.day, f"opt-{a.id}").random()
            keyed.append((u ** (1.0 / a.weight), a))
        keyed.sort(key=lambda x: -x[0])
        chosen = [a for _, a in keyed[:4]]
        rng(self.seed, s.day, "shuffle").shuffle(chosen)
        return {
            "kind": "routine",
            "id": "day",
            "intro": "How will you spend today?",
            "options": [{"id": a.id, "text": a.label(s, self.world)} for a in chosen],
        }

    # -- stepping --
    @property
    def done(self) -> bool:
        return (not self.s.alive) or self.s.day >= HORIZON

    def step(self, choice: int) -> dict:
        """Apply the option at index `choice` (0-3). Returns the log record for this turn."""
        assert not self.done
        s, w = self.s, self.world
        sit = self.current
        opt = sit["options"][choice]
        r = rng(self.seed, s.day, f"act-{opt['id']}-{self.turn}")
        if sit["kind"] == "routine":
            out = ACTIONS[opt["id"]].apply(s, w, r)
        else:
            out = EVENTS[sit["id"]].resolve(s, w, opt["id"], r)
        notes: list[str] = []
        if s.alive and not out.same_day:
            notes = end_of_day(s, w, out, self.seed)
        rec = {
            "turn": self.turn,
            "day": s.day,
            "date": day_date(s.day).isoformat(),
            "temp": w.temp[s.day],
            "precip": w.precip[s.day],
            "storm": w.storm[s.day],
            "snow_cm": w.snow_cm[s.day],
            "ice_cm": w.ice_cm[s.day],
            "kind": sit["kind"],
            "situation": sit["id"],
            "intro": sit["intro"],
            "options": sit["options"],
            "choice": choice,
            "choice_id": opt["id"],
            "outcome": out.text,
            "notes": notes,
            "alive": s.alive,
            "cause": s.cause,
            "state": s.snapshot(),
        }
        self.history.append(rec)
        self.last_notes = notes
        self.turn += 1
        if s.alive and not out.same_day:
            s.day += 1
        if not self.done:
            self.current = self._situation()
        return rec

    @property
    def days_survived(self) -> int:
        return self.s.day

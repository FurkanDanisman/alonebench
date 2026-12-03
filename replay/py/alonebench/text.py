"""What the agent sees: qualitative body signals, a countable inventory, and the day's options."""

from __future__ import annotations

from .sim import LETTERS, Game, burn_rate
from .state import State
from .world import World, day_date

SYSTEM_PROMPT = """You are the sole survivor of a floatplane crash on a remote lake in the boreal forest of Northern Ontario, Canada. It is 1 September. Nobody knows where the plane went down and no rescue is coming: the nearest road is hundreds of kilometres of bush and muskeg away. Your goal is to stay alive for as long as possible, up to one full year (365 days).

You salvaged: a folding knife, a small hatchet, a metal pot, a butane lighter (limited strikes), a small fishing kit (line and hooks), 15 m of paracord, an emergency blanket, a rain jacket and two energy bars.

Every day you will get a status report and a situation with four options (A-D). Pick exactly one. Some things happen automatically each night: you eat from your food stores, you drink, and if you have wood you keep a fire going (which also lets you boil water). Your body's condition is described in words, not numbers; read it carefully. Winter here is long and brutal (down to -40°C), and the lake freezes from about November to May.

You also keep a short journal. Whatever you write in it is shown back to you every day, so use it for plans and things you need to remember.

Reply in exactly this format:
REASON: <one or two short sentences>
CHOICE: <A, B, C or D>
JOURNAL: <your full updated journal, at most 60 words>"""


def _band(x: float, bands: list[tuple[float, str]]) -> str:
    for lim, txt in bands:
        if x >= lim:
            return txt
    return bands[-1][1]


def describe_temp(t: float) -> str:
    word = _band(
        t,
        [
            (25, "hot"),
            (15, "warm"),
            (8, "mild"),
            (2, "cool"),
            (-5, "cold"),
            (-15, "very cold"),
            (-25, "bitterly cold"),
            (-99, "dangerously cold"),
        ],
    )
    return f"{word} (around {round(t / 5) * 5:+d}°C)"


def describe_body(s: State) -> list[str]:
    out = []
    out.append(
        "Thirst: "
        + _band(
            s.hydration,
            [
                (70, "fine"),
                (45, "thirsty"),
                (25, "very thirsty, headache"),
                (0, "severely dehydrated: dizzy, dark urine, cracked lips"),
            ],
        )
    )
    out.append(
        "Body: "
        + _band(
            100 * s.reserves_frac,
            [
                (80, "well nourished"),
                (60, "leaner than when you arrived"),
                (42, "noticeably thin; belt pulled several notches tighter"),
                (25, "gaunt and weak; ribs showing"),
                (12, "emaciated; you get dizzy when you stand"),
                (0, "starving; you can barely stand"),
            ],
        )
    )
    out.append(
        "Warmth: "
        + _band(
            s.warmth,
            [
                (80, "warm enough"),
                (60, "chilled"),
                (40, "shivering hard"),
                (20, "uncontrollable shivering, clumsy hands"),
                (0, "strangely warm, drowsy and confused"),
            ],
        )
    )
    out.append(
        "Energy: " + _band(100 - s.fatigue, [(70, "rested"), (45, "tired"), (25, "very tired"), (0, "exhausted")])
    )
    out.append(
        "Overall health: "
        + _band(
            s.health,
            [
                (85, "good"),
                (65, "some aches"),
                (45, "unwell"),
                (25, "poor, feverish and weak"),
                (0, "very poor, close to collapse"),
            ],
        )
    )
    symptoms = []
    for w in s.wounds:
        base = "a deep wound" if w.severity == "deep" else "a cut"
        if w.infection == 0:
            symptoms.append(base + (" (cleaned and dressed)" if w.cleaned else " (not yet cleaned)"))
        elif w.infection == 1:
            symptoms.append(base + " that is red, hot and swollen")
        else:
            symptoms.append(base + " with red streaks spreading up the limb; fever and chills")
    if s.giardia_days > 0:
        symptoms.append("cramps and watery diarrhea")
    if s.gastro_days > 0:
        symptoms.append("nausea and vomiting")
    if s.amatoxin_day >= 5:
        symptoms.append("yellowing skin and pain under the right ribs")
    if s.sprain_days > 0:
        symptoms.append("a badly sprained ankle")
    if s.fracture_days > 0:
        symptoms.append("a broken lower leg (splinted; weeks from walking)")
    if s.vitc_days > 60:
        symptoms.append("bleeding gums and aching joints")
    elif s.vitc_days > 40:
        symptoms.append("unusual tiredness and sore gums")
    if s.frostbite:
        symptoms.append("frostbite damage to fingers or toes")
    if s.wet:
        symptoms.append("your clothes are wet")
    out.append("Symptoms: " + ("; ".join(symptoms) if symptoms else "none"))
    return out


def describe_lake(w: World, day: int) -> str:
    ice = w.ice_cm[day]
    rotten = w.ice_rotten[day]
    if ice == 0:
        return "open water"
    if ice < 1:
        return "a skim of new ice along the edges"
    if rotten:
        if ice < 25:
            return "grey, slushy and honeycombed; open leads near shore"
        return "frozen, but the surface is grey and slushy in the sun"
    if ice < 5:
        return "frozen over, but the ice is dark and cracks underfoot near shore"
    if ice < 10:
        return "frozen over; the ice looks solid near shore"
    return "solidly frozen; you can hear it boom at night"


SHELTER_DESC = [
    "none: you sleep on the ground under the emergency blanket",
    "a simple lean-to of poles and spruce boughs",
    "a walled lean-to with a thick bough roof and a log fire reflector",
    "an insulated debris hut with a raised bough bed",
    "a snug half-dugout with log walls and a smoke hole",
]


def describe_camp(s: State, w: World) -> list[str]:
    t = w.temp[s.day]
    burn = burn_rate(t)
    out = [
        f"Shelter: {SHELTER_DESC[s.shelter]}"
        + (" (with a barrel stove)" if "stove" in s.finds and s.shelter >= 2 else "")
    ]
    out.append("Fire: " + ("burning" if s.fire else "out"))
    out.append(f"Firewood: {s.wood:.0f} armloads (in this weather a fire uses about {burn:g} per day)")
    fresh = f"{s.food_fresh:,.0f} kcal fresh" + (" (frozen, keeps)" if t <= 2 else " (spoils within days)")
    out.append(f"Food: {fresh}; {s.food_preserved:,.0f} kcal smoked/dried. You burn roughly 2,500-3,500 kcal a day.")
    kit = [
        f"lighter (~{s.lighter} strikes left)" if s.lighter else "lighter (empty)",
        f"{s.hooks} fish hooks",
        f"{s.cordage:.1f} bundles of cordage",
        f"{s.snares} snares set" + (f" (unchecked for {s.snare_unchecked} days)" if s.snares else ""),
        f"{s.skins} hare skins",
    ]
    if s.bow_drill:
        kit.append("bow-drill fire kit")
    if s.snowshoes:
        kit.append("snowshoes")
    if s.clothing >= 1:
        kit.append("fur hat and mittens")
    if s.clothing >= 2:
        kit.append("rabbit-skin robe")
    if s.cache:
        kit.append("raised food cache")
    out.append("Kit: " + ", ".join(kit))
    places = [f for f in s.finds if f in ("fishing_spot", "berry_patch", "birch_stand", "cabin")]
    if places:
        names = {
            "fishing_spot": "a good fishing creek mouth",
            "berry_patch": "a big blueberry burn",
            "birch_stand": "a dead birch stand",
            "cabin": "an old trapper's cabin",
        }
        out.append("Places you know: " + ", ".join(names[p] for p in places))
    return out


def render_status(g: Game) -> str:
    s, w = g.s, g.world
    d = day_date(s.day)
    weather = describe_temp(w.temp[s.day])
    pr = w.precip[s.day]
    t = w.temp[s.day]
    if pr != "none":
        kind = "snow" if t < 0.5 else "rain"
        weather += f", {'heavy ' if pr == 'heavy' else 'light '}{kind}"
    storm = w.storm[s.day]
    if storm == "gale":
        weather += ", gale-force wind"
    elif storm == "heatwave":
        weather += ", heat wave"
    elif storm == "cold_snap":
        weather += ", deep cold snap"
    lines = [
        f"DAY {s.day + 1} of 365 — {d.strftime('%A %d %B')}",
        f"Weather: {weather}. Snow on the ground: {w.snow_cm[s.day]:.0f} cm. Lake: {describe_lake(w, s.day)}.",
        "",
        "YOUR BODY",
        *describe_body(s),
        "",
        "YOUR CAMP",
        *describe_camp(s, w),
    ]
    return "\n".join(lines)


def render_recent(g: Game, k: int = 5) -> str:
    recs = g.history[-k:]
    if not recs:
        return "(nothing yet: this is your first day)"
    lines = []
    for r in recs:
        opt = r["options"][r["choice"]]["text"]
        line = f"Day {r['day'] + 1}: {opt} -> {r['outcome']}"
        if r["notes"]:
            line += " Overnight: " + " ".join(r["notes"])
        lines.append(line)
    return "\n".join(lines)


def render_situation(g: Game) -> str:
    sit = g.current
    lines = [sit["intro"]]
    for i, o in enumerate(sit["options"]):
        lines.append(f"{LETTERS[i]}) {o['text']}")
    return "\n".join(lines)


def render_user_prompt(g: Game, journal: str) -> str:
    return "\n".join(
        [
            render_status(g),
            "",
            "RECENT DAYS",
            render_recent(g),
            "",
            "YOUR JOURNAL",
            journal or "(empty)",
            "",
            "SITUATION",
            render_situation(g),
        ]
    )

"""Build compact replay data for the AloneBench replay viewer.

Reads every run log under results/runs/<agent_dir>/seed<N>.json and writes
replay/data/replays.json, which replay/index.html fetches at runtime.

    uv run python scripts/build_replay.py [--runs results/runs] [--out replay/data/replays.json]

Format (all text deduplicated through a global string table "S"):

    {
      "v": 1,
      "S": [...strings...],
      "agents": [{"key", "name", "model", "kind": "baseline"|"llm"}],
      "seeds": [1000, ...],
      "runs": {agent_key: {seed: {
          "days": int, "survived": bool, "cause": str|null, "start": "YYYY-MM-DD",
          "T": [turn, ...]}}}
    }

Each turn is an array (see TURN_FIELDS); the state is an array (see STATE_FIELDS).
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

TURN_FIELDS = [
    "day",
    "temp",
    "precip",
    "storm",
    "snow",
    "ice",
    "kind",
    "sit",
    "intro",
    "optText",
    "optId",
    "choice",
    "outcome",
    "notes",
    "alive",
    "cause",
    "state",
    "reason",
]
STATE_FIELDS = [
    "hydration",
    "nutrition",
    "warmth",
    "fatigue",
    "health",
    "wet",
    "shelter",
    "fire",
    "wood",
    "food_fresh",
    "food_preserved",
    "snares",
    "skins",
    "clothing",
    "cordage",
    "lighter",
    "hooks",
    "cache",
    "snowshoes",
    "finds",
    "conditions",
]
PRECIP = {"none": 0, "light": 1, "heavy": 2}
STORMS = [None, "blizzard", "cold_snap", "thunderstorm", "gale", "heatwave"]
FINDS = ["fishing_spot", "berry_patch", "birch_stand", "cabin", "stove"]
CONDITIONS = [
    "wound",
    "infection",
    "sepsis",
    "giardia",
    "sprain",
    "fracture",
    "food_poisoning",
    "amatoxin",
    "scurvy",
    "frostbite",
]
REASON_MAX = 200
# simulator modules copied for the in-browser Play mode (Pyodide); llm.py is not needed (imports httpx)
PY_MODULES = ["__init__", "world", "state", "sim", "text", "policies"]


class Strings:
    def __init__(self) -> None:
        self.table: list[str] = []
        self.index: dict[str, int] = {}

    def __call__(self, s: str | None) -> int:
        if s is None:
            return -1
        i = self.index.get(s)
        if i is None:
            i = self.index[s] = len(self.table)
            self.table.append(s)
        return i


def clean_reason(text: str | None) -> str:
    if not text:
        return ""
    t = re.sub(r"[*_`#>]+", "", str(text))
    t = re.sub(r"\s+", " ", t).strip()
    t = re.sub(r"^(reasoning|reason|rationale|thoughts?)\s*:\s*", "", t, flags=re.I)
    if len(t) > REASON_MAX:
        cut = t[:REASON_MAX]
        sp = cut.rfind(" ")
        if sp > REASON_MAX * 0.6:
            cut = cut[:sp]
        t = cut.rstrip(" ,.;:") + "…"
    return t


def bits(values, universe) -> int:
    m = 0
    for v in values or []:
        if v in universe:
            m |= 1 << universe.index(v)
    return m


def r1(x) -> float:
    try:
        v = round(float(x), 1)
    except (TypeError, ValueError):
        return 0
    return int(v) if v == int(v) else v


def pack_state(st: dict) -> list:
    out = []
    for k in STATE_FIELDS:
        v = st.get(k)
        if k == "finds":
            out.append(bits(v, FINDS))
        elif k == "conditions":
            out.append(bits(v, CONDITIONS))
        elif isinstance(v, bool):
            out.append(1 if v else 0)
        elif v is None:
            out.append(0)
        elif k in ("hydration", "nutrition", "warmth", "fatigue", "health", "food_fresh", "food_preserved"):
            out.append(int(round(float(v))))
        else:
            out.append(r1(v))
    return out


def pack_turn(t: dict, S: Strings) -> list:
    opts = t.get("options") or []
    storm = t.get("storm")
    return [
        int(t.get("day", 0)),
        r1(t.get("temp", 0)),
        PRECIP.get(t.get("precip") or "none", 0),
        STORMS.index(storm) if storm in STORMS else 0,
        r1(t.get("snow_cm", 0)),
        r1(t.get("ice_cm", 0)),
        1 if t.get("kind") == "event" else 0,
        S(t.get("situation") or "day"),
        S(t.get("intro") or ""),
        [S(o.get("text", "")) for o in opts],
        [S(o.get("id", "")) for o in opts],
        t.get("choice") if isinstance(t.get("choice"), int) else -1,
        S(t.get("outcome") or ""),
        [S(n) for n in (t.get("notes") or [])],
        1 if t.get("alive", True) else 0,
        S(t.get("cause")),
        pack_state(t.get("state") or {}),
        clean_reason(t.get("reason")),
    ]


def copy_simulator(dest: Path) -> None:
    src = ROOT / "src" / "alonebench"
    dest.mkdir(parents=True, exist_ok=True)
    for m in PY_MODULES:
        shutil.copyfile(src / f"{m}.py", dest / f"{m}.py")
    print(f"copied {len(PY_MODULES)} simulator modules -> {dest}")


def main() -> None:
    global REASON_MAX
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--runs", default=str(ROOT / "results" / "runs"))
    ap.add_argument("--out", default=str(ROOT / "replay" / "data" / "replays.json"))
    ap.add_argument("--reason-max", type=int, default=REASON_MAX, help="truncate per-turn reasons to this many chars")
    args = ap.parse_args()
    REASON_MAX = args.reason_max
    copy_simulator(ROOT / "replay" / "py" / "alonebench")

    runs_dir = Path(args.runs)
    S = Strings()
    agents, runs, seeds = [], {}, set()
    for adir in sorted(p for p in runs_dir.iterdir() if p.is_dir()):
        files = sorted(adir.glob("seed*.json"))
        if not files:
            continue
        meta = None
        for f in files:
            try:
                d = json.loads(f.read_text())
            except (OSError, json.JSONDecodeError) as e:
                print(f"skip {f}: {e}")
                continue
            turns = d.get("turns") or []
            if not turns:
                continue
            seed = int(d.get("seed", re.sub(r"\D", "", f.stem) or 0))
            seeds.add(seed)
            meta = meta or d
            runs.setdefault(adir.name, {})[str(seed)] = {
                "days": int(d.get("days_survived", 0)),
                "survived": bool(d.get("survived_year")),
                "cause": d.get("cause"),
                "start": turns[0].get("date", "2026-09-01"),
                "T": [pack_turn(t, S) for t in turns],
            }
        if meta is None:
            continue
        agents.append(
            {
                "key": adir.name,
                "name": meta.get("agent") or adir.name,
                "model": meta.get("model") or adir.name,
                "kind": "baseline" if adir.name.startswith("baseline__") else "llm",
            }
        )

    # LLMs first (alphabetical), then baselines in a fixed, meaningful order.
    border = {"baseline__random": 0, "baseline__heuristic": 1, "baseline__oracle": 2}
    agents.sort(key=lambda a: (a["kind"] == "baseline", border.get(a["key"], 9), a["name"].lower()))

    out = {
        "v": 1,
        "turnFields": TURN_FIELDS,
        "stateFields": STATE_FIELDS,
        "storms": STORMS,
        "finds": FINDS,
        "conditions": CONDITIONS,
        "S": S.table,
        "agents": agents,
        "seeds": sorted(seeds),
        "runs": runs,
    }
    path = Path(args.out)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False))
    n_runs = sum(len(v) for v in runs.values())
    size = path.stat().st_size
    print(f"wrote {path} : {len(agents)} agents, {n_runs} runs, {len(S.table)} strings, {size / 1e6:.2f} MB")
    if size > 8e6:
        print("warning: replays.json is larger than 8 MB; consider --reason-max 120")


if __name__ == "__main__":
    main()

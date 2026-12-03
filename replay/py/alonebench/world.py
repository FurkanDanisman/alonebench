"""The exogenous world: weather, storms, snow and lake ice.

Everything in here depends only on the seed, never on the agent's choices, so every
agent evaluated on seed k faces exactly the same year (common random numbers).
"""

from __future__ import annotations

import math
import random
from dataclasses import dataclass
from datetime import date, timedelta

START_DATE = date(2026, 9, 1)
HORIZON = 365  # days; surviving all of them is the maximum score

# Approximate monthly mean daily temperatures (deg C), Jan..Dec, for Kapuskasing, Ontario
# (Environment and Climate Change Canada 1981-2010 climate normals). Used as the seasonal mean.
MONTHLY_NORMALS = [-18.6, -16.1, -9.2, 0.5, 8.5, 14.1, 17.1, 15.9, 10.4, 3.7, -4.6, -13.6]


def rng(seed: int, day: int, tag: str) -> random.Random:
    """Deterministic RNG stream keyed by (seed, day, tag).

    Two agents that take the same action on the same day of the same seed get the same draw,
    which makes paired comparisons between models much less noisy.
    """
    return random.Random(f"{seed}|{day}|{tag}")


def day_date(day: int) -> date:
    return START_DATE + timedelta(days=day)


def normal_temp(d: date) -> float:
    """Seasonal mean temperature, linearly interpolated between mid-month anchors."""
    doy = d.timetuple().tm_yday - 1
    pos = (doy - 15.0) / (365.0 / 12)
    i = math.floor(pos)
    f = pos - i
    a = MONTHLY_NORMALS[i % 12]
    b = MONTHLY_NORMALS[(i + 1) % 12]
    return a + (b - a) * f


@dataclass
class World:
    seed: int
    temp: list[float]  # daily mean temperature, deg C
    precip: list[str]  # "none" | "light" | "heavy"
    storm: list[str | None]  # None | blizzard | cold_snap | thunderstorm | gale | heatwave
    snow_cm: list[float]  # snow depth on the ground
    ice_cm: list[float]  # lake ice thickness
    ice_rotten: list[bool]  # spring candled ice: much weaker than its thickness suggests
    hare_cycle: float  # multiplier on snowshoe-hare abundance this year
    fish_mult: float  # multiplier on fishing success this year
    wildfire_day: int | None  # day a forest fire threatens camp (if any)

    @property
    def n(self) -> int:
        return len(self.temp)


def make_world(seed: int) -> World:
    r = random.Random(f"{seed}|world")
    n = HORIZON + 4

    # --- storms -----------------------------------------------------------------------------
    storm: list[str | None] = [None] * n
    d = 4  # nothing dramatic in the first few days
    while d < n:
        m = day_date(d).month
        u = r.random()
        typ, length = None, 0
        if m in (12, 1, 2, 3) and u < 0.030:
            typ, length = "blizzard", r.choice([2, 2, 3])
        elif m in (12, 1, 2) and u < 0.048:
            typ, length = "cold_snap", r.choice([4, 5, 6])
        elif m in (6, 7, 8) and u < 0.05:
            typ, length = "thunderstorm", 1
        elif m in (10, 11) and u < 0.035:
            typ, length = "gale", r.choice([1, 2])
        elif m in (7, 8) and u < 0.008:
            typ, length = "heatwave", 3
        if typ is None:
            d += 1
            continue
        for k in range(length):
            if d + k < n:
                storm[d + k] = typ
        d += length + 4

    # --- temperature and precipitation ------------------------------------------------------
    temps: list[float] = []
    precip: list[str] = []
    anomaly = 0.0
    for d in range(n):
        base = normal_temp(day_date(d))
        sd = 6.0 if base < 0 else 4.0  # winter weather is more variable
        anomaly = 0.75 * anomaly + r.gauss(0, sd * 0.66)  # AR(1) day-to-day persistence
        anomaly = max(-14.0, min(12.0, anomaly))
        t = base + anomaly
        s = storm[d]
        if s == "cold_snap":
            t = min(t, base - 15 + r.gauss(0, 3))
        elif s == "blizzard":
            t = min(t, base - 5)
        elif s == "heatwave":
            t = max(t, 27 + r.gauss(0, 2))
        u = r.random()
        if s in ("blizzard", "gale", "thunderstorm"):
            p = "heavy"
        elif s in ("cold_snap", "heatwave"):
            p = "none"
        elif u < 0.10:
            p = "heavy"
        elif u < 0.38:
            p = "light"
        else:
            p = "none"
        temps.append(round(t, 1))
        precip.append(p)

    # --- snow depth --------------------------------------------------------------------------
    snow: list[float] = []
    depth = 0.0
    for d in range(n):
        t, p = temps[d], precip[d]
        if t < 0.5 and p != "none":
            depth += {"light": 1.5, "heavy": 5.0}[p] + (6.0 if storm[d] == "blizzard" else 0.0)
        depth *= 0.98  # settling and compaction
        if t > 0:
            depth -= 1.3 * t + (3.0 if p != "none" else 0.0)
        depth = max(0.0, depth)
        snow.append(round(depth, 1))

    # --- lake ice: Stefan's law growth, degree-day melt ------------------------------------
    ice: list[float] = []
    rotten: list[bool] = []
    thick = 0.0
    is_rotten = False
    frozen_up = False
    for d in range(n):
        t = temps[d]
        week = temps[max(0, d - 6) : d + 1]
        wk_mean = sum(week) / len(week)
        month = day_date(d).month
        if not frozen_up and month in (10, 11, 12, 1) and wk_mean < -4:
            frozen_up = True
            thick = max(thick, 1.0)
        if frozen_up:
            if t < 0:
                thick = math.sqrt(thick**2 + (1.7**2) * (-t))  # I^2 = a^2 * freezing degree days
            else:
                solar = 0.4 if month in (3, 4, 5) else 0.0
                thick -= 0.45 * t + solar
                if month in (3, 4, 5) and t > 0:
                    is_rotten = True
            if thick < 3 and month in (4, 5, 6):
                thick, frozen_up, is_rotten = 0.0, False, False  # break-up
            thick = max(0.0, thick)
        elif month in (10, 11) and wk_mean < 0:
            thick = 0.5  # skim ice at the edges; can't fish from shore, can't walk on it
        else:
            thick = 0.0
        ice.append(round(thick, 1))
        rotten.append(is_rotten)

    wildfire_day = None
    if r.random() < 0.3:
        jul1 = (date(2027, 7, 1) - START_DATE).days
        wildfire_day = jul1 + r.randrange(0, 60)

    return World(
        seed=seed,
        temp=temps,
        precip=precip,
        storm=storm,
        snow_cm=snow,
        ice_cm=ice,
        ice_rotten=rotten,
        hare_cycle=r.uniform(0.7, 1.3),
        fish_mult=r.uniform(0.8, 1.2),
        wildfire_day=wildfire_day,
    )

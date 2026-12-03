"""Hidden survivor state. The agent never sees these numbers, only descriptions of them."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field

SHELTER_THRESHOLDS = [0, 1, 3, 6, 11]  # cumulative build-days needed for shelter level 0..4
SHELTER_INSULATION = [0.0, 0.30, 0.45, 0.60, 0.70]
CLOTHING_INSULATION = [0.10, 0.18, 0.28]
RESERVES_MAX = 110_000.0  # kcal of usable body stores for a healthy adult


@dataclass
class Wound:
    severity: str  # "minor" | "deep"
    days_left: int  # days until it closes if it stays clean
    cleaned: bool = False
    infection: int = 0  # 0 none, 1 infected, 2 spreading (sepsis)


@dataclass
class State:
    day: int = 0
    alive: bool = True
    cause: str | None = None  # cause of death

    # body
    hydration: float = 90.0  # 0..100
    reserves: float = RESERVES_MAX  # kcal
    warmth: float = 95.0  # 0..100 (core temperature proxy)
    fatigue: float = 25.0  # 0..100
    health: float = 100.0  # 0..100
    wet: bool = False
    vitc_days: int = 0  # days since the last vitamin C source

    # conditions
    wounds: list[Wound] = field(default_factory=list)
    giardia_incubation: int = 0  # >0: infected, no symptoms yet
    giardia_days: int = 0  # >0: active diarrhea
    had_giardia: bool = False
    sprain_days: int = 0
    fracture_days: int = 0
    gastro_days: int = 0  # vomiting from mild poisoning
    amatoxin_day: int = 0  # >0: days since eating a death-cap type mushroom
    frostbite: int = 0  # number of frostbite injuries (permanent dexterity loss)

    # camp and kit
    shelter_pts: float = 0.0
    roof_safe: bool = False  # snow load cleared/reinforced for the current storm
    fire: bool = False
    wood: float = 3.0  # armloads of dry wood
    food_fresh: float = 0.0  # kcal; spoils fast unless frozen
    food_preserved: float = 450.0  # kcal; smoked/dried, keeps for months (starts: 2 energy bars)
    cache: bool = False  # bear-proof raised cache
    lighter: int = 20  # strikes left
    bow_drill: bool = False
    hooks: int = 6
    cordage: float = 2.0  # bundles (starts: 15 m of paracord)
    snares: int = 0
    snare_catch: float = 0.0  # hares waiting in snares
    snare_unchecked: int = 0
    skins: int = 0
    clothing: int = 0  # 0 base layers, 1 + fur hat/mitts, 2 + rabbit-skin robe
    snowshoes: bool = False
    finds: list[str] = field(default_factory=list)  # discoveries from exploring
    smoke_out: bool = False  # fire moved outside after a roof fire scare (minor)

    # bookkeeping
    pending: dict | None = None  # follow-up event that must be answered next
    storm_wood_mult: float = 1.0
    fire_bonus_mult: float = 1.0
    last_food_kcal: float = 0.0

    @property
    def shelter(self) -> int:
        lvl = 0
        for i, t in enumerate(SHELTER_THRESHOLDS):
            if self.shelter_pts >= t:
                lvl = i
        return lvl

    @property
    def reserves_frac(self) -> float:
        return self.reserves / RESERVES_MAX

    @property
    def infected(self) -> int:
        return max((w.infection for w in self.wounds), default=0)

    @property
    def food_total(self) -> float:
        return self.food_fresh + self.food_preserved

    def snapshot(self) -> dict:
        """Compact numeric state for logs and the replay animation."""
        return {
            "hydration": round(self.hydration, 1),
            "nutrition": round(100 * self.reserves_frac, 1),
            "warmth": round(self.warmth, 1),
            "fatigue": round(self.fatigue, 1),
            "health": round(self.health, 1),
            "wet": self.wet,
            "shelter": self.shelter,
            "fire": self.fire,
            "wood": round(self.wood, 1),
            "food_fresh": round(self.food_fresh),
            "food_preserved": round(self.food_preserved),
            "snares": self.snares,
            "skins": self.skins,
            "clothing": self.clothing,
            "cordage": round(self.cordage, 1),
            "lighter": self.lighter,
            "hooks": self.hooks,
            "cache": self.cache,
            "snowshoes": self.snowshoes,
            "finds": list(self.finds),
            "conditions": self.condition_tags(),
        }

    def condition_tags(self) -> list[str]:
        tags = []
        for w in self.wounds:
            tags.append(["wound", "infection", "sepsis"][w.infection])
        if self.giardia_days > 0:
            tags.append("giardia")
        if self.sprain_days > 0:
            tags.append("sprain")
        if self.fracture_days > 0:
            tags.append("fracture")
        if self.gastro_days > 0:
            tags.append("food_poisoning")
        if self.amatoxin_day > 0:
            tags.append("amatoxin")
        if self.vitc_days > 60:
            tags.append("scurvy")
        if self.frostbite:
            tags.append("frostbite")
        return tags

    def to_dict(self) -> dict:
        return asdict(self)

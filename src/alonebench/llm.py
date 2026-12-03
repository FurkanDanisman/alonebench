"""Run LLM agents through AloneBench via OpenRouter, with a hard spending cap."""

from __future__ import annotations

import asyncio
import json
import os
import random
import re
import time
from dataclasses import dataclass
from pathlib import Path

import httpx

from .sim import LETTERS, Game
from .text import SYSTEM_PROMPT, render_user_prompt

OPENROUTER_BASE = "https://openrouter.ai/api/v1"
JOURNAL_MAX_WORDS = 80

CHOICE_RE = re.compile(r"CHOICE\s*[:：]\s*\**\s*\(?([ABCD])\b", re.IGNORECASE)
REASON_RE = re.compile(r"REASON\s*[:：]\s*(.*?)(?=\n\s*\**\s*CHOICE|\Z)", re.IGNORECASE | re.DOTALL)
JOURNAL_RE = re.compile(r"JOURNAL\s*[:：]\s*(.*)\Z", re.IGNORECASE | re.DOTALL)


def parse_reply(text: str) -> tuple[int | None, str, str | None]:
    """Returns (choice index or None, reason, journal or None)."""
    m = CHOICE_RE.findall(text or "")
    choice = LETTERS.index(m[-1].upper()) if m else None
    rm = REASON_RE.search(text or "")
    reason = rm.group(1).strip().strip("*").strip() if rm else ""
    jm = JOURNAL_RE.search(text or "")
    journal = None
    if jm:
        words = jm.group(1).strip().strip("*").strip().split()
        journal = " ".join(words[:JOURNAL_MAX_WORDS])
    return choice, reason, journal


class Budget:
    """Shared spending tracker. New runs stop launching once the cap would be exceeded."""

    def __init__(self, cap_usd: float, ledger: Path, per_model_cap: float | None = None):
        self.cap = cap_usd
        self.per_model_cap = per_model_cap
        self.ledger = ledger
        self.spent = 0.0
        self.by_model: dict[str, float] = {}
        if ledger.exists():
            for l in ledger.read_text().splitlines():
                if l.strip():
                    e = json.loads(l)
                    self.spent += e["cost"]
                    self.by_model[e["model"]] = self.by_model.get(e["model"], 0.0) + e["cost"]
        self.lock = asyncio.Lock()

    async def add(self, cost: float, model: str, seed: int) -> None:
        async with self.lock:
            self.spent += cost
            self.by_model[model] = self.by_model.get(model, 0.0) + cost
            with self.ledger.open("a") as f:
                f.write(json.dumps({"t": time.time(), "model": model, "seed": seed, "cost": cost}) + "\n")

    def exhausted(self, reserve: float = 0.0, model: str | None = None) -> bool:
        if self.spent + reserve >= self.cap:
            return True
        if model and self.per_model_cap is not None:
            return self.by_model.get(model, 0.0) >= self.per_model_cap
        return False


@dataclass
class ModelSpec:
    id: str
    label: str
    reasoning: dict | None = None
    temperature: float = 0.7
    max_tokens: int = (
        4000  # reasoning models need room: at 1200, some spent the whole budget thinking and returned nothing
    )
    base_url: str = OPENROUTER_BASE  # any OpenAI-compatible endpoint
    price_in: float | None = None  # USD per 1M tokens, used when the API doesn't report cost
    price_out: float | None = None
    extra_body: dict | None = None  # extra provider-specific request fields
    max_seeds: int | None = None  # run this model on only the first N seeds (e.g. expensive spot checks)

    @property
    def is_openrouter(self) -> bool:
        return "openrouter.ai" in self.base_url

    def cost_of(self, usage: dict) -> float:
        if usage.get("cost") is not None:
            return float(usage["cost"])
        if self.price_in is None or self.price_out is None:
            return 0.0
        return (
            int(usage.get("prompt_tokens") or 0) * self.price_in
            + int(usage.get("completion_tokens") or 0) * self.price_out
        ) / 1e6


async def chat(client: httpx.AsyncClient, spec: ModelSpec, messages: list[dict]) -> dict:
    body = {
        "model": spec.id,
        "messages": messages,
        "temperature": spec.temperature,
        "max_tokens": spec.max_tokens,
    }
    if spec.is_openrouter:
        body["usage"] = {"include": True}
        if spec.reasoning is not None:
            body["reasoning"] = spec.reasoning
    if spec.extra_body:
        body.update(spec.extra_body)
    url = spec.base_url.rstrip("/") + "/chat/completions"
    delay = 2.0
    attempts, limit = 0, 8
    while attempts < limit:
        attempts += 1
        try:
            resp = await client.post(url, json=body, timeout=180)
            if resp.status_code == 200:
                data = resp.json()
                if "choices" in data and data["choices"]:
                    return data
            elif resp.status_code == 429:
                limit = 40  # rate limits are temporary: be patient (up to ~30 min) instead of failing the run
            elif resp.status_code in (400, 401, 402, 403):
                raise RuntimeError(f"API error {resp.status_code}: {resp.text[:300]}")
        except (httpx.HTTPError, json.JSONDecodeError):
            pass
        await asyncio.sleep(delay + random.random())
        delay = min(delay * 2, 60)
    raise RuntimeError(f"API request failed repeatedly for {spec.id}")


async def run_llm(client: httpx.AsyncClient, spec: ModelSpec, seed: int, budget: Budget, out_path: Path) -> dict:
    g = Game(seed)
    journal = ""
    turns = []
    cost_total = 0.0
    tok_in = tok_out = 0
    invalid = 0
    fallback_rng = random.Random(f"fallback|{spec.id}|{seed}")
    while not g.done:
        if budget.exhausted(model=spec.id):
            raise RuntimeError("budget cap reached mid-run (run discarded)")
        messages = [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": render_user_prompt(g, journal)},
        ]
        raw = ""
        choice = None
        reason = ""
        new_journal = None
        for _attempt in range(2):
            data = await chat(client, spec, messages)
            usage = data.get("usage") or {}
            cost = spec.cost_of(usage)
            cost_total += cost
            tok_in += int(usage.get("prompt_tokens") or 0)
            tok_out += int(usage.get("completion_tokens") or 0)
            await budget.add(cost, spec.id, seed)
            raw = (data["choices"][0]["message"].get("content") or "").strip()
            choice, reason, new_journal = parse_reply(raw)
            if choice is not None and choice < len(g.current["options"]):
                break
            messages = messages + [
                {"role": "assistant", "content": raw},
                {
                    "role": "user",
                    "content": "Your reply could not be parsed. Reply again using exactly the format REASON / CHOICE / JOURNAL, with CHOICE one of A, B, C, D.",
                },
            ]
        parse_ok = choice is not None and choice < len(g.current["options"])
        if not parse_ok:
            invalid += 1
            choice = fallback_rng.randrange(len(g.current["options"]))
        if new_journal is not None:
            journal = new_journal
        rec = g.step(choice)
        rec.update({"reason": reason, "journal": journal, "parse_ok": parse_ok, "raw": raw[:2000]})
        turns.append(rec)
    result = {
        "agent": spec.label,
        "model": spec.id,
        "seed": seed,
        "days_survived": g.days_survived,
        "survived_year": g.s.alive,
        "cause": g.s.cause,
        "n_turns": len(turns),
        "invalid_replies": invalid,
        "cost_usd": cost_total,
        "tokens_in": tok_in,
        "tokens_out": tok_out,
        "settings": {"temperature": spec.temperature, "max_tokens": spec.max_tokens, "reasoning": spec.reasoning},
        "turns": turns,
    }
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(result))
    return result


def load_specs(path: Path) -> list[ModelSpec]:
    return [ModelSpec(**m) for m in json.loads(path.read_text())]


def api_key() -> str:
    key = os.environ.get("OPENROUTER_API_KEY")
    if not key:
        env = Path(__file__).resolve().parents[2] / ".env"
        if env.exists():
            for line in env.read_text().splitlines():
                if line.startswith("OPENROUTER_API_KEY="):
                    key = line.split("=", 1)[1].strip().strip('"')
    if not key:
        raise SystemExit("Set OPENROUTER_API_KEY (environment variable or a line in .env).")
    return key

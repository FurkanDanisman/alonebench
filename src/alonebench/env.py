"""A minimal API for running AloneBench with your own agent loop.

    from alonebench import AloneBench

    env = AloneBench(seed=1000)
    while not env.done:
        reply = my_model(env.system_prompt, env.prompt)   # any model, any API
        env.act(reply)                                   # raw reply text, a letter, or an index
    print(env.days_survived, env.cause)
    env.save("my_model_seed1000.json")

The agent sees only `system_prompt` and `prompt` (the same text the leaderboard models get).
"""

from __future__ import annotations

import json
from pathlib import Path

from .llm import parse_reply
from .sim import LETTERS, Game
from .text import SYSTEM_PROMPT, render_user_prompt

EVAL_SEEDS = [1000, 1001, 1002, 1003, 1004]  # the official leaderboard seeds


class AloneBench:
    system_prompt = SYSTEM_PROMPT

    def __init__(self, seed: int = 1000, agent: str = "my-agent"):
        self.seed = seed
        self.agent = agent
        self.game = Game(seed)
        self.journal = ""
        self.turns: list[dict] = []
        self.invalid = 0

    # ---- what the agent sees ----
    @property
    def prompt(self) -> str:
        return render_user_prompt(self.game, self.journal)

    @property
    def options(self) -> list[str]:
        return [o["text"] for o in self.game.current["options"]]

    @property
    def day(self) -> int:
        return self.game.s.day + 1

    @property
    def done(self) -> bool:
        return self.game.done

    # ---- acting ----
    def act(self, reply: str | int, journal: str | None = None) -> dict:
        """Take one decision. `reply` can be the model's raw text (REASON/CHOICE/JOURNAL format),
        a letter 'A'-'D', or an option index. Returns the turn record (outcome, notes, ...)."""
        if self.done:
            raise RuntimeError("the run is over")
        n = len(self.game.current["options"])
        reason, raw = "", ""
        if isinstance(reply, int):
            choice = reply
        elif isinstance(reply, str) and reply.strip().upper() in LETTERS[:n] and len(reply.strip()) == 1:
            choice = LETTERS.index(reply.strip().upper())
        else:
            raw = str(reply)
            choice, reason, parsed_journal = parse_reply(raw)
            if parsed_journal is not None and journal is None:
                journal = parsed_journal
        ok = choice is not None and 0 <= choice < n
        if not ok:
            self.invalid += 1
            choice = 0  # documented fallback for unparseable replies: option A
        if journal is not None:
            self.journal = journal
        rec = self.game.step(choice)
        rec.update({"reason": reason, "journal": self.journal, "parse_ok": ok, "raw": raw[:2000]})
        self.turns.append(rec)
        return rec

    # ---- results ----
    @property
    def days_survived(self) -> int:
        return self.game.days_survived

    @property
    def cause(self) -> str | None:
        return self.game.s.cause

    def result(self, model: str | None = None, **extra) -> dict:
        return {
            "agent": self.agent,
            "model": model or self.agent,
            "seed": self.seed,
            "days_survived": self.days_survived,
            "survived_year": self.game.s.alive,
            "cause": self.cause,
            "n_turns": len(self.turns),
            "invalid_replies": self.invalid,
            **extra,
            "turns": self.turns,
        }

    def save(self, path: str | Path, **extra) -> Path:
        p = Path(path)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(json.dumps(self.result(**extra)))
        return p

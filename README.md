# TaigaBench

**How many days can an AI agent survive alone in the boreal forest?**

An LLM agent is the sole survivor of a floatplane crash on a remote lake in Northern Ontario on 1 September.
Every simulated day it reads a status report (its body is described in words, not numbers) and picks one
of four options. The score is days survived, up to 365. Weather, ice, illness, injuries and wildlife come
from a deterministic, seeded simulator, so every model lives through the same 10 years.

STA2453 (University of Toronto) Assignment III.

## Layout

| Path | What |
|---|---|
| `src/taigabench/world.py` | climate, storms, snow and lake ice (seeded, agent-independent) |
| `src/taigabench/state.py` | hidden survivor state |
| `src/taigabench/sim.py` | daily activities, events, nightly physiology, the game loop |
| `src/taigabench/text.py` | what the agent sees (system prompt + daily prompt) |
| `src/taigabench/policies.py` | random / expert heuristic / oracle baselines |
| `src/taigabench/llm.py` | OpenRouter agent loop, reply parsing, budget ledger |
| `scripts/` | run baselines, run models, play it yourself, build replay data, record trailer |
| `analysis/analyze.py` | leaderboard, Kaplan–Meier, paired comparisons, diagnostics → `analysis/out/` |
| `replay/` | the game-style replay viewer (static HTML/canvas) |
| `site/` | the results page (single page, built into `docs/` for GitHub Pages by `scripts/build_site.py`) |
| `results/runs/` | every run log: options shown, choice, reason, journal, outcome, full state |

## Run it

```bash
uv sync
make baselines                                   # random, heuristic, oracle on eval seeds 1000-1009
echo "OPENROUTER_API_KEY=sk-or-..." > .env
uv run python scripts/run_models.py --budget 20  # resumable, hard spending cap
make all                                         # analysis + replay data + website
make serve                                       # open http://localhost:8000
uv run python scripts/play.py --seed 1000 --name me   # human baseline
```

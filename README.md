# AloneBench

**How many days can an AI agent survive alone in the boreal forest?**

An LLM agent is the sole survivor of a floatplane crash on a remote lake in Northern Ontario on 1 September.
Every simulated day it reads a status report (its body is described in words, not numbers) and picks one
of four options. The score is days survived, up to 365. Weather, ice, illness, injuries and wildlife come
from a deterministic, seeded simulator, so every model lives through the same 10 years.

STA2453 (University of Toronto) Assignment III.

## Run it on your model

```bash
pip install git+https://github.com/FurkanDanisman/alonebench   # Python 3.12+
export OPENROUTER_API_KEY=sk-or-...
alonebench run --model openai/gpt-6-luna      # the 5 official seeds
alonebench score
```

Any OpenAI-compatible endpoint works: `--base-url https://api.openai.com/v1 --api-key-env OPENAI_API_KEY`,
or a local server such as Ollama: `--base-url http://localhost:11434/v1 --api-key-env NONE`.
Your own agent loop:

```python
from alonebench import AloneBench, EVAL_SEEDS
env = AloneBench(seed=1000)
while not env.done:
    env.act(my_model(env.system_prompt, env.prompt))   # raw REASON/CHOICE/JOURNAL text, a letter, or an index
print(env.days_survived, env.cause)
```

Other commands: `alonebench play` (play it yourself), `alonebench prompt` (see exactly what the agent sees).
To add a model to the leaderboard, open a pull request with its result folder under `results/runs/`.

## Layout

| Path | What |
|---|---|
| `src/alonebench/world.py` | climate, storms, snow and lake ice (seeded, agent-independent) |
| `src/alonebench/state.py` | hidden survivor state |
| `src/alonebench/sim.py` | daily activities, events, nightly physiology, the game loop |
| `src/alonebench/text.py` | what the agent sees (system prompt + daily prompt) |
| `src/alonebench/policies.py` | random / expert heuristic / oracle baselines |
| `src/alonebench/llm.py` | OpenRouter agent loop, reply parsing, budget ledger |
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

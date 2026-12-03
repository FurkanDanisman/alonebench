# AloneBench

**How many days can an AI agent survive alone in the boreal forest?**

An LLM agent is the sole survivor of a floatplane crash on a remote lake in Northern Ontario on 1 September.
Every simulated day it reads a status report (its body is described in words, not numbers) and picks one
of four options. The score is days survived, up to 365. Weather, ice, illness, injuries and wildlife come
from a deterministic, seeded simulator, so every model lives through the same five evaluation years.

**Website:** https://alonebench.onrender.com · **Author:** Furkan Danisman · STA2453 (University of Toronto), Assignment III, 2026.

## Results in one paragraph

Fourteen models were run five times each through OpenRouter. None survived a full year. The best, gpt-oss-120b,
survived 144 days on average (95% bootstrap interval 119–177); most models averaged 100–120 days, closer to a
random policy (71) than to an expert checklist (239) or a lookahead oracle (278). The models answer emergencies
correctly 93–100% of the time but do not prepare for winter: almost every death is starvation or hypothermia in
December or January. Full results, uncertainty and the benchmark card are on the website.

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
| `site/` | the results page (single page, built into `docs/` by `scripts/build_site.py`; deployed on Render) |
| `site/icons/` | provider logos from Lobe Icons (MIT) and three hand-drawn baseline icons |
| `references.bib` | every reference on the website; `scripts/bib.py` renders the in-text citations and reference list |
| `models.json` | the model slate (OpenRouter ids, labels, reasoning settings) |
| `results/invalid_runs_max_tokens_1200/` | runs discarded because replies were truncated at 1,200 tokens (see the benchmark card) |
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

## Reproducibility

- Python 3.12, dependencies pinned in `uv.lock` (`uv sync`). The website needs no build tools beyond Python.
- Every random draw is seeded: `rng(seed, day, tag)` in `world.py`. Calibration used seeds 0–99; evaluation uses 1000–1004 (models) and 1000–1009 (baselines). Re-running a baseline reproduces its saved log exactly.
- Model runs are not bit-reproducible (temperature 0.7 and provider-side changes), so every model reply is saved in `results/runs/`, and the analysis and website are rebuilt only from those logs.
- Code is formatted and linted with Ruff (`uvx ruff format`, `uvx ruff check`; settings in `pyproject.toml`).

## Software and references

Python (Van Rossum and Drake 2009), pandas (McKinney 2010), NumPy (Harris et al. 2020), Matplotlib (Hunter 2007),
HTTPX, tabulate, uv, Playwright, FFmpeg/imageio-ffmpeg, Chart.js, Pyodide and Lobe Icons. Statistical methods:
Kaplan and Meier (1958), Royston and Parmar (2013), Efron (1979). Benchmark design follows BetterBench
(Reuel et al. 2024) and is inspired by Vending-Bench (Backlund and Petersson 2025). Full entries are in
[`references.bib`](references.bib) and on the website.

## Statement on AI use

The code in this repository was written with Claude Code (Anthropic) under the author's direction. The author
chose the benchmark idea, setting, models and design and checked the results. The agents being evaluated are the
language models listed in `models.json`.

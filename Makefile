.PHONY: baselines models analysis replay video site serve all
baselines: ; uv run python scripts/run_baselines.py --seeds 10
models:    ; uv run python scripts/run_models.py --budget 20 --seeds 5 --per-model-cap 2
analysis:  ; uv run python analysis/analyze.py
replay:    ; uv run python scripts/build_replay.py
video:     ; uv run python scripts/record_video.py
site:      ; uv run python scripts/build_site.py
serve:     ; cd docs && python3 -m http.server 8000
all: analysis replay site

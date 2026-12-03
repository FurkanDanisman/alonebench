# Quarto's arm64 pandoc is missing on this machine; use the bundled x86_64 one (runs under Rosetta).
export QUARTO_PANDOC ?= $(HOME)/opt/quarto/bin/tools/x86_64/pandoc

.PHONY: baselines models analysis replay video site all
baselines: ; uv run python scripts/run_baselines.py --seeds 10
models:    ; uv run python scripts/run_models.py --budget 20 --seeds 10
analysis:  ; uv run python analysis/analyze.py
replay:    ; uv run python scripts/build_replay.py
video:     ; uv run python scripts/record_video.py
site:      ; quarto render
all: analysis replay site

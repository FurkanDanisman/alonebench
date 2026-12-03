"""Record the AloneBench replay trailer (race mode) to MP4 with Playwright + imageio-ffmpeg.

    uv run python scripts/record_video.py                       # default: 3 baselines, seed 1005
    uv run python scripts/record_video.py --seed 1000 --agents baseline__random,anthropic__claude-haiku-5.5

The page is driven frame by frame through a virtual clock (?manual=1), so the video is
deterministic and smooth regardless of machine speed. Output: replay/media/trailer.mp4,
replay/media/poster.png and a few screenshots in replay/media/.
"""

from __future__ import annotations

import argparse
import base64
import functools
import http.server
import socketserver
import subprocess
import sys
import threading
import time
from pathlib import Path

import imageio_ffmpeg
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
REPLAY = ROOT / "replay"


class _Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):  # noqa: D401
        pass


class _Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


def serve(directory: Path) -> tuple[_Server, int]:
    srv = _Server(("127.0.0.1", 0), functools.partial(_Quiet, directory=str(directory)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, srv.server_address[1]


def main() -> None:
    ap = argparse.ArgumentParser(description="Record the AloneBench race trailer.")
    ap.add_argument("--seed", type=int, default=1005)
    ap.add_argument(
        "--agents",
        default="baseline__random,baseline__heuristic,baseline__oracle",
        help="comma-separated agent dirs under results/runs (max 4)",
    )
    ap.add_argument("--speed", default="auto", help="'auto' (trailer pacing) or a number like 16")
    ap.add_argument("--fps", type=int, default=30)
    ap.add_argument("--width", type=int, default=1280)
    ap.add_argument("--height", type=int, default=720)
    ap.add_argument("--max-seconds", type=float, default=110.0, help="hard cap on video length")
    ap.add_argument("--out", default=str(REPLAY / "media" / "trailer.mp4"))
    ap.add_argument("--crf", type=int, default=20)
    args = ap.parse_args()

    if not (REPLAY / "data" / "replays.json").exists():
        sys.exit("replay/data/replays.json missing: run `uv run python scripts/build_replay.py` first")
    out = Path(args.out)
    media = out.parent
    media.mkdir(parents=True, exist_ok=True)

    srv, port = serve(REPLAY)
    url = (
        f"http://127.0.0.1:{port}/index.html?mode=race&seed={args.seed}&agents={args.agents}"
        f"&speed={args.speed}&autoplay=1&video=1&manual=1"
    )
    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    dt_ms = 1000.0 / args.fps
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": args.width, "height": args.height}, device_scale_factor=1)
        errors: list[str] = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(url)
        page.wait_for_function("window.TB_ready === true", timeout=30000)
        sched = page.evaluate("TB.schedule()")
        total = min(args.max_seconds, sched["end"] + sched["hold"])
        n_frames = int(total * args.fps)
        print(f"recording {total:.1f}s ({n_frames} frames) of seed {args.seed}: {args.agents}")

        # moments worth a screenshot
        shots = {"poster": sched["title"] - 1.2, "shot_howto": sched["title"] + 3.0}
        days = sched["days"]
        major = [d for d in days if d["kind"] == 3]
        if major:
            d = major[0]
            shots["shot_event"] = d["t0"] + d["dur"] * 0.45
        quiet = [d for d in days if d["kind"] == 0 and d["day"] > 100]
        if quiet:
            shots["shot_winter"] = quiet[len(quiet) // 3]["t0"] + 0.05
        deaths = [d for d in days if d["death"]]
        if deaths:
            d = deaths[0]
            shots["shot_death"] = d["t0"] + d["dur"] * 0.93
        wins = [d for d in days if d["win"]]
        if wins:
            d = wins[0]
            shots["shot_rescue"] = d["t0"] + d["dur"] * 0.9
        shots["shot_final"] = total - 0.6
        shot_frames = {int(t * args.fps): name for name, t in shots.items() if 0 <= t < total}

        cmd = [
            ffmpeg,
            "-y",
            "-loglevel",
            "error",
            "-f",
            "image2pipe",
            "-framerate",
            str(args.fps),
            "-c:v",
            "mjpeg",
            "-i",
            "-",
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
            "-preset",
            "medium",
            "-crf",
            str(args.crf),
            "-movflags",
            "+faststart",
            str(out),
        ]
        enc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
        t_start = time.time()
        grab = "(ms) => { TB_step(ms); return document.getElementById('stage').toDataURL('image/jpeg', 0.93); }"
        for i in range(n_frames):
            data = page.evaluate(grab, dt_ms)
            jpg = base64.b64decode(data.split(",", 1)[1])
            enc.stdin.write(jpg)
            if i in shot_frames:
                path = media / f"{shot_frames[i]}.png"
                page.screenshot(path=str(path))
                print("  saved", path)
            if i % (args.fps * 10) == 0 and i:
                el = time.time() - t_start
                print(f"  {i / args.fps:5.1f}s / {total:.0f}s  ({el:.0f}s elapsed)")
        enc.stdin.close()
        enc.wait()
        browser.close()
        if errors:
            print("page errors:", errors[:5])
    srv.shutdown()
    print(f"wrote {out} ({out.stat().st_size / 1e6:.1f} MB, {n_frames / args.fps:.1f}s)")


if __name__ == "__main__":
    main()

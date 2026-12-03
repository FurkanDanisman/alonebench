// AloneBench — Play mode: a human plays the real Python simulator (Pyodide) with the replay visuals.
(function () {
  const TB = (window.TB = window.TB || {});
  const PYODIDE_URL = "https://cdn.jsdelivr.net/pyodide/v0.26.4/full/";
  const PY_FILES = ["__init__", "world", "state", "sim", "text", "policies"];
  const $ = (id) => document.getElementById(id);
  const DAY_MS = 86400000;

  const GLUE = `
import json, sys
if '/home/pyodide' not in sys.path:
    sys.path.insert(0, '/home/pyodide')
from alonebench.sim import Game
from alonebench.world import day_date
from alonebench.text import render_status, render_recent, SYSTEM_PROMPT
_G = None
def tb_new(seed):
    global _G
    _G = Game(int(seed))
    return tb_view()
def tb_view():
    g = _G; s = g.s; w = g.world
    d = max(0, min(s.day, len(w.temp) - 1))
    v = {"done": g.done, "alive": s.alive, "cause": s.cause, "days": g.days_survived, "day": s.day,
         "date": day_date(d).isoformat(), "temp": w.temp[d], "precip": w.precip[d], "storm": w.storm[d],
         "snow_cm": w.snow_cm[d], "ice_cm": w.ice_cm[d], "state": s.snapshot(), "recent": render_recent(g)}
    if not g.done:
        v["status"] = render_status(g)
        v["situation"] = g.current
    return json.dumps(v)
def tb_step(i, reason, journal):
    rec = _G.step(int(i))
    rec["reason"] = reason
    rec["journal"] = journal
    return json.dumps({"rec": rec, "view": json.loads(tb_view())})
def tb_brief():
    return SYSTEM_PROMPT
`;

  let py = null, loading = null;
  const P = {
    active: false, view: null, recs: [], turns: [], anim: null, idleQ: 0.3, seed: 1000, name: "player",
    deathT: -1, winT: -1, ended: false,
  };
  TB.play = P;

  function decodeRec(r, i) {
    const opts = r.options || [];
    return {
      i, day: r.day, temp: r.temp, precip: { none: 0, light: 1, heavy: 2 }[r.precip] || 0, storm: r.storm || null,
      snow: r.snow_cm, ice: r.ice_cm, event: r.kind === "event", sit: r.situation, intro: r.intro,
      options: opts, choice: r.choice, choiceId: r.choice_id, outcome: r.outcome, notes: r.notes || [],
      alive: r.alive, cause: r.cause, state: r.state, reason: r.reason || "",
      date: new Date(Date.parse(r.date + "T12:00:00Z")),
    };
  }
  function idleTurn(v) {
    const sit = v.situation || { kind: "routine", id: "day", intro: "", options: [] };
    return {
      i: P.turns.length, day: v.day, temp: v.temp, precip: { none: 0, light: 1, heavy: 2 }[v.precip] || 0, storm: v.storm || null,
      snow: v.snow_cm, ice: v.ice_cm, event: sit.kind === "event", sit: sit.id, intro: sit.intro, options: sit.options,
      choice: -1, choiceId: "idle", outcome: "", notes: [], alive: v.alive, cause: v.cause, state: v.state, reason: "",
      date: new Date(Date.parse(v.date + "T12:00:00Z")),
    };
  }

  async function ensurePy() {
    if (py) return py;
    if (loading) return loading;
    loading = (async () => {
      const msg = $("playLoading");
      msg.hidden = false;
      msg.textContent = "Loading the Python simulator in your browser (Pyodide, ~10 MB, first time only)…";
      if (!window.loadPyodide) {
        await new Promise((res, rej) => {
          const s = document.createElement("script");
          s.src = PYODIDE_URL + "pyodide.js";
          s.onload = res; s.onerror = () => rej(new Error("could not load Pyodide from jsdelivr"));
          document.head.appendChild(s);
        });
      }
      const pyo = await window.loadPyodide({ indexURL: PYODIDE_URL });
      pyo.FS.mkdirTree("/home/pyodide/alonebench");
      for (const f of PY_FILES) {
        const res = await fetch(`py/alonebench/${f}.py`, { cache: "no-cache" });
        if (!res.ok) throw new Error(`missing py/alonebench/${f}.py (run scripts/build_replay.py)`);
        pyo.FS.writeFile(`/home/pyodide/alonebench/${f}.py`, await res.text());
      }
      await pyo.runPythonAsync(GLUE);
      $("briefTxt").textContent = pyo.globals.get("tb_brief")();
      msg.hidden = true;
      py = pyo;
      return py;
    })();
    try { return await loading; } catch (e) { loading = null; $("playLoading").textContent = "Error: " + e.message; throw e; }
  }

  P.enter = function () {
    P.active = true;
    $("playPanel").hidden = false;
    if (!P.view) { $("playSetup").hidden = false; $("playGame").hidden = true; $("playEnd").hidden = true; }
    const name = new URLSearchParams(location.search).get("name");
    if (name && !$("playName").value) $("playName").value = name;
    ensurePy().catch(() => {});
  };
  P.exit = function () { P.active = false; $("playPanel").hidden = true; };

  async function start() {
    const seedV = parseInt($("playSeed").value, 10);
    P.seed = Number.isFinite(seedV) ? seedV : 1000;
    P.name = ($("playName").value || "player").trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "player";
    $("playStart").disabled = true;
    try {
      await ensurePy();
      P.view = JSON.parse(py.globals.get("tb_new")(P.seed));
      P.recs = []; P.turns = []; P.anim = null; P.deathT = -1; P.winT = -1; P.ended = false;
      $("journal").value = ""; $("playReason").value = "";
      $("playSetup").hidden = true; $("playEnd").hidden = true; $("playGame").hidden = false;
      showView();
    } finally { $("playStart").disabled = false; }
  }

  function showView() {
    const v = P.view;
    $("statusTxt").textContent = v.status || "";
    $("recentTxt").textContent = v.recent || "";
    const box = $("optBtns");
    box.innerHTML = "";
    if (!v.situation) return;
    $("sitIntro").textContent = v.situation.intro;
    box.classList.toggle("event", v.situation.kind === "event");
    v.situation.options.forEach((o, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.innerHTML = `<b>${"ABCD"[i]}</b><span></span>`;
      b.querySelector("span").textContent = o.text;
      b.onclick = () => choose(i);
      box.appendChild(b);
    });
  }

  function choose(i) {
    if (!py || !P.view || P.view.done || P.anim) return;
    const out = JSON.parse(py.globals.get("tb_step")(i, $("playReason").value.trim(), $("journal").value.trim()));
    P.recs.push(out.rec);
    const turn = decodeRec(out.rec, P.turns.length);
    P.turns.push(turn);
    P.view = out.view;
    $("playReason").value = "";
    P.anim = { turn, prev: P.turns[P.turns.length - 2] || null, T: 0, dur: turn.event ? 4.2 : 3.4 };
    document.querySelectorAll("#optBtns button").forEach((b, j) => { b.disabled = true; if (j === i) b.style.borderColor = "#f0b43c"; });
  }

  P.step = function (dt) {
    if (!P.active) return;
    if (P.anim) {
      P.anim.T += dt;
      const sameDay = P.view && !P.view.done && P.view.day === P.anim.turn.day;
      if (P.anim.T >= P.anim.dur) {
        const t = P.anim.turn;
        P.anim = null;
        if (P.view.done) { if (!t.alive) P.deathT = 0; else P.winT = 0; P.last = t; }
        else showView();
        void sameDay;
      }
    }
    if (P.deathT >= 0) { P.deathT += dt; if (P.deathT > 3.2 && !P.ended) finish(); }
    if (P.winT >= 0) { P.winT += dt; if (P.winT > 7 && !P.ended) finish(); }
  };

  function finish() {
    P.ended = true;
    const v = P.view, s = v.state;
    $("playGame").hidden = true;
    $("playEnd").hidden = false;
    $("endTitle").textContent = v.alive ? `You survived all 365 days! (seed ${P.seed})` : `You survived ${v.days} day${v.days === 1 ? "" : "s"} — ${v.cause} (seed ${P.seed})`;
    $("endReveal").textContent =
      `The hidden numbers at the end:\n` +
      `  hydration ${s.hydration.toFixed(0)}  nutrition ${s.nutrition.toFixed(0)}  warmth ${s.warmth.toFixed(0)}  fatigue ${s.fatigue.toFixed(0)}  health ${s.health.toFixed(0)}\n` +
      `  shelter level ${s.shelter}/4, firewood ${s.wood.toFixed(1)}, food ${Math.round(s.food_fresh + s.food_preserved)} kcal, snares ${s.snares}, skins ${s.skins}\n` +
      `  conditions: ${s.conditions.length ? s.conditions.join(", ") : "none"}\n\n` +
      `Decisions made: ${P.recs.length}`;
    $("dlHint").textContent = `Save it as results/runs/human__${P.name}/seed${P.seed}.json, then run "uv run python scripts/build_replay.py" to replay or race it against the models.`;
  }

  function download() {
    const v = P.view;
    const run = {
      agent: `Human (${P.name})`, model: `human/${P.name}`, seed: P.seed, days_survived: v.days, survived_year: v.alive,
      cause: v.cause, n_turns: P.recs.length, invalid_replies: 0, cost_usd: 0.0, turns: P.recs,
    };
    const blob = new Blob([JSON.stringify(run)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `seed${P.seed}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  P.click = function () { if (P.anim) P.anim.T = P.anim.dur; };
  P.key = function (e) {
    const k = e.key.toLowerCase();
    if (k === " " || k === "enter") { e.preventDefault(); P.click(); return; }
    const i = "abcd".indexOf(k);
    if (i >= 0 && P.view && P.view.situation && i < P.view.situation.options.length) choose(i);
  };

  // ---------- canvas rendering ----------
  const pane = { buf: null, run: null };
  P.render = function (ctx, W, H, t, renderPaneScene) {
    const H_ = TB.hud;
    if (!pane.buf) { pane.buf = document.createElement("canvas"); pane.buf.width = 320; pane.buf.height = 180; }
    const R = { x: 0, y: 0, w: W, h: H };
    let fr;
    if (!P.view) {
      // not started: night camp + title
      const D = TB.S.data;
      const r0 = D.run(D.agents[0].key, D.seeds[0]);
      fr = { turn: Object.assign({}, r0.turns[0], { precip: 0, storm: null }), prev: null, q: 0.97, deathP: -1, winP: -1 };
      pane.run = null;
      renderPaneScene(pane, R, fr, true);
      TB.hud.title(ctx, W, H, 1, t, "PLAY MODE · you get exactly what the LLM agents get");
      return;
    }
    const runLike = { days: P.view.days, cause: P.view.cause, info: { name: "You" } };
    pane.run = runLike;
    if (P.anim) {
      fr = { turn: P.anim.turn, prev: P.anim.prev, q: Math.min(1, P.anim.T / P.anim.dur), deathP: -1, winP: -1 };
    } else if (P.deathT >= 0) {
      fr = { turn: P.last, prev: P.turns[P.turns.length - 2] || null, q: 1, deathP: Math.min(1, P.deathT / 2.6), winP: -1 };
    } else if (P.winT >= 0) {
      fr = { turn: P.last, prev: P.turns[P.turns.length - 2] || null, q: 1, deathP: -1, winP: Math.min(1, P.winT / 6) };
    } else {
      const it = idleTurn(P.view);
      fr = { turn: it, prev: null, q: it.event ? 0.36 : 0.3, deathP: -1, winP: -1 };
    }
    const info = renderPaneScene(pane, R, fr, false);
    const sc = Math.max(0.62, Math.min(1.25, W / 1280));
    const turn = fr.turn;
    // day box (no numbers beyond what the model sees: day + date + weather words)
    const pad = 14 * sc, ps = Math.max(2, Math.round(4 * sc));
    const dayTxt = `DAY ${turn.day + 1} / 365`;
    H_.rr(ctx, pad, pad, Math.max(TB.pixelTextWidth(dayTxt, ps) + 28 * sc, 270 * sc), 72 * sc, 10 * sc, "rgba(10,14,20,0.62)");
    TB.pixelText(ctx, dayTxt, pad + 14 * sc, pad + 12 * sc, ps, "#fff4d6", "left", "rgba(0,0,0,0.6)");
    H_.text(ctx, `${TB.fmtDate(turn.date)} · ${H_.weatherLabel(turn)}`, pad + 14 * sc, pad + 46 * sc, H_.font(14 * sc, 600), "#e8eef2");
    if (!P.anim && P.view.situation && P.view.situation.kind === "event" && P.deathT < 0) {
      const et = "⚠ " + (H_.EVENT_TITLES[P.view.situation.id] || P.view.situation.id) + " — choose below";
      ctx.font = H_.font(16 * sc, 800);
      const w = ctx.measureText(et).width + 30 * sc;
      H_.rr(ctx, W / 2 - w / 2, H * 0.06 + 70 * sc, w, 34 * sc, 8 * sc, "rgba(180,50,30,0.92)");
      H_.text(ctx, et, W / 2, H * 0.06 + 78 * sc, H_.font(16 * sc, 800), "#fff", "center");
    }
    if (!P.anim && P.deathT < 0 && P.winT < 0) {
      H_.text(ctx, "Your move: pick A / B / C / D below", W - pad, pad + 4 * sc, H_.font(14 * sc, 700), "#ffd36a", "right", "rgba(0,0,0,0.7)");
    }
    if (P.anim) {
      const q = fr.q;
      const opt = turn.options[turn.choice];
      ctx.font = H_.font(14 * sc, 600);
      const L0 = H_.wrap(ctx, "▶ " + (opt ? opt.text : ""), Math.min(620 * sc, W * 0.6), 2);
      if (q > 0.5 && turn.outcome) {
        ctx.font = H_.font(14 * sc, 500);
        const L = H_.wrap(ctx, turn.outcome, Math.min(620 * sc, W * 0.6), 3);
        const N = turn.notes.length ? H_.wrap(ctx, "Overnight: " + turn.notes.join(" "), Math.min(620 * sc, W * 0.6), 2) : [];
        const tw = Math.min(650 * sc, W * 0.64), th = 34 * sc + (L.length + N.length) * 18 * sc;
        const tx = W / 2 - tw / 2, ty = H - th - pad;
        ctx.globalAlpha = Math.min(1, (q - 0.5) / 0.08);
        H_.rr(ctx, tx, ty, tw, th, 10 * sc, "rgba(14,20,16,0.85)", turn.alive ? "rgba(140,220,150,0.6)" : "rgba(255,90,70,0.8)", 1.5);
        H_.text(ctx, turn.alive ? "OUTCOME" : "FATAL", tx + 12 * sc, ty + 9 * sc, H_.font(10 * sc, 800), turn.alive ? "#8fe09a" : "#ff8a7a");
        L.forEach((l, i) => H_.text(ctx, l, tx + 12 * sc, ty + 24 * sc + i * 18 * sc, H_.font(14 * sc, 500), "#f2f5f0"));
        N.forEach((l, i) => H_.text(ctx, l, tx + 12 * sc, ty + 24 * sc + (L.length + i) * 18 * sc, H_.font(13 * sc, 500), "#c9b48a"));
        ctx.globalAlpha = 1;
      } else {
        const tw = Math.min(650 * sc, W * 0.64), th = 18 * sc + L0.length * 19 * sc;
        H_.rr(ctx, W / 2 - tw / 2, H - th - pad, tw, th, 10 * sc, "rgba(10,14,20,0.8)");
        L0.forEach((l, i) => H_.text(ctx, l, W / 2 - tw / 2 + 12 * sc, H - th - pad + 9 * sc + i * 19 * sc, H_.font(14 * sc, 600), "#ffd36a"));
      }
      H_.text(ctx, "click / space to skip", W - pad, H - 22 * sc, H_.font(11 * sc, 500), "rgba(255,255,255,0.6)", "right");
    }
    if (fr.deathP >= 0) TB.hud.deathCard(ctx, R, { days: P.view.days, cause: P.view.cause, info: { name: "You" } }, (fr.deathP - 0.3) / 0.3, sc, W < 760);
    if (fr.winP >= 0) TB.hud.winCard(ctx, R, { info: { name: "You" } }, (fr.winP - 0.5) / 0.2, sc, W < 760, t);
    void info;
  };

  document.addEventListener("DOMContentLoaded", () => {
    $("playStart").onclick = () => start().catch((e) => { $("playLoading").hidden = false; $("playLoading").textContent = "Error: " + e.message; });
    $("playRandom").onclick = () => { $("playSeed").value = String(Math.floor(Math.random() * 1e6)); };
    $("dlBtn").onclick = download;
    $("againBtn").onclick = () => { P.view = null; $("playEnd").hidden = true; $("playSetup").hidden = false; };
  });
})();

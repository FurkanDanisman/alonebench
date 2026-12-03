// TaigaBench replay — app shell: modes, layout, playback, controls, URL params, video hooks.
(function () {
  const TB = window.TB;
  const A = TB.art, H = TB.hud;
  const clamp = A.clamp;
  const params = new URLSearchParams(location.search);
  const VIDEO = params.get("video") === "1";
  const MANUAL = params.get("manual") === "1";
  const COLORS = ["#f0b43c", "#4ab0ff", "#7ee07a", "#ff6a8a"];
  const TITLE_DUR = 4.5, HOWTO_DUR = 6.5, END_HOLD = 6;

  const S = (TB.S = {
    data: null, mode: "replay", seed: null, agent: null, raceAgents: [], panes: [],
    day: 0, p: 0, playing: false, speed: 4, phase: "title", phaseT: 0, t: 0, endT: 0,
    autoplay: params.get("autoplay") === "1", maxDay: 0, log: [],
  });
  if (VIDEO) document.documentElement.classList.add("video");

  const canvas = document.getElementById("stage");
  const ctx = canvas.getContext("2d");
  const $ = (id) => document.getElementById(id);
  let cssW = 1280, cssH = 720, dpr = 1;

  // ---------------- runs / panes ----------------
  function makeBuf() { const c = document.createElement("canvas"); c.width = 320; c.height = 180; return c; }
  function setupPanes() {
    const keys = S.mode === "race" ? S.raceAgents : [S.agent];
    S.panes = keys
      .map((k, i) => ({ run: S.data.run(k, S.seed), color: COLORS[i % 4], buf: makeBuf() }))
      .filter((p) => p.run);
    S.maxDay = Math.max(0, ...S.panes.map((p) => p.run.lastDay));
    // event log
    const log = [], seen = new Set();
    for (const p of S.panes) {
      for (const t of p.run.turns) {
        if (t.event && !seen.has(t.day + t.sit)) { seen.add(t.day + t.sit); log.push({ day: t.day, text: H.EVENT_TITLES[t.sit] ? cap(H.EVENT_TITLES[t.sit]) : t.sit }); }
      }
      if (p.run.dead) log.push({ day: p.run.lastDay, text: `${p.run.info.name} died: ${p.run.cause}`, color: "#ff8a7a", death: true });
      if (p.run.survived) log.push({ day: p.run.lastDay, text: `${p.run.info.name} was rescued!`, color: "#ffd36a" });
    }
    log.sort((a, b) => a.day - b.day || (a.death ? 1 : 0) - (b.death ? 1 : 0));
    S.log = log;
    S.day = Math.min(S.day, S.maxDay);
    syncScrub();
  }
  const cap = (s) => s.charAt(0) + s.slice(1).toLowerCase();

  function paneFrame(pane, d, p) {
    const run = pane.run;
    if (d > run.lastDay || (d === run.lastDay && p >= 1 && S.phase === "end")) {
      const last = run.turns[run.turns.length - 1];
      return { turn: last, prev: run.turns[last.i - 1] || null, q: 1, deathP: run.dead ? 1 : -1, winP: run.survived ? 1 : -1, finished: true, after: d - run.lastDay };
    }
    const turns = run.byDay[d];
    let span = 1, deathP = -1, winP = -1;
    if (d === run.lastDay && run.dead) { span = 0.55; deathP = clamp((p - 0.55) / 0.45, 0, 1); }
    if (d === run.lastDay && run.survived) { span = 0.4; winP = clamp((p - 0.4) / 0.6, 0, 1); }
    const pp = Math.min(1, p / span);
    const w = turns.map((t) => (t.event ? 1.5 : 1));
    const tot = w.reduce((a, b) => a + b, 0);
    let acc = 0, idx = turns.length - 1, q = 1;
    for (let i = 0; i < turns.length; i++) {
      const a0 = acc / tot, a1 = (acc + w[i]) / tot;
      if (pp < a1 || i === turns.length - 1) { idx = i; q = clamp((pp - a0) / (a1 - a0), 0, 1); break; }
      acc += w[i];
    }
    const turn = turns[idx];
    return { turn, prev: run.turns[turn.i - 1] || null, q, deathP, winP, finished: false };
  }

  function dayKind(d) {
    let kind = 0, death = false, win = false;
    for (const pane of S.panes) {
      const run = pane.run;
      if (d > run.lastDay) continue;
      for (const t of run.byDay[d]) if (t.event) kind = Math.max(kind, TB.MAJOR_EVENTS.has(t.sit) ? 3 : t.sit === "blizzard" || t.sit === "storm_warning" ? 2 : 1);
      if (d === run.lastDay && run.dead) death = true;
      if (d === run.lastDay && run.survived) win = true;
    }
    return { kind, death, win };
  }
  function dayDur(d) {
    const { kind, death, win } = dayKind(d);
    const sp = S.speed, auto = sp === "auto";
    const base = auto ? (d < 3 ? 1.8 : d < 7 ? 0.8 : 0.085) : 3.2 / sp;
    const mins = auto ? [0, 0.42, 0.42, 2.0] : sp <= 1 ? [0, 3.6, 3.6, 4.6] : sp <= 4 ? [0, 1.2, 1.0, 3.0] : sp <= 8 ? [0, 0.8, 0.6, 2.4] : [0, 0.6, 0.45, 2.0];
    let dur = Math.max(base, mins[kind]);
    if (death) dur = Math.max(dur, 2.0) + (auto ? 3.3 : 3.2);
    if (win) dur = Math.max(dur, 2.0) + 6.5;
    return dur;
  }
  TB.estimate = function () {
    let s = (params.get("intro") === "0" ? 0 : TITLE_DUR + HOWTO_DUR) + END_HOLD;
    for (let d = S.day; d <= S.maxDay; d++) s += dayDur(d);
    return s;
  };

  // Timeline of the current playback from the start (seconds), used by the video recorder.
  TB.schedule = function () {
    let t0 = params.get("intro") === "0" ? 0 : TITLE_DUR + HOWTO_DUR;
    const out = [];
    for (let d = S.day; d <= S.maxDay; d++) {
      const k = dayKind(d), dur = dayDur(d);
      out.push({ day: d, t0, dur, kind: k.kind, death: k.death, win: k.win });
      t0 += dur;
    }
    return { days: out, end: t0, hold: END_HOLD, title: TITLE_DUR, howto: HOWTO_DUR };
  };

  // ---------------- layout ----------------
  function resize() {
    const wrap = $("wrap");
    if (VIDEO) { cssW = window.innerWidth; cssH = window.innerHeight; }
    else {
      cssW = Math.min(wrap.clientWidth || window.innerWidth, 1600);
      const narrow = cssW < 760;
      if (S.mode === "play") cssH = Math.round(cssW * 9 / 16);
      else if (!narrow) cssH = Math.round(cssW * 9 / 16);
      else if (S.mode === "race" && S.phase !== "title") cssH = 56 + 40 + S.panes.length * 44 + S.panes.length * Math.round(cssW * 9 / 16) + 4;
      else if (S.phase === "title") cssH = Math.round(cssW * 1.1);
      else cssH = Math.round(cssW * 9 / 16) + 450;
    }
    dpr = VIDEO ? 1 : Math.min(2, window.devicePixelRatio || 1);
    canvas.style.width = cssW + "px";
    canvas.style.height = cssH + "px";
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    if (MANUAL && S.data && S.panes.length) render();
  }
  TB.resize = resize;

  function raceLayout() {
    const narrow = cssW < 760;
    const n = S.panes.length;
    const head = narrow ? 56 : 46;
    if (narrow) {
      const ph = Math.round(cssW * 9 / 16);
      const lbH = 40 + n * 44;
      const panes = S.panes.map((_, i) => ({ x: 0, y: head + lbH + i * ph, w: cssW, h: ph - 2 }));
      return { head, panes, lb: { x: 6, y: head + 4, w: cssW - 12, h: lbH - 8 }, lbLog: false };
    }
    const W = cssW, Hh = cssH - head;
    if (n <= 1) return { head, panes: [{ x: 0, y: head, w: W, h: Hh }], lb: null };
    if (n === 2) {
      const ph = Math.round((W / 2) * 9 / 16);
      return { head, panes: [{ x: 0, y: head, w: W / 2 - 1, h: ph }, { x: W / 2 + 1, y: head, w: W / 2 - 1, h: ph }], lb: { x: 8, y: head + ph + 8, w: W - 16, h: Hh - ph - 16 }, lbLog: true };
    }
    const pw = W / 2, ph = Hh / 2;
    const panes = S.panes.map((_, i) => ({ x: (i % 2) * (pw + 1), y: head + Math.floor(i / 2) * (ph + 1), w: pw - 1, h: ph - 1 }));
    if (n === 3) return { head, panes, lb: { x: pw + 10, y: head + ph + 10, w: pw - 20, h: ph - 20 }, lbLog: true };
    return { head, panes, lb: null, mini: [W / 2, head + ph] };
  }

  // ---------------- rendering ----------------
  function renderPaneScene(pane, R, fr, title) {
    const bw = 320, bh = Math.max(150, Math.round((320 * R.h) / R.w));
    if (pane.buf.height !== bh) pane.buf.height = bh;
    const info = TB.renderScene(pane.buf, {
      t: S.t, turn: fr.turn, prev: fr.prev, q: fr.q, dayDur: title ? 9 : dayDur(Math.min(S.day, S.maxDay)),
      deathP: fr.deathP, winP: fr.winP, cause: pane.run ? pane.run.cause : null, title,
    });
    const sx = R.w / bw, sy = R.h / bh;
    let ox = 0, oy = 0;
    if (info.shake) { ox = (A.hash(S.t * 50) - 0.5) * info.shake * sx; oy = (A.hash(S.t * 70) - 0.5) * info.shake * sy; }
    ctx.save();
    ctx.beginPath(); ctx.rect(R.x, R.y, R.w, R.h); ctx.clip();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(pane.buf, 0, 0, bw, bh, R.x + ox, R.y + oy, R.w, R.h);
    // death desaturation
    const dk = fr.deathP >= 0 ? clamp(fr.deathP * 1.6, 0, 1) : 0;
    if (dk > 0) {
      ctx.globalCompositeOperation = "saturation";
      ctx.fillStyle = `rgba(128,128,128,${dk})`;
      ctx.fillRect(R.x, R.y, R.w, R.h);
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = `rgba(20,16,20,${dk * 0.25})`;
      ctx.fillRect(R.x, R.y, R.w, R.h);
    }
    // vignette
    const g = ctx.createRadialGradient(R.x + R.w / 2, R.y + R.h / 2, R.h * 0.35, R.x + R.w / 2, R.y + R.h / 2, R.w * 0.75);
    g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,0,0.35)");
    ctx.fillStyle = g; ctx.fillRect(R.x, R.y, R.w, R.h);
    ctx.restore();
    const charPx = info.charScreen ? [R.x + info.charScreen[0] * sx, R.y + info.charScreen[1] * sy] : null;
    return { charPx };
  }

  function stateFor(fr) {
    const k = A.smooth(0.25, 0.9, fr.q);
    return H.lerpState(fr.prev ? fr.prev.state : null, fr.turn.state, fr.prev ? k : 1);
  }

  function render() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#0b0f14";
    ctx.fillRect(0, 0, cssW, cssH);
    if (S.mode === "play" && TB.play && TB.play.active) { TB.play.render(ctx, cssW, cssH, S.t, renderPaneScene); return; }
    if (!S.panes.length) return;
    if (S.phase === "title" || S.phase === "howto") return renderTitle();
    if (S.mode === "race") renderRace(); else renderSingle();
  }

  function renderTitle() {
    const pane = S.panes[0];
    const t0 = Object.assign({}, pane.run.turns[0], { precip: 0, storm: null });
    renderPaneScene(pane, { x: 0, y: 0, w: cssW, h: cssH }, { turn: t0, prev: null, q: 0.97, deathP: -1, winP: -1 }, true);
    const k = S.phase === "title" ? clamp(S.phaseT / 0.8, 0, 1) : 1;
    H.title(ctx, cssW, cssH, S.phase === "howto" ? 1 - clamp(S.phaseT / 0.4, 0, 1) : k, S.t);
    if (S.phase === "howto") {
      const names = S.panes.map((p) => p.run.info.name);
      const sub = S.mode === "race" ? `Tonight: ${names.join(" vs ")} · seed ${S.seed}` : `${names[0]} · seed ${S.seed}`;
      H.howto(ctx, cssW, cssH, clamp(S.phaseT / 0.5, 0, 1) * (S.autoplay || VIDEO ? clamp((HOWTO_DUR - S.phaseT) / 0.5, 0, 1) : 1), sub);
    }
  }

  function renderSingle() {
    const pane = S.panes[0];
    const narrow = cssW < 760 && !VIDEO;
    const fr = paneFrame(pane, S.day, S.p);
    const R = { x: 0, y: 0, w: cssW, h: narrow ? Math.round(cssW * 9 / 16) : cssH };
    const { charPx } = renderPaneScene(pane, R, fr, false);
    const st = stateFor(fr);
    const info = { run: pane.run, turn: fr.turn, q: fr.finished ? 1 : fr.q, t: S.t, st, charPx };
    if (!narrow) {
      if (!(fr.deathP > 0.3 || fr.winP > 0.2)) H.single(ctx, R, info);
    } else {
      renderStackedSingle(R, info, fr);
    }
    const sc = Math.max(0.55, Math.min(1.2, R.w / 1280)) * (narrow ? 1.4 : 1);
    if (fr.deathP >= 0) H.deathCard(ctx, R, pane.run, (fr.deathP - 0.3) / 0.3, sc, narrow);
    if (fr.winP >= 0) H.winCard(ctx, R, pane.run, (fr.winP - 0.5) / 0.2, sc, narrow, S.t);
  }

  function renderStackedSingle(R, info, fr) {
    const sc = 0.95;
    const t = info.turn;
    TB.pixelText(ctx, `DAY ${t.day + 1}/365`, 8, 8, 2, "#fff4d6", "left", "rgba(0,0,0,0.7)");
    H.text(ctx, `${TB.fmtShortDate(t.date)} · ${Math.round(t.temp)}°C · ${H.weatherLabel(t)}`, 8, 26, H.font(12, 600), "#e8eef2", "left", "rgba(0,0,0,0.7)");
    let y = R.h + 10;
    H.text(ctx, `${info.run.info.name} · seed ${info.run.seed}`, 10, y, H.font(13, 800), "#ffd36a");
    y += 22;
    H.bars(ctx, 10, y, cssW - 20, info.st, 0.95, S.t);
    y += 5 * 19 * sc + 6;
    if (info.st.conditions.length) { H.chips(ctx, 10, y, cssW - 20, info.st.conditions, 0.9); y += 22; }
    const h = H.drawCard(ctx, 8, y, cssW - 16, t, info.q, 0.92, S.t);
    y += h + 8;
    if (info.q > 0.5 && t.outcome) {
      ctx.font = H.font(13, 500);
      const L = H.wrap(ctx, t.outcome, cssW - 36, 4);
      H.rr(ctx, 8, y, cssW - 16, 26 + L.length * 17, 8, "rgba(14,20,16,0.9)", "rgba(140,220,150,0.5)");
      H.text(ctx, "OUTCOME", 18, y + 7, H.font(10, 800), "#8fe09a");
      L.forEach((l, i) => H.text(ctx, l, 18, y + 21 + i * 17, H.font(13, 500), "#f2f5f0"));
      y += 34 + L.length * 17;
    }
    if (t.reason) {
      ctx.font = H.font(13, 500);
      const L = H.wrap(ctx, "“" + t.reason + "”", cssW - 36, 5);
      H.rr(ctx, 8, y, cssW - 16, 26 + L.length * 17, 8, "rgba(255,252,240,0.95)");
      H.text(ctx, "REASONING", 18, y + 7, H.font(10, 800), "#8a6a2a");
      L.forEach((l, i) => H.text(ctx, l, 18, y + 21 + i * 17, H.font(13, 500), "#2a2218"));
    }
  }

  function standings(d) {
    return S.panes
      .map((p) => {
        const run = p.run;
        const dead = run.dead && (d > run.lastDay || (d === run.lastDay && S.p > 0.6) || S.phase === "end");
        const won = run.survived && (d > run.lastDay || (d === run.lastDay && S.p > 0.6) || (S.phase === "end"));
        return { name: run.info.name, color: p.color, dead, won, days: dead ? run.days : won ? 365 : Math.min(d, run.lastDay) + 1, cause: run.cause };
      })
      .sort((a, b) => b.days - a.days || (a.dead ? 1 : 0) - (b.dead ? 1 : 0));
  }

  function renderRace() {
    const L = raceLayout();
    const d = S.day;
    // header
    const lead = S.panes[0];
    const anyFr = paneFrame(S.panes.reduce((a, b) => (b.run.lastDay > a.run.lastDay ? b : a)), Math.min(d, S.maxDay), S.p);
    const t = anyFr.turn;
    ctx.fillStyle = "#0e141b"; ctx.fillRect(0, 0, cssW, L.head);
    const hs = cssW < 760 ? 2 : 3;
    TB.pixelText(ctx, "TAIGABENCH", 14, L.head / 2 - 3.5 * hs, hs, "#fff1cf");
    const dayTxt = `DAY ${Math.min(365, t.day + 1)} / 365`;
    const x2 = 14 + TB.pixelTextWidth("TAIGABENCH", hs) + 22;
    if (cssW >= 760) {
      TB.pixelText(ctx, dayTxt, x2, L.head / 2 - 3.5 * hs, hs, "#ffd36a");
      H.text(ctx, `${TB.fmtDate(t.date)} · ${TB.seasonName(t.date, t.ice)} · ${t.temp > 0 ? "+" : ""}${Math.round(t.temp)}°C · ${H.weatherLabel(t)}`, x2 + TB.pixelTextWidth(dayTxt, hs) + 22, L.head / 2 - 8, H.font(14, 600), "#cfdbe3");
      H.text(ctx, `RACE · SEED ${S.seed}`, cssW - 14, L.head / 2 - 8, H.font(13, 800), "#7f8c96", "right");
    } else {
      H.text(ctx, `${dayTxt} · ${TB.fmtShortDate(t.date)} · ${Math.round(t.temp)}°C · seed ${S.seed}`, 14, 34, H.font(12, 600), "#cfdbe3");
    }
    // panes
    S.panes.forEach((pane, i) => {
      const R = L.panes[i];
      const fr = paneFrame(pane, Math.min(d, S.maxDay), S.p);
      const { charPx } = renderPaneScene(pane, R, fr, false);
      const sc = Math.max(0.6, Math.min(1.1, R.w / 640));
      H.pane(ctx, R, { run: pane.run, turn: fr.turn, q: fr.q, t: S.t, st: stateFor(fr), charPx, color: pane.color, finished: fr.finished || fr.deathP > 0.3 || fr.winP > 0.3 });
      if (fr.deathP >= 0) H.deathCard(ctx, R, pane.run, (fr.deathP - 0.3) / 0.3, sc, true);
      if (fr.winP >= 0) H.winCard(ctx, R, pane.run, (fr.winP - 0.5) / 0.2, sc, true, S.t);
      ctx.strokeStyle = "rgba(0,0,0,0.9)"; ctx.lineWidth = 2; ctx.strokeRect(R.x, R.y, R.w, R.h);
    });
    // leaderboard
    const st = standings(d);
    if (L.lb) {
      const sc = cssW < 760 ? 0.85 : Math.min(1, L.lb.w / 600) * (L.lbLog ? 1 : 0.85) + (L.lbLog ? 0.1 : 0);
      const log = L.lbLog ? S.log.filter((e) => e.day < d || (e.day === d && S.p > 0.3)).slice(-6) : null;
      H.leaderboard(ctx, L.lb, st, Math.min(1.05, sc), "LEADERBOARD", log);
    }
    if (L.mini && S.phase !== "end") H.miniBoard(ctx, L.mini[0], L.mini[1], st);
    if (S.phase === "end") {
      const k = clamp((S.endT - 1.2) / 0.6, 0, 1);
      if (k > 0) {
        ctx.globalAlpha = k;
        ctx.fillStyle = "rgba(4,6,10,0.6)"; ctx.fillRect(0, 0, cssW, cssH);
        const w = Math.min(cssW - 24, 560), lsc = Math.min(1.2, w / 480), h = (62 + st.length * 40) * lsc;
        H.leaderboard(ctx, { x: cssW / 2 - w / 2, y: cssH / 2 - h / 2, w, h }, st, lsc, "FINAL STANDINGS", null);
        ctx.globalAlpha = 1;
      }
    }
  }

  // ---------------- clock ----------------
  function step(dt) {
    S.t += dt;
    if (S.mode === "play") { if (TB.play) TB.play.step(dt); return; }
    S.phaseT += dt;
    if (S.phase === "title") {
      if ((S.autoplay || VIDEO) && S.phaseT > TITLE_DUR) setPhase("howto");
    } else if (S.phase === "howto") {
      if ((S.autoplay || VIDEO) && S.phaseT > HOWTO_DUR) { setPhase("run"); S.playing = true; }
    } else if (S.phase === "run") {
      if (S.playing) {
        S.p += dt / dayDur(S.day);
        let guard = 0;
        while (S.p >= 1 && guard++ < 50) {
          if (S.day >= S.maxDay) { S.p = 1; setPhase("end"); break; }
          const extra = (S.p - 1) * dayDur(S.day);
          S.day++; S.p = extra / dayDur(S.day);
        }
        syncScrub();
      }
    } else if (S.phase === "end") S.endT += dt;
  }
  function setPhase(ph) {
    S.phase = ph; S.phaseT = 0;
    if (ph === "end") S.endT = 0;
    $("menu").hidden = !(ph === "title" && !VIDEO && !S.autoplay);
    updateControls();
    resize();
  }
  TB.setPhase = setPhase;

  // ---------------- controls ----------------
  function fillSelect(sel, items, val) {
    sel.innerHTML = "";
    for (const [v, label] of items) { const o = document.createElement("option"); o.value = v; o.textContent = label; sel.appendChild(o); }
    if (val !== undefined) sel.value = val;
  }
  function syncScrub() {
    const sc = $("scrub");
    if (!sc) return;
    sc.max = S.maxDay;
    if (document.activeElement !== sc) sc.value = S.day;
    $("dayLbl").textContent = `Day ${Math.min(365, S.day + 1)}`;
  }
  function updateControls() {
    document.querySelectorAll("#modeSeg button").forEach((b) => b.classList.toggle("on", b.dataset.mode === S.mode));
    document.querySelectorAll("#speedSeg button").forEach((b) => b.classList.toggle("on", String(b.dataset.speed) === String(S.speed)));
    $("agentWrap").hidden = S.mode !== "replay";
    $("raceWrap").hidden = S.mode !== "race";
    $("seedWrap").hidden = S.mode === "play";
    $("transport").hidden = S.mode === "play";
    $("playBtn").textContent = S.playing && S.phase === "run" ? "❚❚ Pause" : "▶ Play";
    document.body.dataset.mode = S.mode;
  }
  function updateURL() {
    if (VIDEO) return;
    const q = new URLSearchParams();
    q.set("mode", S.mode);
    if (S.mode !== "play") q.set("seed", S.seed);
    if (S.mode === "replay") q.set("agent", S.agent);
    if (S.mode === "race") q.set("agents", S.raceAgents.join(","));
    q.set("speed", S.speed);
    history.replaceState(null, "", "?" + q.toString());
  }

  function startRun(skipIntro) {
    if (S.mode === "play") return;
    setupPanes();
    if (skipIntro) { setPhase("run"); S.playing = true; }
    else setPhase("howto");
    updateControls();
    updateURL();
  }

  function bindControls() {
    const agents = S.data.agents;
    fillSelect($("agentSel"), agents.map((a) => [a.key, a.name]), S.agent);
    for (let i = 0; i < 4; i++) {
      const sel = $("race" + i);
      fillSelect(sel, [["", "—"], ...agents.map((a) => [a.key, a.name])], S.raceAgents[i] || "");
      sel.onchange = () => {
        S.raceAgents = [0, 1, 2, 3].map((j) => $("race" + j).value).filter(Boolean);
        if (!S.raceAgents.length) S.raceAgents = [agents[0].key];
        S.day = 0; S.p = 0; setupPanes(); resize(); updateURL();
      };
    }
    fillSelect($("seedSel"), S.data.seeds.map((s) => [s, "Seed " + s]), S.seed);
    $("agentSel").onchange = (e) => { S.agent = e.target.value; S.day = 0; S.p = 0; setupPanes(); updateURL(); };
    $("seedSel").onchange = (e) => { S.seed = Number(e.target.value); S.day = 0; S.p = 0; setupPanes(); updateURL(); };
    document.querySelectorAll("#modeSeg button").forEach((b) => (b.onclick = () => switchMode(b.dataset.mode)));
    document.querySelectorAll("#speedSeg button").forEach((b) => (b.onclick = () => { S.speed = b.dataset.speed === "auto" ? "auto" : Number(b.dataset.speed); updateControls(); updateURL(); }));
    $("playBtn").onclick = togglePlay;
    $("restartBtn").onclick = () => { S.day = 0; S.p = 0; if (S.phase !== "run") setPhase("run"); S.playing = true; updateControls(); };
    $("scrub").oninput = (e) => { S.day = Number(e.target.value); S.p = 0; if (S.phase !== "run") setPhase("run"); syncScrub(); };
    $("helpBtn").onclick = () => { if (S.mode === "play") return; setPhase("howto"); S.playing = false; };
    $("menuPlay").onclick = () => switchMode("play");
    $("menuReplay").onclick = () => switchMode("replay", true);
    $("menuRace").onclick = () => switchMode("race", true);
    canvas.addEventListener("click", () => {
      if (S.mode === "play") { if (TB.play) TB.play.click(); return; }
      if (S.phase === "howto") { setPhase("run"); S.playing = true; updateControls(); }
      else if (S.phase === "title") startRun(false);
    });
    window.addEventListener("keydown", (e) => {
      if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      if (S.mode === "play") { if (TB.play) TB.play.key(e); return; }
      if (e.key === " ") { e.preventDefault(); togglePlay(); }
      else if (e.key === "ArrowRight") { S.day = Math.min(S.maxDay, S.day + 1); S.p = 0; syncScrub(); }
      else if (e.key === "ArrowLeft") { S.day = Math.max(0, S.day - 1); S.p = 0; syncScrub(); }
      else if (e.key === "1") S.speed = 1; else if (e.key === "2") S.speed = 4; else if (e.key === "3") S.speed = 16;
      updateControls();
    });
    window.addEventListener("resize", resize);
  }
  function togglePlay() {
    if (S.phase !== "run") { if (S.phase === "end") { S.day = 0; S.p = 0; } setPhase("run"); S.playing = true; }
    else S.playing = !S.playing;
    updateControls();
  }
  function switchMode(mode, fromMenu) {
    if (S.mode === "play" && mode !== "play" && TB.play) TB.play.exit();
    S.mode = mode;
    $("menu").hidden = true;
    if (mode === "play") {
      S.phase = "play";
      updateControls(); resize(); updateURL();
      TB.play.enter();
      return;
    }
    S.day = 0; S.p = 0;
    startRun(!fromMenu && S.phase !== "title");
    resize();
  }

  // ---------------- boot ----------------
  async function boot() {
    try {
      S.data = await TB.loadData("data/replays.json");
    } catch (e) {
      document.getElementById("err").textContent = "Could not load data/replays.json. Run: uv run python scripts/build_replay.py, then serve replay/ with a static server. (" + e.message + ")";
      document.getElementById("err").hidden = false;
      return;
    }
    const D = S.data;
    const keys = D.agents.map((a) => a.key);
    const mode = params.get("mode");
    S.mode = mode === "race" || mode === "play" ? mode : "replay";
    S.seed = Number(params.get("seed")) || D.seeds[0];
    if (!D.seeds.includes(S.seed)) S.seed = D.seeds[0];
    const want = params.get("agent");
    S.agent = keys.includes(want) ? want : keys.includes("baseline__heuristic") ? "baseline__heuristic" : keys[0];
    const ra = (params.get("agents") || "").split(",").filter((k) => keys.includes(k)).slice(0, 4);
    S.raceAgents = ra.length ? ra : keys.slice(-4).length ? keys.filter((k) => k.startsWith("baseline__")).concat(keys.filter((k) => !k.startsWith("baseline__"))).slice(0, 3) : keys.slice(0, 3);
    const sp = params.get("speed");
    S.speed = sp === "auto" ? "auto" : sp ? Number(sp) || 4 : 4;
    if (params.get("day")) S.day = Math.max(0, Number(params.get("day")) - 1);
    bindControls();
    if (S.mode === "play") { switchMode("play"); }
    else {
      setupPanes();
      if (params.get("intro") === "0") { setPhase("run"); S.playing = S.autoplay || VIDEO; }
      else setPhase("title");
    }
    updateControls();
    resize();
    if (MANUAL) {
      window.TB_step = (ms) => { step(ms / 1000); render(); };
      render();
    } else {
      let last = performance.now();
      const loop = (now) => {
        const dt = Math.min(0.1, (now - last) / 1000);
        last = now;
        step(dt);
        render();
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    }
    window.TB_state = () => ({ phase: S.phase, day: S.day, p: S.p, endT: S.endT, done: S.phase === "end" && S.endT > END_HOLD, estimate: TB.estimate() });
    window.TB_ready = true;
  }
  TB.renderMain = render;
  boot();
})();

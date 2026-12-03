// AloneBench replay — HUD, cards and overlays (drawn on the main canvas in CSS pixels).
(function () {
  const TB = (window.TB = window.TB || {});
  const H = (TB.hud = {});
  const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
  H.font = (px, w) => `${w || 500} ${px}px ${SANS}`;

  H.EVENT_TITLES = {
    bear: "BLACK BEAR IN CAMP", moose: "BULL MOOSE", wolves: "WOLVES AT NIGHT", porcupine: "PORCUPINE",
    rodents: "RODENTS IN THE FOOD", carcass: "A FRESH CARCASS", roof_spark: "SPARK ON THE ROOF",
    blackflies: "BLACKFLY SWARM", berries: "UNKNOWN BERRIES", storm_warning: "STORM COMING",
    blizzard: "BLIZZARD", lightning: "LIGHTNING STORM", wildfire: "WILDFIRE", through_ice: "THROUGH THE ICE",
    after_ice: "SOAKED AND FREEZING", infection: "INFECTION", cabin: "AN OLD CABIN",
  };
  H.COND = {
    wound: ["Wound", "#e0604a"], infection: ["Infection", "#d9a03a"], sepsis: ["SEPSIS", "#ff3b30"],
    giardia: ["Giardia", "#9bbf4a"], sprain: ["Sprain", "#c9a46a"], fracture: ["Fracture", "#ff6a3a"],
    food_poisoning: ["Food poisoning", "#a6c24a"], amatoxin: ["Amatoxin", "#c86ad8"], scurvy: ["Scurvy", "#e8c84a"],
    frostbite: ["Frostbite", "#7ac8ff"],
  };
  H.SHELTER = ["No shelter", "Lean-to", "Walled lean-to", "Debris hut", "Log dugout"];
  H.weatherLabel = function (t) {
    const m = { blizzard: "Blizzard", cold_snap: "Cold snap", thunderstorm: "Thunderstorm", gale: "Gale", heatwave: "Heat wave" };
    if (t.storm && m[t.storm]) return m[t.storm];
    if (t.precip > 0) return (t.precip === 2 ? "Heavy " : "Light ") + (t.temp < 0.5 ? "snow" : "rain");
    return "Clear";
  };

  // ---------- primitives ----------
  H.rr = function (ctx, x, y, w, h, r, fill, stroke, lw) {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 1; ctx.stroke(); }
  };
  H.wrap = function (ctx, text, maxW, maxLines) {
    const words = String(text || "").split(/\s+/).filter(Boolean);
    const lines = [];
    let cur = "";
    for (const w of words) {
      const test = cur ? cur + " " + w : w;
      if (ctx.measureText(test).width <= maxW || !cur) cur = test;
      else { lines.push(cur); cur = w; }
    }
    if (cur) lines.push(cur);
    if (maxLines && lines.length > maxLines) {
      const keep = lines.slice(0, maxLines);
      let last = keep[maxLines - 1];
      while (last.length > 1 && ctx.measureText(last + "…").width > maxW) last = last.slice(0, -1);
      keep[maxLines - 1] = last.replace(/[\s,.;:]+$/, "") + "…";
      return keep;
    }
    return lines;
  };
  H.text = function (ctx, s, x, y, font, color, align, shadow) {
    ctx.font = font;
    ctx.textAlign = align || "left";
    ctx.textBaseline = "top";
    if (shadow) { ctx.fillStyle = shadow; ctx.fillText(s, x + 1, y + 1); }
    ctx.fillStyle = color;
    ctx.fillText(s, x, y);
  };
  const barColor = (v) => (v > 60 ? "#62d26f" : v > 30 ? "#f2c14e" : "#ef5a4a");

  H.lerpState = function (a, b, k) {
    if (!a) return b;
    const out = Object.assign({}, b);
    for (const key of ["hydration", "nutrition", "warmth", "fatigue", "health"]) out[key] = a[key] + (b[key] - a[key]) * k;
    return out;
  };

  // five vital bars. compact = race panes
  H.bars = function (ctx, x, y, w, st, sc, t, compact) {
    const items = [
      ["Hydration", st.hydration, "#5ab4ff"], ["Nutrition", st.nutrition, "#f0a050"], ["Warmth", st.warmth, "#ff7a4a"],
      ["Energy", 100 - st.fatigue, "#c6e05a"], ["Health", st.health, "#ff5a7a"],
    ];
    const rowH = (compact ? 11 : 19) * sc;
    const labW = compact ? 14 * sc : 74 * sc;
    items.forEach(([lab, v, ic], i) => {
      v = Math.max(0, Math.min(100, v));
      const yy = y + i * rowH;
      if (compact) H.text(ctx, lab[0], x, yy - 1 * sc, H.font(9 * sc, 700), "#dfe6ea");
      else H.text(ctx, lab, x, yy, H.font(12 * sc, 600), "#e8eef2");
      const bx = x + labW, bw = w - labW - (compact ? 0 : 34 * sc), bh = (compact ? 6 : 9) * sc;
      const by = yy + (compact ? 1 : 3) * sc;
      ctx.fillStyle = "rgba(0,0,0,0.55)";
      ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
      const warn = v < 15 && Math.floor(t * 4) % 2 === 0;
      ctx.fillStyle = warn ? "#ffffff" : barColor(v);
      ctx.fillRect(bx, by, Math.max(0, (bw * v) / 100), bh);
      ctx.fillStyle = "rgba(255,255,255,0.25)";
      ctx.fillRect(bx, by, Math.max(0, (bw * v) / 100), Math.max(1, bh * 0.3));
      for (let k = 1; k < 10; k++) { ctx.fillStyle = "rgba(0,0,0,0.25)"; ctx.fillRect(bx + (bw * k) / 10, by, 1, bh); }
      if (!compact) H.text(ctx, String(Math.round(v)), x + w, yy, H.font(12 * sc, 700), barColor(v), "right");
    });
    return items.length * rowH;
  };
  H.chips = function (ctx, x, y, maxW, conds, sc, align) {
    ctx.font = H.font(11 * sc, 700);
    let cx = x, cy = y;
    const list = conds.map((c) => H.COND[c] || [c, "#ccc"]);
    if (align === "right") {
      let total = list.reduce((s, [lab]) => s + ctx.measureText(lab).width + 14 * sc, 0);
      cx = x + maxW - total;
    }
    for (const [lab, col] of list) {
      const w = ctx.measureText(lab).width + 10 * sc;
      H.rr(ctx, cx, cy, w, 17 * sc, 4 * sc, "rgba(20,12,10,0.75)", col, 1.5);
      H.text(ctx, lab, cx + 5 * sc, cy + 2.5 * sc, H.font(11 * sc, 700), col);
      cx += w + 4 * sc;
    }
  };

  // speech bubble pointing at (ax, ay)
  H.bubble = function (ctx, ax, ay, text, sc, bounds, maxW, lines, label) {
    const fs = 13 * sc;
    ctx.font = H.font(fs, 500);
    const L = H.wrap(ctx, "“" + text + "”", maxW - 20 * sc, lines || 4);
    const w = Math.min(maxW, Math.max(...L.map((l) => ctx.measureText(l).width)) + 20 * sc);
    const lh = fs * 1.3;
    const h = L.length * lh + 16 * sc + (label ? 14 * sc : 0);
    let x = ax - w * 0.3, y = ay - h - 14 * sc;
    x = Math.max(bounds.x + 6, Math.min(bounds.x + bounds.w - w - 6, x));
    y = Math.max(bounds.y + 6, y);
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.35)"; ctx.shadowBlur = 8 * sc;
    H.rr(ctx, x, y, w, h, 8 * sc, "rgba(255,252,240,0.96)");
    ctx.restore();
    ctx.fillStyle = "rgba(255,252,240,0.96)";
    ctx.beginPath();
    const tx = Math.max(x + 12 * sc, Math.min(x + w - 12 * sc, ax));
    ctx.moveTo(tx - 6 * sc, y + h - 1); ctx.lineTo(tx + 6 * sc, y + h - 1); ctx.lineTo(Math.max(x, Math.min(ax, x + w)), Math.min(ay - 2, y + h + 12 * sc)); ctx.fill();
    let yy = y + 8 * sc;
    if (label) { H.text(ctx, label, x + 10 * sc, yy, H.font(10 * sc, 800), "#8a6a2a"); yy += 14 * sc; }
    L.forEach((l, i) => H.text(ctx, l, x + 10 * sc, yy + i * lh, H.font(fs, 500), "#2a2218"));
  };

  // ---------- single-run HUD ----------
  // R = {x,y,w,h} scene rect. info = {run, turn, prev, q, t, st, charPx, hideBars, play}
  H.single = function (ctx, R, info, panel) {
    const sc = Math.max(0.62, Math.min(1.25, R.w / 1280));
    const { turn, q, t } = info;
    const pad = 16 * sc;
    // --- top-left: day counter ---
    const ps = Math.max(2, Math.round(4 * sc));
    const dayTxt = `DAY ${turn.day + 1} / 365`;
    const bw = Math.max(TB.pixelTextWidth(dayTxt, ps) + 28 * sc, 290 * sc);
    H.rr(ctx, R.x + pad, R.y + pad, bw, 92 * sc, 10 * sc, "rgba(10,14,20,0.62)");
    TB.pixelText(ctx, dayTxt, R.x + pad + 14 * sc, R.y + pad + 12 * sc, ps, "#fff4d6", "left", "rgba(0,0,0,0.6)");
    H.text(ctx, TB.fmtDate(turn.date), R.x + pad + 14 * sc, R.y + pad + 46 * sc, H.font(14 * sc, 600), "#e8eef2");
    const season = TB.seasonName(turn.date, turn.ice);
    const wl = H.weatherLabel(turn);
    const tline = info.play ? `${season} · ${wl}` : `${season} · ${turn.temp > 0 ? "+" : ""}${Math.round(turn.temp)}°C · ${wl}`;
    H.text(ctx, tline, R.x + pad + 14 * sc, R.y + pad + 66 * sc, H.font(13 * sc, 500), "#b9c7d2");
    // agent tag
    if (info.run && !info.play) {
      const tag = `${info.run.info.name}  ·  seed ${info.run.seed}`;
      ctx.font = H.font(12 * sc, 700);
      const tw = ctx.measureText(tag).width + 20 * sc;
      H.rr(ctx, R.x + pad, R.y + pad + 98 * sc, tw, 22 * sc, 11 * sc, "rgba(240,180,60,0.92)");
      H.text(ctx, tag, R.x + pad + 10 * sc, R.y + pad + 102.5 * sc, H.font(12 * sc, 700), "#241a08");
    }

    // --- bars (bottom-left, over the forest floor) ---
    if (!info.hideBars) {
      const w = 290 * sc, h = 5 * 19 * sc + 26 * sc + (info.st.conditions.length ? 22 * sc : 0);
      const bx = R.x + pad, by = R.y + R.h - h - pad;
      H.rr(ctx, bx, by, w + 24 * sc, h + 8 * sc, 10 * sc, "rgba(10,14,20,0.66)");
      H.bars(ctx, bx + 12 * sc, by + 10 * sc, w, info.st, sc, t);
      const s = info.st;
      const inv = `Wood ${Math.round(s.wood)} · Food ${((s.food_fresh + s.food_preserved) / 1000).toFixed(1)}k kcal · Snares ${s.snares} · ${H.SHELTER[s.shelter] || ""}`;
      H.text(ctx, inv, bx + 12 * sc, by + 10 * sc + 5 * 19 * sc + 2 * sc, H.font(11 * sc, 500), "#b9c7d2");
      if (s.conditions.length) H.chips(ctx, bx + 12 * sc, by + 10 * sc + 5 * 19 * sc + 20 * sc, w, s.conditions, sc);
    }

    // --- decision card (top-right, over the sky) ---
    const cardW = Math.min(500 * sc, R.w * 0.42);
    const cx = R.x + R.w - cardW - pad, cy = R.y + pad;
    drawCard(ctx, cx, cy, cardW, turn, q, sc, t, info.play);

    // --- outcome toast (bottom centre) ---
    if (q > 0.5 && turn.outcome) {
      const a = Math.min(1, (q - 0.5) / 0.08);
      const tw = Math.min(560 * sc, R.w * 0.46);
      ctx.font = H.font(14 * sc, 500);
      const L = H.wrap(ctx, turn.outcome, tw - 24 * sc, 3);
      const notes = (turn.notes || []).join(" ");
      ctx.font = H.font(12 * sc, 500);
      const N = notes ? H.wrap(ctx, "Overnight: " + notes, tw - 24 * sc, 2) : [];
      const th = 30 * sc + L.length * 18 * sc + N.length * 16 * sc + 4 * sc;
      const tx = R.x + R.w / 2 - tw / 2 + 120 * sc, ty = R.y + R.h - th - pad;
      ctx.globalAlpha = a;
      H.rr(ctx, tx, ty, tw, th, 10 * sc, "rgba(14,20,16,0.82)", turn.alive ? "rgba(140,220,150,0.6)" : "rgba(255,90,70,0.8)", 1.5);
      H.text(ctx, turn.alive ? "OUTCOME" : "FATAL", tx + 12 * sc, ty + 9 * sc, H.font(10 * sc, 800), turn.alive ? "#8fe09a" : "#ff8a7a");
      L.forEach((l, i) => H.text(ctx, l, tx + 12 * sc, ty + 24 * sc + i * 18 * sc, H.font(14 * sc, 500), "#f2f5f0"));
      N.forEach((l, i) => H.text(ctx, l, tx + 12 * sc, ty + 26 * sc + L.length * 18 * sc + i * 16 * sc, H.font(12 * sc, 500), "#c9b48a"));
      ctx.globalAlpha = 1;
    }
    // --- reason bubble ---
    if (turn.reason && info.charPx && q > 0.12 && q < 0.97) {
      H.bubble(ctx, info.charPx[0], info.charPx[1], turn.reason, sc, { x: R.x + 320 * sc, y: R.y + 130 * sc, w: R.w - cardW - 340 * sc, h: R.h }, 330 * sc, 5, "REASONING");
    }
  };

  function drawCard(ctx, x, y, w, turn, q, sc, t, play) {
    const fs = 13.5 * sc, lh = fs * 1.3;
    const reveal = q > 0.18;
    ctx.font = H.font(14 * sc, 600);
    const intro = H.wrap(ctx, turn.intro, w - 28 * sc, 4);
    ctx.font = H.font(fs, 500);
    const opts = turn.options.map((o) => H.wrap(ctx, o.text, w - 62 * sc, 2));
    const h = 44 * sc + intro.length * 19 * sc + opts.reduce((s, L) => s + L.length * lh + 10 * sc, 0) + 6 * sc;
    H.rr(ctx, x, y, w, h, 12 * sc, "rgba(10,14,20,0.72)", turn.event ? "rgba(255,110,80,0.75)" : "rgba(255,255,255,0.12)", turn.event ? 2 : 1);
    const head = turn.event ? "⚠ " + (H.EVENT_TITLES[turn.sit] || turn.sit.toUpperCase()) : "DAILY DECISION";
    H.text(ctx, head, x + 14 * sc, y + 12 * sc, H.font(11 * sc, 800), turn.event ? "#ff9a7a" : "#9fb6c6");
    let yy = y + 32 * sc;
    intro.forEach((l) => { H.text(ctx, l, x + 14 * sc, yy, H.font(14 * sc, 600), "#ffffff"); yy += 19 * sc; });
    yy += 4 * sc;
    opts.forEach((L, i) => {
      const chosen = reveal && i === turn.choice;
      const oh = L.length * lh + 6 * sc;
      if (chosen) {
        const pulse = 0.85 + 0.15 * Math.sin(t * 6);
        H.rr(ctx, x + 8 * sc, yy - 3 * sc, w - 16 * sc, oh, 7 * sc, `rgba(240,180,60,${0.95 * pulse})`);
      }
      const badge = "ABCD"[i];
      H.rr(ctx, x + 14 * sc, yy - 1 * sc, 22 * sc, 18 * sc, 5 * sc, chosen ? "#241a08" : "rgba(255,255,255,0.12)");
      H.text(ctx, badge, x + 25 * sc, yy + 1 * sc, H.font(12 * sc, 800), chosen ? "#ffd36a" : "#d6e0e6", "center");
      L.forEach((l, j) => H.text(ctx, l, x + 46 * sc, yy + j * lh, H.font(fs, chosen ? 650 : 500), chosen ? "#1d1406" : reveal ? "rgba(225,232,236,0.55)" : "#e6edf0"));
      yy += oh + 4 * sc;
    });
    return h;
  }
  H.drawCard = drawCard;

  // ---------- race pane HUD ----------
  H.pane = function (ctx, R, info) {
    const sc = Math.max(0.6, Math.min(1.1, R.w / 640));
    const { turn, q, t, run } = info;
    const pad = 10 * sc;
    // name plate
    ctx.font = H.font(15 * sc, 800);
    const name = run.info.name;
    const nw = ctx.measureText(name).width;
    H.rr(ctx, R.x + pad, R.y + pad, nw + 26 * sc, 26 * sc, 7 * sc, "rgba(10,14,20,0.7)");
    ctx.fillStyle = info.color; ctx.fillRect(R.x + pad + 8 * sc, R.y + pad + 8 * sc, 8 * sc, 10 * sc);
    H.text(ctx, name, R.x + pad + 20 * sc, R.y + pad + 4.5 * sc, H.font(15 * sc, 800), "#ffffff");
    // bars
    if (!info.finished) {
      const bw = 130 * sc;
      H.rr(ctx, R.x + R.w - bw - pad - 10 * sc, R.y + pad, bw + 10 * sc, 66 * sc, 7 * sc, "rgba(10,14,20,0.62)");
      H.bars(ctx, R.x + R.w - bw - pad - 4 * sc, R.y + pad + 6 * sc, bw - 2 * sc, info.st, sc, t, true);
      if (info.st.conditions.length) H.chips(ctx, R.x + R.w - pad - 300 * sc, R.y + pad + 72 * sc, 300 * sc, info.st.conditions.slice(0, 3), sc * 0.85, "right");
    }
    if (info.finished) return;
    // bottom strip: event + chosen option
    const opt = turn.options[turn.choice];
    const stripH = 46 * sc;
    const sy = R.y + R.h - stripH;
    const grd = ctx.createLinearGradient(0, sy - 10 * sc, 0, R.y + R.h);
    grd.addColorStop(0, "rgba(8,10,14,0)"); grd.addColorStop(0.3, "rgba(8,10,14,0.78)"); grd.addColorStop(1, "rgba(8,10,14,0.9)");
    ctx.fillStyle = grd; ctx.fillRect(R.x, sy - 10 * sc, R.w, stripH + 10 * sc);
    let tx = R.x + pad;
    if (turn.event) {
      const et = "⚠ " + (H.EVENT_TITLES[turn.sit] || turn.sit);
      ctx.font = H.font(10.5 * sc, 800);
      const ew = ctx.measureText(et).width + 12 * sc;
      H.rr(ctx, tx, sy + 2 * sc, ew, 17 * sc, 4 * sc, "rgba(200,60,40,0.9)");
      H.text(ctx, et, tx + 6 * sc, sy + 5 * sc, H.font(10.5 * sc, 800), "#fff");
      tx += ew + 6 * sc;
    } else {
      H.text(ctx, "DAY " + (turn.day + 1), tx, sy + 5 * sc, H.font(10.5 * sc, 800), "#9fb6c6");
      tx += 52 * sc;
    }
    if (opt) {
      ctx.font = H.font(12.5 * sc, 600);
      const L1 = H.wrap(ctx, "▶ " + opt.text, R.x + R.w - tx - pad, 1);
      H.text(ctx, L1[0], tx, sy + 4 * sc, H.font(12.5 * sc, 600), "#ffd36a");
    }
    if (q > 0.45 && turn.outcome) {
      ctx.font = H.font(12 * sc, 500);
      const L = H.wrap(ctx, turn.outcome, R.w - 2 * pad, 1);
      ctx.globalAlpha = Math.min(1, (q - 0.45) / 0.08);
      H.text(ctx, L[0], R.x + pad, sy + 24 * sc, H.font(12 * sc, 500), turn.alive ? "#e6efe8" : "#ff9a8a");
      ctx.globalAlpha = 1;
    }
    if (turn.reason && info.charPx && q > 0.12 && q < 0.95) {
      H.bubble(ctx, info.charPx[0], info.charPx[1], turn.reason, sc * 0.82, { x: R.x, y: R.y + 40 * sc, w: R.w - 150 * sc, h: R.h }, 250 * sc, 3);
    }
  };

  // ---------- death / victory ----------
  H.deathCard = function (ctx, R, run, k, sc, compact) {
    if (k <= 0) return;
    ctx.globalAlpha = Math.min(1, k);
    ctx.fillStyle = "rgba(10,4,4,0.45)"; ctx.fillRect(R.x, R.y, R.w, R.h);
    const ps = Math.max(2, Math.round((compact ? 5 : 9) * sc));
    const cy = R.y + R.h * (compact ? 0.32 : 0.34);
    TB.pixelText(ctx, `DAY ${run.days}`, R.x + R.w / 2, cy, ps, "#ffffff", "center", "rgba(0,0,0,0.7)");
    const cause = (run.cause || "died").toUpperCase();
    const ps2 = Math.max(1, Math.round(ps * 0.55));
    TB.pixelText(ctx, "— " + cause + " —", R.x + R.w / 2, cy + ps * 9, ps2, "#ff8a7a", "center", "rgba(0,0,0,0.7)");
    H.text(ctx, `${run.info.name} survived ${run.days} of 365 days`, R.x + R.w / 2, cy + ps * 9 + ps2 * 11, H.font((compact ? 12 : 16) * sc, 600), "#e6e0da", "center", "rgba(0,0,0,0.6)");
    ctx.globalAlpha = 1;
  };
  H.winCard = function (ctx, R, run, k, sc, compact, t) {
    if (k <= 0) return;
    ctx.globalAlpha = Math.min(1, k);
    const ps = Math.max(2, Math.round((compact ? 5 : 9) * sc));
    const cy = R.y + R.h * 0.2;
    // sparkles
    for (let i = 0; i < 40; i++) {
      const a = TB.art.hash(i * 3.1), b = TB.art.hash(i * 7.7);
      const x = R.x + a * R.w, y = R.y + ((b * R.h * 0.6 + t * 30 * (0.5 + a)) % (R.h * 0.6));
      ctx.fillStyle = ["#ffd36a", "#7ef0b0", "#ff8aa0", "#8ad0ff"][i % 4];
      ctx.fillRect(x, y, 3 * sc, 3 * sc);
    }
    TB.pixelText(ctx, "RESCUED!", R.x + R.w / 2, cy, ps, "#ffe27a", "center", "rgba(0,0,0,0.7)");
    TB.pixelText(ctx, "365 DAYS SURVIVED", R.x + R.w / 2, cy + ps * 9, Math.max(1, Math.round(ps * 0.5)), "#ffffff", "center", "rgba(0,0,0,0.7)");
    H.text(ctx, `${run.info.name} made it through a full year in the bush`, R.x + R.w / 2, cy + ps * 9 + Math.round(ps * 0.5) * 11, H.font((compact ? 12 : 16) * sc, 600), "#fff6e0", "center", "rgba(0,0,0,0.6)");
    ctx.globalAlpha = 1;
  };

  // ---------- leaderboard ----------
  H.leaderboard = function (ctx, R, entries, sc, title, log) {
    H.rr(ctx, R.x, R.y, R.w, R.h, 12 * sc, "rgba(12,16,22,0.9)", "rgba(255,255,255,0.12)");
    const pad = 14 * sc;
    TB.pixelText(ctx, title || "LEADERBOARD", R.x + pad, R.y + pad, Math.max(2, Math.round(2.4 * sc)), "#ffe9b0");
    let y = R.y + pad + 28 * sc;
    const rowH = Math.min(38 * sc, (R.h - 60 * sc - (log ? 120 * sc : 0)) / Math.max(1, entries.length));
    entries.forEach((e, i) => {
      H.text(ctx, String(i + 1), R.x + pad, y + 2 * sc, H.font(16 * sc, 800), "#7f8c96");
      ctx.fillStyle = e.color; ctx.fillRect(R.x + pad + 20 * sc, y + 4 * sc, 8 * sc, 12 * sc);
      H.text(ctx, e.name, R.x + pad + 34 * sc, y + 1 * sc, H.font(14 * sc, 700), e.dead ? "#9aa3a9" : "#ffffff");
      const st = e.won ? "RESCUED ★" : e.dead ? `✝ day ${e.days} · ${e.cause}` : `alive · day ${e.days}`;
      H.text(ctx, st, R.x + R.w - pad, y + 2 * sc, H.font(12 * sc, 600), e.won ? "#ffd36a" : e.dead ? "#ff8a7a" : "#8fe09a", "right");
      const bw = R.w - 2 * pad - 34 * sc;
      ctx.fillStyle = "rgba(255,255,255,0.08)"; ctx.fillRect(R.x + pad + 34 * sc, y + 20 * sc, bw, 5 * sc);
      ctx.fillStyle = e.dead ? "#7a5a5a" : e.color; ctx.fillRect(R.x + pad + 34 * sc, y + 20 * sc, (bw * Math.min(365, e.days)) / 365, 5 * sc);
      y += rowH;
    });
    if (log && log.length) {
      y = Math.max(y + 6 * sc, R.y + R.h - pad - log.length * 17 * sc - 18 * sc);
      H.text(ctx, "RECENT EVENTS", R.x + pad, y, H.font(10.5 * sc, 800), "#9fb6c6");
      y += 17 * sc;
      log.forEach((l) => {
        ctx.font = H.font(12 * sc, 500);
        const L = H.wrap(ctx, l.text, R.w - 2 * pad - 56 * sc, 1);
        H.text(ctx, `Day ${l.day + 1}`, R.x + pad, y, H.font(12 * sc, 700), "#7f8c96");
        H.text(ctx, L[0], R.x + pad + 56 * sc, y, H.font(12 * sc, 500), l.color || "#dfe6ea");
        y += 17 * sc;
      });
    }
  };

  // compact board for the 4-pane race (sits on the pane junction)
  H.miniBoard = function (ctx, cx, cy, entries) {
    const w = 270, rowH = 20, h = 28 + entries.length * rowH;
    const x = cx - w / 2, y = cy - h / 2;
    H.rr(ctx, x, y, w, h, 9, "rgba(10,14,20,0.88)", "rgba(255,230,170,0.35)", 1.2);
    TB.pixelText(ctx, "LEADERBOARD", x + 10, y + 8, 1, "#ffe9b0");
    entries.forEach((e, i) => {
      const yy = y + 22 + i * rowH;
      ctx.fillStyle = e.color; ctx.fillRect(x + 10, yy + 3, 6, 10);
      ctx.font = H.font(12, 700);
      const nm = H.wrap(ctx, e.name, 130, 1)[0];
      H.text(ctx, nm, x + 22, yy + 1, H.font(12, 700), e.dead ? "#9aa3a9" : "#fff");
      const st = e.won ? "RESCUED ★" : e.dead ? `✝ day ${e.days}` : `day ${e.days}`;
      H.text(ctx, st, x + w - 10, yy + 1, H.font(12, 700), e.won ? "#ffd36a" : e.dead ? "#ff8a7a" : "#8fe09a", "right");
    });
  };

  // ---------- title + how it works ----------
  H.title = function (ctx, W, Hh, k, t, sub) {
    const sc = Math.min(W / 1280, Hh / 720) * (W < 700 ? 1.6 : 1);
    ctx.globalAlpha = Math.min(1, k);
    const grd = ctx.createLinearGradient(0, 0, 0, Hh);
    grd.addColorStop(0, "rgba(0,0,0,0.35)"); grd.addColorStop(0.6, "rgba(0,0,0,0.05)"); grd.addColorStop(1, "rgba(0,0,0,0.4)");
    ctx.fillStyle = grd; ctx.fillRect(0, 0, W, Hh);
    const ps = Math.max(3, Math.round(12 * sc));
    const y = Hh * 0.2;
    TB.pixelText(ctx, "ALONEBENCH", W / 2, y, ps, "#fff1cf", "center", "rgba(10,20,40,0.8)");
    const ps2 = Math.max(2, Math.round(3.4 * sc));
    TB.pixelText(ctx, "365 DAYS IN THE BOREAL FOREST", W / 2, y + ps * 9.5, ps2, "#bfe9d6", "center", "rgba(10,20,40,0.8)");
    H.text(ctx, sub || "An LLM survival benchmark · Northern Ontario · 1 September", W / 2, y + ps * 9.5 + ps2 * 12, H.font(15 * sc, 500), "rgba(235,240,245,0.92)", "center", "rgba(0,0,0,0.6)");
    ctx.globalAlpha = 1;
  };
  H.howto = function (ctx, W, Hh, k, sub) {
    const sc = Math.max(0.6, Math.min(W / 1280, Hh / 720));
    ctx.globalAlpha = Math.min(1, k);
    ctx.fillStyle = "rgba(6,10,16,0.55)"; ctx.fillRect(0, 0, W, Hh);
    const w = Math.min(W - 32, 780 * sc), x = W / 2 - w / 2;
    const items = [
      ["THE CRASH", "A floatplane goes down on a remote lake in Northern Ontario on 1 September. The agent is the only survivor. Nobody is coming."],
      ["EACH DAY", "The agent reads its status in plain words (body, camp, weather) and picks one of four options: fish, cut wood, build shelter, set snares… or face an emergency."],
      ["THE SCORE", "Days survived, up to 365. Winter brings -40°C, a frozen lake, bears, wolves, blizzards, thin ice and starvation."],
    ];
    ctx.font = H.font(16 * sc, 500);
    const wrapped = items.map(([, b]) => H.wrap(ctx, b, w - 90 * sc));
    const h = 80 * sc + wrapped.reduce((s, L) => s + L.length * 22 * sc + 34 * sc, 0) + (sub ? 30 * sc : 0);
    const y0 = Hh / 2 - h / 2;
    H.rr(ctx, x, y0, w, h, 16 * sc, "rgba(14,20,28,0.92)", "rgba(255,230,170,0.35)", 1.5);
    TB.pixelText(ctx, "HOW IT WORKS", W / 2, y0 + 22 * sc, Math.max(2, Math.round(3 * sc)), "#ffe9b0", "center");
    let y = y0 + 66 * sc;
    items.forEach(([hd], i) => {
      H.rr(ctx, x + 22 * sc, y, 40 * sc, 40 * sc, 10 * sc, ["#c8462c", "#2d6e8e", "#5a8a3a"][i]);
      TB.pixelText(ctx, String(i + 1), x + 42 * sc, y + 11 * sc, Math.max(2, Math.round(3 * sc)), "#fff", "center");
      H.text(ctx, hd, x + 76 * sc, y, H.font(12 * sc, 800), "#ffd36a");
      wrapped[i].forEach((l, j) => H.text(ctx, l, x + 76 * sc, y + 18 * sc + j * 22 * sc, H.font(16 * sc, 500), "#eef2f4"));
      y += wrapped[i].length * 22 * sc + 34 * sc;
    });
    if (sub) H.text(ctx, sub, W / 2, y + 2 * sc, H.font(15 * sc, 700), "#bfe9d6", "center");
    ctx.globalAlpha = 1;
  };
})();

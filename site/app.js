/* AloneBench results page. Reads data.json produced by scripts/build_site.py. */
(function () {
  "use strict";

  const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  const PALETTE = ["#2f7d57", "#c9772c", "#4a7fa8", "#b2452f", "#7a5aa6", "#8a9a2b", "#2b8c8c", "#b85c8a", "#8a6a3a", "#3f5aa6", "#5f8f3f", "#d4a017"];
  const BASE_STYLE = { "Random": [2, 4], "Expert heuristic": [8, 5], "Oracle (lookahead)": [10, 4, 2, 4] };
  const MONTHS = ["Sep", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug"];
  const MONTH_START = [0, 30, 61, 91, 122, 153, 181, 212, 242, 273, 303, 334];
  const CAUSE_COLORS = {
    survived: "#2f7d57", starvation: "#c9772c", hypothermia: "#6ea6c9", sepsis: "#8e2f4f", infection: "#b85c8a",
    "drowned through ice": "#3f5aa6", "bear attack": "#6b4f2a", "moose attack": "#8a6a3a", lightning: "#d4a017",
    wildfire: "#d0542a", dehydration: "#9cc0d3", "mushroom poisoning": "#7a5aa6", scurvy: "#8a9a2b", injuries: "#777",
  };

  // ---------- decorative treelines ----------
  function spruce(x, base, h, w) {
    const t = [];
    const tiers = 4;
    for (let i = 0; i < tiers; i++) {
      const y0 = base - (h * i) / tiers;
      const ww = w * (1 - i / (tiers + 0.6));
      t.push(`M${x - ww / 2} ${y0} L${x} ${y0 - h / tiers - h * 0.18} L${x + ww / 2} ${y0}Z`);
    }
    return `<path d="${t.join("")}"/>`;
  }
  function treeline(el, width, base, n, hmin, hmax, seed) {
    let s = seed;
    const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
    let out = "";
    for (let i = 0; i < n; i++) {
      const x = (i / n) * width + rnd() * (width / n);
      const h = hmin + rnd() * (hmax - hmin);
      out += spruce(x, base + rnd() * 6, h, h * 0.42);
    }
    el.innerHTML = out;
  }
  treeline(document.getElementById("spruces"), 1200, 124, 70, 30, 85, 7);
  treeline(document.getElementById("footSpruces"), 1200, 62, 90, 18, 52, 3);

  // ---------- helpers ----------
  const fmt = (x, d = 0) => (x == null || isNaN(x) ? "—" : x.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d }));
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  function hashColor(str) {
    let h = 0;
    for (const c of str) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return PALETTE[h % PALETTE.length];
  }
  function seg(target, cb) {
    document.querySelectorAll(`[data-target="${target}"] button`).forEach((b) => {
      b.addEventListener("click", () => {
        b.parentElement.querySelectorAll("button").forEach((x) => x.classList.remove("on"));
        b.classList.add("on");
        cb(b.dataset.v);
      });
    });
  }
  function chartDefaults() {
    Chart.defaults.font.family = "Inter, system-ui, sans-serif";
    Chart.defaults.color = css("--muted");
    Chart.defaults.borderColor = css("--line");
  }

  // ---------- page ----------
  fetch(`data.json?v=${Date.now()}`)
    .then((r) => r.json())
    .then(render)
    .catch((e) => console.error("could not load data.json", e));

  function render(data) {
    loadIcons([...data.agents, ...(data.spotlight || [])]).then(() => draw(data));
  }
  function draw(data) {
    chartDefaults();
    const agents = data.agents;
    let i = 0;
    agents.forEach((a) => {
      a.color = a.kind === "baseline" ? ({ "Random": "#a3ada7", "Expert heuristic": "#6f8f5e", "Oracle (lookahead)": "#3d5a4c" }[a.agent] || css("--muted")) : a.kind === "human" ? css("--amber") : PALETTE[i++ % PALETTE.length];
    });
    if (!data.has_llm_runs) {
      document.getElementById("pilotNote").hidden = false;
      document.querySelectorAll('[data-target="km"] button').forEach((x) => x.classList.toggle("on", x.dataset.v === "all"));
    }
    renderKM(agents, data.has_llm_runs ? "llm" : "all");
    seg("km", (v) => renderKM(agents, v));
    renderLeaderboard(agents, "mean", data);
    seg("lb", (v) => renderLeaderboard(agents, v, data));
    const iceOn = data.season.ice.findIndex((v) => v >= 10), iceOff = data.season.ice.findLastIndex((v) => v >= 10);
    if (iceOn > 0) ICE = [iceOn, iceOff];
    renderFindings(agents, data);
    renderTrail(agents, data);
    let rw = 0;
    window.addEventListener("resize", () => { clearTimeout(rw); rw = setTimeout(() => renderTrail(agents, data), 150); });
    renderGraves(agents, data);
    renderCost(agents);
    byName = Object.fromEntries(agents.map((a) => [a.agent, a]));
    renderPaired(data.paired);
    renderDiagram();
    renderStats(agents, data);
    renderPrompts(data.prompts);
    renderLadder(agents);
    renderStories(data.stories, agents);
    renderSpotlight(data.spotlight || []);
    document.querySelectorAll("[data-icon]").forEach((el) => { el.innerHTML = icon(agents.find((a) => a.agent === el.dataset.icon), 20); });
  }

  function renderSpotlight(items) {
    const el = document.getElementById("spotlight");
    if (!el || !items.length) return;
    el.innerHTML = items
      .map((s) => {
        const b = s.baselines || {};
        const cmp = [];
        if (s.llm_mean_same_seed != null) cmp.push(`the ranked models averaged <b>${fmt(s.llm_mean_same_seed)}</b> days in the same year (best ${s.llm_best_same_seed}), so this run would place <b>#${s.llm_rank_same_seed} of ${s.n_llm_same_seed + 1}</b>`);
        const bl = [];
        if (b.heuristic != null) bl.push(`expert heuristic <b>${b.heuristic}</b>`);
        if (b.oracle != null) bl.push(`oracle <b>${b.oracle}</b>`);
        if (b.random != null) bl.push(`random <b>${b.random}</b>`);
        if (bl.length) cmp.push("baselines: " + bl.join(", "));
        return `<div class="spot">
          <div class="spot-head">${icon({ ...s, color: "#7a5aa6" }, 30)}<b>${esc(s.agent)}</b><span class="tag">1 run · not ranked</span></div>
          <div class="spot-num"><span>${s.days}</span> days <small>· died of ${esc(s.cause)} · seed ${s.seed} · $${s.cost.toFixed(2)}</small></div>
          <p>On seed ${s.seed}, ${cmp.join("; ")}. One run can't support a ranking, so it is shown here instead of in the table.</p>
        </div>`;
      })
      .join("");
  }

  // ---------- icons: one per agent, carried through every figure ----------
  const IMG = {};
  function loadIcons(list) {
    const names = [...new Set(list.map((a) => a.icon).filter(Boolean))];
    return Promise.all(
      names.map((n) => new Promise((res) => {
        const im = new Image();
        im.onload = im.onerror = () => res();
        im.src = `icons/${n}.svg`;
        IMG[n] = im;
      }))
    );
  }
  // HTML icon: logo on a white disc, ringed in the agent's line colour
  function icon(a, size = 24) {
    if (!a) return "";
    const ring = a.color || "var(--line)";
    if (!a.icon) return `<span class="ic ic-txt" style="--s:${size}px;--ring:${ring}">${esc(a.agent[0])}</span>`;
    return `<span class="ic" style="--s:${size}px;--ring:${ring}"><img src="icons/${a.icon}.svg" alt="" loading="lazy"></span>`;
  }
  // Canvas icon (Chart.js figures)
  function drawChip(ctx, a, x, y, px, opts = {}) {
    const r = px / 2;
    ctx.save();
    ctx.globalAlpha = opts.alpha ?? 1;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.fillStyle = "#fff";
    ctx.shadowColor = "rgba(0,0,0,.18)";
    ctx.shadowBlur = 3;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = opts.ring ?? 2;
    ctx.strokeStyle = a.color;
    ctx.stroke();
    const im = IMG[a.icon];
    const s = px * 0.62;
    if (im && im.naturalWidth) ctx.drawImage(im, x - s / 2, y - s / 2, s, s);
    else {
      ctx.fillStyle = a.color;
      ctx.font = `700 ${px * 0.45}px Inter`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(a.agent[0], x, y + 0.5);
    }
    ctx.restore();
  }
  function fade(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
  }
  // Clickable legend of icon chips; hovering one highlights that agent in the linked chart.
  function iconLegend(el, list, { onHover, onToggle, hidden = new Set() } = {}) {
    el.innerHTML = list
      .map((a) => `<button class="lg-chip ${hidden.has(a.agent) ? "off" : ""}" data-a="${esc(a.agent)}">${icon(a, 20)}<span>${esc(a.agent)}</span></button>`)
      .join("");
    el.querySelectorAll(".lg-chip").forEach((b) => {
      b.onmouseenter = () => onHover && onHover(b.dataset.a);
      b.onmouseleave = () => onHover && onHover(null);
      b.onfocus = () => onHover && onHover(b.dataset.a);
      b.onblur = () => onHover && onHover(null);
      b.onclick = () => {
        if (!onToggle) return;
        b.classList.toggle("off");
        onToggle(b.dataset.a, b.classList.contains("off"));
      };
    });
  }

  // ---------- findings, computed from the data so they stay in sync with the runs ----------
  function renderFindings(agents, data) {
    const el = document.getElementById("findingsList");
    const llm = agents.filter((a) => a.kind === "llm").sort((a, b) => b.mean - a.mean);
    const get = (n) => agents.find((a) => a.agent === n);
    const heur = get("Expert heuristic"), orc = get("Oracle (lookahead)"), rnd = get("Random");
    if (!el || !llm.length || !heur || !orc || !rnd) return;
    const best = llm[0];
    const runs = llm.flatMap((a) => a.per_run);
    const winterDeaths = runs.filter((r) => r[1] >= 91 && r[1] < 153).length;
    const cold = runs.filter((r) => r[2] === "starvation" || r[2] === "hypothermia").length;
    const em = llm.map((a) => a.emergency_correct).filter((v) => v != null);
    const cheapest = [...llm].sort((a, b) => a.cost_per_run - b.cost_per_run)[0];
    const spot = (data.spotlight || [])[0];
    const pct = (x) => `${Math.round(100 * x)}%`;
    const items = [
      `<b>No model comes close to the expert checklist.</b> The best model, ${icon(best, 18)} ${esc(best.agent)}, survives ${fmt(best.mean)} days on average (95% interval ${fmt(best.ci[0])}–${fmt(best.ci[1])}). The expert heuristic survives ${fmt(heur.mean)} days and the lookahead oracle ${fmt(orc.mean)}. None of the ${llm.length} models survived the full year in any of its ${runs.length / llm.length} runs, while the two baselines each did in two of five.`,
      `<b>Models die in the first weeks of winter.</b> ${pct(winterDeaths / runs.length)} of all model runs end in December or January, and ${pct(cold / runs.length)} end in starvation or hypothermia. Most models average between ${fmt(Math.min(...llm.slice(1).map((a) => a.mean)))} and ${fmt(Math.max(...llm.slice(1).map((a) => a.mean)))} days, much closer to random play (${fmt(rnd.mean)} days) than to the expert.`,
      `<b>They know the answers but do not plan.</b> The models handled ${pct(Math.min(...em))} to ${pct(Math.max(...em))} of scored emergencies correctly, as often as the expert heuristic (${pct(heur.emergency_correct)}). What they fail at is preparation: they do not stock enough food and firewood in the autumn, so the first cold snap kills them.`,
      `<b>Cost does not predict survival.</b> The best model, ${esc(best.agent)}, ${best === cheapest ? "is also the cheapest" : "is among the cheapest"} at $${best.cost_per_run.toFixed(2)} per run.` +
        (spot ? ` Claude Opus 5.5 cost $${spot.cost.toFixed(2)} for a single run and survived ${spot.days} days, second among models in that year; one run is not enough to rank it.` : ""),
      `<b>The benchmark is not saturated.</b> The oracle shows that more than ${fmt(orc.mean)} days is possible on these years, more than ${fmt(orc.mean - best.mean)} days beyond the best model. With five runs per model, the order inside the middle group is uncertain; see the intervals in the leaderboard.`,
    ];
    el.innerHTML = items.map((t) => `<li>${t}</li>`).join("");
  }

  // ---------- the trail: how far each agent walked into the year ----------
  const CAUSE_GLYPH = {
    hypothermia: '<path d="M0-3.6V3.6M-3.1-1.8 3.1 1.8M-3.1 1.8 3.1-1.8" class="gl"/>',
    starvation: '<path d="M-3.4-1h6.8a3.4 3.4 0 0 1-6.8 0z" class="gl-f"/>',
  };
  function seasonClass(d, season) {
    if (season.snow[d] >= 5) return "g-snow";
    const m = MONTH_START.findLastIndex((s) => d >= s);
    return ["g-late", "g-autumn", "g-autumn", "g-snow", "g-snow", "g-snow", "g-snow", "g-thaw", "g-thaw", "g-green", "g-green", "g-late"][m];
  }
  function spruceRects(x, base, h, snowy) {
    // a small pixel spruce: 4 tiers + trunk, optional snow caps
    const u = Math.max(2, Math.round(h / 7));
    let s = `<rect x="${x - u / 2}" y="${base - u}" width="${u}" height="${u}" class="t-trunk"/>`;
    for (let i = 0; i < 4; i++) {
      const w = u * (5 - i) + u, y = base - u - (i + 1) * (h - u) / 4;
      s += `<rect x="${x - w / 2}" y="${y}" width="${w}" height="${(h - u) / 4 + 0.5}" class="t-needle"/>`;
      if (snowy) s += `<rect x="${x - w / 2}" y="${y}" width="${w}" height="${Math.max(1.5, u / 2)}" class="t-snow"/>`;
    }
    return s;
  }
  function renderTrail(agents, data) {
    const wrap = document.getElementById("trailWrap");
    if (!wrap) return;
    const season = data.season;
    const extra = (data.spotlight || []).map((s) => ({
      agent: s.agent, icon: s.icon, kind: "spot", color: "#7a5aa6", mean: s.days, runs: 1,
      per_run: [[s.seed, s.days, s.cause]], survived: s.cause === "survived" ? 1 : 0,
    }));
    const lanes = [...agents].sort((a, b) => b.mean - a.mean).concat(extra);
    const W = Math.max(320, wrap.clientWidth);
    const narrow = W < 640;
    const L = narrow ? 14 : 208, R = narrow ? 16 : 40;
    const HEAD = narrow ? 96 : 122, LANE = narrow ? 48 : 44, FOOT = 34;
    const OFF = narrow ? 7 : 0; // on phones the lane name sits above the trail
    const sep = extra.length ? 18 : 0;
    const H = HEAD + LANE * lanes.length + sep + FOOT;
    const X = (d) => L + (d / 365) * (W - L - R);
    const laneY = (i) => HEAD + LANE * i + (i >= agents.length ? sep : 0) + LANE / 2 + OFF;
    let s = "";

    // ground: seasonal bands (by average snow depth and month)
    let start = 0, cls = seasonClass(0, season);
    for (let d = 1; d <= 365; d++) {
      const c = d < 365 ? seasonClass(d, season) : null;
      if (c !== cls) {
        s += `<rect x="${X(start)}" y="${HEAD - 6}" width="${X(d) - X(start) + 0.5}" height="${H - HEAD - FOOT + 12}" class="${cls}"/>`;
        start = d;
        cls = c;
      }
    }
    // month grid + labels
    MONTH_START.forEach((m, i) => {
      s += `<line x1="${X(m)}" x2="${X(m)}" y1="${HEAD - 6}" y2="${H - FOOT + 6}" class="mgrid"/>`;
      if (!narrow || i % 2 === 0) s += `<text x="${X(m) + 3}" y="${H - FOOT + 22}" class="mlab">${MONTHS[i]}</text>`;
    });

    // header: average temperature ribbon (blue below freezing) + key moments
    const T0 = narrow ? 10 : 24, T1 = HEAD - 30, tY = (t) => T0 + ((20 - Math.max(-32, Math.min(20, t))) / 52) * (T1 - T0);
    let pts = "";
    for (let d = 0; d < 365; d += 2) pts += `${X(d).toFixed(1)},${tY(season.temp[d]).toFixed(1)} `;
    s += `<clipPath id="belowZero"><rect x="${L}" y="${tY(0)}" width="${W}" height="${T1}"/></clipPath>`;
    s += `<polygon points="${X(0)},${tY(0)} ${pts} ${X(364)},${tY(0)}" class="t-cold" clip-path="url(#belowZero)"/>`;
    s += `<line x1="${X(0)}" x2="${X(365)}" y1="${tY(0)}" y2="${tY(0)}" class="t-zero"/>`;
    s += `<polyline points="${pts}" class="t-line"/>`;
    if (!narrow) s += `<text x="${L - 6}" y="${tY(0) + 3.5}" class="t-lab" text-anchor="end">0°C</text>`;
    if (!narrow) s += `<text x="${L - 6}" y="${T0 + 4}" class="t-lab" text-anchor="end">avg temp</text>`;
    const coldest = season.temp.indexOf(Math.min(...season.temp.slice(0, 365)));
    s += `<text x="${X(coldest) + 6}" y="${tY(season.temp[coldest]) + 3}" class="t-lab">${fmt(season.temp[coldest])}°C</text>`;
    const firstSnow = season.snow.findIndex((v) => v >= 5);
    const iceOn = season.ice.findIndex((v) => v >= 10);
    const iceOff = season.ice.findLastIndex((v) => v >= 10);
    const marks = [[firstSnow, "snow stays"], [iceOn, "lake ice safe"], [iceOff, "ice-out"]].filter(([d]) => d > 0);
    marks.forEach(([d, label], k) => {
      s += `<line x1="${X(d)}" x2="${X(d)}" y1="${narrow ? T0 : 16}" y2="${H - FOOT + 6}" class="kmark"/>`;
      if (!narrow) s += `<text x="${X(d) + (k === 1 ? 4 : -4)}" y="12" class="klab" text-anchor="${k === 1 ? "start" : "end"}">${label}</text>`;
    });

    // tree rows framing the lanes
    const treeRow = (base, h, seed) => {
      let t = "";
      for (let x = L + 6, k = seed; x < W - R; x += 13 + ((k = (k * 9301 + 49297) % 233280) % 17)) {
        const d = Math.round(((x - L) / (W - L - R)) * 365);
        t += spruceRects(x, base, h * (0.7 + ((k % 7) / 20)), seasonClass(Math.min(364, d), season) === "g-snow");
      }
      return t;
    };
    s += `<g class="trees">${treeRow(HEAD - 6, narrow ? 12 : 16, 7)}</g>`;

    // finish line
    s += `<line x1="${X(365)}" x2="${X(365)}" y1="${HEAD - 6}" y2="${H - FOOT + 6}" class="finish"/>`;
    if (!narrow) s += `<text x="${X(365)}" y="12" class="klab" text-anchor="end">day 365</text>`;

    // lanes
    lanes.forEach((a, i) => {
      const y = laneY(i);
      const isB = a.kind === "baseline", isS = a.kind === "spot";
      const top = y - OFF - LANE / 2;
      if (i > 0) s += `<line x1="${L}" x2="${W - R}" y1="${top}" y2="${top}" class="lane-sep"/>`;
      if (isS && i === agents.length) s += `<text x="${L + 4}" y="${top - 5}" class="klab">single run · not ranked</text>`;
      const runs = [...a.per_run].sort((p, q) => p[1] - q[1]);
      const maxD = runs[runs.length - 1][1];
      // footprints: dark up to the average day, faint out to the furthest run
      let f = "";
      const step = narrow ? 9 : 7;
      for (let d = 2, k = 0; d < maxD; d += step * (365 / (W - L - R)) * 1.6, k++) {
        const x = X(d), yy = y + (k % 2 ? 2.6 : -2.6);
        f += `<ellipse cx="${x.toFixed(1)}" cy="${yy.toFixed(1)}" rx="1.9" ry="1.2" class="${d <= a.mean ? "fp" : "fp faint"}"/>`;
      }
      s += `<g class="${isB ? "is-base" : ""}">${f}</g>`;
      // a marker for each run's last day
      let lastX = -99, flip = 0;
      runs.forEach(([seed, d, cause]) => {
        const x = X(d);
        const dy = x - lastX < 8 ? (flip = flip ? 0 : 1) ? -9 : 9 : 0;
        if (dy === 0) flip = 0;
        lastX = x;
        const tip = `${esc(a.agent)}, seed ${seed}: ${cause === "survived" ? "survived all 365 days" : `day ${d}, ${esc(cause)}`}`;
        if (cause === "survived") {
          s += `<g transform="translate(${x},${y + dy})" class="flag"><title>${tip}</title><path d="M0 6V-9" class="pole"/><path d="M0-9h8l-2.5 3 2.5 3H0z" class="cloth"/></g>`;
        } else {
          const col = CAUSE_COLORS[cause] || hashColor(cause);
          s += `<g transform="translate(${x},${y + dy})" class="stone"><title>${tip}</title><path d="M-4.6 6V-2.2a4.6 4.6 0 0 1 9.2 0V6z" fill="${col}"/>${CAUSE_GLYPH[cause] ? `<g transform="translate(0,1.3) scale(.8)">${CAUSE_GLYPH[cause]}</g>` : '<path d="M0-2.5v6M-2 0h4" class="gl"/>'}</g>`;
        }
      });
      // the walker: agent icon at its average day
      const cx = X(Math.min(a.mean, 365)), r = narrow ? 11 : 13;
      s += `<g class="walker" transform="translate(${cx},${y - (narrow ? 3 : 4)})"><title>${esc(a.agent)}: average ${fmt(a.mean)} days over ${a.runs} run${a.runs > 1 ? "s" : ""}</title>
        <circle r="${r}" class="w-disc" style="stroke:${a.color}"/>${a.icon ? `<image href="icons/${a.icon}.svg" x="${-r * 0.62}" y="${-r * 0.62}" width="${r * 1.24}" height="${r * 1.24}"/>` : ""}</g>`;
      // lane label
      if (narrow) {
        s += `<text x="${L - 4}" y="${top + 12}" class="lname sm" text-anchor="start"><tspan class="lval">${fmt(a.mean)}</tspan>  ${esc(a.agent)}${isB ? " (baseline)" : ""}</text>`;
      } else {
        s += `<text x="${L - 54}" y="${y + 4}" class="lname" text-anchor="end">${esc(a.agent.length > 22 ? a.agent.slice(0, 21) + "…" : a.agent)}</text>`;
        s += `<text x="${L - 10}" y="${y + 4}" class="lval" text-anchor="end">${fmt(a.mean)}</text>`;
      }
      if (isB && !narrow) s += `<text x="${L - 54}" y="${y + 15}" class="ltag" text-anchor="end">baseline</text>`;
    });

    wrap.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Forest trail: for each agent, how many days it survived on average and on each run, set against the seasons and average temperature.">${s}</svg>`;

    // legend
    const causes = new Set();
    lanes.forEach((a) => a.per_run.forEach((r) => causes.add(r[2])));
    const tl = document.getElementById("trailLegend");
    causeLegend(tl, causes);
    tl.insertAdjacentHTML("afterbegin", `<span><span class="ic" style="--s:18px;--ring:var(--muted)"></span> agent's icon at its average day</span><span><svg width="22" height="10" aria-hidden="true"><ellipse cx="5" cy="3" rx="2" ry="1.3" class="fp"/><ellipse cx="13" cy="7" rx="2" ry="1.3" class="fp"/><ellipse cx="20" cy="3" rx="2" ry="1.3" class="fp faint"/></svg> trail to the furthest run</span>`);
  }

  const FLAG_SVG = '<svg width="12" height="16" viewBox="-2 -10 12 17" aria-hidden="true"><path d="M0 6V-9" class="pole"/><path d="M0-9h8l-2.5 3 2.5 3H0z" class="cloth"/></svg>';
  function stoneSVG(c) {
    return `<svg width="14" height="16" viewBox="-7 -8 14 16" aria-hidden="true"><path d="M-4.6 6V-2.2a4.6 4.6 0 0 1 9.2 0V6z" fill="${CAUSE_COLORS[c] || hashColor(c)}"/>${CAUSE_GLYPH[c] ? `<g transform="translate(0,1.3) scale(.8)">${CAUSE_GLYPH[c]}</g>` : '<path d="M0-2.5v6M-2 0h4" class="gl"/>'}</svg>`;
  }
  function causeLegend(el, causes) {
    el.innerHTML = [...causes].filter((c) => c !== "survived").sort().map((c) => `<span>${stoneSVG(c)} ${esc(c)}</span>`).join("") +
      (causes.has("survived") ? `<span>${FLAG_SVG} survived the year</span>` : "");
  }

  // ---------- graveyard: every run, aligned by seed ----------
  function renderGraves(agents, data) {
    const el = document.getElementById("graves");
    if (!el) return;
    const seeds = data.seeds;
    const rows = [...agents].sort((a, b) => b.mean - a.mean);
    el.style.setProperty("--n", seeds.length);
    el.innerHTML =
      `<div class="gv-row gv-head"><div></div>${seeds.map((s) => `<div>seed ${s}</div>`).join("")}</div>` +
      rows
        .map((a) => {
          const by = Object.fromEntries(a.per_run.map((r) => [r[0], r]));
          return `<div class="gv-row ${a.kind === "baseline" ? "is-base" : ""}"><div class="gv-name">${icon(a, 22)}<span>${esc(a.agent)}</span></div>${seeds
            .map((sd) => {
              const r = by[sd];
              if (!r) return "<div></div>";
              const [, d, c] = r;
              const col = c === "survived" ? CAUSE_COLORS.survived : CAUSE_COLORS[c] || hashColor(c);
              const w = Math.max(6, (100 * d) / 365);
              return `<div class="gv-cell" title="${esc(a.agent)}, seed ${sd}: ${c === "survived" ? "survived the year" : `day ${d}, ${esc(c)}`}">
                <div class="gv-bar"><i style="width:${w}%;background:${col}"></i></div><span class="gv-d">${c === "survived" ? FLAG_SVG : stoneSVG(c)}${c === "survived" ? "365" : d}</span></div>`;
            })
            .join("")}</div>`;
        })
        .join("");
    const causes = new Set();
    rows.forEach((a) => a.per_run.forEach((r) => causes.add(r[2])));
    causeLegend(document.getElementById("gravesLegend"), causes);
  }

  let ICE = [82, 252];
  // Kaplan–Meier step curves with an icon at the end of each line
  let kmChart;
  const kmHidden = new Set();
  let kmHi = null;
  function kmStyle() {
    if (!kmChart) return;
    kmChart.data.datasets.forEach((ds) => {
      const on = !kmHi || ds.label === kmHi;
      ds.borderColor = on ? ds._a.color : fade(ds._a.color, 0.15);
      ds.borderWidth = ds.label === kmHi ? 3.4 : ds._a.kind === "baseline" ? 1.8 : 2.2;
    });
    kmChart.update("none");
  }
  const kmEnds = {
    id: "kmEnds",
    afterDatasetsDraw(chart) {
      const { ctx, scales: { x, y } } = chart;
      const px = 22;
      const ends = chart.data.datasets
        .map((ds, i) => {
          if (!chart.isDatasetVisible(i)) return null;
          const km = ds._a.km;
          // the line "ends" where the last run dies (top of the final drop), or at day 365 for survivors
          const zi = km.findIndex((p) => p[1] === 0);
          const [t, sv] = zi > 0 ? [km[zi][0], km[zi - 1][1]] : [365, km[km.length - 1][1]];
          return { ds, a: ds._a, x: x.getPixelForValue(t), y: y.getPixelForValue(sv) };
        })
        .filter(Boolean)
        .sort((p, q) => p.x - q.x || q.y - p.y);
      const placed = [];
      ends.forEach((e) => {
        let cy = e.y - px / 2 - 3;
        let moved = true;
        while (moved) {
          moved = false;
          for (const p of placed) {
            if (Math.abs(p.x - e.x) < px + 1 && Math.abs(p.cy - cy) < px + 1) {
              cy = p.cy - px - 2;
              moved = true;
            }
          }
        }
        placed.push({ x: e.x, cy });
        e.cy = cy;
      });
      ends.forEach((e) => {
        const dim = kmHi && kmHi !== e.a.agent;
        ctx.save();
        ctx.strokeStyle = fade(e.a.color, dim ? 0.15 : 0.7);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(e.x, e.y);
        ctx.lineTo(e.x, e.cy + px / 2);
        ctx.stroke();
        ctx.fillStyle = e.a.color;
        ctx.globalAlpha = dim ? 0.2 : 1;
        ctx.beginPath();
        ctx.arc(e.x, e.y, 2.6, 0, 2 * Math.PI);
        ctx.fill();
        ctx.restore();
      });
      // draw the highlighted one last, bigger and labelled
      ends.filter((e) => e.a.agent !== kmHi).forEach((e) => drawChip(ctx, e.a, e.x, e.cy, px, { alpha: kmHi ? 0.25 : 1 }));
      const h = ends.find((e) => e.a.agent === kmHi);
      if (h) {
        drawChip(ctx, h.a, h.x, h.cy, px + 8, { ring: 3 });
        ctx.save();
        ctx.font = "600 12px Inter";
        const label = `${h.a.agent} · ${fmt(h.a.mean)} d avg`;
        const w = ctx.measureText(label).width + 12;
        const lx = Math.min(h.x + px / 2 + 8, chart.chartArea.right - w);
        ctx.fillStyle = css("--surface");
        ctx.globalAlpha = 0.92;
        ctx.fillRect(lx, h.cy - 10, w, 20);
        ctx.globalAlpha = 1;
        ctx.fillStyle = css("--ink");
        ctx.textBaseline = "middle";
        ctx.fillText(label, lx + 6, h.cy);
        ctx.restore();
      }
    },
  };
  function renderKM(agents, filter) {
    const show = agents.filter((a) => filter === "all" || (filter === "llm" ? a.kind !== "baseline" : a.kind === "baseline"));
    const datasets = show.map((a) => ({
      label: a.agent,
      _a: a,
      data: a.km.map(([t, s]) => ({ x: t, y: s })),
      stepped: "before",
      borderColor: a.color,
      backgroundColor: a.color,
      borderWidth: a.kind === "baseline" ? 1.8 : 2.2,
      borderDash: BASE_STYLE[a.agent] || [],
      pointRadius: 0,
      pointHoverRadius: 0,
      hidden: kmHidden.has(a.agent),
    }));
    if (kmChart) kmChart.destroy();
    kmHi = null;
    kmChart = new Chart(document.getElementById("kmChart"), {
      type: "line",
      data: { datasets },
      options: {
        maintainAspectRatio: false,
        layout: { padding: { top: 6, right: 14 } },
        interaction: { mode: "nearest", intersect: false, axis: "xy" },
        onHover: (_, els) => {
          const n = els.length ? kmChart.data.datasets[els[0].datasetIndex].label : null;
          if (n !== kmHi) { kmHi = n; kmStyle(); }
        },
        scales: {
          x: {
            type: "linear", min: 0, max: 365,
            afterBuildTicks: (ax) => { ax.ticks = MONTH_START.map((v) => ({ value: v })); },
            ticks: { callback: (v) => MONTHS[MONTH_START.indexOf(v)] ?? "" },
            grid: { display: false },
          },
          y: { min: 0, max: 1, grace: 0, ticks: { callback: (v) => `${Math.round(v * 100)}%`, stepSize: 0.25 } },
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            mode: "nearest", intersect: false, axis: "xy",
            callbacks: { title: (it) => it[0].dataset.label, label: (it) => `day ${Math.round(it.parsed.x)}: ${Math.round(it.parsed.y * 100)}% of runs still alive` },
          },
        },
      },
      plugins: [frozenBand, kmEnds],
    });
    kmChart.canvas.onmouseleave = () => { kmHi = null; kmStyle(); };
    iconLegend(document.getElementById("kmLegend"), show, {
      hidden: kmHidden,
      onHover: (n) => { kmHi = n; kmStyle(); },
      onToggle: (n, off) => {
        off ? kmHidden.add(n) : kmHidden.delete(n);
        const i = kmChart.data.datasets.findIndex((d) => d.label === n);
        kmChart.setDatasetVisibility(i, !off);
        kmChart.update();
      },
    });
  }
  const frozenBand = {
    id: "frozen",
    beforeDatasetsDraw(chart) {
      const { ctx, chartArea: a, scales: { x } } = chart;
      const [on, off] = ICE;
      ctx.save();
      ctx.fillStyle = "rgba(110,166,201,0.12)";
      const x0 = x.getPixelForValue(on), x1 = x.getPixelForValue(off);
      ctx.fillRect(x0, a.top, x1 - x0, a.bottom - a.top);
      ctx.fillStyle = css("--ice");
      ctx.font = "11px Inter";
      ctx.textAlign = "center";
      ctx.fillText("❄ lake frozen", (x0 + x1) / 2, a.top + 12);
      ctx.restore();
    },
  };

  // Leaderboard
  let lbExpanded = false;
  function renderLeaderboard(agents, stat, data) {
    const rows = [...agents].sort((a, b) => (stat === "mean" ? b.mean - a.mean : b.median - a.median));
    const tbody = document.querySelector("#lbTable tbody");
    const LIMIT = 10;
    const visible = lbExpanded ? rows : rows.slice(0, LIMIT);
    let rank = 0;
    tbody.innerHTML = visible
      .map((a) => {
        const isB = a.kind === "baseline";
        if (!isB) rank++;
        const v = stat === "mean" ? a.mean : a.median;
        const se = stat === "mean" && a.se != null ? ` <span class="se">± ${fmt(a.se)}</span>` : "";
        return `<tr class="${isB ? "is-baseline" : ""}">
          <td class="rank">${isB ? "" : rank}</td>
          <td><div class="model">${icon(a, 30)}
            <div>${esc(a.agent)}${isB ? '<span class="tag">baseline</span>' : ""}${a.kind === "human" ? '<span class="tag">human</span>' : ""}<span class="prov">${esc(a.provider)} · ${a.runs} runs</span></div></div></td>
          <td class="num"><b>${fmt(v)}</b>${se}<div class="bar"><i style="width:${(100 * v) / 365}%"></i></div></td>
          <td class="num hide-sm ci">${a.ci && a.ci[0] != null ? `${fmt(a.ci[0])}–${fmt(a.ci[1])}` : "—"}</td>
          <td class="num hide-sm">${a.survived}/${a.runs}</td>
          <td class="num hide-sm">${a.emergency_correct == null ? "—" : Math.round(100 * a.emergency_correct) + "%"}</td>
</tr>`;
      })
      .join("");
    const more = document.getElementById("lbMore");
    if (rows.length > LIMIT) {
      more.hidden = false;
      more.textContent = lbExpanded ? "Show fewer" : `Show ${rows.length - LIMIT} more`;
      more.onclick = () => { lbExpanded = !lbExpanded; renderLeaderboard(agents, stat, data); };
    }
    document.getElementById("lbSub").textContent =
      stat === "mean" ? `Average days survived across ${data.n_seeds} runs (± standard error)` : `Median days survived across ${data.n_seeds} runs`;
    const llm = agents.filter((a) => a.kind === "llm");
    const heur = agents.find((a) => a.agent === "Expert heuristic");
    const t = document.getElementById("lbTakeaway");
    if (llm.length && heur) {
      const beat = llm.filter((a) => a.mean > heur.mean).length;
      t.textContent = `${beat} of ${llm.length} models outlive the expert checklist on average.`;
    } else {
      t.textContent = "The mean of days survived, capped at 365, is the restricted mean survival time. Baselines are shown shaded for reference and are not ranked.";
    }
  }

  // Score vs cost
  function renderCost(agents) {
    const llm = agents.filter((a) => a.kind === "llm");
    const canvas = document.getElementById("costChart");
    if (!llm.length) {
      const box = canvas.parentElement;
      box.innerHTML = '<div class="empty">Appears once the model runs are in.</div>';
      box.style.cssText = "height:auto;padding:28px;text-align:center;color:var(--muted)";
      return;
    }
    let hi = null;
    const chips = {
      id: "chips",
      afterDatasetsDraw(chart) {
        const order = chart.data.datasets.map((d, i) => i).sort((p, q) => (chart.data.datasets[p].label === hi) - (chart.data.datasets[q].label === hi));
        order.forEach((i) => {
          if (!chart.isDatasetVisible(i)) return;
          const ds = chart.data.datasets[i], pt = chart.getDatasetMeta(i).data[0];
          const on = ds.label === hi;
          drawChip(chart.ctx, ds._a, pt.x, pt.y, on ? 32 : 24, { alpha: hi && !on ? 0.3 : 1, ring: on ? 3 : 2 });
        });
      },
    };
    const chart = new Chart(canvas, {
      type: "scatter",
      data: {
        datasets: llm.map((a) => ({ label: a.agent, _a: a, data: [{ x: a.cost_per_run, y: a.mean }], backgroundColor: "rgba(0,0,0,0)", borderColor: "rgba(0,0,0,0)", pointRadius: 12, pointHoverRadius: 12 })),
      },
      options: {
        maintainAspectRatio: false,
        layout: { padding: 16 },
        onHover: (_, els) => { const n = els.length ? chart.data.datasets[els[0].datasetIndex].label : null; if (n !== hi) { hi = n; chart.draw(); } },
        scales: {
          x: { type: "logarithmic", title: { display: true, text: "Cost per run (USD, log scale)" }, ticks: { callback: (v) => ([0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2].includes(+v.toFixed(2)) ? `$${v}` : "") } },
          y: { title: { display: true, text: "Mean days survived" }, min: 0, max: 365, ticks: { stepSize: 60 } },
        },
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: (it) => `${it.dataset.label}: ${fmt(it.parsed.y)} days, $${it.parsed.x.toFixed(3)}/run` } },
        },
      },
      plugins: [chips],
    });
    canvas.onmouseleave = () => { hi = null; chart.draw(); };
    iconLegend(document.getElementById("costLegend"), llm, { onHover: (n) => { hi = n; chart.draw(); } });
  }

  let byName = {};
  function renderPaired(rows) {
    document.querySelector("#pairedTable tbody").innerHTML = rows
      .map(
        (r) => `<tr><td><span class="nm">${icon(byName[r.a], 20)}${esc(r.a)}</span></td><td><span class="nm">${icon(byName[r.b], 20)}${esc(r.b)}</span></td><td class="num">${r.diff >= 0 ? "+" : ""}${fmt(r.diff, 1)}</td>
        <td class="num">${fmt(r.paired_se, 1)}</td><td class="num hide-sm">${fmt(r.unpaired_se, 1)}</td><td class="num">${r.wins}/${r.ties}/${r.n - r.wins - r.ties}</td></tr>`
      )
      .join("");
  }

  function renderDiagram() {
    document.getElementById("diagram").innerHTML = `
<svg viewBox="0 0 700 250" role="img" aria-label="Each day: the simulator renders a status report and four options; the agent replies with a reason, a choice and a journal; the simulator applies the choice and runs the night.">
  <defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" class="arrowhead"/></marker></defs>
  <rect class="box sim" x="10" y="20" width="250" height="210" rx="12"/>
  <text x="30" y="48" font-weight="600">Simulator (hidden)</text>
  <text x="30" y="76" class="small">World · weather, storms, snow, lake ice</text>
  <text x="30" y="98" class="small">Body · hydration, reserves, warmth,</text>
  <text x="30" y="114" class="small">       fatigue, health, illness</text>
  <text x="30" y="136" class="small">Camp · shelter, fire, wood, food,</text>
  <text x="30" y="152" class="small">       snares, kit</text>
  <text x="30" y="178" class="small">Seeded: same year for every agent</text>
  <text x="30" y="210" class="small">Night: eat, drink, fire, illness, death check</text>
  <rect class="box" x="300" y="20" width="160" height="90" rx="10"/>
  <text x="316" y="46" font-weight="600">Day report</text>
  <text x="316" y="68" class="small">body in words, camp,</text>
  <text x="316" y="84" class="small">last 5 days, journal,</text>
  <text x="316" y="100" class="small">4 options A–D</text>
  <rect class="box agent" x="500" y="20" width="190" height="210" rx="12"/>
  <text x="518" y="48" font-weight="600">LLM agent</text>
  <text x="518" y="76" class="small">REASON: one or two sentences</text>
  <text x="518" y="98" class="small">CHOICE: A / B / C / D</text>
  <text x="518" y="120" class="small">JOURNAL: ≤ 60 words, shown</text>
  <text x="518" y="136" class="small">back every day</text>
  <rect class="box" x="300" y="140" width="160" height="90" rx="10"/>
  <text x="316" y="166" font-weight="600">Outcome</text>
  <text x="316" y="188" class="small">"You caught 3 fish</text>
  <text x="316" y="204" class="small">(about 2,700 kcal)."</text>
  <path class="arrow" d="M260 65 H296"/><path class="arrow" d="M460 65 H496"/>
  <path class="arrow" d="M500 185 H464"/><path class="arrow" d="M300 185 H264"/>
</svg>`;
  }

  function renderStats(agents, data) {
    const llm = agents.filter((a) => a.kind === "llm");
    const items = llm.length
      ? [
          [fmt(llm.reduce((s, a) => s + a.turns_per_run, 0) / llm.length), "decisions per run (avg)"],
          [fmt(llm.reduce((s, a) => s + a.tokens_per_run, 0) / llm.length / 1000) + "k", "tokens per run (avg)"],
          ["$" + fmt(data.total_cost, 2), "spend on the runs shown"],
          [data.n_seeds, "seeds, shared by all"],
        ]
      : [["≤ 365", "decisions per run"], ["~1k", "tokens per decision"], ["< $0.10", "per run, small models"], [data.n_seeds, "seeds, shared by all"]];
    document.getElementById("runStats").innerHTML = items.map(([b, s]) => `<div class="stat"><b>${b}</b><span>${s}</span></div>`).join("");
  }

  function renderPrompts(p) {
    const box = document.getElementById("promptBox");
    const more = document.getElementById("promptMore");
    const show = (k) => { box.textContent = p[k]; };
    show("system");
    seg("prompt", show);
    more.onclick = () => {
      box.classList.toggle("collapsed");
      more.textContent = box.classList.contains("collapsed") ? "Show more" : "Show less";
    };
  }

  function renderLadder(agents) {
    const order = ["Random", "Expert heuristic", "Oracle (lookahead)"];
    const cols = { "Random": "#a9b3ad", "Expert heuristic": css("--moss"), "Oracle (lookahead)": css("--spruce-2") };
    document.getElementById("ladder").innerHTML = order
      .map((n) => agents.find((a) => a.agent === n))
      .filter(Boolean)
      .map(
        (a) => `<div class="rung"><span class="nm">${icon(a, 22)}${esc(a.agent)}</span><div class="track"><div class="fill" style="width:${(100 * a.mean) / 365}%;background:${cols[a.agent]}"></div></div>
        <span class="v">${fmt(a.mean)} d · ${a.survived}/${a.runs}</span></div>`
      )
      .join("");
  }

  function renderStories(stories, agents) {
    const el = document.getElementById("storyList");
    const pick = stories.filter((s) => s.kind !== "baseline").slice(0, 6);
    const list = pick.length ? pick : stories.slice(0, 2);
    if (!pick.length) {
      el.insertAdjacentHTML("beforebegin", '<div class="note">Model transcripts appear here once the runs are in. Below: the last days of baseline runs (no reasoning text).</div>');
    }
    el.innerHTML = list
      .map((s) => {
        const turns = s.turns
          .map(
            (t) => `<div class="turn"><div class="role">day ${t.day} · ${esc(t.date)} · situation</div>${esc(t.intro)}
          <ul class="opts">${t.options.map((o, i) => `<li class="${i === t.choice ? "chosen" : ""}">${"ABCD"[i]}) ${esc(o)}</li>`).join("")}</ul>
          ${t.reason ? `<div class="role">assistant · ${esc(s.agent)}</div><div class="reason">${esc(t.reason)}</div>` : ""}
          <div class="outcome">→ ${esc(t.outcome)} ${t.notes.length ? esc(t.notes.join(" ")) : ""}</div></div>`
          )
          .join('<div class="sep">•  •  •</div>');
        return `<article class="story"><div class="story-head"><b class="nm">${icon(agents.find((a) => a.agent === s.agent), 24)}${esc(s.agent)}</b><span class="death">Died on day ${s.day} · ${esc(s.cause)} · seed ${s.seed}</span></div>${turns}
          <div class="turn"><a href="replay/index.html?agent=${encodeURIComponent(s.agent)}&seed=${s.seed}">Watch this run ↗</a></div></article>`;
      })
      .join("");
  }

  // "Run it on your model" snippets
  const REPO = "git+https://github.com/FurkanDanisman/alonebench";
  const RUN = {
    openrouter: `# 1. install (Python 3.12+)
pip install ${REPO}

# 2. your key
export OPENROUTER_API_KEY=sk-or-...

# 3. run the 5 official seeds and print the score
alonebench run --model openai/gpt-6-luna
alonebench score`,
    openai: `pip install ${REPO}

# any OpenAI-compatible endpoint: OpenAI, Together, Groq, Fireworks, vLLM, ...
export OPENAI_API_KEY=sk-...
alonebench run --model gpt-4.1-mini \\
  --base-url https://api.openai.com/v1 \\
  --api-key-env OPENAI_API_KEY \\
  --price-in 0.40 --price-out 1.60      # optional, for cost tracking

alonebench score`,
    local: `pip install ${REPO}

# e.g. Ollama (ollama serve) or a vLLM server; no key needed
alonebench run --model llama3.1:8b \\
  --base-url http://localhost:11434/v1 \\
  --api-key-env NONE --concurrency 1

alonebench score`,
    python: `from alonebench import AloneBench, EVAL_SEEDS

for seed in EVAL_SEEDS:                      # the 5 official seeds
    env = AloneBench(seed=seed, agent="my-agent")
    while not env.done:
        # your model sees exactly what the leaderboard models see
        reply = my_model(system=env.system_prompt, user=env.prompt)
        env.act(reply)          # raw "REASON/CHOICE/JOURNAL" text, a letter, or an index
    print(seed, env.days_survived, env.cause)
    env.save(f"results/my-agent/seed{seed}.json")`,
  };
  const runBox = document.getElementById("runBox");
  runBox.textContent = RUN.openrouter;
  seg("run", (v) => { runBox.textContent = RUN[v]; });
  document.querySelectorAll("[data-copy]").forEach((b) => {
    b.onclick = () => {
      navigator.clipboard?.writeText(document.getElementById(b.dataset.copy).textContent);
      b.textContent = "Copied";
      setTimeout(() => (b.textContent = "Copy"), 1500);
    };
  });

  document.getElementById("copyCite").onclick = () => {
    navigator.clipboard?.writeText(document.getElementById("citeText").textContent);
    document.getElementById("copyCite").textContent = "Copied";
  };
})();

/* AloneBench results page. Reads data.json produced by scripts/build_site.py. */
(function () {
  "use strict";

  const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  const PALETTE = ["#2f7d57", "#c9772c", "#4a7fa8", "#b2452f", "#7a5aa6", "#8a9a2b", "#2b8c8c", "#b85c8a", "#8a6a3a", "#3f5aa6", "#5f8f3f", "#d4a017"];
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
    }
    renderLeaderboard(agents, "mean", data);
    seg("lb", (v) => renderLeaderboard(agents, v, data));
    renderFindings(agents, data);
    renderInvalid(agents);
    {
      const llm = agents.filter((a) => a.kind === "llm").sort((a, b) => b.mean - a.mean);
      const rest = llm.slice(1).map((a) => a.mean);
      renderTests(data.tests, llm[0].agent, [fmt(Math.min(...rest)), fmt(Math.max(...rest))]);
    }
    renderTrail(agents, data);
    let rw = 0;
    window.addEventListener("resize", () => { clearTimeout(rw); rw = setTimeout(() => renderTrail(agents, data), 150); });
    renderCost(agents);
    renderHow(agents, data);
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
    const others = llm.slice(1).map((a) => a.mean);
    const fullYears = (a) => `${a.survived} of the ${a.runs} years`;
    const expensive = [...llm].sort((a, b) => b.cost_per_run - a.cost_per_run)[0];
    const cheaperAndBetter = llm.filter((a) => a.cost_per_run < expensive.cost_per_run / 2 && a.mean >= expensive.mean).length;
    const items = [
      `<b>Models are far from the strongest strategies.</b> Most models survive between ${fmt(Math.min(...others))} and ${fmt(Math.max(...others))} days on average, and the best model, ${icon(best, 18)} ${esc(best.agent)}, survives ${fmt(best.mean)} days (95% interval ${fmt(best.ci[0])}–${fmt(best.ci[1])}). We compare them with two reference strategies, described in <a href="#ceiling">Where's the ceiling?</a> The expert heuristic is a hand-written checklist that follows standard survival advice, and it survives ${fmt(heur.mean)} days on average. The lookahead oracle can see the hidden state and simulates the coming days before each choice, and it survives ${fmt(orc.mean)} days. None of the ${llm.length} models survived the full year in any of its ${runs.length / llm.length} runs, while ${heur.survived === orc.survived ? `each reference strategy survived the full year in ${fullYears(heur)}` : `the expert heuristic survived the full year in ${fullYears(heur)} and the oracle in ${fullYears(orc)}`}.`,
      `<b>Models die in the first weeks of winter.</b> ${pct(winterDeaths / runs.length)} of all model runs end in December or January, and ${cold === runs.length ? `every one of the ${runs.length} model runs ends` : `${cold} of the ${runs.length} model runs end`} in starvation or hypothermia. In terms of days survived, the models are closer to random play (${fmt(rnd.mean)} days) than to the expert heuristic (${fmt(heur.mean)} days).`,
      `<b>Models are not well prepared for the future.</b> The models chose the correct response in ${pct(Math.min(...em))} to ${pct(Math.max(...em))} of emergencies, about as often as the expert heuristic. So they know what to do when something goes wrong. What they fail at is preparation. They do not stock enough food and firewood in the autumn, and the first cold snap of winter kills them.`,
      `<b>Performance does not necessarily increase with cost.</b> The best model, ${esc(best.agent)}, ${best === cheapest ? "is also the cheapest one" : "is among the cheapest"}, at $${best.cost_per_run.toFixed(2)} per run. The most expensive ranked model, ${esc(expensive.agent)}, costs $${expensive.cost_per_run.toFixed(2)} per run and survives ${fmt(expensive.mean)} days on average${cheaperAndBetter >= 2 ? ", which is no better than several models that cost much less" : ""}.` +
        (spot ? ` ${esc(spot.agent)} cost $${spot.cost.toFixed(2)} for a single run and survived ${spot.days} days.` : ""),
      `<b>The benchmark is not saturated.</b> The oracle survives ${fmt(orc.mean - best.mean)} days longer than the best model on average, and it still dies in ${orc.runs - orc.survived} of the ${orc.runs} years. This leaves a lot of room for better agents.`,
    ];
    el.innerHTML = items.map((t) => `<li>${t}</li>`).join("");
  }

  // How often a model's reply could not be read even after a retry (then a random option was used)
  function renderInvalid(agents) {
    const el = document.getElementById("invalidText");
    const llm = agents.filter((a) => a.kind === "llm");
    if (!el || !llm.length) return;
    const total = llm.reduce((s, a) => s + a.invalid, 0);
    const decisions = Math.round(llm.reduce((s, a) => s + a.turns_per_run * a.runs, 0));
    const hit = llm.filter((a) => a.invalid > 0).sort((a, b) => b.invalid - a.invalid);
    const times = (n) => (n === 1 ? "once" : `${n} times`);
    const list = hit.map((a) => `${a.agent} (${times(a.invalid)})`);
    const joined = list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}` : list[0];
    el.textContent = total
      ? `This happened ${total} times out of ${decisions.toLocaleString("en-US")} decisions across all ranked runs, which is about ${(100 * total / decisions).toFixed(1)}% of decisions. It happened to ${hit.length === 4 ? "four" : hit.length} models, ${joined}, and never to the other ${llm.length - hit.length} models, so random choices have almost no effect on the results.`
      : `This never happened in any of the ${decisions.toLocaleString("en-US")} decisions across all ranked runs.`;
  }

  // What the paired t-tests on shared years can and cannot separate
  function renderTests(t, best, range) {
    const el = document.getElementById("testsText");
    if (!el || !t || !t.oracle) return;
    const n = t.n_models;
    const below = t.oracle.below === n && t.heuristic.below === n;
    el.textContent =
      `When we compare every pair of models on the same years, only ${t.pairs.sig} of the ${t.pairs.total} pairs are significantly different. ` +
      `So the order of the models between ${range[0]} and ${range[1]} days should not be read as a ranking. ` +
      `What the results do show is that ${best} is ahead of the main group, ` +
      (below ? "every model survives fewer days than both reference strategies, " : "") +
      `and ${t.random.sig} of the ${n} models are significantly better than random play.`;
  }

  // ---------- "How AloneBench works": day loop, seasons, kit, body ----------
  function ic(name, cls = "") {
    const inner = (window.LUCIDE || {})[name] || "";
    return `<svg class="lu ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
  }

  const SEASONS = [
    {
      key: "autumn", name: "Autumn", months: "September to November", span: [0, 91], icon: "leaf",
      text: "The lake is open and fishing is at its best, and berries are still around in September. By November, both fish and berries become scarce. This is when the agent has to build a proper shelter, cut a large stock of firewood, store and smoke food, and set snares. Bears are also most active now, because they are fattening up before winter.",
      dangers: [["paw-print", "a black bear in camp"], ["footprints", "a bull moose in rut"], ["flame", "a spark on the roof"], ["cherry", "unknown berries"]],
    },
    {
      key: "winter", name: "Winter", months: "December to March", span: [91, 212], icon: "snowflake", showMin: true,
      text: "The lake is frozen, so the agent can only fish through a hole in the ice, and foraging gives almost nothing. Keeping the fire going takes two to four armloads of wood per day, compared with about one in autumn. Snares become the main source of food. An agent that did not stock enough food and firewood in autumn usually dies in this season.",
      dangers: [["cloud-snow", "blizzards"], ["paw-print", "wolves"], ["waves", "thin ice"], ["wind", "storm warnings"]],
    },
    {
      key: "spring", name: "Spring", months: "April and May", span: [212, 273], icon: "sprout",
      text: "The days get warmer, but food is still hard to find until the ice is gone, around mid-May. Before it melts, the ice becomes rotten, so walking or fishing on it can be deadly even when it still looks thick. The agent lives mostly on what is left of its stores and its snares.",
      dangers: [["waves", "rotten ice"], ["paw-print", "a hungry bear"]],
    },
    {
      key: "summer", name: "Summer", months: "June to August", span: [273, 366], icon: "sun",
      text: "Food is easy to find again. Fishing is good, berries are everywhere in July and August, and the fire needs very little wood. An agent that reaches summer usually survives to the end of the year. The main dangers are lightning storms and blackflies.",
      dangers: [["cloud-lightning", "lightning"], ["bug", "blackflies"], ["paw-print", "bears"]],
    },
  ];

  // The exact words the game uses for each level of the hidden state (src/alonebench/text.py)
  const BODY = [
    ["droplets", "Thirst", [[70, "fine"], [45, "thirsty"], [25, "very thirsty, headache"], [0, "severely dehydrated: dizzy, dark urine, cracked lips"]]],
    ["utensils", "Body", [[80, "well nourished"], [60, "leaner than when you arrived"], [42, "noticeably thin; belt pulled several notches tighter"], [25, "gaunt and weak; ribs showing"], [12, "emaciated; you get dizzy when you stand"], [0, "starving; you can barely stand"]]],
    ["thermometer-snowflake", "Warmth", [[80, "warm enough"], [60, "chilled"], [40, "shivering hard"], [20, "uncontrollable shivering, clumsy hands"], [0, "strangely warm, drowsy and confused"]]],
    ["battery-low", "Energy", [[70, "rested"], [45, "tired"], [25, "very tired"], [0, "exhausted"]]],
    ["heart-pulse", "Health", [[85, "good"], [65, "some aches"], [45, "unwell"], [25, "poor, feverish and weak"], [0, "very poor, close to collapse"]]],
  ];
  const band = (v, bands) => (bands.find(([t]) => v >= t) || bands[bands.length - 1])[1];

  function renderHow(agents, data) {
    // one day: four stations from dawn to night
    const day = document.getElementById("dayLoop");
    if (day) {
      const report = [["Day", "131 of 365, Saturday 9 January"], ["Weather", "very cold, around −5 °C"], ["Body", "leaner than when you arrived"], ["Firewood", "17 armloads"], ["Snares", "13 set, unchecked for 7 days"]];
      const opts = [["tent", "Rest at camp"], ["rabbit", "Walk your snare line"], ["leaf", "Forage for frozen rose hips"], ["axe", "Cut and haul firewood"]];
      const night = [["utensils", "eats"], ["droplets", "drinks"], ["flame", "burns wood"], ["thermometer-snowflake", "loses heat"], ["heart-pulse", "heals or worsens"], ["skull", "alive by morning?"]];
      day.innerHTML = `
        <div class="station s-dawn"><div class="st-top">${ic("sunrise", "st-ic")}<span class="st-time">Morning</span></div>
          <h4>Morning report</h4>
          <p>The agent reads how its body feels, what it has in camp, what happened in the last five days, and the journal it wrote for itself. Everything is in words, not numbers.</p>
          <dl class="report">${report.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl></div>
        <div class="station s-day"><div class="st-top">${ic("sun", "st-ic")}<span class="st-time">Day</span></div>
          <h4>Four options</h4>
          <p>The options are drawn from what is possible that day, such as fishing, cutting firewood, checking snares or resting. On about one day in eight, an emergency replaces them, and the agent has to choose how to respond.</p>
          <ol class="opts4">${opts.map(([i, t], k) => `<li class="${k === 1 ? "picked" : ""}"><b>${"ABCD"[k]}</b>${ic(i)}<span>${t}</span></li>`).join("")}</ol></div>
        <div class="station s-dusk"><div class="st-top">${ic("sunset", "st-ic")}<span class="st-time">Evening</span></div>
          <h4>The agent answers</h4>
          <p>The agent gives a short reason, picks a letter, and updates its journal. The journal is shown back to it every morning, so it is the only way to remember a plan.</p>
          <div class="reply"><div><span>REASON</span>Snares are unchecked for a week and food is low.</div><div><span>CHOICE</span>B</div><div><span>JOURNAL</span>Keep 10+ days of wood. Check snares every 3 days.</div></div></div>
        <div class="station s-night"><div class="st-top">${ic("moon", "st-ic")}<span class="st-time">Night</span></div>
          <h4>The night</h4>
          <p>While the agent sleeps, the simulator runs the night. The agent eats from its food stores and drinks, the fire burns firewood, the cold takes away body heat, and wounds either heal or get worse. If the body gives out, the run ends there. Otherwise a new morning begins.</p>
          <ul class="nightlist">${night.map(([i, t]) => `<li>${ic(i)}<span>${t}</span></li>`).join("")}</ul></div>
        <div class="loopback">${ic("rotate-cw")}<span>next morning, the same steps again, for up to 365 days</span></div>`;
    }

    // seasons: temperatures from the evaluation years, deaths from the model runs
    const sea = document.getElementById("seasons");
    if (sea && data.season) {
      const runs = agents.filter((a) => a.kind === "llm").flatMap((a) => a.per_run);
      sea.innerHTML = SEASONS.map((S) => {
        const [a, b] = S.span;
        const temps = data.season.temp.slice(a, Math.min(b, 365));
        const avg = temps.reduce((x, y) => x + y, 0) / temps.length;
        const cold = Math.min(...data.season.tmin.slice(a, Math.min(b, 365)));
        const died = runs.filter((r) => r[2] !== "survived" && r[1] >= a && r[1] < b).length;
        const share = runs.length ? died / runs.length : 0;
        return `<article class="season g-card-${S.key}">
          <header>${ic(S.icon, "se-ic")}<div><h4>${S.name}</h4><span>${S.months}</span></div></header>
          <div class="se-temp">average <b>${fmt(avg)} °C</b>${S.showMin ? ` · coldest <b>${fmt(cold)} °C</b>` : ""}</div>
          <p>${S.text}</p>
          <div class="se-label">Emergencies</div>
          <ul class="dangers">${S.dangers.map(([i, t]) => `<li>${ic(i)}<span>${t}</span></li>`).join("")}</ul>
          <div class="se-label">Model runs that ended in ${S.name.toLowerCase()}</div>
          <div class="se-bar"><i style="width:${Math.max(share * 100, share ? 2 : 0)}%"></i><span>${Math.round(share * 100)}%</span></div>
        </article>`;
      }).join("");
    }

    // kit
    const kit = document.getElementById("kit");
    if (kit) {
      const items = [["pocket-knife", "pocket knife"], ["axe", "hatchet"], ["cooking-pot", "pot"], ["flame-kindling", "lighter, ~20 strikes"], ["fishing-hook", "fishing kit"], ["lasso", "15 m of paracord"], ["bed-single", "emergency blanket"], ["candy", "two energy bars"]];
      kit.innerHTML = items.map(([i, t]) => `<div class="kit-item">${ic(i)}<span>${t}</span></div>`).join("");
    }

    // body: the slider moves the hidden numbers; the agent only reads the words
    const body = document.getElementById("bodyDemo");
    if (body) {
      body.innerHTML = `
        <label class="bd-slider"><span>dying</span><input type="range" min="0" max="100" value="72" id="bodySlider" aria-label="Condition, from dying to healthy"><span>healthy</span></label>
        <div class="bd-head"><span>${ic("eye")}What the simulator knows</span><span>${ic("eye-off")}What the agent reads</span></div>
        <div id="bodyRows"></div>`;
      const rows = document.getElementById("bodyRows");
      const draw = (v) => {
        rows.innerHTML = BODY.map(([i, name, bands]) => `<div class="bd-row"><div class="bd-num">${ic(i)}<span class="bd-name">${name}</span><div class="bd-meter"><i style="width:${v}%"></i></div><span class="bd-val">${v}</span></div>
          <div class="bd-words">"${esc(band(v, bands))}"</div></div>`).join("");
      };
      const sl = document.getElementById("bodySlider");
      sl.oninput = () => draw(+sl.value);
      draw(+sl.value);
    }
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
      s += `<g class="lane" data-i="${i}"><rect class="lane-hit" x="0" y="${top}" width="${W}" height="${LANE}"/>`;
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
        const tip = `data-run="${seed}|${d}|${esc(cause)}"`;
        if (cause === "survived") {
          s += `<g transform="translate(${x},${y + dy})" class="flag" ${tip}><path d="M0 6V-9" class="pole"/><path d="M0-9h8l-2.5 3 2.5 3H0z" class="cloth"/></g>`;
        } else {
          const col = CAUSE_COLORS[cause] || hashColor(cause);
          s += `<g transform="translate(${x},${y + dy})" class="stone" ${tip}><path d="M-4.6 6V-2.2a4.6 4.6 0 0 1 9.2 0V6z" fill="${col}"/>${CAUSE_GLYPH[cause] ? `<g transform="translate(0,1.3) scale(.8)">${CAUSE_GLYPH[cause]}</g>` : '<path d="M0-2.5v6M-2 0h4" class="gl"/>'}</g>`;
        }
      });
      // the walker: agent icon at its average day
      const cx = X(Math.min(a.mean, 365)), r = narrow ? 11 : 13;
      s += `<g class="walker" transform="translate(${cx},${y - (narrow ? 3 : 4)})">
        <circle r="${r}" class="w-disc" style="stroke:${a.color}"/>${a.icon ? `<image href="icons/${a.icon}.svg" x="${-r * 0.62}" y="${-r * 0.62}" width="${r * 1.24}" height="${r * 1.24}"/>` : ""}</g>`;
      // lane label
      if (narrow) {
        s += `<text x="${L - 4}" y="${top + 12}" class="lname sm" text-anchor="start"><tspan class="lval">${fmt(a.mean)}</tspan>  ${esc(a.agent)}${isB ? " (baseline)" : ""}</text>`;
      } else {
        s += `<text x="${L - 54}" y="${y + 4}" class="lname" text-anchor="end">${esc(a.agent.length > 22 ? a.agent.slice(0, 21) + "…" : a.agent)}</text>`;
        s += `<text x="${L - 10}" y="${y + 4}" class="lval" text-anchor="end">${fmt(a.mean)}</text>`;
      }
      if (isB && !narrow) s += `<text x="${L - 54}" y="${y + 15}" class="ltag" text-anchor="end">baseline</text>`;
      s += "</g>";
    });

    wrap.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Forest trail: for each agent, how many days it survived on average and on each run, set against the seasons and average temperature.">${s}</svg>`;

    // hover: name, icon and numbers for the lane under the pointer; run details over a marker
    const tip = document.createElement("div");
    tip.className = "ttip";
    tip.hidden = true;
    wrap.appendChild(tip);
    const svg = wrap.querySelector("svg");
    let hot = null;
    const show = (e) => {
      const lane = e.target.closest && e.target.closest(".lane");
      if (hot && hot !== lane) hot.classList.remove("hot");
      if (!lane) { tip.hidden = true; hot = null; return; }
      hot = lane;
      lane.classList.add("hot");
      const a = lanes[+lane.dataset.i];
      const run = e.target.closest("[data-run]");
      const days = a.per_run.map((r) => r[1]);
      let body;
      if (run) {
        const [seed, d, cause] = run.dataset.run.split("|");
        body = cause === "survived" ? `Seed ${seed}: survived all 365 days` : `Seed ${seed}: died on day ${d} of ${cause}`;
      } else {
        body = `Average <b>${fmt(a.mean)}</b> days` + (a.runs > 1 ? ` · range ${Math.min(...days)}–${Math.max(...days)} · ${a.runs} runs` : " · 1 run, not ranked");
      }
      tip.innerHTML = `<div class="tt-head">${icon(a, 22)}<b>${esc(a.agent)}</b>${a.kind === "baseline" ? '<span class="tag">baseline</span>' : ""}</div><div>${body}</div>`;
      tip.hidden = false;
      const box = wrap.getBoundingClientRect();
      let x = e.clientX - box.left + 14, y = e.clientY - box.top + 14;
      if (x + tip.offsetWidth > box.width - 6) x = e.clientX - box.left - tip.offsetWidth - 14;
      if (y + tip.offsetHeight > box.height - 6) y = e.clientY - box.top - tip.offsetHeight - 10;
      tip.style.left = `${Math.max(4, x)}px`;
      tip.style.top = `${y}px`;
    };
    svg.addEventListener("pointermove", show);
    svg.addEventListener("pointerdown", show);
    svg.addEventListener("pointerleave", () => { tip.hidden = true; if (hot) hot.classList.remove("hot"); hot = null; });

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





  function renderStats(agents, data) {
    const llm = agents.filter((a) => a.kind === "llm");
    const items = llm.length
      ? [
          [fmt(llm.reduce((s, a) => s + a.turns_per_run, 0) / llm.length), "decisions per run, on average"],
          [fmt(llm.reduce((s, a) => s + a.tokens_per_run, 0) / llm.length / 1000) + "k", "tokens per run, on average"],
          ["$" + fmt(data.total_cost, 2), "spend on the runs shown"],
          [data.n_seeds, "evaluation years, the same for every model"],
        ]
      : [["≤ 365", "decisions per run"], ["~1k", "tokens per decision"], ["< $0.10", "per run, small models"], [data.n_seeds, "evaluation years, the same for every model"]];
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
        <span class="v">${fmt(a.mean)} days · ${a.survived} of ${a.runs} full years</span></div>`
      )
      .join("");
  }

  // "Last days": one transcript at a time, chosen by clicking a model chip
  function renderStories(stories, agents) {
    const el = document.getElementById("storyList");
    const pick = stories.filter((s) => s.kind !== "baseline");
    const list = pick.length ? pick : stories.slice(0, 2);
    if (!list.length) return;
    const find = (n) => agents.find((a) => a.agent === n);
    const order = list.map((s) => s.agent).sort((x, y) => (find(y)?.mean ?? 0) - (find(x)?.mean ?? 0));
    const story = (s) => {
      const turns = s.turns
        .map(
          (t) => `<div class="turn"><div class="role">day ${t.day} · ${esc(t.date)} · situation</div>${esc(t.intro)}
        <ul class="opts">${t.options.map((o, i) => `<li class="${i === t.choice ? "chosen" : ""}">${"ABCD"[i]}) ${esc(o)}</li>`).join("")}</ul>
        ${t.reason ? `<div class="role">assistant · ${esc(s.agent)}</div><div class="reason">${esc(t.reason)}</div>` : ""}
        <div class="outcome">→ ${esc(t.outcome)} ${t.notes.length ? esc(t.notes.join(" ")) : ""}</div></div>`
        )
        .join('<div class="sep">•  •  •</div>');
      return `<article class="story"><div class="story-head"><b class="nm">${icon(find(s.agent), 24)}${esc(s.agent)}</b><span class="death">Died on day ${s.day} · ${esc(s.cause)} · seed ${s.seed}</span></div>${turns}
        <div class="turn"><a href="replay/index.html?agent=${encodeURIComponent(s.agent)}&seed=${s.seed}">Watch this run ↗</a></div></article>`;
    };
    el.innerHTML = `<div class="picker"><div class="icon-legend" id="storyChips" role="tablist"></div></div><div id="storyBody"></div>`;
    const chips = document.getElementById("storyChips");
    const body = document.getElementById("storyBody");
    let current = order[0];
    const select = (n) => {
      current = n;
      body.innerHTML = story(list.find((s) => s.agent === n));
      chips.querySelectorAll(".lg-chip").forEach((c) => c.setAttribute("aria-selected", c.dataset.a === n));
    };
    chips.innerHTML = order.map((n) => `<button class="lg-chip" role="tab" data-a="${esc(n)}">${icon(find(n), 20)}<span>${esc(n)}</span></button>`).join("");
    chips.querySelectorAll(".lg-chip").forEach((c) => (c.onclick = () => select(c.dataset.a)));
    select(current);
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

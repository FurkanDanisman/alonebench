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
    renderCauses(agents);
    renderCost(agents);
    renderPaired(data.paired);
    renderDiagram();
    renderStats(agents, data);
    renderPrompts(data.prompts);
    renderLadder(agents);
    renderStories(data.stories, agents);
    renderSpotlight(data.spotlight || []);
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
          <div class="spot-head"><span class="tag">1 run · not ranked</span><b>${esc(s.agent)}</b></div>
          <div class="spot-num"><span>${s.days}</span> days <small>· died of ${esc(s.cause)} · seed ${s.seed} · $${s.cost.toFixed(2)}</small></div>
          <p>On seed ${s.seed}, ${cmp.join("; ")}. One run can't support a ranking, so it is shown here instead of in the table.</p>
        </div>`;
      })
      .join("");
  }

  // Kaplan–Meier step curves
  let kmChart;
  function renderKM(agents, filter) {
    const show = agents.filter((a) => filter === "all" || (filter === "llm" ? a.kind !== "baseline" : a.kind === "baseline"));
    const datasets = show.map((a) => ({
      label: a.agent,
      data: a.km.map(([t, s]) => ({ x: t, y: s })),
      stepped: "before",
      borderColor: a.color,
      backgroundColor: a.color,
      borderWidth: a.kind === "baseline" ? 1.8 : 2.4,
      borderDash: BASE_STYLE[a.agent] || [],
      pointRadius: 0,
      pointHoverRadius: 4,
    }));
    if (kmChart) kmChart.destroy();
    kmChart = new Chart(document.getElementById("kmChart"), {
      type: "line",
      data: { datasets },
      options: {
        maintainAspectRatio: false,
        interaction: { mode: "nearest", intersect: false, axis: "x" },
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
          legend: { position: "bottom", labels: { boxWidth: 18, boxHeight: 2, usePointStyle: false, font: { size: 11 } } },
          tooltip: { callbacks: { title: (it) => `Day ${it[0].parsed.x}`, label: (it) => `${it.dataset.label}: ${Math.round(it.parsed.y * 100)}% alive` } },
        },
      },
      plugins: [frozenBand],
    });
  }
  const frozenBand = {
    id: "frozen",
    beforeDatasetsDraw(chart) {
      const { ctx, chartArea: a, scales: { x } } = chart;
      ctx.save();
      ctx.fillStyle = "rgba(110,166,201,0.12)";
      const x0 = x.getPixelForValue(75), x1 = x.getPixelForValue(250);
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
        const initial = a.provider[0];
        return `<tr class="${isB ? "is-baseline" : ""}">
          <td class="rank">${isB ? "" : rank}</td>
          <td><div class="model"><span class="badge" style="background:${isB ? "#8a958f" : hashColor(a.provider)}">${esc(initial)}</span>
            <div>${esc(a.agent)}${isB ? '<span class="tag">baseline</span>' : ""}${a.kind === "human" ? '<span class="tag">human</span>' : ""}<span class="prov">${esc(a.provider)} · ${a.runs} runs</span></div></div></td>
          <td class="num"><b>${fmt(v)}</b>${se}<div class="bar"><i style="width:${(100 * v) / 365}%"></i></div></td>
          <td class="num hide-sm">${a.survived}/${a.runs}</td>
          <td class="hide-sm">${esc(a.top_cause || "—")}</td></tr>`;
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
      t.textContent = `${beat} of ${llm.length} models outlive the expert checklist on average. The mean of days survived, capped at 365, is the restricted mean survival time.`;
    } else {
      t.textContent = "The mean of days survived, capped at 365, is the restricted mean survival time. Baselines are shown shaded for reference and are not ranked.";
    }
  }

  // Causes of death: horizontal stacked bars
  function renderCauses(agents) {
    const causes = new Set();
    agents.forEach((a) => Object.keys(a.causes).forEach((c) => causes.add(c)));
    const list = ["survived", ...[...causes].sort()];
    const labels = agents.map((a) => a.agent);
    const datasets = list.map((c) => ({
      label: c,
      data: agents.map((a) => (c === "survived" ? a.survived : a.causes[c] || 0) / a.runs),
      backgroundColor: CAUSE_COLORS[c] || hashColor(c),
      borderColor: css("--surface"),
      borderWidth: 1,
    }));
    document.getElementById("causesWrap").style.height = `${Math.max(240, 46 * agents.length + 90)}px`;
    new Chart(document.getElementById("causesChart"), {
      type: "bar",
      data: { labels, datasets },
      options: {
        indexAxis: "y",
        maintainAspectRatio: false,
        scales: { x: { stacked: true, max: 1, ticks: { callback: (v) => `${v * 100}%` } }, y: { stacked: true, grid: { display: false } } },
        plugins: {
          legend: { position: "bottom", labels: { boxWidth: 12, font: { size: 11 } } },
          tooltip: { callbacks: { label: (it) => `${it.dataset.label}: ${Math.round(it.parsed.x * 100)}%` } },
        },
      },
    });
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
    new Chart(canvas, {
      type: "scatter",
      data: {
        datasets: llm.map((a) => ({ label: a.agent, data: [{ x: a.cost_per_run, y: a.mean }], backgroundColor: a.color, pointRadius: 7, pointHoverRadius: 9 })),
      },
      options: {
        maintainAspectRatio: false,
        scales: {
          x: { title: { display: true, text: "Cost per run ($)" }, ticks: { callback: (v) => `$${v.toFixed(2)}` } },
          y: { title: { display: true, text: "Mean days survived" }, min: 0, max: 365 },
        },
        plugins: {
          legend: { position: "bottom", labels: { boxWidth: 10, font: { size: 11 } } },
          tooltip: { callbacks: { label: (it) => `${it.dataset.label}: ${fmt(it.parsed.y)} days, $${it.parsed.x.toFixed(3)}/run` } },
        },
      },
    });
  }

  function renderPaired(rows) {
    document.querySelector("#pairedTable tbody").innerHTML = rows
      .map(
        (r) => `<tr><td>${esc(r.a)}</td><td>${esc(r.b)}</td><td class="num">${r.diff >= 0 ? "+" : ""}${fmt(r.diff, 1)}</td>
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
          ["$" + fmt(data.total_cost, 2), "total spend, all runs"],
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
        (a) => `<div class="rung"><span>${esc(a.agent)}</span><div class="track"><div class="fill" style="width:${(100 * a.mean) / 365}%;background:${cols[a.agent]}"></div></div>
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
        return `<article class="story"><div class="story-head"><b>${esc(s.agent)}</b><span class="death">Died on day ${s.day} · ${esc(s.cause)} · seed ${s.seed}</span></div>${turns}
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

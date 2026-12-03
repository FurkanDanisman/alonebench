// AloneBench replay — load and decode replay/data/replays.json
(function () {
  const TB = (window.TB = window.TB || {});
  const DAY_MS = 86400000;

  TB.loadData = async function (url) {
    const res = await fetch(url, { cache: "no-cache" });
    if (!res.ok) throw new Error("Could not load " + url + " (" + res.status + ")");
    const raw = await res.json();
    const S = raw.S;
    const SF = raw.stateFields;
    const decodeState = (a) => {
      const st = {};
      SF.forEach((k, i) => (st[k] = a[i]));
      st.finds = raw.finds.filter((_, i) => st.finds & (1 << i));
      st.conditions = raw.conditions.filter((_, i) => st.conditions & (1 << i));
      st.wet = !!st.wet; st.fire = !!st.fire; st.cache = !!st.cache; st.snowshoes = !!st.snowshoes;
      return st;
    };
    const cache = {};
    const data = {
      agents: raw.agents,
      seeds: raw.seeds,
      agentByKey: Object.fromEntries(raw.agents.map((a) => [a.key, a])),
      has(agent, seed) { return !!(raw.runs[agent] && raw.runs[agent][String(seed)]); },
      seedsFor(agent) { return Object.keys(raw.runs[agent] || {}).map(Number).sort((a, b) => a - b); },
      run(agent, seed) {
        const id = agent + "@" + seed;
        if (cache[id]) return cache[id];
        const r = raw.runs[agent] && raw.runs[agent][String(seed)];
        if (!r) return null;
        const start = Date.parse(r.start + "T12:00:00Z");
        const turns = r.T.map((t, i) => {
          const optText = t[9].map((k) => S[k]);
          const optId = t[10].map((k) => S[k]);
          return {
            i, day: t[0], temp: t[1], precip: t[2], storm: raw.storms[t[3]] || null,
            snow: t[4], ice: t[5], event: t[6] === 1, sit: S[t[7]], intro: S[t[8]],
            options: optText.map((text, j) => ({ id: optId[j], text })),
            choice: t[11], choiceId: optId[t[11]] || "", outcome: S[t[12]],
            notes: t[13].map((k) => S[k]), alive: t[14] === 1, cause: t[15] >= 0 ? S[t[15]] : null,
            state: decodeState(t[16]), reason: t[17] || "",
            date: new Date(start + t[0] * DAY_MS),
          };
        });
        const lastDay = turns[turns.length - 1].day;
        const byDay = [];
        for (const t of turns) (byDay[t.day] = byDay[t.day] || []).push(t);
        // fill gaps defensively
        for (let d = 0; d <= lastDay; d++) if (!byDay[d]) byDay[d] = byDay[d - 1] ? [byDay[d - 1][byDay[d - 1].length - 1]] : [turns[0]];
        const dead = !turns[turns.length - 1].alive;
        const run = {
          agent, seed, info: data.agentByKey[agent], days: r.days, survived: r.survived,
          cause: r.cause || (dead ? turns[turns.length - 1].cause : null), dead,
          turns, byDay, lastDay, start,
        };
        cache[id] = run;
        return run;
      },
    };
    return data;
  };

  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  TB.fmtDate = (d) => `${WD[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  TB.fmtShortDate = (d) => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  TB.dayOfYear = (d) => Math.floor((d - Date.UTC(d.getUTCFullYear(), 0, 1)) / DAY_MS);
  TB.seasonName = function (d, ice) {
    const m = d.getUTCMonth(), dd = d.getUTCDate();
    if (m === 8) return "Early autumn";
    if (m === 9) return "Autumn";
    if (m === 10) return ice > 0 ? "Freeze-up" : "Late autumn";
    if (m === 11 || m === 0 || m === 1) return "Winter";
    if (m === 2) return "Late winter";
    if (m === 3) return "Spring thaw";
    if (m === 4) return ice > 0 ? "Break-up" : "Spring";
    if (m === 5) return "Early summer";
    if (m === 6) return "Summer";
    return dd > 20 ? "Late summer" : "Summer";
  };
})();

// AloneBench replay — the side-view boreal lake scene, vignettes, weather and lighting.
(function () {
  const TB = (window.TB = window.TB || {});
  const A = TB.art;
  const { R, mix, hash, hash2, fbm, noise, clamp, lerp, smooth } = A;

  const WW = 420; // world width (view is 320)
  const X = {
    snares: 24, wood: 50, bush: 66, cabin: 6, cache: 80, woodpile: 96, shelter: 124, home: 148, fire: 160,
    rack: 180, hide: 199, tree: 214, shore: 226, rock: 262, wreck: 290, hole: 334,
  };
  TB.SCENE_X = X;

  // ---------- season palette ----------
  function palette(doy) {
    const P = {};
    // birch leaves
    let dens = 0, c1 = "#4f8a35", c2 = "#6aa344", c3 = "#3d6e2a";
    if (doy >= 128 && doy < 150) { dens = (doy - 128) / 22; c1 = "#9cc95a"; c2 = "#b5d86e"; c3 = "#86b84c"; }
    else if (doy >= 150 && doy < 250) dens = 1;
    else if (doy >= 250 && doy < 263) { const k = (doy - 250) / 13; dens = 1; c1 = mix("#4f8a35", "#e0b52a", k); c2 = mix("#6aa344", "#f2d24a", k); c3 = mix("#3d6e2a", "#d2742a", k); }
    else if (doy >= 263 && doy < 284) { dens = 1 - ((doy - 263) / 21) * 0.35; c1 = "#e8b92e"; c2 = "#f6d84e"; c3 = "#d2742a"; }
    else if (doy >= 284 && doy < 300) { dens = 0.65 * (1 - (doy - 284) / 16); c1 = "#c98a2a"; c2 = "#d9a23a"; c3 = "#a8542a"; }
    P.leaf = { dens, c1, c2, c3 };
    // ground cover
    let grass = "#4f7a34", grass2 = "#3f6a2c", shrub = "#3d6a2e", berry = null;
    if (doy >= 243 && doy < 262) { grass = "#6a7a36"; grass2 = "#55682e"; shrub = "#a8452a"; berry = "#2c3470"; }
    else if (doy >= 262 && doy < 300) { grass = "#857640"; grass2 = "#6d6034"; shrub = "#9a3a26"; }
    else if (doy >= 300 || doy < 120) { grass = "#6b5d3e"; grass2 = "#5a4e34"; shrub = "#5a3a2a"; }
    else if (doy >= 120 && doy < 150) { grass = "#6f8a3c"; grass2 = "#5c7632"; shrub = "#5a7a36"; }
    else if (doy >= 190 && doy < 243) { berry = "#2c3470"; }
    Object.assign(P, { grass, grass2, shrub, berry });
    const winter = doy >= 310 || doy < 100;
    P.spr = winter
      ? { dark: "#14261d", mid: "#1d3527", light: "#2b4a35", trunk: "#3a2a1e" }
      : { dark: "#16301f", mid: "#22432c", light: "#33603c", trunk: "#3f2d1f" };
    P.autumn = doy >= 255 && doy < 295;
    return P;
  }

  // ---------- day light ----------
  function sunTimes(doy) {
    const L = 12.2 + 4.0 * Math.sin((2 * Math.PI * (doy - 80)) / 365);
    return { rise: 12.3 - L / 2, set: 12.3 + L / 2, len: L };
  }
  function sunElev(hour, st) {
    if (hour >= st.rise && hour <= st.set) return Math.sin((Math.PI * (hour - st.rise)) / st.len);
    const d = hour < st.rise ? st.rise - hour : hour - st.set;
    return -Math.min(1, d / 3);
  }

  // ---------- trees (deterministic layout) ----------
  const TREES = (() => {
    const back = [], front = [], fg = [];
    let x = -6;
    while (x < 215) {
      const dense = x < 92;
      const sp = dense ? 6 + hash(x * 1.7) * 5 : 14 + hash(x * 2.3) * 22;
      x += sp;
      if (!dense && (x > 100 && x < 206) && hash(x) < 0.55) continue;
      back.push({ x: Math.round(x), h: Math.round(dense ? 24 + hash(x + 1) * 14 : 18 + hash(x + 2) * 10), birch: hash(x + 3) < 0.35, s: x * 13 });
    }
    for (let x2 = -4; x2 < 88; x2 += 9 + hash(x2 * 3.1) * 8) {
      front.push({ x: Math.round(x2), h: Math.round(30 + hash(x2 + 5) * 22), birch: hash(x2 + 9) < 0.3, s: x2 * 31 + 5 });
    }
    front.push({ x: X.tree, h: 46, birch: false, s: 999, lone: true });
    fg.push({ x: -8, h: 96, s: 1 }, { x: 10, h: 78, s: 2 });
    return { back, front, fg };
  })();

  const layerCache = {};
  function layer(name, W, H) {
    const k = name + W + "x" + H;
    let c = layerCache[k];
    if (!c) {
      c = document.createElement("canvas");
      c.width = W; c.height = H;
      layerCache[k] = c;
    }
    return c;
  }

  // ---------- vignettes ----------
  const MAJOR = new Set(["bear", "moose", "wolves", "lightning", "wildfire", "through_ice", "after_ice"]);
  TB.MAJOR_EVENTS = MAJOR;

  function trip(q, target, actPose, o = {}) {
    const home = X.home;
    const a0 = o.a0 || 0.1, a1 = o.a1 || 0.26, b0 = o.b0 || 0.7, b1 = o.b1 || 0.85;
    if (q < a0) return { x: home - 6, pose: "stand", f: target < home ? -1 : 1 };
    if (q < a1) { const k = (q - a0) / (a1 - a0); return { x: lerp(home - 6, target, smooth(0, 1, k)), pose: "walk", f: target < home ? -1 : 1 }; }
    if (q < b0) return { x: target, pose: actPose, f: o.face || (target < home ? -1 : 1), acting: (q - a1) / (b0 - a1) };
    if (q < b1) { const k = (q - b0) / (b1 - b0); return { x: lerp(target, home, smooth(0, 1, k)), pose: o.carry ? "carry" : "walk", carry: o.carry, f: target < home ? 1 : -1 }; }
    return { x: home, pose: o.evening || "sit", f: 1 };
  }
  const atCamp = (q, pose) => (q < 0.08 ? { x: X.home - 6, pose: "stand", f: 1 } : { x: X.home, pose, f: 1 });
  const hurtRe = /hurt|wound|maul|injur|bit|claw|gore|trampl|kick|broke|fractur|gash/i;

  // Plan what happens in the scene for a turn at progress q. Returns actor description + extras.
  function plan(turn, q, env) {
    const id = turn.choiceId, sit = turn.sit;
    const P = { extras: [], hourAt: null, night: false, flash: 0, shake: 0, overcast: 0 };
    const ext = (fn) => P.extras.push(fn);
    const winter = env.snowPx > 0 || env.doy > 320 || env.doy < 90;
    let a;
    if (!turn.event) {
      switch (id) {
        case "gather_wood": a = trip(q, X.wood, "chop", { carry: "logs" }); break;
        case "shelter": a = trip(q, X.shelter + 6, "build", { a1: 0.18, face: -1 }); break;
        case "fish": {
          a = trip(q, X.rock, "fish", { carry: "fish", face: 1 });
          if (a.pose === "fish") { a.y = -1; a.lineTo = [24, env.WL - (env.G - 1)]; a.catch = a.acting > 0.75 && !/nothing|no fish|caught 0/i.test(turn.outcome); }
          if (env.ice > 0) { a = trip(q, X.hole, "icefish", { carry: "fish", face: 1 }); a.onIce = true; }
          break;
        }
        case "ice_fish": a = trip(q, X.hole, "icefish", { carry: /caught [1-9]|fish \(/i.test(turn.outcome) ? "fish" : null, face: 1 }); a.onIce = true; break;
        case "forage": case "forage_mushrooms":
          a = trip(q, X.bush, "bend", { carry: "basket" });
          a.berry = id === "forage_mushrooms" ? "#d9c7a0" : env.pal.berry || "#7a2a3a";
          if (id === "forage_mushrooms") ext((ctx, cx) => { for (let i = 0; i < 5; i++) { R(ctx, X.bush - 8 + i * 4 - cx, env.gs - 2, 1, 2, "#e9e1c9"); R(ctx, X.bush - 9 + i * 4 - cx, env.gs - 3, 3, 1, i % 2 ? "#b8743a" : "#c9a06a"); } });
          break;
        case "set_snares": a = trip(q, X.snares + 6, "bend", {}); break;
        case "check_snares": a = trip(q, X.snares + 6, "bend", { carry: /hare/i.test(turn.outcome) && !/0 hare|no hare/i.test(turn.outcome) ? "hare" : null }); break;
        case "smoke_food": a = trip(q, X.rack - 4, "kneel", { a0: 0.05, a1: 0.12 });
          ext((ctx, cx, t) => A.smoke(ctx, X.rack + 7 - cx, env.gs - 4, t, env.wind, 1.2, "#c9c4bb")); break;
        case "cache": a = trip(q, X.cache + 14, "build", { face: -1 }); break;
        case "explore": {
          a = trip(q, -40, "walk", { a1: 0.32, b0: 0.6 });
          if (q > 0.6 && q < 0.85) { a.f = 1; }
          break;
        }
        case "grouse": {
          a = trip(q, X.wood + 8, "throw", { carry: /kill|got|bagged|grouse \(/i.test(turn.outcome) ? "bird" : null });
          if (a.pose === "throw") ext((ctx, cx, t) => A.grouse(ctx, X.wood - 6 - cx + (a.acting > 0.5 ? -(a.acting - 0.5) * 60 : 0), env.gs - (a.acting > 0.5 ? (a.acting - 0.5) * 40 : 0), -1, t, a.acting > 0.5));
          break;
        }
        case "idle": a = { x: X.home - 4, pose: "stand", f: 1 }; break;
        case "rest": a = q < 0.08 ? { x: X.home - 6, pose: "stand", f: 1 } : { x: X.shelter + 4, pose: "sleep", f: 1 }; P.zzz = true; break;
        case "tea": a = atCamp(q, "tea"); break;
        case "treat_wound": a = atCamp(q, "craft"); P.bandage = true; break;
        case "cordage": case "sew_furs": case "snowshoes": case "bow_drill": a = atCamp(q, "craft"); break;
        default: a = atCamp(q, "craft");
      }
    } else {
      a = eventPlan(turn, q, env, P, ext, winter);
    }
    P.actor = a;
    return P;
  }

  function eventPlan(turn, q, env, P, ext, winter) {
    const id = turn.choiceId, sit = turn.sit, out = turn.outcome || "";
    const hurt = hurtRe.test(out);
    const g = env.gs;
    let a = atCamp(q, "stand");
    const hurtFlash = (q0) => { if (hurt && q > q0 && q < q0 + 0.08) { P.flash = 0.5; P.flashCol = "#ff2a1a"; P.shake = 2; } };
    switch (sit) {
      case "bear": {
        P.hourAt = 0.62; // late in the day
        let bx = lerp(-20, X.cache + 4, smooth(0.08, 0.42, q));
        let moving = q > 0.08 && q < 0.42, f = 1, rear = false;
        a = { x: X.home - 10, pose: "stand", f: -1 };
        if (id === "big") {
          if (q > 0.42) { a.pose = "big"; rear = q > 0.45 && q < 0.58; }
          if (q > 0.6) { bx = lerp(X.cache + 4, -30, smooth(0.6, 0.9, q)); moving = true; f = -1; }
        } else if (id === "tree") {
          if (q > 0.4) { const k = smooth(0.4, 0.55, q); a = { x: lerp(X.home - 10, X.tree - 2, k), pose: k < 1 ? "run" : "climb", f: 1, y: -Math.round(smooth(0.55, 0.62, q) * 20) }; }
          if (q > 0.5) { bx = lerp(X.cache + 4, X.rack - 4, smooth(0.5, 0.65, q)); moving = q < 0.65; }
          if (q > 0.85) { bx = lerp(X.rack - 4, -30, smooth(0.85, 1, q)); f = -1; moving = true; }
        } else if (id === "dead") {
          if (q > 0.4) a = { x: X.home - 14, pose: "lie", f: -1 };
          if (q > 0.45) { bx = lerp(X.cache + 4, X.home - 24, smooth(0.45, 0.6, q)); moving = q < 0.6; }
          if (q > 0.8) { bx = lerp(X.home - 24, -30, smooth(0.8, 1, q)); f = -1; moving = true; }
          hurtFlash(0.62);
        } else {
          if (q > 0.42) { const k = smooth(0.42, 0.7, q); a = { x: lerp(X.home - 10, X.shore + 10, k), pose: k < 1 ? "run" : "stand", f: 1 }; }
          if (q > 0.6) { bx = lerp(X.cache + 4, X.home, smooth(0.6, 0.8, q)); moving = q < 0.8; }
        }
        if (id !== "dead" && id !== "big") hurtFlash(0.6);
        ext((ctx, cx, t) => A.bear(ctx, bx - cx, g, f, t, moving, rear));
        if (q > 0.36 && q < 0.48) P.exclaim = true;
        return a;
      }
      case "moose": {
        let mx = lerp(WW + 30, X.rack + 30, smooth(0.08, 0.4, q)), f = -1, moving = q > 0.08 && q < 0.4;
        a = { x: X.home, pose: "stand", f: 1 };
        if (q > 0.45 && q < 0.6) { mx = lerp(X.rack + 30, X.home + 16, smooth(0.45, 0.58, q)); moving = true; }
        else if (q >= 0.6) { mx = lerp(X.home + 16, WW + 40, smooth(0.65, 0.95, q)); f = 1; moving = q > 0.65; }
        if (id === "tree") { if (q > 0.42) { const k = smooth(0.42, 0.5, q); a = { x: lerp(X.home, X.tree - 2, k), pose: k < 1 ? "run" : "climb", f: 1, y: -Math.round(smooth(0.5, 0.56, q) * 18) }; } }
        else if (id === "throw") { if (q > 0.4 && q < 0.6) a.pose = "throw"; }
        else if (id === "shout") { if (q > 0.4 && q < 0.6) a.pose = "big"; }
        hurtFlash(0.56);
        ext((ctx, cx, t) => A.moose(ctx, mx - cx, g, f, t, moving));
        if (q > 0.38 && q < 0.48) P.exclaim = true;
        return a;
      }
      case "wolves": {
        P.night = true; P.hourAt = 0.97;
        a = { x: X.home, pose: id === "fire" ? "stand" : "sit", f: -1, torch: id === "fire" };
        if (id === "follow") { const k = smooth(0.5, 0.75, q); a = { x: lerp(X.home, 10, k), pose: k > 0 && k < 1 ? "walk" : "stand", f: -1 }; }
        const pack = [0, 1, 2];
        ext((ctx, cx, t) => {
          pack.forEach((i) => {
            const wx = 62 + i * 16 + Math.sin(t * 0.8 + i * 2) * 10 + smooth(0.3, 0.6, q) * 24 - smooth(0.8, 1, q) * 90;
            const fwd = Math.cos(t * 0.8 + i * 2) > 0 ? 1 : -1;
            if (q > 0.25) A.wolf(ctx, wx - cx, g, fwd, t, true, winter);
            P.eyes = P.eyes || [];
            P.eyes.push([wx - cx, g, fwd]);
          });
        });
        P.eyesOn = true;
        P.howl = q < 0.3;
        return a;
      }
      case "porcupine": {
        const px = X.woodpile + 2 + Math.sin(q * 6) * 3;
        a = trip(q, X.woodpile + 14, id === "kill" ? "chop" : id === "chase" ? "big" : "stand", { a0: 0.05, a1: 0.2, b0: 0.6, carry: id === "kill" ? "hare" : null });
        a.f = -1;
        const gone = id === "kill" ? q > 0.55 : id === "chase" ? false : q > 0.85;
        const runAway = id === "chase" ? smooth(0.45, 0.8, q) * -80 : 0;
        if (!gone) ext((ctx, cx, t) => A.porcupine(ctx, px + runAway - cx, g, runAway < 0 ? -1 : 1, t));
        return a;
      }
      case "rodents": {
        ext((ctx, cx, t) => { for (let i = 0; i < 4; i++) A.mouse(ctx, X.rack - 8 + ((t * 30 + i * 23) % 40) - cx, g, (i % 2) ? 1 : -1); });
        a = trip(q, X.rack - 2, "build", { a1: 0.2 });
        return a;
      }
      case "carcass": {
        ext((ctx, cx, t) => { A.carcass(ctx, X.wood + 2 - cx, g); if (q < 0.4) { A.raven(ctx, X.wood - 8 - cx, g, 1, t); A.raven(ctx, X.wood + 12 - cx, g - 5, -1, t); } });
        a = trip(q, X.wood + 12, id === "leave" ? "stand" : "bend", { carry: id === "harvest" || id === "marrow" ? "logs" : null });
        return a;
      }
      case "roof_spark": {
        const flames = q > 0.15 && q < (id === "sleep" ? 0.8 : 0.55);
        a = q < 0.3 ? { x: X.home, pose: "sit", f: 1 } : { x: X.shelter + 14, pose: id === "douse" || id === "water" ? "douse" : "big", f: -1 };
        if (q > 0.6) a = { x: X.home, pose: "sit", f: 1 };
        if (flames) ext((ctx, cx, t) => { for (let i = 0; i < 5; i++) { const fx = X.shelter - 2 + i * 3 - cx, h = 2 + Math.round(noise(t * 10 + i) * 4); R(ctx, fx, env.roofY - h, 2, h, i % 2 ? "#f39a2b" : "#ffd65a"); } A.smoke(ctx, X.shelter + 4 - cx, env.roofY - 4, t, env.wind, 1, "#8a8580"); });
        if (q > 0.3 && q < 0.4) P.exclaim = true;
        return a;
      }
      case "blackflies": {
        a = atCamp(q, id === "smudge" ? "kneel" : "stand");
        if (id !== "smudge" && q > 0.1) a.pose = Math.floor(q * 40) % 2 ? "big" : "stand";
        ext((ctx, cx, t) => { const n = id === "smudge" ? 8 : 26; for (let i = 0; i < n; i++) R(ctx, X.home - cx + Math.sin(t * 7 + i * 1.7) * 9, g - 10 + Math.cos(t * 9 + i * 2.3) * 7, 1, 1, "#141414"); if (id === "smudge") A.smoke(ctx, X.home + 6 - cx, g - 3, t, env.wind, 1.4, "#c9c4bb"); });
        return a;
      }
      case "berries": a = trip(q, X.bush, "bend", { carry: id === "eat" || id === "cook" ? "basket" : null }); a.berry = "#5a1a4a"; return a;
      case "storm_warning": {
        P.overcast = smooth(0.1, 0.9, q) * 0.8;
        if (id === "roof") return trip(q, X.shelter + 6, "build", { face: -1 });
        if (id === "wood") return trip(q, X.wood, "chop", { carry: "logs" });
        if (id === "food") { const r = trip(q, X.rock, "fish", { carry: "fish", face: 1 }); if (env.ice > 0) { const r2 = trip(q, X.hole, "icefish", { face: 1 }); r2.onIce = true; return r2; } r.lineTo = [24, env.WL - (env.G - 1)]; r.y = -1; return r; }
        return atCamp(q, "sit");
      }
      case "blizzard": {
        if (id === "clear") { const r = trip(q, X.shelter, "build", { face: 1 }); if (r.pose === "build") { r.y = env.roofY - g + 1; r.x = X.shelter - 2; } return r; }
        if (id === "out_wood") return trip(q, X.woodpile + 8, "bend", { carry: "logs", a1: 0.3 });
        if (id === "conserve") return { x: X.shelter + 4, pose: "sleep", f: 1 };
        return atCamp(q, "huddle");
      }
      case "lightning": {
        const strike = q > 0.42 && q < 0.5;
        if (strike) { P.flash = 1 - (q - 0.42) / 0.08; P.flashCol = "#ffffff"; P.shake = 2; }
        P.bolt = q > 0.42 && q < 0.47 ? [X.tree, 0] : null;
        P.treeBurn = q > 0.45 && q < 0.75;
        P.treeCharred = q >= 0.45;
        if (id === "crouch") a = { x: X.home + 30, pose: "crouch", f: 1 };
        else if (id === "shelter") a = { x: X.shelter + 4, pose: "sleep", f: 1 };
        else if (id === "shore") a = trip(q, X.shore + 6, "crouch", {});
        else if (id === "tree") a = { x: X.tree - 4, pose: "stand", f: 1 };
        else a = atCamp(q, "huddle");
        hurtFlash(0.5);
        return a;
      }
      case "wildfire": {
        P.wildfire = smooth(0, 0.5, q);
        if (id === "lake") { const k = smooth(0.25, 0.45, q); a = { x: lerp(X.home, X.wreck - 18, k), pose: k > 0 && k < 1 ? "run" : "swim", f: 1, y: k >= 1 ? env.WL - g + 4 : 0 }; }
        else if (id === "flee") { const k = smooth(0.3, 0.6, q); a = { x: lerp(X.home, -30, k), pose: "run", f: -1 }; }
        else if (id === "break") a = trip(q, X.wood + 30, "chop", {});
        else a = atCamp(q, "huddle");
        return a;
      }
      case "through_ice": {
        P.hole = true;
        const out2 = /out|pull|crawl|roll|made it|free/i.test(out) && turn.alive;
        if (q < 0.55 || !out2) a = { x: X.hole - 6, pose: "swim", f: 1, onIce: true, y: 2 };
        else { const k = smooth(0.55, 0.95, q); a = { x: lerp(X.hole - 6, X.hole - 30, k), pose: id === "roll" ? "lie" : "walk", f: -1, onIce: true, wet: true }; }
        P.splash = q < 0.6;
        if (q < 0.06) { P.flash = 0.3; P.flashCol = "#cfe8ff"; P.shake = 2; }
        return a;
      }
      case "after_ice": {
        P.hole = true;
        if (id === "camp") { const k = smooth(0.05, 0.45, q); a = { x: lerp(X.hole - 30, X.home, k), pose: k < 1 ? "run" : "huddle", f: -1, onIce: k < 0.5, wet: true, shiver: true }; P.bigFire = q > 0.5; }
        else if (id === "fire_here") { a = { x: X.shore + 4, pose: "huddle", f: 1, wet: true, shiver: true }; P.shoreFire = q > 0.3; }
        else a = { x: X.hole - 30, pose: id === "roll_snow" ? "lie" : "stand", f: -1, onIce: true, wet: true, shiver: true };
        return a;
      }
      case "infection": a = atCamp(q, "craft"); P.bandage = true; P.pulse = true; return a;
      case "cabin": {
        a = trip(q, -40, "walk", { a1: 0.3, b0: 0.6 });
        if (q > 0.55) P.showCabin = true;
        return a;
      }
      default: return atCamp(q, "stand");
    }
  }

  // ---------- main render ----------
  // F: {t, turn, prev, q, dayDur, deathP, winP, title, hideChar, campFrom}
  TB.renderScene = function (out, F) {
    const W = out.width, H = out.height;
    const ctx = out.getContext("2d");
    const turn = F.turn;
    const date = turn.date;
    const doy = TB.dayOfYear(date);
    const pal = palette(doy);
    const G = H - 36;
    const HZ = G - 24;
    const WL = G + 7;
    const snowPx = Math.round(clamp(turn.snow / 7, 0, 9));
    const gs = G - snowPx;
    const temp = turn.temp;
    const storm = turn.storm;
    const st = sunTimes(doy);
    const t = F.t;
    const camp = (F.q < 0.72 && F.prev && !F.title ? F.prev.state : turn.state);
    const wind = storm === "gale" || storm === "blizzard" ? 1.6 : storm === "thunderstorm" ? 1.1 : 0.35;
    const env = { G, gs, HZ, WL, snowPx, ice: turn.ice, pal, doy, wind, roofY: gs - (camp.shelter >= 4 ? 16 : camp.shelter === 3 ? 15 : 9) };

    let P = F.title ? { extras: [], actor: { x: X.home, pose: "sit", f: 1 } } : plan(turn, F.q, env);
    const actor = P.actor;

    // death overrides
    const dying = F.deathP >= 0;
    const drowned = dying && /drown|ice/i.test(F.cause || "");
    if (dying) {
      const k = F.deathP;
      if (drowned) { actor.pose = "swim"; actor.onIce = true; actor.x = X.hole - 6; actor.y = 2 + Math.round(k * 8); actor.hidden = k > 0.45; P.hole = true; }
      else { actor.pose = "dead"; actor.f = -1; actor.x = X.home - 6; actor.hidden = k > 0.75; actor.y = 0; if (actor.onIce) { actor.x = X.shore + 4; actor.onIce = false; } }
      P.extras = k < 0.3 ? P.extras : [];
    }
    // victory: everyone gathers at the shore
    if (F.winP >= 0) { actor.x = X.shore + 8; actor.pose = F.winP > 0.45 ? "wave" : "stand"; actor.f = 1; actor.onIce = false; actor.y = 0; }

    // ---- time of day ----
    let q = F.title ? 0.97 : F.q;
    if (P.hourAt !== null && P.hourAt !== undefined) q = P.night ? P.hourAt : Math.max(q, P.hourAt * 0.5 + q * 0.5);
    if (F.winP >= 0) q = 0.5 + F.winP * 0.14;
    if (dying) q = Math.min(q, 0.6);
    let hour = lerp(st.rise + 0.2, st.set + 3.2, q);
    let elev = sunElev(hour, st);
    let light = smooth(-0.18, 0.22, elev);
    const damp = F.title || P.night ? 1 : clamp((F.dayDur - 0.55) / 1.4, 0, 1);
    light = 1 - (1 - light) * damp;
    if (!F.title && damp < 1) { elev = lerp(0.55, elev, damp); hour = lerp(12, hour, damp); }
    const golden = clamp(1 - Math.abs(elev) * 3.2, 0, 1) * (elev > -0.3 ? 1 : 0);

    let oc = turn.precip === 2 ? 0.85 : turn.precip === 1 ? 0.55 : 0;
    if (storm === "blizzard") oc = 1; else if (storm === "thunderstorm") oc = Math.max(oc, 0.9); else if (storm === "gale") oc = Math.max(oc, 0.5);
    oc = Math.max(oc, P.overcast || 0);
    const snowing = turn.precip > 0 && temp < 0.5;
    const raining = turn.precip > 0 && temp >= 0.5;

    // ================= SKY =================
    const sky = layer("sky", W, H).getContext("2d");
    const dayTop = doy > 300 || doy < 90 ? "#5b8fc6" : "#3d7fc4";
    let top = A.mixArr("#050918", dayTop, light), hor = A.mixArr("#142344", "#bfdcec", light);
    top = A.mixArr(top, "#4a4f8f", golden * 0.5 * light + golden * 0.25);
    hor = A.mixArr(hor, "#f2a064", golden * 0.75);
    top = A.mixArr(top, A.mixArr("#1a1e24", "#808b94", light), oc * 0.9);
    hor = A.mixArr(hor, A.mixArr("#262b31", "#b8bfc4", light), oc * 0.9);
    if (P.wildfire) { top = A.mixArr(top, "#4a1a10", P.wildfire * 0.7); hor = A.mixArr(hor, "#e0602a", P.wildfire * 0.8); }
    const bands = 14;
    for (let i = 0; i < bands; i++) {
      const y0 = Math.floor((i * HZ) / bands), y1 = Math.floor(((i + 1) * HZ) / bands);
      sky.fillStyle = A.rgb(A.mixArr(top, hor, Math.pow(i / (bands - 1), 1.4)));
      sky.fillRect(0, y0, W, y1 - y0 + 1);
    }
    sky.fillStyle = A.rgb(hor);
    sky.fillRect(0, HZ, W, H - HZ);
    const cam = F.title ? 0 : clamp((actor.x || X.home) - 150, 0, WW - W);

    // stars + aurora
    const nightness = 1 - light;
    if (nightness > 0.35 && oc < 0.7) {
      const a = (nightness - 0.35) / 0.65 * (1 - oc);
      for (let i = 0; i < 90; i++) {
        const sx = Math.floor(hash(i * 3.3) * W), sy = Math.floor(hash(i * 7.1) * (HZ - 12));
        const tw = 0.6 + 0.4 * Math.sin(t * (1 + hash(i) * 3) + i);
        sky.globalAlpha = a * tw * (sy < HZ - 30 ? 1 : 0.5);
        R(sky, sx, sy, 1, 1, i % 9 === 0 ? "#ffe9c4" : "#e8f0ff");
      }
      sky.globalAlpha = 1;
      const month = date.getUTCMonth();
      const auroraSeason = month >= 9 || month <= 2;
      const want = F.title || (auroraSeason && oc < 0.3 && hash(turn.day * 1.37 + 0.5) < 0.6);
      if (want) {
        sky.globalCompositeOperation = "lighter";
        const aa = Math.min(1, a * (F.title ? 1.6 : 1.1));
        for (let x = 0; x < W; x++) {
          const base = HZ * 0.42 + 9 * Math.sin(x * 0.028 + t * 0.21 + turn.day) + 5 * Math.sin(x * 0.071 - t * 0.33);
          const inten = clamp(noise(x * 0.035 - t * 0.18 + turn.day * 3.1) * 1.5 - 0.25, 0, 1) * (0.55 + 0.45 * Math.sin(t * 0.9 + x * 0.05));
          if (inten <= 0.02) continue;
          const h = 16 + noise(x * 0.06 + t * 0.4) * 22;
          for (let k = 0; k < h; k += 1) {
            const u = k / h;
            const c = u < 0.25 ? [120, 255, 170] : u < 0.7 ? [60, 220, 160] : [150, 90, 255];
            sky.fillStyle = A.rgb(c, aa * inten * (u < 0.15 ? u / 0.15 : 1 - u * 0.85) * 0.75);
            sky.fillRect(x, Math.round(base + 10 - k), 1, 1);
          }
        }
        sky.globalCompositeOperation = "source-over";
      }
    }
    // sun / moon
    if (light > 0.05 && oc < 0.85) {
      const k = clamp((hour - st.rise) / st.len, 0, 1);
      const sx = lerp(30, W - 30, k), sy = HZ - 6 - Math.sin(Math.PI * k) * (HZ - 24);
      sky.globalAlpha = (1 - oc) * clamp(elev * 6 + 0.6, 0, 1);
      sky.fillStyle = "rgba(255,220,140,0.22)"; sky.fillRect(sx - 7, sy - 3, 15, 7); sky.fillRect(sx - 5, sy - 6, 11, 13); sky.fillRect(sx - 6, sy - 5, 13, 11);
      R(sky, sx - 3, sy - 3, 7, 7, golden > 0.5 ? "#ffb060" : "#fff2c0");
      R(sky, sx - 4, sy - 2, 9, 5, golden > 0.5 ? "#ffb060" : "#fff2c0");
      sky.globalAlpha = 1;
    } else if (nightness > 0.5 && oc < 0.8) {
      const mx = W * 0.78 - ((hour * 7) % 60), my = 22 + ((turn.day * 5) % 14);
      sky.globalAlpha = (nightness - 0.5) * 2 * (1 - oc);
      R(sky, mx - 3, my - 3, 7, 7, "#f4f0dc");
      R(sky, mx - 4, my - 2, 9, 5, "#f4f0dc");
      R(sky, mx - 2, my - 1, 2, 2, "#d8d2bc"); R(sky, mx + 1, my + 1, 1, 1, "#d8d2bc");
      sky.globalAlpha = 1;
    }
    // clouds
    const nClouds = Math.round(2 + oc * 9);
    for (let i = 0; i < nClouds; i++) {
      const cw = 30 + hash(i * 5.1) * 50;
      const cx = ((hash(i * 2.7) * (W + 120) + t * (2 + wind * 6) * (0.6 + hash(i) * 0.6)) % (W + 120)) - 60;
      const cy = 6 + hash(i * 9.2) * (HZ * 0.55) * (oc > 0.5 ? 0.6 : 1);
      let ccol = A.mixArr(A.mixArr(hor, "#ffffff", 0.45 * light + 0.05), A.mixArr("#3a3f46", "#8d969d", light), oc * 0.8);
      const skyAt = A.mixArr(top, hor, Math.pow(clamp(cy / HZ, 0, 1), 1.4));
      ccol = A.mixArr(skyAt, ccol, 0.6 + oc * 0.4);
      sky.fillStyle = A.rgb(ccol);
      for (let j = 0; j < 6; j++) {
        const bx = cx + (j / 5) * cw, r = 3 + Math.sin((j / 5) * Math.PI) * (5 + hash(i * 13 + j) * 4);
        for (let yy = -r; yy <= r * 0.5; yy++) {
          const half = Math.round(Math.sqrt(Math.max(0, r * r - yy * yy)) * 1.3);
          sky.fillRect(Math.round(bx - half), Math.round(cy + yy), half * 2, 1);
        }
      }
      sky.fillStyle = A.rgb(A.mixArr(ccol, skyAt, 0.4));
      sky.fillRect(Math.round(cx - 4), Math.round(cy + 1), Math.round(cw + 8), 2);
      if (golden > 0.3) { sky.fillStyle = A.rgb([255, 150, 90], golden * 0.35 * (1 - oc)); sky.fillRect(Math.round(cx), Math.round(cy + 1), Math.round(cw), 2); }
    }
    // lightning bolts in the sky (storm ambience) + scripted strike
    const flashTick = Math.floor(t * 2.3);
    let ambFlash = 0;
    if (storm === "thunderstorm" && hash(flashTick * 1.31 + turn.day) > 0.86) {
      const ft = t * 2.3 - flashTick;
      ambFlash = ft < 0.25 ? 1 - ft * 4 : 0;
    }

    // ================= LAND =================
    const lc = layer("land", W, H);
    const land = lc.getContext("2d");
    land.clearRect(0, 0, W, H);
    const hazeCol = A.rgb(hor);
    // far hills
    const farBase = A.mixArr("#5d7d96", "#6e8aa0", 0.5);
    const farCol = A.mixArr(farBase, hor, 0.45);
    const farSnow = snowPx > 0 || doy > 300 || doy < 110;
    for (let x = 0; x < W; x++) {
      const wx = x + cam * 0.15;
      const h = HZ - 14 - fbm(wx * 0.011 + 3) * 30;
      R(land, x, Math.round(h), 1, HZ - Math.round(h) + 1, A.rgb(farCol));
      if (farSnow) R(land, x, Math.round(h), 1, 2, A.mix(farCol, "#f2f6fa", 0.65));
    }
    // mid hills: far shore with tree spikes
    let midCol = A.mixArr("#28443a", hor, 0.32);
    if (P.wildfire) midCol = A.mixArr(midCol, "#3a1a10", P.wildfire * 0.6);
    for (let x = 0; x < W; x++) {
      const wx = Math.floor(x + cam * 0.4);
      const h = Math.round(HZ - 2 - fbm(wx * 0.021 + 11) * 13);
      R(land, x, h, 1, HZ - h + 1, A.rgb(midCol));
      const sp = hash(wx * 1.13);
      if (sp < 0.45) {
        const th = 2 + Math.floor(hash(wx * 2.9) * 4);
        R(land, x, h - th, 1, th, A.rgb(midCol));
        if (farSnow && hash(wx * 4.1) < 0.6) R(land, x, h - th + 1, 1, 1, A.mix(midCol, "#e8eef2", 0.55));
      }
      if (pal.autumn && hash(wx * 5.7) < 0.22) R(land, x, h + 1 + Math.floor(hash(wx) * 3), 1, 1, A.mix(midCol, "#e8a82a", 0.6));
      if (farSnow && hash(wx * 6.1) < 0.35) R(land, x, h + 2 + Math.floor(hash(wx * 2) * 5), 1, 1, A.mix(midCol, "#e8eef2", 0.45));
      if (P.wildfire && P.wildfire > 0.15 && noise(wx * 0.08) > 0.35) {
        const fh = Math.round((2 + noise(wx * 0.3 + t * 6) * 6) * P.wildfire);
        R(land, x, h - fh, 1, fh, hash(wx + Math.floor(t * 8)) < 0.5 ? "#ff8a2a" : "#ffd24a");
      }
    }
    if (P.showCabin || (camp.finds && camp.finds.includes("cabin") && !F.title)) {
      // the old cabin far down the shore (in the mid-ground)
      A.oldCabin(land, 58 - Math.round(cam * 0.7), HZ + 2);
    }

    // ---- lake band (HZ..G) + near water ----
    const ice = turn.ice;
    const thaw = ice > 0 && temp > 2;
    const waterTop = A.mixArr(hor, "#3c6a86", 0.45), waterDeep = A.mixArr("#2d5268", top, 0.25);
    for (let y = HZ; y < H; y++) {
      const k = (y - HZ) / (H - HZ);
      let c;
      if (ice <= 0) c = A.mixArr(waterTop, waterDeep, k);
      else if (ice < 6 && !thaw) c = A.mixArr("#6f8794", "#4f6874", k);
      else if (thaw) c = A.mixArr("#a9bac2", "#8197a2", k);
      else c = snowPx > 0 ? A.mixArr("#e9eff3", "#cfdbe3", k) : A.mixArr("#c4d5de", "#a8bfcb", k);
      R(land, 0, y, W, 1, A.rgb(c));
    }
    if (ice <= 0) {
      // reflection of the far shore + shimmer
      for (let x = 0; x < W; x++) {
        const wx = Math.floor(x + cam * 0.4);
        const h = Math.round(fbm(wx * 0.021 + 11) * 13) + 2 + (hash(wx * 1.13) < 0.45 ? 2 : 0);
        const rh = Math.min(h, 9);
        land.globalAlpha = 0.35;
        R(land, x, HZ, 1, rh, A.rgb(midCol));
        land.globalAlpha = 1;
      }
      for (let i = 0; i < 40; i++) {
        const y = HZ + 2 + Math.floor(hash(i * 3.7) * (H - HZ - 2));
        const x = Math.floor((hash(i * 1.9) * W + t * (3 + wind * 8) * (hash(i) + 0.3)) % W);
        const w = 3 + Math.floor(hash(i * 5.3) * 8);
        land.globalAlpha = 0.35;
        R(land, x, y, w, 1, light > 0.5 ? "#d8ecf6" : "#5a7890");
      }
      land.globalAlpha = 1;
    } else {
      for (let i = 0; i < 26; i++) {
        const y = HZ + 1 + Math.floor(hash(i * 3.1) * (H - HZ - 1));
        const x = Math.floor(hash(i * 1.7) * W);
        R(land, x, y, 4 + Math.floor(hash(i * 2.2) * 12), 1, thaw ? "#6f8794" : ice < 6 ? "#91a8b4" : snowPx > 0 ? "#ffffff" : "#e2edf3");
      }
      if (thaw) for (let i = 0; i < 10; i++) R(land, Math.floor(hash(i * 8.1) * W), HZ + 3 + Math.floor(hash(i * 4.4) * (H - HZ - 4)), 6 + Math.floor(hash(i) * 10), 1, "#55788c");
    }

    // ---- near-shore back trees ----
    const sway = (x) => Math.round(wind * 0.8 * Math.sin(t * 1.7 + x * 0.13));
    const snowAmt = snowPx > 0 ? clamp(snowPx / 4, 0.3, 1) : 0;
    const leaf = pal.leaf;
    for (const tr of TREES.back) {
      const sx = tr.x - Math.round(cam * 0.85);
      if (sx < -20 || sx > W + 20) continue;
      if (tr.birch) A.birch(land, sx, G - 2, tr.h, leaf, snowAmt, sway(tr.x), tr.s);
      else A.spruce(land, sx, G - 2, tr.h, { dark: A.mix(pal.spr.dark, hazeCol, 0.15), mid: A.mix(pal.spr.mid, hazeCol, 0.15), light: pal.spr.light, trunk: pal.spr.trunk }, snowAmt, sway(tr.x), tr.s);
    }

    // ---- ground (seen slightly from above: a forest-floor plane, not a cross-section) ----
    const shoreW = 22;
    const landEnd = Math.max(0, Math.min(W, X.shore - cam));
    const snowy = snowPx > 0;
    const floorTop = snowy ? "#eef3f7" : pal.grass, floorBot = snowy ? "#cfdce6" : A.mix(pal.grass2, "#2a2418", 0.45);
    const rowEnd = (y) => (y <= WL ? X.shore + ((y - G) / (WL - G)) * shoreW : X.shore + shoreW - Math.pow(y - WL, 1.15) * 1.25);
    const iceNow = ice > 0 && !(ice > 0 && temp > 2);
    const bankCol = snowy ? "#dfe8ee" : "#8a7d64", bankCol2 = snowy ? "#c9d6e0" : "#776a54";
    for (let y = G; y < H; y++) {
      const k = (y - G) / (H - G);
      const e = Math.round(rowEnd(y) - cam);
      const gEnd = Math.max(0, Math.min(W, e - 7));
      R(land, 0, y, gEnd, 1, A.mix(floorTop, floorBot, k * 0.9));
      if (e - 7 < W && e > 0) {
        R(land, Math.max(0, e - 7), y, Math.min(7, e), 1, y % 3 === 0 ? bankCol2 : bankCol);
        if (y > WL - 1 && e < W) R(land, e, y, 1, 1, iceNow ? "#ffffff" : "#d8ecf4");
      }
    }
    for (let i = 0; i < 260; i++) {
      const wx = Math.floor(hash(i * 1.31) * (X.shore + 4));
      const x = wx - cam;
      const y = G + 2 + Math.floor(Math.pow(hash(i * 2.17), 0.8) * (H - G - 2));
      if (x < 0 || x >= rowEnd(y) - cam - 8) continue;
      const r = hash(i * 3.9);
      if (snowy) {
        if (r < 0.55) R(land, x, y, 3 + Math.floor(r * 4), 1, "#c9d8e4");
        else if (r < 0.62 && snowPx < 3) R(land, x, y, 2, 1, pal.grass2);
        else R(land, x, y, 1, 1, "#ffffff");
      } else {
        if (r < 0.45) R(land, x, y - 1, 1, 2, pal.grass2);
        else if (r < 0.6) R(land, x, y, 2, 1, "#6c6458");
        else if (r < 0.8) R(land, x, y, 1, 1, pal.autumn ? (r < 0.7 ? "#e0a030" : "#b8452a") : A.mix(pal.grass, "#c8d070", 0.4));
        else R(land, x, y, 2, 1, A.mix(pal.grass2, "#000", 0.25));
      }
    }
    // a trodden path from camp to the shore
    for (let wx = X.woodpile; wx < X.shore + 4; wx++) {
      const x = wx - cam; if (x < 0 || x >= W) continue;
      const y = G + 7 + Math.round(Math.sin(wx * 0.05) * 2);
      R(land, x, y, 1, 2, snowy ? "#d6e1ea" : A.mix(pal.grass2, "#6b5a40", 0.6));
    }
    // grassy lip at the top edge
    if (!snowy) for (let x = 0; x < landEnd; x++) { const wx = x + cam; if (hash(wx * 3.7) < 0.35) R(land, x, G - 1, 1, 1, pal.grass); }
    // rocky point
    const rx = X.rock - 10 - cam;
    for (let i = 0; i < 22; i++) {
      const hh = Math.round(6 + Math.sin((i / 21) * Math.PI) * 4 + hash(i) * 2);
      R(land, rx + i, WL - hh + 3, 1, hh, i < 6 ? "#6c6a66" : i > 16 ? "#5d5b58" : "#7d7a74");
      if (i % 4 === 1) R(land, rx + i, WL - hh + 3, 1, 1, "#9a968e");
    }
    // ice ledge / snow on ice
    if (ice > 0 && snowPx > 0 && !thaw) R(land, X.shore + shoreW - cam, WL - 1, W, 2, "#f3f7fa");
    // undergrowth bushes along the forest edge
    for (let i = 0; i < 9; i++) {
      const bx = 6 + i * 11 + Math.floor(hash(i * 3) * 6) - cam;
      A.bush(land, bx, G, pal.shrub, i % 3 === 0 ? pal.berry : null, i * 7, snowPx > 2);
    }

    // ---- camp props ----
    const gS = gs;
    const finds = camp.finds || [];
    A.gear(land, X.shelter - 26 - cam, gS);
    if (camp.snares > 0) A.snareMarker(land, X.snares - 6 - cam, gS, camp.snares);
    if (camp.cache) A.cache(land, X.cache - cam, gS, snowPx);
    A.woodpile(land, X.woodpile - cam, gS, camp.wood || 0, snowPx);
    A.shelter(land, X.shelter - cam, gS, camp.shelter || 0, snowPx, t, finds.includes("stove"));
    if (camp.snowshoes) A.snowshoes(land, X.shelter + 22 - cam, gS);
    A.fireRing(land, X.fire - cam, gS);
    if (camp.food_preserved > 0 || camp.food_fresh > 0 || F.turn.choiceId === "smoke_food") A.dryingRack(land, X.rack - cam, gS, camp.food_preserved, camp.food_fresh, t, snowPx);
    if (camp.skins >= 3) A.hide(land, X.hide - cam, gS, snowPx);
    A.wreck(land, X.wreck - cam, WL, ice > 0 && !thaw, snowPx);

    // front forest
    for (const tr of TREES.front) {
      const sx = tr.x - cam;
      if (sx < -30 || sx > W + 30) continue;
      if (tr.lone && P.treeCharred && !F.title) {
        R(land, sx, G - tr.h + 8, 2, tr.h - 8, "#2a2420");
        A.line(land, sx, G - tr.h + 8, sx + 4, G - tr.h + 2, "#2a2420");
        continue;
      }
      if (tr.birch) A.birch(land, sx, G, tr.h, leaf, snowAmt, sway(tr.x), tr.s);
      else A.spruce(land, sx, G, tr.h, pal.spr, snowAmt, sway(tr.x), tr.s);
    }

    // snow on the ground (front band)
    if (snowPx > 0) {
      for (let x = 0; x < W; x++) {
        const wx = x + cam;
        if (wx >= X.shore + shoreW) break;
        let gy = wx < X.shore ? G : Math.round(G + ((wx - X.shore) / shoreW) * 7);
        const sd = wx < X.shore ? snowPx : Math.max(1, Math.round(snowPx * (1 - (wx - X.shore) / shoreW)));
        const bump = hash(Math.floor(wx / 3)) < 0.3 ? 1 : 0;
        R(land, x, gy - sd - bump, 1, sd + bump + 2, "#eef3f7");
        if (hash(wx * 1.7) < 0.15) R(land, x, gy - sd + 2, 1, 1, "#cfdbe6");
      }
    }

    // ---- fire + extras + actor ----
    const fireOn = !!camp.fire || F.title || P.bigFire;
    const firePower = fireOn ? (P.bigFire ? 2 : 1) : 0;
    A.fire(land, X.fire - cam, gS + 1, t, firePower);
    if (P.shoreFire) A.fire(land, X.shore + 14 - cam, gS + 2, t, 1);
    for (const fn of P.extras) fn(land, cam, t);
    if (P.hole) {
      const hx = X.hole - 6 - cam;
      for (let i = 0; i < 7; i++) {
        const ang = (i / 7) * Math.PI + 0.2, len = 8 + hash(i * 3.3) * 14;
        A.line(land, hx, WL + 2, hx + Math.cos(ang) * len * 1.6, WL + 2 + Math.sin(ang) * len * 0.35, "#7d98a8");
      }
      R(land, hx - 9, WL, 18, 4, "#10232e");
      R(land, hx - 7, WL + 4, 14, 1, "#10232e");
      R(land, hx - 10, WL - 1, 20, 1, "#f4f8fb");
      R(land, hx - 6, WL + 1, 3, 1, "#2f5568");
    }
    if (actor && (actor.pose === "icefish") && !P.hole) {
      R(land, X.hole + 4 - cam, WL, 5, 1, "#1d3644");
    }
    // grave
    const graveX = dying ? (drowned ? X.shore - 6 : X.home - 6) : 0;
    if (dying && F.deathP > 0.55) {
      land.globalAlpha = clamp((F.deathP - 0.55) / 0.25, 0, 1);
      A.grave(land, graveX - cam, gS, snowPx, t);
      land.globalAlpha = 1;
    }
    // the survivor
    let charScreen = null;
    if (!F.hideChar && actor && !actor.hidden) {
      const ax = Math.round(actor.x - cam);
      let ay = actor.onIce ? WL : (actor.x > X.shore && actor.x < X.shore + shoreW ? Math.round(G + ((actor.x - X.shore) / shoreW) * 7) - Math.max(0, Math.round(snowPx * (1 - (actor.x - X.shore) / shoreW))) : actor.x >= X.shore + shoreW ? WL : gS);
      if (actor.x >= X.rock - 8 && actor.x <= X.rock + 8 && !actor.onIce && ice <= 0) ay = WL - 9;
      if (actor.pose === "climb" || (actor.y && actor.y < 0)) ay += actor.y || 0;
      else if (actor.y) ay += actor.y;
      if (actor.pose === "sleep" && (camp.shelter || 0) >= 3) { /* inside the hut: hidden */ }
      else A.survivor(land, ax, ay, {
        pose: actor.pose, f: actor.f, t, cloth: camp.clothing || 0, carry: actor.carry, lineTo: actor.lineTo,
        catch: actor.catch, berry: actor.berry, wet: actor.wet || camp.wet, shiver: actor.shiver, torch: actor.torch, winter: snowPx > 0,
      });
      if (P.bandage && actor.pose !== "sleep") R(land, ax - 4 * actor.f, ay - 8, 2, 1, "#f2f2ee");
      charScreen = [ax, ay - 16];
      if (actor.pose === "sleep" || P.zzz) charScreen = [X.shelter - cam, gS - 18];
    }
    // flying rescue plane
    if (F.winP >= 0) {
      const k = F.winP;
      const px = k < 0.55 ? lerp(W + cam + 40, X.hole, smooth(0, 0.55, k)) : lerp(X.hole, X.wreck + 40, smooth(0.55, 0.9, k));
      const py = k < 0.55 ? lerp(HZ - 40, WL - 6, smooth(0.1, 0.55, k)) : WL - 6;
      A.plane(land, px - cam, py, -1, t);
      if (k > 0.5 && k < 0.95) for (let i = 0; i < 6; i++) R(land, px - cam + 8 + i * 3, WL - 1 + (i % 2), 2, 1, "#e9f4fa");
    }

    // ---- lighting ----
    const night = 1 - light;
    land.globalCompositeOperation = "source-atop";
    if (night > 0.02) {
      land.fillStyle = A.rgb(A.mixArr([255, 255, 255], [28, 36, 82], 1), night * 0.78);
      land.fillRect(0, 0, W, H);
    }
    if (golden > 0.05 && light > 0.2) { land.fillStyle = `rgba(255,140,60,${golden * 0.16})`; land.fillRect(0, 0, W, H); }
    if (oc > 0) { land.fillStyle = `rgba(60,70,80,${oc * 0.22 * light})`; land.fillRect(0, 0, W, H); }
    if (P.wildfire) { land.fillStyle = `rgba(255,90,30,${P.wildfire * 0.22})`; land.fillRect(0, 0, W, H); }
    land.globalCompositeOperation = "source-over";

    // ---- compose ----
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(layer("sky", W, H), 0, 0);
    ctx.drawImage(lc, 0, 0);

    // fire glow (additive)
    const glowAmt = (fireOn ? 1 : 0) * clamp(night * 1.2, 0, 1);
    if (glowAmt > 0.02) {
      ctx.globalCompositeOperation = "lighter";
      const fx = X.fire - cam, fy = gS - 4;
      const fl = 0.85 + 0.15 * noise(t * 8);
      const rg = ctx.createRadialGradient(fx, fy, 2, fx, fy, 60);
      rg.addColorStop(0, `rgba(255,150,50,${0.55 * glowAmt * fl})`);
      rg.addColorStop(0.35, `rgba(255,110,30,${0.22 * glowAmt * fl})`);
      rg.addColorStop(1, "rgba(255,90,20,0)");
      ctx.fillStyle = rg;
      ctx.fillRect(fx - 60, fy - 60, 120, 120);
      ctx.globalCompositeOperation = "source-over";
      if (P.bigFire) A.fire(ctx, X.fire - cam, gS + 1, t, 2);
      else A.fire(ctx, X.fire - cam, gS + 1, t, firePower);
    }
    // cabin window glow at night
    if ((camp.shelter || 0) >= 4 && night > 0.4) {
      ctx.fillStyle = `rgba(255,190,90,${(night - 0.4) * 1.2})`;
      ctx.fillRect(X.shelter - 20 + 7 - cam, gS - 7, 2, 1);
    }
    // smoke from fire / chimney
    if (fireOn) A.smoke(ctx, X.fire - cam, gS - 8, t, wind, 0.9, night > 0.5 ? "#6a6a72" : "#bdb9b2");
    const ch = A.chimneyPos(X.shelter, gS, camp.shelter || 0, finds.includes("stove"));
    if (ch && fireOn) A.smoke(ctx, ch[0] - cam, ch[1], t + 1.3, wind, 0.7, night > 0.5 ? "#5a5a62" : "#c9c5be");
    // wolves' eyes glow after lighting
    if (P.eyesOn && P.eyes) for (const [ex, ey, ef] of P.eyes) A.wolfEyes(ctx, ex, ey, ef, t, 0.6 + night * 0.4);
    if (P.howl) TB.pixelText(ctx, "AWOOO", 30, HZ + 4, 1, "rgba(220,230,255,0.7)");
    if (P.exclaim && charScreen) { R(ctx, charScreen[0], charScreen[1] - 8, 2, 5, "#ffde4a"); R(ctx, charScreen[0], charScreen[1] - 2, 2, 2, "#ffde4a"); }
    if (P.zzz && charScreen && !dying) { const k = Math.floor(t * 2) % 3; TB.pixelText(ctx, "z", charScreen[0] + 6 + k * 2, charScreen[1] - k * 4, 1, "#e8eef6"); }
    if (P.treeBurn) { for (let i = 0; i < 8; i++) { const fx = X.tree - cam - 2 + Math.round(noise(t * 9 + i) * 5), fy = G - 46 + 8 + i * 3; R(ctx, fx, fy, 2, 2, i % 2 ? "#ff8a2a" : "#ffd24a"); } A.smoke(ctx, X.tree - cam, G - 40, t, wind, 1.2, "#5a5650"); }
    if (P.splash) for (let i = 0; i < 8; i++) { const k = (t * 3 + i / 8) % 1; R(ctx, X.hole - 6 - cam + Math.round((hash(i) - 0.5) * 16 * k), WL - Math.round(Math.sin(k * Math.PI) * 8), 1, 1, "#d8f0ff"); }

    // ---- weather particles ----
    if (raining) {
      const n = turn.precip === 2 ? 150 : 60;
      ctx.fillStyle = night > 0.5 ? "rgba(150,170,200,0.45)" : "rgba(190,210,230,0.6)";
      for (let i = 0; i < n; i++) {
        const sp = 170 + hash(i * 1.3) * 90;
        const y = (hash(i * 2.9) * (H + 20) + t * sp) % (H + 20) - 10;
        const x = ((hash(i * 4.1) * (W + 40) + y * wind * 0.25 - cam * 0.3) % (W + 40) + W + 40) % (W + 40) - 20;
        ctx.fillRect(Math.round(x), Math.round(y), 1, 3);
      }
    }
    const bliz = storm === "blizzard";
    if (snowing || bliz) {
      const n = bliz ? 340 : turn.precip === 2 ? 170 : 70;
      for (let i = 0; i < n; i++) {
        const near = hash(i * 7.7) < 0.25;
        const sp = (bliz ? 45 : 14) + hash(i * 1.3) * (bliz ? 40 : 16) * (near ? 1.6 : 1);
        const vx = bliz ? -(150 + hash(i * 3.3) * 90) : -wind * 8;
        const y = (hash(i * 2.9) * (H + 10) + t * sp) % (H + 10) - 5;
        const x = (((hash(i * 4.1) * W + t * vx + Math.sin(t * 1.3 + i) * 4 - cam * (near ? 0.6 : 0.3)) % W) + W) % W;
        ctx.fillStyle = near ? "rgba(255,255,255,0.95)" : "rgba(235,242,248,0.75)";
        ctx.fillRect(Math.round(x), Math.round(y), near ? 2 : 1, near && !bliz ? 2 : 1);
        if (bliz && near) ctx.fillRect(Math.round(x) + 2, Math.round(y), 3, 1);
      }
      if (bliz) {
        ctx.fillStyle = `rgba(222,230,236,${0.32 + 0.08 * Math.sin(t * 2)})`;
        ctx.fillRect(0, 0, W, H);
      }
    }
    if (storm === "cold_snap" && light > 0.3) {
      for (let i = 0; i < 36; i++) {
        const x = Math.floor(hash(i * 3.9) * W), y = Math.floor((hash(i * 5.1) * H + t * 4) % H);
        ctx.globalAlpha = 0.4 + 0.6 * Math.max(0, Math.sin(t * 5 + i));
        R(ctx, x, y, 1, 1, "#ffffff");
      }
      ctx.globalAlpha = 1;
    }
    if (storm === "heatwave" && light > 0.5) { ctx.fillStyle = "rgba(255,200,120,0.08)"; ctx.fillRect(0, 0, W, H); }
    if (P.wildfire) {
      for (let i = 0; i < 40; i++) {
        const y = H - ((hash(i * 2.1) * H + t * (20 + hash(i) * 20)) % H);
        const x = (hash(i * 3.7) * W + Math.sin(t + i) * 6 + t * 10) % W;
        R(ctx, x, y, 1, 1, hash(i) < 0.5 ? "#ffb347" : "#ff6a2a");
      }
      ctx.fillStyle = `rgba(120,60,40,${P.wildfire * 0.18})`; ctx.fillRect(0, 0, W, H);
    }
    // bolt
    const drawBolt = (bx, seed, thick) => {
      let x = bx, y = 0;
      ctx.fillStyle = "#ffffff";
      while (y < G - 46) { const nx = x + Math.round((hash(seed + y) - 0.5) * 6); A.line(ctx, x, y, nx, y + 5, "#fffbe8"); if (thick) A.line(ctx, x + 1, y, nx + 1, y + 5, "#c8d8ff"); x = nx; y += 5; }
      return x;
    };
    if (P.bolt) drawBolt(X.tree - cam, 7, true);
    if (ambFlash > 0) { drawBolt(Math.floor(hash(flashTick) * W), flashTick, false); ctx.fillStyle = `rgba(255,255,255,${ambFlash * 0.35})`; ctx.fillRect(0, 0, W, H); }
    if (P.flash > 0) { ctx.fillStyle = P.flashCol || "#fff"; ctx.globalAlpha = clamp(P.flash, 0, 1) * 0.6; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; }
    if (P.pulse) { ctx.fillStyle = `rgba(160,20,20,${0.12 + 0.08 * Math.sin(t * 4)})`; ctx.fillRect(0, 0, W, 3); ctx.fillRect(0, H - 3, W, 3); }

    // foreground silhouettes (parallax 1.3)
    for (const tr of TREES.fg) {
      const sx = tr.x - Math.round(cam * 1.3);
      if (sx < -30 || sx > W + 30) continue;
      A.spruce(ctx, sx, H + 4, tr.h, { dark: "#08120d", mid: "#0c1a13", light: "#13261b", trunk: "#0a0a08" }, snowAmt * 0.6, sway(tr.x) * 1.2, tr.s);
    }
    return { charScreen, shake: P.shake || 0, cam };
  };
})();

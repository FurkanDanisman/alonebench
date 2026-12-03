// TaigaBench replay — original procedural pixel art primitives.
// All drawing happens on a low-resolution buffer (320 px wide) with integer rects.
(function () {
  const TB = (window.TB = window.TB || {});
  const A = (TB.art = {});

  // ---------- colour + noise utils ----------
  const hexCache = {};
  function hex(c) {
    if (hexCache[c]) return hexCache[c];
    const n = parseInt(c.slice(1), 16);
    return (hexCache[c] = [(n >> 16) & 255, (n >> 8) & 255, n & 255]);
  }
  A.hex = hex;
  A.mix = function (a, b, t) {
    t = Math.max(0, Math.min(1, t));
    const x = typeof a === "string" ? hex(a) : a, y = typeof b === "string" ? hex(b) : b;
    return `rgb(${Math.round(x[0] + (y[0] - x[0]) * t)},${Math.round(x[1] + (y[1] - x[1]) * t)},${Math.round(x[2] + (y[2] - x[2]) * t)})`;
  };
  A.mixArr = function (a, b, t) {
    t = Math.max(0, Math.min(1, t));
    const x = typeof a === "string" ? hex(a) : a, y = typeof b === "string" ? hex(b) : b;
    return [x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t];
  };
  A.rgb = (c, a) => (a === undefined ? `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})` : `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`);
  A.hash = function (n) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
  A.hash2 = (a, b) => A.hash(a * 57.31 + b * 113.17);
  A.noise = function (x) {
    const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
    return A.hash(i) * (1 - u) + A.hash(i + 1) * u;
  };
  A.fbm = (x) => A.noise(x) * 0.6 + A.noise(x * 2.1 + 7) * 0.28 + A.noise(x * 4.3 + 19) * 0.12;
  A.clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  A.lerp = (a, b, t) => a + (b - a) * t;
  A.smooth = (a, b, v) => { const t = A.clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

  function R(ctx, x, y, w, h, c) {
    if (c) ctx.fillStyle = c;
    ctx.fillRect(Math.round(x), Math.round(y), w, h);
  }
  A.R = R;
  // Pixel line (Bresenham)
  A.line = function (ctx, x0, y0, x1, y1, c) {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    ctx.fillStyle = c;
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy, n = 0;
    for (;;) {
      ctx.fillRect(x0, y0, 1, 1);
      if ((x0 === x1 && y0 === y1) || n++ > 400) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  };
  // Mirrored local-space painter: P(dx, dy, w, h, colour) relative to (x, y) facing f.
  function painter(ctx, x, y, f) {
    x = Math.round(x); y = Math.round(y);
    const P = (dx, dy, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(f > 0 ? x + dx : x - dx - w + 1, y + dy, w, h); };
    P.L = (x0, y0, x1, y1, c) => A.line(ctx, f > 0 ? x + x0 : x - x0, y + y0, f > 0 ? x + x1 : x - x1, y + y1, c);
    return P;
  }
  A.painter = painter;

  // ---------- trees ----------
  // Narrow boreal spruce. pal = {dark, mid, light, trunk}
  A.spruce = function (ctx, x, base, h, pal, snow, sway, seed) {
    x = Math.round(x); base = Math.round(base);
    const top = base - h;
    R(ctx, x, base - Math.max(3, h * 0.18), 1, Math.max(3, h * 0.18) | 0, pal.trunk);
    const tiers = Math.max(3, Math.floor(h / 4));
    for (let y = 0; y < h - 2; y++) {
      const yy = top + y;
      const k = y / h;
      // saw-tooth tiers: each tier widens then snaps back
      const tierPos = (y % Math.ceil(h / tiers)) / Math.ceil(h / tiers);
      let hw = (0.6 + k * h * 0.2) * (0.45 + tierPos * 0.75);
      hw = Math.max(0, Math.round(hw + (A.hash2(seed, y) < 0.25 ? 1 : 0)));
      const sw = Math.round(sway * k * k * 0 + sway * (1 - k));
      R(ctx, x - hw + sw, yy, hw * 2 + 1, 1, pal.mid);
      if (hw > 0) {
        R(ctx, x + sw + 1, yy, hw, 1, pal.dark);
        if (tierPos > 0.6 && A.hash2(seed + 3, y) < 0.6) R(ctx, x - hw + sw, yy, 1, 1, pal.light);
      }
      if (snow > 0 && tierPos < 0.34 && y > 1) {
        const sn = Math.max(1, Math.round(hw * Math.min(1, snow)));
        R(ctx, x - sn + sw, yy, sn * 2, 1, snow > 0.5 ? "#eef3f7" : "#dfe8ee");
      }
    }
    R(ctx, x + Math.round(sway), top - 1, 1, 2, pal.mid);
    if (snow > 0.2) R(ctx, x + Math.round(sway), top - 1, 1, 1, "#f4f7fa");
  };

  // Birch: white trunk with dark marks; crown clusters (leaf = {c1, c2, dens}); bare twigs otherwise.
  A.birch = function (ctx, x, base, h, leaf, snow, sway, seed) {
    x = Math.round(x); base = Math.round(base);
    const top = base - h;
    R(ctx, x, top + 3, 2, h - 3, "#e9e6dc");
    R(ctx, x + 1, top + 3, 1, h - 3, "#c9c4b6");
    for (let y = top + 5; y < base; y += 3) if (A.hash2(seed, y) < 0.55) R(ctx, x + (A.hash2(seed + 1, y) < 0.5 ? 0 : 1), y, 1, 1, "#2a2622");
    // twigs
    const tw = "#5b4a3e";
    for (let i = 0; i < 4; i++) {
      const by = top + 4 + i * Math.max(2, (h * 0.12) | 0);
      const dir = i % 2 ? 1 : -1;
      A.line(ctx, x + (dir > 0 ? 1 : 0), by, x + dir * (3 + (i % 3)) + sway, by - 3, tw);
    }
    if (leaf && leaf.dens > 0) {
      const n = Math.round(26 * leaf.dens);
      for (let i = 0; i < n; i++) {
        const a = A.hash2(seed, i * 3), b = A.hash2(seed, i * 3 + 1), c = A.hash2(seed, i * 3 + 2);
        const cx = x + (a - 0.5) * h * 0.55 + sway * (1 - b);
        const cy = top + b * h * 0.6;
        const col = c < 0.3 ? leaf.c2 : c < 0.85 ? leaf.c1 : leaf.c3 || leaf.c1;
        R(ctx, cx, cy, 2 + (c < 0.5 ? 1 : 0), 2, col);
      }
    }
    if (snow > 0.3) for (let i = 0; i < 3; i++) R(ctx, x - 1 - i + sway, top + 4 + i * 4, 2, 1, "#eef3f7");
  };

  // ---------- camp props ----------
  A.woodpile = function (ctx, x, g, wood, snowPx) {
    const n = Math.min(15, Math.ceil(wood / 1.6));
    if (n <= 0) return;
    let k = 0;
    for (let row = 0; k < n && row < 5; row++) {
      const cnt = 5 - row;
      for (let i = 0; i < cnt && k < n; i++, k++) {
        const lx = x + i * 4 + row * 2, ly = g - 3 - row * 3;
        R(ctx, lx, ly, 4, 3, "#7b5434");
        R(ctx, lx + 1, ly + 1, 2, 1, "#c79a63");
        R(ctx, lx, ly, 4, 1, "#8f6640");
      }
    }
    // stakes
    R(ctx, x - 1, g - 10, 1, 10, "#5a3d26");
    R(ctx, x + 20, g - 10, 1, 10, "#5a3d26");
    if (snowPx > 0) {
      const rows = Math.min(5, Math.ceil(n / 5) + (n > 9 ? 1 : 0));
      R(ctx, x + 1, g - 3 - (rows - 1) * 3 - 1, 18 - rows * 2, 1, "#eef3f7");
    }
  };

  A.dryingRack = function (ctx, x, g, pres, fresh, t, snowPx) {
    R(ctx, x, g - 15, 1, 15, "#5a3d26");
    R(ctx, x + 14, g - 15, 1, 15, "#5a3d26");
    R(ctx, x - 1, g - 15, 17, 1, "#6e4b2f");
    const fish = Math.min(5, Math.ceil(pres / 1400));
    for (let i = 0; i < fish; i++) {
      const fx = x + 2 + i * 3;
      R(ctx, fx, g - 14, 1, 1, "#3c2a1c");
      R(ctx, fx, g - 13, 2, 5, i % 2 ? "#b06a3a" : "#9a5a30");
      R(ctx, fx, g - 9, 2, 1, "#6a3a1c");
    }
    if (fresh > 0) {
      // a fresh catch hanging from the end post
      R(ctx, x + 15, g - 12, 1, 1, "#3c2a1c");
      R(ctx, x + 15, g - 11, 2, 4, "#9fb3bd");
      R(ctx, x + 15, g - 11, 1, 1, "#d7e2e6");
    }
    if (snowPx > 0) R(ctx, x - 1, g - 16, 17, 1, "#eef3f7");
  };

  A.cache = function (ctx, x, g, snowPx) {
    R(ctx, x, g - 22, 1, 22, "#5a3d26");
    R(ctx, x + 10, g - 22, 1, 22, "#5a3d26");
    R(ctx, x - 2, g - 22, 15, 2, "#6e4b2f");
    R(ctx, x + 1, g - 28, 9, 6, "#7a6248");
    R(ctx, x + 1, g - 28, 9, 1, "#8f7556");
    R(ctx, x, g - 29, 11, 1, "#4e3a28");
    // tin collar against climbers
    R(ctx, x, g - 12, 1, 2, "#b8bcc0");
    R(ctx, x + 10, g - 12, 1, 2, "#b8bcc0");
    if (snowPx > 0) R(ctx, x - 1, g - 30, 13, 1, "#eef3f7");
  };

  A.snowshoes = function (ctx, x, g) {
    for (const o of [0, 4]) {
      R(ctx, x + o, g - 9, 3, 8, "#7b5434");
      R(ctx, x + o + 1, g - 8, 1, 6, "#d8c9a6");
      R(ctx, x + o + 1, g - 1, 1, 1, "#7b5434");
    }
  };

  A.snareMarker = function (ctx, x, g, n) {
    const m = Math.min(4, Math.ceil(n / 4));
    for (let i = 0; i < m; i++) {
      const sx = x + i * 9;
      R(ctx, sx, g - 6, 1, 6, "#5a3d26");
      R(ctx, sx - 1, g - 6, 3, 1, "#c23b22"); // flagging tape
      R(ctx, sx + 1, g - 3, 2, 1, "#b9b2a0");
      R(ctx, sx + 2, g - 4, 1, 2, "#b9b2a0");
    }
  };

  A.hide = function (ctx, x, g, snowPx) {
    R(ctx, x, g - 14, 1, 14, "#5a3d26");
    R(ctx, x + 11, g - 14, 1, 14, "#5a3d26");
    R(ctx, x, g - 14, 12, 1, "#5a3d26");
    R(ctx, x, g - 4, 12, 1, "#5a3d26");
    R(ctx, x + 2, g - 12, 8, 7, "#a7855c");
    R(ctx, x + 3, g - 11, 6, 5, "#c2a274");
    if (snowPx > 0) R(ctx, x, g - 15, 12, 1, "#eef3f7");
  };

  A.gear = function (ctx, x, g) {
    R(ctx, x, g - 4, 7, 4, "#d9661f");
    R(ctx, x, g - 4, 7, 1, "#f08a3a");
    R(ctx, x + 2, g - 5, 3, 1, "#2b2b2b");
  };

  A.fireRing = function (ctx, x, g) {
    R(ctx, x - 5, g - 2, 11, 2, "#6c6a66");
    for (let i = 0; i < 6; i++) R(ctx, x - 5 + i * 2, g - 2, 1, 1, i % 2 ? "#8c8984" : "#55534f");
  };

  // Animated flame. power 0..2
  A.fire = function (ctx, x, g, t, power) {
    if (power <= 0) {
      R(ctx, x - 3, g - 3, 7, 1, "#3a3330");
      R(ctx, x - 1, g - 4, 3, 1, "#4b4440");
      return;
    }
    R(ctx, x - 4, g - 3, 9, 1, "#5a3a22");
    R(ctx, x - 3, g - 4, 2, 1, "#6a4428");
    R(ctx, x + 2, g - 4, 2, 1, "#6a4428");
    const cols = ["#7a1e0e", "#d2461a", "#f39a2b", "#ffd65a", "#fff2b0"];
    const hgt = 5 + power * 3;
    for (let i = -3; i <= 3; i++) {
      const fl = A.noise(t * 9 + i * 3.7) * 0.6 + A.noise(t * 17 + i * 1.3) * 0.4;
      const h = Math.round((hgt - Math.abs(i) * 1.6) * (0.55 + fl * 0.7));
      for (let y = 0; y < h; y++) {
        const ci = Math.min(4, Math.floor((1 - y / Math.max(1, h)) * 3.2 + (Math.abs(i) < 2 ? 1 : 0)));
        R(ctx, x + i, g - 4 - y, 1, 1, cols[Math.max(0, ci - (y > h - 2 ? 2 : 0))]);
      }
    }
  };

  // Smoke column (deterministic puffs drifting with wind)
  A.smoke = function (ctx, x, y, t, wind, amount, col) {
    const n = Math.round(10 * amount);
    for (let i = 0; i < n; i++) {
      const life = (t * 0.35 + i / n) % 1;
      const px = x + wind * life * 40 + Math.sin(t * 1.3 + i * 2.1) * 2 * life;
      const py = y - life * 34;
      const s = 1 + Math.floor(life * 4);
      ctx.globalAlpha = (1 - life) * 0.55;
      R(ctx, px - s / 2, py, s, s, col || "#b7b4ae");
    }
    ctx.globalAlpha = 1;
  };

  // Shelter: level 0..4 at centre x on ground g.
  A.shelter = function (ctx, x, g, level, snowPx, t, stove) {
    const snowC = "#eef3f7";
    if (level <= 0) return;
    if (level === 1 || level === 2) {
      const x0 = x - 14, x1 = x + 10, hh = 14;
      // interior shadow
      for (let cx = x0; cx <= x1; cx++) {
        const top = g - Math.round(((cx - x0) / (x1 - x0)) * hh);
        if (level === 2) {
          R(ctx, cx, top, 1, g - top, cx > x1 - 2 ? "#2e3b22" : A.hash2(cx, 7) < 0.5 ? "#33502e" : "#2b4527");
          if ((cx * 7) % 5 === 0) R(ctx, cx, top + 3, 1, g - top - 3, "#3f6338");
        } else R(ctx, cx, top + 2, 1, Math.max(0, g - top - 2), "#1c1a16");
      }
      // ridge pole + forked posts
      R(ctx, x1, g - hh - 2, 1, hh + 2, "#5a3d26");
      R(ctx, x1 - 1, g - hh - 3, 1, 1, "#5a3d26");
      R(ctx, x1 + 1, g - hh - 3, 1, 1, "#5a3d26");
      A.line(ctx, x0 - 2, g + 1, x1 + 2, g - hh - 1, "#6e4b2f");
      // bough layer on the roof
      for (let cx = x0; cx <= x1; cx++) {
        const top = g - Math.round(((cx - x0) / (x1 - x0)) * hh);
        R(ctx, cx, top - 1, 1, 3, A.hash2(cx, 3) < 0.5 ? "#2f5534" : "#244428");
        if (A.hash2(cx, 9) < 0.35) R(ctx, cx, top - 2, 1, 1, "#3f6b40");
        if (snowPx > 0) R(ctx, cx, top - 2, 1, Math.min(2, 1 + (snowPx > 4)), snowC);
      }
      if (level === 2) {
        // reflector wall behind the fire
        const rx = x + 40;
        for (let i = 0; i < 4; i++) {
          R(ctx, rx, g - 3 - i * 3, 3, 3, i % 2 ? "#6e4b2f" : "#7b5434");
          R(ctx, rx + 1, g - 2 - i * 3, 1, 1, "#c79a63");
        }
        R(ctx, rx - 1, g - 14, 1, 14, "#5a3d26");
        R(ctx, rx + 3, g - 14, 1, 14, "#5a3d26");
        if (snowPx > 0) R(ctx, rx, g - 13, 3, 1, snowC);
      }
    } else if (level === 3) {
      // debris hut: leaf-litter mound with entrance
      const x0 = x - 18, x1 = x + 14, hh = 15;
      for (let cx = x0; cx <= x1; cx++) {
        const u = (cx - x0) / (x1 - x0);
        const top = g - Math.round(Math.sin(Math.PI * Math.pow(u, 0.85)) * hh);
        for (let y = top; y < g; y++) {
          const hsh = A.hash2(cx * 3, y);
          R(ctx, cx, y, 1, 1, hsh < 0.33 ? "#6b5434" : hsh < 0.66 ? "#7d6340" : "#5a4a2c");
        }
        if (snowPx > 0) R(ctx, cx, top - 1, 1, Math.min(3, 1 + Math.floor(snowPx / 3)), snowC);
      }
      A.line(ctx, x0 - 4, g - 2, x0 + 8, g - hh + 2, "#5a3d26");
      // entrance
      R(ctx, x1 - 9, g - 7, 5, 7, "#17130f");
      R(ctx, x1 - 8, g - 8, 3, 1, "#17130f");
      // the reflector stays
      const rx = x + 40;
      for (let i = 0; i < 4; i++) R(ctx, rx, g - 3 - i * 3, 3, 3, i % 2 ? "#6e4b2f" : "#7b5434");
      R(ctx, rx - 1, g - 14, 1, 14, "#5a3d26");
      R(ctx, rx + 3, g - 14, 1, 14, "#5a3d26");
    } else {
      // half-dugout log cabin
      const x0 = x - 20, x1 = x + 16, wallH = 11;
      for (let row = 0; row < 4; row++) {
        const y = g - 3 - row * 3 + 1;
        R(ctx, x0, y - 2, x1 - x0, 3, row % 2 ? "#6e4b2f" : "#7b5434");
        R(ctx, x0, y - 2, x1 - x0, 1, "#8f6640");
        R(ctx, x0 - 1, y - 2, 2, 3, "#c79a63");
        R(ctx, x1 - 1, y - 2, 2, 3, "#c79a63");
      }
      // earth bank (dugout)
      for (let cx = x0 - 6; cx < x0; cx++) R(ctx, cx, g - (cx - (x0 - 6)), 1, cx - (x0 - 6), "#5b4a32");
      // roof
      for (let cx = x0 - 3; cx <= x1 + 2; cx++) {
        const u = (cx - x0 + 3) / (x1 - x0 + 5);
        const top = g - wallH - 1 - Math.round(Math.sin(Math.PI * u) * 4);
        R(ctx, cx, top, 1, g - wallH - top + 1, "#4f3a22");
        R(ctx, cx, top, 1, 1, "#56703a");
        if (snowPx > 0) R(ctx, cx, top - Math.min(3, 1 + Math.floor(snowPx / 3)), 1, Math.min(3, 1 + Math.floor(snowPx / 3)), snowC);
      }
      // door + window
      R(ctx, x1 - 9, g - 9, 5, 9, "#3a2616");
      R(ctx, x1 - 8, g - 8, 3, 7, "#4a321e");
      R(ctx, x1 - 5, g - 5, 1, 1, "#c79a63");
      R(ctx, x0 + 6, g - 8, 4, 3, "#2b2014");
      ctx.globalAlpha = 0.9;
      R(ctx, x0 + 7, g - 7, 2, 1, "#f0b35a");
      ctx.globalAlpha = 1;
      // smoke hole / chimney
      R(ctx, x0 + 10, g - wallH - 8, 3, 5, "#6c6a66");
    }
    if (stove && level >= 1) {
      const sx = level >= 4 ? x - 6 : x - 2;
      const sy = level >= 4 ? g - 20 : level === 3 ? g - 17 : g - 12;
      R(ctx, sx, sy - 6, 2, 7, "#3c3c40");
      R(ctx, sx - 1, sy - 7, 4, 1, "#2a2a2e");
    }
  };

  A.chimneyPos = function (x, g, level, stove) {
    if (stove) return level >= 4 ? [x - 5, g - 28] : level === 3 ? [x - 1, g - 25] : [x - 1, g - 20];
    if (level >= 4) return [x - 9, g - 20];
    return null;
  };

  A.grave = function (ctx, x, g, snowPx, t) {
    R(ctx, x - 5, g - 2, 11, 2, "#77746d");
    R(ctx, x - 3, g - 3, 7, 1, "#8c8984");
    R(ctx, x, g - 14, 2, 12, "#6e4b2f");
    R(ctx, x - 3, g - 11, 8, 2, "#7b5434");
    R(ctx, x + 1, g - 14, 1, 12, "#8f6640");
    if (snowPx > 0) { R(ctx, x, g - 15, 2, 1, "#eef3f7"); R(ctx, x - 3, g - 12, 8, 1, "#eef3f7"); }
  };

  // Floatplane wreck in the shallows (backstory prop).
  A.wreck = function (ctx, x, wl, frozen, snowPx) {
    // fuselage tilted nose-down into the water
    const body = "#e9e1c9", shade = "#c7bea5", stripe = "#b8402a";
    for (let i = 0; i < 26; i++) {
      const yy = wl - 6 - Math.round(i * 0.32);
      R(ctx, x + i, yy, 1, 6, i > 20 ? shade : body);
      R(ctx, x + i, yy + 3, 1, 1, stripe);
    }
    // windows
    R(ctx, x + 5, wl - 7, 2, 2, "#2d3e4a");
    R(ctx, x + 9, wl - 8, 2, 2, "#2d3e4a");
    // tail fin
    R(ctx, x + 24, wl - 18, 3, 8, body);
    R(ctx, x + 26, wl - 19, 2, 3, stripe);
    // broken wing stub sticking up
    A.line(ctx, x + 8, wl - 10, x + 15, wl - 19, "#d9d0b6");
    A.line(ctx, x + 9, wl - 10, x + 16, wl - 19, "#bdb39a");
    // float pontoon
    R(ctx, x + 2, wl - 1, 16, 2, "#c2c6c8");
    // waterline
    R(ctx, x - 1, wl, 30, 1, frozen ? "#dfe9ef" : "#6d98b0");
    if (snowPx > 0) {
      for (let i = 0; i < 26; i += 1) R(ctx, x + i, wl - 7 - Math.round(i * 0.32), 1, 1, "#f4f7fa");
      R(ctx, x + 24, wl - 19, 3, 1, "#f4f7fa");
    }
  };

  // An old trapper's cabin (shown in the background once found)
  A.oldCabin = function (ctx, x, g) {
    for (let r = 0; r < 4; r++) R(ctx, x, g - 2 - r * 2, 18, 2, r % 2 ? "#5d5248" : "#6b6056");
    A.line(ctx, x - 2, g - 9, x + 9, g - 15, "#4a3a30");
    A.line(ctx, x + 9, g - 15, x + 20, g - 9, "#4a3a30");
    for (let cx = x - 1; cx < x + 20; cx++) {
      const top = g - 9 - Math.round(6 - Math.abs(cx - (x + 9)) * 0.6);
      R(ctx, cx, top, 1, g - 9 - top + 1, "#3d342c");
    }
    R(ctx, x + 12, g - 6, 3, 6, "#1d1814");
    R(ctx, x + 3, g - 6, 3, 2, "#1d1814");
  };

  // Rescue floatplane, flying (dir = -1 means flying left)
  A.plane = function (ctx, x, y, dir, t) {
    const P = painter(ctx, x, y, dir);
    const body = "#f1e7cb", stripe = "#c23b22", dark = "#2d3e4a";
    P(-12, -4, 22, 5, body);
    P(-12, -2, 22, 1, stripe);
    P(6, -3, 3, 2, dark);
    P(2, -3, 3, 2, dark);
    P(9, -3, 2, 3, "#d4c9ab");
    // wing (seen edge-on)
    P(-3, -6, 14, 2, "#e2d6b6");
    P(-3, -6, 14, 1, "#fff6dc");
    // tail
    P(-14, -9, 4, 6, body);
    P(-15, -9, 2, 2, stripe);
    // struts + floats
    P(-2, 1, 1, 3, "#8a8a8a");
    P(6, 1, 1, 3, "#8a8a8a");
    P(-6, 4, 17, 2, "#c2c6c8");
    P(10, 4, 2, 1, "#c2c6c8");
    // propeller blur
    const blink = Math.floor(t * 30) % 2;
    P(11, -6 + blink, 1, 8, "#9aa0a4");
  };

  // ---------- the survivor ----------
  // o = {pose, f, t, cloth, wet, carry}
  A.survivor = function (ctx, x, y, o) {
    const f = o.f || 1, t = o.t || 0, pose = o.pose || "stand";
    const P = painter(ctx, x, y, f);
    const cloth = o.cloth || 0;
    const jacket = cloth >= 2 ? "#8b6845" : "#c8462c";
    const jshade = cloth >= 2 ? "#664a30" : "#8f2f1c";
    const pants = "#34465a", boot = "#2a1e16", skin = "#e2a97e", hat = cloth >= 2 ? "#d8c8a8" : "#2d6e8e";
    const beard = "#6b4a2e", eye = "#20140c";
    const vest = cloth === 1 ? "#7a5a3a" : null;

    const head = (dx, dy) => {
      P(dx, dy, 4, 3, skin);
      P(dx + 2, dy + 1, 1, 1, eye);
      P(dx, dy + 2, 3, 1, beard);
      P(dx - 1, dy - 2, 5, 2, hat);
      if (cloth >= 2) { P(dx - 1, dy, 1, 3, hat); P(dx - 1, dy - 2, 5, 1, "#b7a585"); }
      else P(dx, dy - 3, 2, 1, "#e8e0d0");
    };
    const torso = (dx, dy, w, h) => {
      P(dx, dy, w, h, jacket);
      P(dx, dy, 1, h, jshade);
      if (vest) P(dx + 1, dy, w - 2, h - 1, vest);
      if (cloth >= 2) P(dx, dy + h - 1, w, 1, "#d8c8a8");
    };
    const leg = (dx, dy, h) => { P(dx, dy, 2, h, pants); P(dx, dy + h - 1, 2, 1, boot); };
    const arm = (x0, y0, x1, y1) => { P.L(x0, y0, x1, y1, jshade); P(x1, y1, 1, 1, skin); };

    if (pose === "lie" || pose === "dead" || pose === "sleep") {
      // lying on the ground, head toward facing direction
      P(-7, -3, 2, 3, boot);
      P(-5, -3, 5, 3, pants);
      P(0, -4, 6, 4, jacket);
      P(0, -4, 6, 1, jshade);
      P(6, -4, 3, 3, skin);
      P(6, -5, 3, 1, hat);
      if (pose === "sleep") {
        // blanket
        P(-6, -5, 13, 3, "#6d5a8a");
        P(-6, -5, 13, 1, "#8572a3");
      }
      return;
    }
    if (pose === "swim") {
      // only head and flailing arms above water
      const a = Math.sin(t * 14);
      head(-2, -5);
      arm(-3, -3, -5, -6 - Math.round(a * 2));
      arm(2, -3, 4, -6 + Math.round(a * 2));
      return;
    }
    if (pose === "sit" || pose === "craft" || pose === "tea" || pose === "huddle") {
      P(-1, -3, 6, 2, pants);
      P(4, -3, 2, 3, boot);
      torso(-3, -8, 5, 5);
      head(-2, -11);
      if (pose === "craft") {
        const k = Math.round(Math.sin(t * 9));
        arm(1, -7, 4, -4 + k);
        P(4, -4 + k, 2, 1, "#c9b48a");
      } else if (pose === "tea") {
        arm(1, -7, 3, -6);
        P(3, -7, 2, 2, "#9aa6ad");
        if (Math.floor(t * 3) % 2) P(3, -9, 1, 1, "#e6ecef");
      } else if (pose === "huddle") {
        arm(1, -7, 2, -5);
      } else arm(1, -7, 3, -5);
      return;
    }
    if (pose === "kneel" || pose === "icefish" || pose === "crouch") {
      P(-3, -3, 5, 3, pants);
      P(-4, -1, 2, 1, boot);
      torso(-3, -8, 5, 5);
      if (pose === "crouch") {
        head(-1, -10);
        arm(1, -7, 0, -10);
        return;
      }
      head(-2, -11);
      if (pose === "icefish") {
        const j = Math.round(Math.sin(t * 5) * 1);
        arm(1, -7, 3, -5 + j);
        P.L(3, -5 + j, 7, -6 + j, "#6e4b2f");
        P.L(7, -6 + j, 7, 0, "#cfd8dc");
      } else arm(1, -7, 4, -3);
      return;
    }
    if (pose === "bend") {
      leg(-3, -5, 5);
      leg(0, -5, 5);
      P(-3, -8, 6, 4, jacket);
      P(-3, -8, 6, 1, jshade);
      P(2, -9, 4, 4, jacket);
      if (vest) P(-2, -8, 4, 3, vest);
      P(5, -9, 3, 3, skin);
      P(7, -8, 1, 1, eye);
      P(4, -11, 4, 2, hat);
      const k = Math.round(Math.sin(t * 6));
      arm(4, -6, 5 + k, -2);
      return;
    }
    // ---- upright poses ----
    let stride = 0, bob = 0;
    if (pose === "walk" || pose === "carry" || pose === "run") {
      const fr = Math.floor(t * (pose === "run" ? 14 : 8)) % 4;
      stride = [1, 0, -1, 0][fr] * (pose === "run" ? 2 : 1);
      bob = fr % 2 ? -1 : 0;
    }
    const sh = o.shiver ? (Math.floor(t * 20) % 2) : 0;
    const by = bob;
    P.L = P.L;
    leg(-3 + stride + sh, -5, 5);
    leg(1 - stride + sh, -5, 5);
    torso(-3 + sh, -10 + by, 6, 5);
    head(-2 + sh + (pose === "run" ? 1 : 0), -13 + by);
    if (o.wet) { P(-3, -6 + by, 1, 1, "#7fb4d6"); if (Math.floor(t * 6) % 2) P(2, -2, 1, 1, "#7fb4d6"); }

    const tool = "#6e4b2f", steel = "#a9b1b6";
    switch (pose) {
      case "chop": {
        const a = (t * 2.2) % 1;
        if (a < 0.45) { // raised
          arm(1, -9, 2, -14);
          P.L(2, -14, -1, -18, tool);
          P(-2, -19, 3, 2, steel);
        } else {
          arm(1, -9, 4, -7);
          P.L(4, -7, 8, -4, tool);
          P(8, -6, 2, 3, steel);
          if (a < 0.6) { P(10, -8, 1, 1, "#c79a63"); P(11, -10, 1, 1, "#c79a63"); }
        }
        break;
      }
      case "build": {
        const a = (t * 3) % 1;
        if (a < 0.5) { arm(1, -9, 3, -13); P.L(3, -13, 3, -16, tool); P(2, -17, 3, 2, "#5a3d26"); }
        else { arm(1, -9, 5, -9); P.L(5, -9, 8, -9, tool); P(8, -11, 2, 3, "#5a3d26"); }
        break;
      }
      case "fish": {
        const sway = Math.sin(t * 2) * 1.2;
        arm(1, -9, 4, -8);
        P.L(4, -8, 14, -17 + Math.round(sway), tool);
        const tipX = 14, tipY = -17 + Math.round(sway);
        const lineEnd = o.lineTo || [24, 7];
        P.L(tipX, tipY, lineEnd[0], lineEnd[1], "rgba(220,230,235,0.8)");
        if (o.catch) { P(lineEnd[0] - 1, lineEnd[1] - 3, 2, 3, "#9fb3bd"); P(lineEnd[0], lineEnd[1] - 4, 1, 1, "#d7e2e6"); }
        else P(lineEnd[0], lineEnd[1] - 1, 1, 1, "#e0402a");
        break;
      }
      case "big": {
        const k = Math.floor(t * 6) % 2;
        arm(-2, -9, -5, -15 - k);
        arm(2, -9, 5, -15 + k);
        break;
      }
      case "wave": {
        const k = Math.floor(t * 5) % 2;
        arm(-2, -9, -4, -12);
        arm(2, -9, 4 + k, -15);
        break;
      }
      case "throw": {
        const a = (t * 2) % 1;
        if (a < 0.5) arm(1, -9, -2, -13); else arm(1, -9, 6, -11);
        break;
      }
      case "douse": {
        arm(1, -9, 5, -11);
        P(5, -13, 3, 3, "#8a9297");
        const k = Math.floor(t * 8) % 3;
        P(8, -13 + k, 1, 1, "#9ad0f0"); P(9, -12 + k * 2, 1, 1, "#9ad0f0");
        break;
      }
      case "carry": {
        const c = o.carry || "logs";
        if (c === "logs") { P(-6, -12 + by, 11, 2, "#7b5434"); P(-6, -12 + by, 11, 1, "#8f6640"); P(4, -12 + by, 1, 2, "#c79a63"); arm(1, -9 + by, 2, -11 + by); }
        else if (c === "fish") { arm(1, -9, 3, -6); P(3, -6, 1, 1, "#3c2a1c"); P(3, -5, 2, 4, "#9fb3bd"); P(5, -5, 1, 3, "#9fb3bd"); }
        else if (c === "hare") { arm(1, -9, 3, -6); P(3, -6, 3, 4, o.winter ? "#f0f0ea" : "#8b6e4e"); P(3, -8, 1, 2, o.winter ? "#f0f0ea" : "#8b6e4e"); }
        else if (c === "basket") { arm(1, -9, 3, -6); P(2, -6, 4, 3, "#9a7a4a"); P(2, -7, 4, 1, o.berry || "#3a3a7a"); }
        else if (c === "bird") { arm(1, -9, 3, -6); P(3, -6, 3, 3, "#5a4a3a"); }
        else if (c === "pot") { arm(1, -9, 4, -7); P(4, -8, 3, 3, "#8a9297"); }
        else arm(1, -9, 3, -6);
        arm(-2, -9 + by, -3 - stride, -6 + by);
        break;
      }
      case "climb": {
        arm(-1, -9, 0, -15);
        arm(2, -9, 2, -15);
        break;
      }
      case "walk":
      case "run": {
        arm(1, -9 + by, 2 + stride, -6 + by);
        arm(-2, -9 + by, -3 - stride, -6 + by);
        if (o.torch) { P(3 + stride, -9, 1, 4, tool); P(3 + stride, -11, 1, 2, "#ffb347"); }
        break;
      }
      default: {
        arm(2, -9, 2, -6);
        arm(-3, -9, -3, -6);
      }
    }
  };

  // ---------- animals ----------
  A.bear = function (ctx, x, y, f, t, moving, rear) {
    const P = painter(ctx, x, y, f);
    const c = "#1b1814", c2 = "#2a2520", muzzle = "#6a5440";
    if (rear) {
      P(-3, -18, 7, 15, c);
      P(1, -22, 5, 5, c);
      P(5, -20, 2, 2, muzzle);
      P(1, -23, 1, 1, c2); P(4, -23, 1, 1, c2);
      P(3, -21, 1, 1, "#d8c27a");
      P(4, -16, 4, 2, c); P(-4, -16, 2, 4, c);
      P(-3, -3, 3, 3, c); P(1, -3, 3, 3, c);
      return;
    }
    const fr = moving ? Math.floor(t * 8) % 2 : 0;
    P(-9, -9, 16, 6, c);
    P(-6, -11, 8, 2, c2);
    P(-9, -9, 2, 2, c2);
    P(6, -9, 5, 4, c);
    P(10, -7, 3, 2, muzzle);
    P(12, -7, 1, 1, "#0a0806");
    P(7, -10, 1, 1, c);
    P(9, -10, 1, 1, c);
    P(9, -8, 1, 1, "#d8c27a");
    const legs = fr ? [[-8, 0], [-4, 1], [1, 0], [5, 1]] : [[-7, 1], [-3, 0], [2, 1], [4, 0]];
    for (const [lx, o] of legs) P(lx, -3, 2, 3 - o, c);
  };

  A.moose = function (ctx, x, y, f, t, moving) {
    const P = painter(ctx, x, y, f);
    const c = "#3e2a1c", c2 = "#2c1e14", leg = "#8a7a66", ant = "#cbb68c";
    const fr = moving ? Math.floor(t * 7) % 2 : 0;
    P(-10, -17, 17, 7, c);
    P(-4, -19, 8, 2, c2);
    P(-10, -17, 2, 3, c2);
    P(6, -19, 3, 5, c);
    P(8, -19, 6, 3, c);
    P(13, -18, 2, 3, c2);
    P(9, -16, 1, 3, c2); // bell
    P(10, -18, 1, 1, "#e0d09a");
    // palmate antlers
    P(4, -23, 6, 2, ant); P(4, -25, 1, 2, ant); P(6, -25, 1, 2, ant); P(9, -24, 1, 1, ant);
    P(9, -22, 1, 2, ant);
    const L = fr ? [-9, -5, 2, 5] : [-8, -6, 3, 4];
    L.forEach((lx, i) => { P(lx, -10, 1, 10, leg); P(lx, -10, 1, 3, c); if ((i + fr) % 2) P(lx, -1, 2, 1, "#2a2018"); });
  };

  A.wolf = function (ctx, x, y, f, t, moving, winter) {
    const P = painter(ctx, x, y, f);
    const c = winter ? "#8f8b84" : "#77726b", belly = "#b9b3a8", d = "#4e4a45";
    const fr = moving ? Math.floor(t * 10) % 2 : 0;
    P(-6, -7, 11, 4, c);
    P(-6, -7, 11, 1, d);
    P(-4, -4, 7, 1, belly);
    P(4, -9, 4, 3, c);
    P(8, -8, 2, 2, c);
    P(4, -10, 1, 1, d); P(6, -10, 1, 1, d);
    P.L(-7, -7, -10, -4 - fr, c);
    const legs = fr ? [-5, -2, 2, 4] : [-4, -3, 1, 3];
    legs.forEach((lx) => P(lx, -3, 1, 3, d));
  };
  A.wolfEyes = function (ctx, x, y, f, t, glow) {
    const P = painter(ctx, x, y, f);
    const blink = A.hash(Math.floor(t * 1.7) + x) < 0.12;
    if (blink) return;
    ctx.globalAlpha = glow;
    P(6, -9, 1, 1, "#ffe36b");
    P(8, -9, 1, 1, "#ffe36b");
    ctx.globalAlpha = 1;
  };

  A.porcupine = function (ctx, x, y, f, t) {
    const P = painter(ctx, x, y, f);
    P(-4, -4, 8, 4, "#3a2e24");
    P(-3, -5, 6, 1, "#3a2e24");
    for (let i = -4; i < 4; i++) P(i, -6 - (i % 2 ? 1 : 0), 1, 1, "#d8cbb0");
    P(4, -3, 2, 2, "#2a221a");
    P(5, -3, 1, 1, "#0a0806");
  };

  A.hare = function (ctx, x, y, f, t, winter) {
    const P = painter(ctx, x, y, f);
    const c = winter ? "#f0f0ea" : "#8b6e4e";
    P(-3, -4, 5, 3, c);
    P(2, -5, 2, 2, c);
    P(2, -8, 1, 3, c);
    P(3, -4, 1, 1, "#20140c");
    P(-3, -1, 2, 1, c); P(1, -1, 2, 1, c);
  };

  A.grouse = function (ctx, x, y, f, t, flying) {
    const P = painter(ctx, x, y, f);
    P(-2, -4, 5, 3, "#4e4034");
    P(2, -5, 2, 2, "#2a221a");
    P(3, -5, 1, 1, "#c23b22");
    P(-4, -4, 2, 2, "#2a221a");
    if (flying) { const k = Math.floor(t * 12) % 2; P(-1, -6 - k * 2, 3, 2, "#6a5a4a"); }
    else P(0, -1, 1, 1, "#3a2e24");
  };

  A.raven = function (ctx, x, y, f, t) {
    const P = painter(ctx, x, y, f);
    const hop = Math.floor(t * 3 + x) % 3 === 0 ? -1 : 0;
    P(-2, -3 + hop, 4, 2, "#121214");
    P(2, -4 + hop, 2, 2, "#121214");
    P(4, -3 + hop, 1, 1, "#3a3a40");
    P(-3, -3 + hop, 1, 1, "#121214");
  };

  A.mouse = function (ctx, x, y, f) {
    const P = painter(ctx, x, y, f);
    P(-1, -2, 3, 2, "#7d736a");
    P(2, -2, 1, 1, "#7d736a");
    P(-2, -1, 1, 1, "#9d938a");
  };

  A.carcass = function (ctx, x, y) {
    R(ctx, x - 9, y - 4, 18, 4, "#4a2e20");
    R(ctx, x - 7, y - 5, 12, 1, "#5a3a28");
    R(ctx, x - 3, y - 3, 6, 2, "#8a3a30");
    R(ctx, x + 9, y - 4, 3, 3, "#3e2a1c");
    A.line(ctx, x + 10, y - 5, x + 14, y - 9, "#cbb68c");
    A.line(ctx, x + 12, y - 6, x + 12, y - 9, "#cbb68c");
  };

  A.bush = function (ctx, x, g, col, berry, seed, snow) {
    for (let i = 0; i < 14; i++) {
      const a = A.hash2(seed, i), b = A.hash2(seed + 1, i);
      R(ctx, x + Math.round((a - 0.5) * 10), g - 1 - Math.round(b * 5), 2, 2, col);
    }
    if (berry) for (let i = 0; i < 4; i++) R(ctx, x - 3 + i * 2, g - 2 - (i % 2) * 2, 1, 1, berry);
    if (snow) R(ctx, x - 4, g - 5, 8, 1, "#eef3f7");
  };
})();

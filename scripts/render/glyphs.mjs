/**
 * Lancer Stelar Map: everything drawn with the 2D canvas — structures (gates, stations, fleets, ships,
 * beacons, wrecks), phenomena (nebulae, anomalies, comets), small bodies (belts, fields, moonlets, debris),
 * regions, routes, orbits, labels and markers. Coordinates are device pixels; `k` = device pixels per css pixel.
 */
import { TAU, hashSeed, hexToRgb, hexToRgba, mix, rng, shade } from "../constants.mjs";
import { tileNoise, glowSprite } from "./sky.mjs";

const GLOW = glowSprite(64, 2.0);
const tintCache = new Map();

/** The glow sprite in a colour (cached). */
export function tintedGlow(color) {
  let c = tintCache.get(color);
  if ( c ) return c;
  c = document.createElement("canvas");
  c.width = c.height = 64;
  const ctx = c.getContext("2d");
  ctx.drawImage(GLOW, 0, 0);
  ctx.globalCompositeOperation = "source-in";
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 64, 64);
  tintCache.set(color, c);
  if ( tintCache.size > 200 ) tintCache.delete(tintCache.keys().next().value);
  return c;
}

export function glow(ctx, x, y, r, color, alpha = 1) {
  if ( r < 0.5 || alpha <= 0 ) return;
  const prev = ctx.globalCompositeOperation;
  ctx.globalCompositeOperation = "lighter";
  ctx.globalAlpha = Math.min(1, alpha);
  ctx.drawImage(tintedGlow(color), x - r, y - r, r * 2, r * 2);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = prev;
}

const phaseOf = id => (hashSeed(id) % 1000) / 1000 * TAU;

/* ---------------------------------------------------------------------------------------------- */
/* Rocks                                                                                            */
/* ---------------------------------------------------------------------------------------------- */

const rockCache = new Map();
function rockSprites(color) {
  let sheet = rockCache.get(color);
  if ( sheet ) return sheet;
  sheet = [];
  const r = rng(hashSeed(color) + 5);
  for ( let i = 0; i < 10; i++ ) {
    const c = document.createElement("canvas");
    c.width = c.height = 24;
    const ctx = c.getContext("2d");
    const n = 7 + Math.floor(r() * 5);
    ctx.beginPath();
    for ( let j = 0; j < n; j++ ) {
      const a = (j / n) * TAU;
      const rad = 7 + r() * 4.5;
      const x = 12 + Math.cos(a) * rad;
      const y = 12 + Math.sin(a) * rad * (0.7 + r() * 0.3);
      j ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.closePath();
    const g = ctx.createLinearGradient(4, 4, 20, 20);
    g.addColorStop(0, shade(color, 0.35));
    g.addColorStop(0.55, color);
    g.addColorStop(1, shade(color, -0.6));
    ctx.fillStyle = g;
    ctx.fill();
    ctx.fillStyle = hexToRgba(shade(color, -0.5), 0.6);
    ctx.beginPath();
    ctx.arc(10 + r() * 5, 10 + r() * 5, 1.5 + r() * 1.5, 0, TAU);
    ctx.fill();
    sheet.push(c);
  }
  rockCache.set(color, sheet);
  return sheet;
}

function drawRock(ctx, sprites, x, y, size, rot, i) {
  if ( size < 1.1 ) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillRect(x - size / 2, y - size / 2, Math.max(size, 0.8), Math.max(size, 0.8));
    return;
  }
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  ctx.setTransform(c, s, -s, c, x, y);
  ctx.drawImage(sprites[i % sprites.length], -size / 2, -size / 2, size, size);
}

/**
 * Asteroid belt: a ring of rocks around (cx, cy). R and w in px; t = map time (s).
 * Rocks are generated from the seed, so every screen sees the same belt.
 */
export function drawBelt(ctx, o, cx, cy, R, w, zoomRock, t, k, view) {
  const color = o.color ?? "#9a8a78";
  // Dust band.
  ctx.strokeStyle = hexToRgba(color, 0.07);
  ctx.lineWidth = Math.max(w, 1);
  ctx.beginPath();
  ctx.arc(cx, cy, Math.max(R, 1), 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = hexToRgba(color, 0.05);
  ctx.lineWidth = Math.max(w * 0.45, 1);
  ctx.stroke();
  const rockPx = 2.2 * (o.rock ?? 1) * zoomRock;
  if ( R < 3 ) return;
  const count = Math.min(2600, Math.round((TAU * R / Math.max(rockPx * 2.2, 2.2)) * (o.dens ?? 1) * 0.6));
  const r = rng(o.seed ?? 1);
  const sprites = rockSprites(color);
  ctx.fillStyle = hexToRgba(color, 0.85);
  const W = view.W;
  const H = view.H;
  const spin = (o.s ?? 0.4) * Math.PI / 180;
  for ( let i = 0; i < count; i++ ) {
    const a0 = r() * TAU;
    const off = (r() + r() + r() - 1.5) / 1.5;
    const rr = R + off * w * 0.5;
    const speed = spin * Math.pow(R / Math.max(rr, 1), 1.5);
    const a = a0 + t * speed;
    const x = cx + Math.cos(a) * rr;
    const y = cy + Math.sin(a) * rr;
    const size = rockPx * (0.4 + r() * r() * 1.8);
    const rot = r() * TAU + t * (r() - 0.5) * 2;
    if ( x < -20 || y < -20 || x > W + 20 || y > H + 20 ) continue;
    drawRock(ctx, sprites, x, y, size, rot, i);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

/** Loose asteroid field: rocks spread in a disc that turns slowly; each rock tumbles. */
export function drawField(ctx, o, cx, cy, R, zoomRock, t, k, view) {
  const color = o.color ?? "#8a7d70";
  const r = rng(o.seed ?? 1);
  const count = Math.min(900, Math.round(70 * (o.dens ?? 1) * Math.min(4, Math.max(1, R / 60))));
  const sprites = rockSprites(color);
  const rockPx = 3.4 * (o.rock ?? 1) * zoomRock;
  const spin = (o.s ?? 0.6) * Math.PI / 180;
  ctx.fillStyle = hexToRgba(color, 0.85);
  glow(ctx, cx, cy, R * 1.25, shade(color, -0.3), 0.18);
  for ( let i = 0; i < count; i++ ) {
    const a0 = r() * TAU;
    const d = Math.sqrt(-2 * Math.log(Math.max(r(), 1e-4))) * 0.42;
    const rr = Math.min(d, 1.15) * R;
    const a = a0 + t * spin * (1.2 - Math.min(d, 1) * 0.6);
    const x = cx + Math.cos(a) * rr;
    const y = cy + Math.sin(a) * rr;
    const size = rockPx * (0.35 + r() * r() * 2.2);
    const rot = r() * TAU + t * (r() - 0.5) * 1.6;
    if ( x < -20 || y < -20 || x > view.W + 20 || y > view.H + 20 ) continue;
    drawRock(ctx, sprites, x, y, size, rot, i);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

/**
 * Small bodies on a tilted ellipse around a planet (decorative moonlets or the debris of a shattered world).
 * `side` = "back" or "front": the back half goes under the planet, the front half over it.
 */
export function drawSatellites(ctx, o, x, y, rpx, t, side, kind, count) {
  const r = rng((o.seed ?? 1) + (kind === "debris" ? 99 : 7));
  const color = kind === "debris" ? "#6a5a50" : "#b8b2a8";
  const sprites = rockSprites(color);
  ctx.fillStyle = color;
  for ( let i = 0; i < count; i++ ) {
    const R = rpx * (kind === "debris" ? 1.15 + r() * 0.9 : 1.7 + i * 0.55 + r() * 0.3);
    const flat = kind === "debris" ? 0.22 + r() * 0.2 : 0.3 + r() * 0.15;
    const speed = (kind === "debris" ? 0.35 : 0.6) / Math.pow(R / rpx, 1.5);
    const a = r() * TAU + t * speed;
    const sin = Math.sin(a);
    const front = sin > 0;
    const size = kind === "debris" ? rpx * (0.05 + r() * 0.11) : rpx * (0.12 + r() * 0.1);
    if ( (side === "front") !== front ) continue;
    const px = x + Math.cos(a) * R;
    const py = y + sin * R * flat;
    if ( kind === "debris" ) {
      drawRock(ctx, sprites, px, py, Math.max(size, 1), r() * TAU + t, i);
      if ( r() < 0.3 ) glow(ctx, px, py, size * 2.5, "#ff6a30", 0.35);
    }
    else {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const g = ctx.createRadialGradient(px - size * 0.3, py - size * 0.3, size * 0.1, px, py, size);
      g.addColorStop(0, "#e8e4dc");
      g.addColorStop(1, "#4a4640");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, Math.max(size, 0.8), 0, TAU);
      ctx.fill();
    }
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

/* ---------------------------------------------------------------------------------------------- */
/* Nebulae                                                                                          */
/* ---------------------------------------------------------------------------------------------- */

const nebCache = new Map();
function nebulaTexture(o) {
  const key = `${o.seed}|${o.color}|${o.color2}|${(o.dens ?? 1).toFixed(2)}`;
  let c = nebCache.get(key);
  if ( c ) return c;
  const S = 128;
  const n1 = tileNoise(S, 3, o.seed ?? 1, 5);
  const n2 = tileNoise(S, 5, (o.seed ?? 1) + 77, 4);
  const c1 = hexToRgb(o.color ?? "#3a6cff");
  const c2 = hexToRgb(o.color2 ?? "#c03aa0");
  c = document.createElement("canvas");
  c.width = c.height = S;
  const ctx = c.getContext("2d");
  const img = ctx.createImageData(S, S);
  const dens = o.dens ?? 1;
  for ( let y = 0; y < S; y++ ) {
    for ( let x = 0; x < S; x++ ) {
      const i = y * S + x;
      const dx = (x + 0.5) / S * 2 - 1;
      const dy = (y + 0.5) / S * 2 - 1;
      const d = Math.sqrt(dx * dx + dy * dy);
      const mask = Math.max(0, 1 - Math.pow(Math.min(1, d * (1.05 - (n2[i] - 0.5) * 0.5)), 1.6));
      const a = Math.min(1, Math.max(0, (n1[i] - 0.32) * 1.9)) * mask * dens;
      const b = Math.min(1, Math.max(0, (n2[i] - 0.4) * 2)) * mask * dens;
      img.data[i * 4] = Math.min(255, c1[0] * a + c2[0] * b);
      img.data[i * 4 + 1] = Math.min(255, c1[1] * a + c2[1] * b);
      img.data[i * 4 + 2] = Math.min(255, c1[2] * a + c2[2] * b);
      img.data[i * 4 + 3] = Math.min(255, 255 * Math.max(a, b) * 1.1);
    }
  }
  ctx.putImageData(img, 0, 0);
  nebCache.set(key, c);
  if ( nebCache.size > 60 ) nebCache.delete(nebCache.keys().next().value);
  return c;
}

export function drawNebula(ctx, o, x, y, R, t) {
  const tex = nebulaTexture(o);
  const spin = (o.spin ?? 0.3) * 0.02;
  const prev = ctx.globalCompositeOperation;
  ctx.globalCompositeOperation = "screen";
  for ( const [scale, dir, alpha] of [[1, 1, 0.9], [0.82, -1.35, 0.55]] ) {
    const a = t * spin * dir + (o.seed % 628) / 100;
    const s = R * 2 * scale;
    const c = Math.cos(a);
    const sn = Math.sin(a);
    ctx.setTransform(c, sn, -sn, c, x, y);
    ctx.globalAlpha = alpha;
    ctx.drawImage(tex, -s / 2, -s / 2, s, s);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = prev;
}

/* ---------------------------------------------------------------------------------------------- */
/* Comets                                                                                           */
/* ---------------------------------------------------------------------------------------------- */

/** `away` = unit vector pointing away from the star (the tail side). */
export function drawComet(ctx, o, x, y, rpx, away, t, k) {
  const color = o.color ?? "#bfe8ff";
  const L = Math.max(rpx * (o.tail ?? 10), 12 * k);
  const ax = away[0];
  const ay = away[1];
  const nx = -ay;
  const ny = ax;
  const prev = ctx.globalCompositeOperation;
  ctx.globalCompositeOperation = "lighter";
  // Dust tail (wide, curved, warm).
  const bend = L * 0.25;
  const ex = x + ax * L + nx * bend;
  const ey = y + ay * L + ny * bend;
  const g = ctx.createLinearGradient(x, y, ex, ey);
  g.addColorStop(0, hexToRgba(mix(color, "#fff0d0", 0.5), 0.55));
  g.addColorStop(1, hexToRgba(color, 0));
  ctx.fillStyle = g;
  const w = Math.max(rpx * 1.6, 2 * k);
  ctx.beginPath();
  ctx.moveTo(x + nx * w * 0.4, y + ny * w * 0.4);
  ctx.quadraticCurveTo(x + ax * L * 0.5 + nx * (bend * 0.6 + w * 2.2), y + ay * L * 0.5 + ny * (bend * 0.6 + w * 2.2), ex + nx * w * 3, ey + ny * w * 3);
  ctx.lineTo(ex - nx * w, ey - ny * w);
  ctx.quadraticCurveTo(x + ax * L * 0.5 - nx * w, y + ay * L * 0.5 - ny * w, x - nx * w * 0.4, y - ny * w * 0.4);
  ctx.closePath();
  ctx.fill();
  // Ion tail (straight, thin, blue), shimmering.
  const shimmer = 0.75 + 0.25 * Math.sin(t * 3.1 + phaseOf(o.id));
  const ix = x + ax * L * 1.3;
  const iy = y + ay * L * 1.3;
  const gi = ctx.createLinearGradient(x, y, ix, iy);
  gi.addColorStop(0, `rgba(140,200,255,${0.6 * shimmer})`);
  gi.addColorStop(1, "rgba(140,200,255,0)");
  ctx.strokeStyle = gi;
  ctx.lineWidth = Math.max(rpx * 0.5, 1 * k);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(ix, iy);
  ctx.stroke();
  ctx.globalCompositeOperation = prev;
  glow(ctx, x, y, Math.max(rpx * 4, 6 * k), color, 0.8);
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(x, y, Math.max(rpx * 0.6, 1 * k), 0, TAU);
  ctx.fill();
}

/* ---------------------------------------------------------------------------------------------- */
/* Structures                                                                                       */
/* ---------------------------------------------------------------------------------------------- */

export function drawGate(ctx, o, x, y, R, t, k, anim) {
  const color = o.color ?? "#4fd1ff";
  const ph = phaseOf(o.id);
  const active = o.active !== false;
  const steel = mix("#8a98a8", color, 0.15);
  if ( active ) {
    glow(ctx, x, y, R * 2.6, color, 0.35 + 0.1 * Math.sin(t * 1.3 + ph));
    // Event surface.
    const g = ctx.createRadialGradient(x, y, 0, x, y, R * 0.86);
    g.addColorStop(0, hexToRgba(mix(color, "#ffffff", 0.6), 0.85));
    g.addColorStop(0.5, hexToRgba(color, 0.45));
    g.addColorStop(1, hexToRgba(shade(color, -0.4), 0.15));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, R * 0.86, 0, TAU);
    ctx.fill();
    // Swirl arcs.
    ctx.lineCap = "round";
    for ( let i = 0; i < 3; i++ ) {
      const a = t * (0.9 + i * 0.35) * (i % 2 ? -1 : 1) + ph + i * 2.1;
      ctx.strokeStyle = hexToRgba(mix(color, "#ffffff", 0.4), 0.55 - i * 0.12);
      ctx.lineWidth = Math.max(R * 0.06, 0.8 * k);
      ctx.beginPath();
      ctx.arc(x, y, R * (0.25 + i * 0.2), a, a + 2.2);
      ctx.stroke();
    }
  }
  // Ring with rotating segments.
  ctx.lineWidth = Math.max(R * 0.17, 1.4 * k);
  ctx.strokeStyle = steel;
  ctx.beginPath();
  ctx.arc(x, y, R, 0, TAU);
  ctx.stroke();
  const segs = 8;
  const rot = (anim === "off" ? 0 : t * 0.25) + ph;
  ctx.lineWidth = Math.max(R * 0.24, 1.8 * k);
  for ( let i = 0; i < segs; i++ ) {
    const a = rot + (i / segs) * TAU;
    ctx.strokeStyle = i % 2 ? shade(steel, -0.35) : shade(steel, 0.25);
    ctx.beginPath();
    ctx.arc(x, y, R, a, a + 0.22);
    ctx.stroke();
    if ( active && i % 2 === 0 ) {
      const lx = x + Math.cos(a + 0.11) * R;
      const ly = y + Math.sin(a + 0.11) * R;
      glow(ctx, lx, ly, Math.max(R * 0.22, 2 * k), color, 0.5 + 0.5 * Math.sin(t * 4 + i));
    }
  }
  // Blink flash every ~9 s.
  if ( active && anim !== "off" ) {
    const cycle = (t + ph * 2) % 9;
    if ( cycle < 1.4 ) {
      const e = cycle / 1.4;
      ctx.strokeStyle = hexToRgba(mix(color, "#ffffff", 0.5), (1 - e) * 0.85);
      ctx.lineWidth = Math.max(R * 0.08, 1 * k) * (1 - e) + 0.5 * k;
      ctx.beginPath();
      ctx.arc(x, y, R * (1 + e * 2.4), 0, TAU);
      ctx.stroke();
      if ( e < 0.25 ) glow(ctx, x, y, R * 3.2, "#ffffff", (0.25 - e) * 3);
    }
  }
}

function navLight(ctx, x, y, size, color, on) {
  if ( !on ) return;
  glow(ctx, x, y, size * 3, color, 0.9);
  ctx.fillStyle = color;
  ctx.fillRect(x - size / 2, y - size / 2, size, size);
}

export function drawStation(ctx, o, x, y, R, t, k, faction, parentAngle) {
  const color = o.color ?? "#c8d4e0";
  const accent = faction ?? "#4fd1ff";
  const ph = phaseOf(o.id);
  const blink = Math.sin(t * 3 + ph) > 0.6;
  const lw = Math.max(R * 0.1, 0.8 * k);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  switch ( o.variant ) {
    case "torre": {
      const a = Number.isFinite(parentAngle) ? parentAngle : -Math.PI / 2;
      const cx = Math.cos(a);
      const sy = Math.sin(a);
      ctx.strokeStyle = hexToRgba(color, 0.35);
      ctx.lineWidth = Math.max(lw * 0.4, 0.6 * k);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + cx * R * 4, y + sy * R * 4);
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = lw * 1.6;
      ctx.beginPath();
      ctx.moveTo(x - cx * R, y - sy * R);
      ctx.lineTo(x + cx * R, y + sy * R);
      ctx.stroke();
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.ellipse(x, y, R * 0.7, R * 0.25, a + Math.PI / 2, 0, TAU);
      ctx.stroke();
      navLight(ctx, x - cx * R, y - sy * R, Math.max(R * 0.18, 1.5 * k), "#ff5050", blink);
      break;
    }
    case "estaleiro": {
      const rot = Number.isFinite(parentAngle) ? parentAngle + Math.PI / 2 : 0;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      ctx.strokeRect(-R * 1.2, -R * 0.55, R * 2.4, R * 1.1);
      for ( let i = -2; i <= 2; i++ ) {
        ctx.beginPath();
        ctx.moveTo(i * R * 0.5, -R * 0.55);
        ctx.lineTo(i * R * 0.5, R * 0.55);
        ctx.stroke();
      }
      ctx.fillStyle = shade(color, -0.45);
      ctx.beginPath();
      ctx.moveTo(-R * 0.9, -R * 0.22);
      ctx.lineTo(R * 0.6, -R * 0.22);
      ctx.lineTo(R * 0.95, 0);
      ctx.lineTo(R * 0.6, R * 0.22);
      ctx.lineTo(-R * 0.9, R * 0.22);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      const r = rng(Math.floor(t * 6) + hashSeed(o.id));
      for ( let i = 0; i < 3; i++ ) {
        if ( r() < 0.5 ) continue;
        glow(ctx, x + (r() - 0.5) * R * 1.8, y + (r() - 0.5) * R * 0.8, Math.max(R * 0.25, 2 * k), "#fff2b0", 0.9);
      }
      break;
    }
    case "posto": {
      ctx.fillStyle = shade(color, -0.35);
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      ctx.beginPath();
      for ( let i = 0; i < 6; i++ ) {
        const a = (i / 6) * TAU + Math.PI / 6;
        const px = x + Math.cos(a) * R * 0.7;
        const py = y + Math.sin(a) * R * 0.7;
        i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x, y - R * 0.7);
      ctx.lineTo(x, y - R * 1.5);
      ctx.stroke();
      navLight(ctx, x, y - R * 1.5, Math.max(R * 0.2, 1.5 * k), accent, blink);
      break;
    }
    case "cidade": {
      const rot = t * 0.08 + ph;
      for ( let i = 0; i < 7; i++ ) {
        const a = rot + (i / 7) * TAU;
        const rr = i === 0 ? 0 : R * (0.55 + (i % 2) * 0.35);
        const px = x + Math.cos(a) * rr;
        const py = y + Math.sin(a) * rr;
        ctx.fillStyle = i === 0 ? color : shade(color, -0.25);
        ctx.beginPath();
        ctx.ellipse(px, py, R * 0.32, R * 0.14, a, 0, TAU);
        ctx.fill();
        if ( i && blink ) glow(ctx, px, py, R * 0.3, accent, 0.5);
      }
      break;
    }
    default: {
      const rot = t * 0.4 + ph;
      ctx.strokeStyle = color;
      ctx.lineWidth = lw * 1.3;
      ctx.beginPath();
      ctx.arc(x, y, R, 0, TAU);
      ctx.stroke();
      ctx.lineWidth = lw * 0.7;
      for ( let i = 0; i < 4; i++ ) {
        const a = rot + (i / 4) * TAU;
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(a) * R * 0.25, y + Math.sin(a) * R * 0.25);
        ctx.lineTo(x + Math.cos(a) * R, y + Math.sin(a) * R);
        ctx.stroke();
      }
      ctx.fillStyle = shade(color, -0.2);
      ctx.beginPath();
      ctx.arc(x, y, R * 0.28, 0, TAU);
      ctx.fill();
      navLight(ctx, x + Math.cos(rot) * R, y + Math.sin(rot) * R, Math.max(R * 0.16, 1.4 * k), "#ff5050", blink);
      navLight(ctx, x + Math.cos(rot + Math.PI) * R, y + Math.sin(rot + Math.PI) * R, Math.max(R * 0.16, 1.4 * k), "#50ff80", !blink);
      glow(ctx, x, y, R * 1.6, accent, 0.18);
    }
  }
}

function chevron(ctx, x, y, size, heading, fill, engine, t, ph) {
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  ctx.setTransform(c, s, -s, c, x, y);
  const flame = 0.7 + 0.3 * Math.sin(t * 18 + ph);
  glow(ctx, -size * 0.8, 0, size * (0.6 + 0.4 * flame), engine, 0.8);
  ctx.setTransform(c, s, -s, c, x, y);
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(size, 0);
  ctx.lineTo(-size * 0.7, size * 0.6);
  ctx.lineTo(-size * 0.35, 0);
  ctx.lineTo(-size * 0.7, -size * 0.6);
  ctx.closePath();
  ctx.fill();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

export function drawFleet(ctx, o, x, y, R, heading, t, k, color) {
  const n = Math.max(1, Math.round(o.count ?? 5));
  const ph = phaseOf(o.id);
  const size = Math.max(R * 0.32, 2.2 * k);
  const back = [-Math.cos(heading), -Math.sin(heading)];
  const side = [-Math.sin(heading), Math.cos(heading)];
  glow(ctx, x, y, R * 2.2, color, 0.15);
  for ( let i = 0; i < n; i++ ) {
    const row = Math.ceil(i / 2);
    const dir = i === 0 ? 0 : (i % 2 ? 1 : -1);
    const bob = Math.sin(t * 1.3 + i * 1.7 + ph) * size * 0.15;
    const px = x + back[0] * row * size * 1.6 + side[0] * dir * row * size * 1.25 + side[0] * bob;
    const py = y + back[1] * row * size * 1.6 + side[1] * dir * row * size * 1.25 + side[1] * bob;
    chevron(ctx, px, py, size, heading, i === 0 ? mix(color, "#ffffff", 0.35) : color, "#9fd8ff", t, ph + i);
  }
}

export function drawShip(ctx, o, x, y, R, heading, t, k, moving) {
  const color = o.color ?? "#ffd34d";
  const ph = phaseOf(o.id);
  const size = Math.max(R, 4 * k);
  // Party marker: pulsing ring.
  const pulse = (t * 0.6 + ph) % 1;
  ctx.strokeStyle = hexToRgba(color, (1 - pulse) * 0.6);
  ctx.lineWidth = 1.2 * k;
  ctx.beginPath();
  ctx.arc(x, y, size * (1.4 + pulse * 1.6), 0, TAU);
  ctx.stroke();
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  const flame = (moving ? 1.6 : 0.8) * (0.75 + 0.25 * Math.sin(t * 22 + ph));
  ctx.setTransform(c, s, -s, c, x, y);
  glow(ctx, -size * 0.9, 0, size * flame, "#8fd8ff", 0.9);
  ctx.setTransform(c, s, -s, c, x, y);
  ctx.fillStyle = shade(color, -0.3);
  ctx.beginPath();
  ctx.moveTo(size * 1.1, 0);
  ctx.lineTo(-size * 0.2, size * 0.3);
  ctx.lineTo(-size * 0.8, size * 0.75);
  ctx.lineTo(-size * 0.6, 0);
  ctx.lineTo(-size * 0.8, -size * 0.75);
  ctx.lineTo(-size * 0.2, -size * 0.3);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(size * 1.1, 0);
  ctx.lineTo(-size * 0.3, size * 0.22);
  ctx.lineTo(-size * 0.3, -size * 0.22);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#e8f8ff";
  ctx.fillRect(size * 0.25, -size * 0.07, size * 0.3, size * 0.14);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

export function drawBeacon(ctx, o, x, y, R, t, k) {
  const color = o.color ?? "#7fffb0";
  const ph = phaseOf(o.id);
  for ( let i = 0; i < 2; i++ ) {
    const p = (t * 0.5 + ph + i * 0.5) % 1;
    ctx.strokeStyle = hexToRgba(color, (1 - p) * 0.55);
    ctx.lineWidth = 1 * k;
    ctx.beginPath();
    ctx.arc(x, y, R * (0.8 + p * 3), 0, TAU);
    ctx.stroke();
  }
  glow(ctx, x, y, R * 2, color, 0.45);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y - R);
  ctx.lineTo(x + R * 0.6, y);
  ctx.lineTo(x, y + R);
  ctx.lineTo(x - R * 0.6, y);
  ctx.closePath();
  ctx.fill();
}

export function drawWreck(ctx, o, x, y, R, t, k) {
  const color = o.color ?? "#9a8f84";
  const r = rng(o.seed ?? 3);
  for ( let i = 0; i < 5; i++ ) {
    const a = r() * TAU;
    const d = R * (0.2 + r() * 0.8);
    const px = x + Math.cos(a + t * 0.03) * d;
    const py = y + Math.sin(a + t * 0.03) * d;
    const rot = r() * TAU + t * (r() - 0.5) * 0.6;
    const size = R * (0.25 + r() * 0.45);
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    ctx.setTransform(c, s, -s, c, px, py);
    ctx.fillStyle = i % 2 ? shade(color, -0.35) : color;
    ctx.beginPath();
    ctx.moveTo(-size, -size * 0.3);
    ctx.lineTo(size * 0.8, -size * 0.45);
    ctx.lineTo(size, size * 0.2);
    ctx.lineTo(-size * 0.4, size * 0.4);
    ctx.closePath();
    ctx.fill();
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if ( Math.sin(t * 2.7 + phaseOf(o.id)) > 0.85 ) glow(ctx, x + R * 0.3, y - R * 0.2, R * 0.8, "#ffb060", 0.8);
}

export function drawAnomaly(ctx, o, x, y, R, t, k, color) {
  const ph = phaseOf(o.id);
  const prev = ctx.globalCompositeOperation;
  ctx.globalCompositeOperation = "lighter";
  ctx.lineCap = "round";
  switch ( o.variant ) {
    case "fenda": {
      const r = rng(Math.floor(t * 8) + hashSeed(o.id));
      for ( const [dx, col] of [[-1.5, "#ff2040"], [1.5, "#ff9a40"], [0, "#ffffff"]] ) {
        ctx.strokeStyle = hexToRgba(col, col === "#ffffff" ? 0.8 : 0.5);
        ctx.lineWidth = Math.max(R * (col === "#ffffff" ? 0.06 : 0.14), 1 * k);
        ctx.beginPath();
        for ( let i = 0; i <= 8; i++ ) {
          const yy = y - R + (i / 8) * R * 2;
          const xx = x + dx * k + (r() - 0.5) * R * 0.35 * Math.sin((i / 8) * Math.PI);
          i ? ctx.lineTo(xx, yy) : ctx.moveTo(xx, yy);
        }
        ctx.stroke();
      }
      glow(ctx, x, y, R * 1.8, color, 0.4 + 0.2 * Math.sin(t * 7 + ph));
      break;
    }
    case "distorcao": {
      for ( let i = 0; i < 4; i++ ) {
        const p = (t * 0.35 + i / 4 + ph) % 1;
        ctx.strokeStyle = hexToRgba(color, Math.sin(p * Math.PI) * 0.5);
        ctx.lineWidth = Math.max(R * 0.05, 1 * k);
        ctx.beginPath();
        ctx.ellipse(x, y, R * (0.3 + p * 1.2), R * (0.3 + p * 1.2) * 0.85, t * 0.2, 0, TAU);
        ctx.stroke();
      }
      glow(ctx, x, y, R * 1.2, color, 0.3);
      break;
    }
    case "minhoca": {
      glow(ctx, x, y, R * 2, color, 0.35);
      for ( let arm = 0; arm < 3; arm++ ) {
        ctx.strokeStyle = hexToRgba(mix(color, "#ffffff", 0.3), 0.55);
        ctx.lineWidth = Math.max(R * 0.07, 1 * k);
        ctx.beginPath();
        for ( let i = 0; i <= 30; i++ ) {
          const f = i / 30;
          const a = -t * 1.4 + ph + arm * (TAU / 3) + f * 4.5;
          const rr = R * (0.15 + f * 1.05);
          const px = x + Math.cos(a) * rr;
          const py = y + Math.sin(a) * rr * 0.8;
          i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
        }
        ctx.stroke();
      }
      ctx.globalCompositeOperation = "source-over";
      const g = ctx.createRadialGradient(x, y, 0, x, y, R * 0.45);
      g.addColorStop(0, "rgba(0,0,0,1)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, R * 0.45, 0, TAU);
      ctx.fill();
      break;
    }
    default: {
      // Paracausal: counter-rotating broken rings with a chromatic split and glitching shards.
      glow(ctx, x, y, R * 2.2, color, 0.3 + 0.15 * Math.sin(t * 1.7 + ph));
      const rings = [[1, 0.6, 5], [0.72, -0.9, 3], [0.45, 1.5, 2]];
      for ( const [rr, sp, n] of rings ) {
        for ( const [off, col] of [[-1.2, "#ff3060"], [1.2, "#30d0ff"], [0, mix(color, "#ffffff", 0.4)]] ) {
          ctx.strokeStyle = hexToRgba(col, 0.45);
          ctx.lineWidth = Math.max(R * 0.05, 0.8 * k);
          for ( let i = 0; i < n; i++ ) {
            const a = t * sp + ph + (i / n) * TAU;
            ctx.beginPath();
            ctx.arc(x + off * k, y, R * rr, a, a + (TAU / n) * 0.6);
            ctx.stroke();
          }
        }
      }
      const r = rng(Math.floor(t * 5) + hashSeed(o.id));
      ctx.fillStyle = hexToRgba(mix(color, "#ffffff", 0.5), 0.7);
      for ( let i = 0; i < 4; i++ ) {
        if ( r() < 0.4 ) continue;
        const a = r() * TAU;
        const d = R * r() * 0.6;
        ctx.fillRect(x + Math.cos(a) * d, y + Math.sin(a) * d, R * 0.25 * r() + k, Math.max(k, R * 0.05));
      }
    }
  }
  ctx.globalCompositeOperation = prev;
}

/** Players see an unknown thing as a pulsing question mark. */
export function drawUnknown(ctx, x, y, R, t, k, id) {
  const ph = phaseOf(id);
  const p = (t * 0.7 + ph) % 1;
  ctx.setLineDash([3 * k, 3 * k]);
  ctx.strokeStyle = `rgba(255, 196, 80, ${0.35 + 0.35 * Math.sin(t * 2 + ph)})`;
  ctx.lineWidth = 1.2 * k;
  ctx.beginPath();
  ctx.arc(x, y, R, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = `rgba(255, 196, 80, ${(1 - p) * 0.5})`;
  ctx.beginPath();
  ctx.arc(x, y, R * (1 + p), 0, TAU);
  ctx.stroke();
  ctx.fillStyle = "rgba(255, 210, 120, 0.95)";
  ctx.font = `700 ${Math.round(R * 1.1)}px Signika, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("?", x, y + R * 0.05);
}

/* ---------------------------------------------------------------------------------------------- */
/* Bodies without WebGL                                                                             */
/* ---------------------------------------------------------------------------------------------- */

export function drawBodyFallback(ctx, b, x, y, R) {
  const c1 = b.hex1;
  const c2 = b.hex2;
  if ( b.kind === 1 || b.kind === 2 ) {
    glow(ctx, x, y, R * (b.kind === 2 ? 6 : 3.4), c2, 0.9);
    const g = ctx.createRadialGradient(x, y, 0, x, y, R);
    g.addColorStop(0, "#ffffff");
    g.addColorStop(0.6, c1);
    g.addColorStop(1, c2);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, R, 0, TAU);
    ctx.fill();
    return;
  }
  if ( b.kind === 3 ) {
    ctx.strokeStyle = hexToRgba(c1, 0.8);
    ctx.lineWidth = R * 0.5;
    ctx.beginPath();
    ctx.ellipse(x, y, R * 2.6, R * 0.7, 0, 0, TAU);
    ctx.stroke();
    ctx.fillStyle = "#000";
    ctx.beginPath();
    ctx.arc(x, y, R, 0, TAU);
    ctx.fill();
    return;
  }
  const lx = b.light?.[0] ?? -0.5;
  const ly = -(b.light?.[1] ?? 0.6);
  const g = ctx.createRadialGradient(x + lx * R * 0.5, y + ly * R * 0.5, R * 0.1, x, y, R);
  g.addColorStop(0, shade(c2, 0.2));
  g.addColorStop(0.5, c1);
  g.addColorStop(1, shade(c1, -0.75));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, R, 0, TAU);
  ctx.fill();
}

/* ---------------------------------------------------------------------------------------------- */
/* Lines and areas                                                                                  */
/* ---------------------------------------------------------------------------------------------- */

/** Rounded closed path through screen points (midpoint quadratic smoothing). */
export function pathPolygon(ctx, pts, smooth) {
  const n = pts.length / 2;
  ctx.beginPath();
  if ( !smooth || n < 3 ) {
    for ( let i = 0; i < n; i++ ) i ? ctx.lineTo(pts[i * 2], pts[i * 2 + 1]) : ctx.moveTo(pts[0], pts[1]);
    ctx.closePath();
    return;
  }
  const mid = i => {
    const a = i % n;
    const b = (i + 1) % n;
    return [(pts[a * 2] + pts[b * 2]) / 2, (pts[a * 2 + 1] + pts[b * 2 + 1]) / 2];
  };
  const m0 = mid(0);
  ctx.moveTo(m0[0], m0[1]);
  for ( let i = 1; i <= n; i++ ) {
    const p = i % n;
    const m = mid(i);
    ctx.quadraticCurveTo(pts[p * 2], pts[p * 2 + 1], m[0], m[1]);
  }
  ctx.closePath();
}

export function drawRegion(ctx, o, pts, color, t, k, selected) {
  pathPolygon(ctx, pts, o.smooth);
  ctx.fillStyle = hexToRgba(color, o.opacity ?? 0.12);
  ctx.fill();
  if ( o.border === "nenhuma" && !selected ) return;
  ctx.lineJoin = "round";
  if ( o.border === "brilho" ) {
    ctx.strokeStyle = hexToRgba(color, 0.18);
    ctx.lineWidth = 7 * k;
    ctx.stroke();
    ctx.strokeStyle = hexToRgba(mix(color, "#ffffff", 0.3), 0.75);
    ctx.lineWidth = 1.4 * k;
    ctx.stroke();
  }
  else {
    if ( o.border === "tracejada" ) {
      ctx.setLineDash([9 * k, 6 * k]);
      ctx.lineDashOffset = -t * 6 * k;
    }
    ctx.strokeStyle = hexToRgba(color, 0.75);
    ctx.lineWidth = 1.5 * k;
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if ( selected ) {
    ctx.strokeStyle = "rgba(120, 220, 255, 0.9)";
    ctx.lineWidth = 2 * k;
    ctx.setLineDash([4 * k, 4 * k]);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

/** Points of a route on screen: straight, curved (quadratic) or through waypoints. */
export function routePath(a, b, mids, curve) {
  const pts = [a, ...mids, b];
  if ( mids.length || !curve ) return { pts, ctrl: null };
  const mx = (a[0] + b[0]) / 2;
  const my = (a[1] + b[1]) / 2;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  return { pts, ctrl: [mx - dy * curve * 0.5, my + dx * curve * 0.5] };
}

function pointOnRoute(path, f) {
  const { pts, ctrl } = path;
  if ( ctrl ) {
    const a = pts[0];
    const b = pts[1];
    const u = 1 - f;
    return [u * u * a[0] + 2 * u * f * ctrl[0] + f * f * b[0], u * u * a[1] + 2 * u * f * ctrl[1] + f * f * b[1]];
  }
  const lens = [];
  let total = 0;
  for ( let i = 1; i < pts.length; i++ ) {
    const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    lens.push(l);
    total += l;
  }
  let d = f * total;
  for ( let i = 0; i < lens.length; i++ ) {
    if ( d <= lens[i] || i === lens.length - 1 ) {
      const q = lens[i] ? d / lens[i] : 0;
      return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * q, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * q];
    }
    d -= lens[i];
  }
  return pts[0];
}

export function strokeRoute(ctx, path) {
  const { pts, ctrl } = path;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  if ( ctrl ) ctx.quadraticCurveTo(ctrl[0], ctrl[1], pts[1][0], pts[1][1]);
  else for ( let i = 1; i < pts.length; i++ ) ctx.lineTo(pts[i][0], pts[i][1]);
}

export function drawRoute(ctx, o, path, style, color, t, k, selected, anim) {
  const width = (o.width ?? style.width) * k;
  ctx.lineCap = "round";
  strokeRoute(ctx, path);
  if ( selected ) {
    ctx.strokeStyle = "rgba(120, 220, 255, 0.35)";
    ctx.lineWidth = width + 6 * k;
    ctx.stroke();
  }
  ctx.strokeStyle = hexToRgba(color, 0.18);
  ctx.lineWidth = width + 3 * k;
  ctx.stroke();
  ctx.setLineDash(style.dash.map(v => v * k));
  ctx.lineDashOffset = anim === "off" ? 0 : -t * 14 * k;
  ctx.strokeStyle = hexToRgba(color, 0.85);
  ctx.lineWidth = width;
  ctx.stroke();
  ctx.setLineDash([]);
  if ( style.pulse && anim !== "off" ) {
    const ph = phaseOf(o.id);
    for ( let i = 0; i < 2; i++ ) {
      const f = ((t * 0.12 + ph + i * 0.5) % 1);
      const p = pointOnRoute(path, f);
      glow(ctx, p[0], p[1], 6 * k, color, Math.sin(f * Math.PI) * 0.9);
    }
  }
}

export function midOfRoute(path) {
  return pointOnRoute(path, 0.5);
}

/* ---------------------------------------------------------------------------------------------- */
/* Text and markers                                                                                 */
/* ---------------------------------------------------------------------------------------------- */

export const FONT_TITLE = "\"Bruno Ace\", Orbitron, Signika, sans-serif";
export const FONT_BODY = "Signika, \"Segoe UI\", sans-serif";

export function text(ctx, str, x, y, { size = 12, color = "#dfeaff", align = "center", base = "top", weight = 600, font = FONT_BODY, spacing = 0, outline = "rgba(3,6,12,0.85)", k = 1, alpha = 1 } = {}) {
  ctx.font = `${weight} ${Math.round(size)}px ${font}`;
  ctx.textAlign = align;
  ctx.textBaseline = base;
  if ( "letterSpacing" in ctx ) ctx.letterSpacing = `${spacing}px`;
  ctx.globalAlpha = alpha;
  if ( outline ) {
    ctx.lineJoin = "round";
    ctx.strokeStyle = outline;
    ctx.lineWidth = Math.max(2, size * 0.22) * Math.min(k, 2);
    ctx.strokeText(str, x, y);
  }
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
  if ( "letterSpacing" in ctx ) ctx.letterSpacing = "0px";
  ctx.globalAlpha = 1;
  return ctx.measureText(str).width;
}

/** Corner-bracket reticle around a selected thing. */
export function drawReticle(ctx, x, y, R, t, k, color = "#5fd8ff") {
  const r = Math.max(R * 1.3, 12 * k);
  const a = t * 0.6;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5 * k;
  for ( let i = 0; i < 4; i++ ) {
    const b = a + (i / 4) * TAU;
    ctx.beginPath();
    ctx.arc(x, y, r, b - 0.32, b + 0.32);
    ctx.stroke();
  }
  ctx.setLineDash([2 * k, 5 * k]);
  ctx.strokeStyle = hexToRgba(color, 0.45);
  ctx.lineWidth = 1 * k;
  ctx.beginPath();
  ctx.arc(x, y, r * 1.18, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);
}

export function drawPing(ctx, x, y, age, color, name, k) {
  const life = 3;
  if ( age > life ) return false;
  for ( let i = 0; i < 3; i++ ) {
    const p = (age - i * 0.35) / 1.6;
    if ( p < 0 || p > 1 ) continue;
    ctx.strokeStyle = hexToRgba(color, (1 - p) * 0.9);
    ctx.lineWidth = 2.2 * k * (1 - p) + 0.6 * k;
    ctx.beginPath();
    ctx.arc(x, y, (8 + p * 46) * k, 0, TAU);
    ctx.stroke();
  }
  glow(ctx, x, y, 16 * k, color, Math.max(0, 1 - age / life));
  if ( name ) text(ctx, name, x, y + 14 * k, { size: 12 * k, color, alpha: Math.max(0, 1 - age / life), k });
  return true;
}

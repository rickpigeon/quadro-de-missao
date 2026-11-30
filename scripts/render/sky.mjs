/**
 * Lancer Stelar Map: the background (2D canvas): deep-space gradient, two drifting nebula layers,
 * three parallax star layers with twinkling stars, and the odd shooting star.
 * Everything heavy is generated once per map look (seed + theme) into small tileable canvases.
 */
import { THEMES } from "../catalog.mjs";
import { hexToRgb, rng } from "../constants.mjs";

const TILE = 512;
const NEB = 256;

/** Tileable value noise (fBm), values in 0..1. */
export function tileNoise(size, period, seed, octaves = 5) {
  const out = new Float32Array(size * size);
  const r = rng(seed);
  let amp = 0.5;
  let total = 0;
  for ( let o = 0; o < octaves; o++ ) {
    const per = period << o;
    const lattice = new Float32Array(per * per);
    for ( let i = 0; i < lattice.length; i++ ) lattice[i] = r();
    const cell = size / per;
    for ( let y = 0; y < size; y++ ) {
      const gy = y / cell;
      const y0 = Math.floor(gy);
      let ty = gy - y0;
      ty = ty * ty * (3 - 2 * ty);
      const ya = (y0 % per) * per;
      const yb = ((y0 + 1) % per) * per;
      for ( let x = 0; x < size; x++ ) {
        const gx = x / cell;
        const x0 = Math.floor(gx);
        let tx = gx - x0;
        tx = tx * tx * (3 - 2 * tx);
        const xa = x0 % per;
        const xb = (x0 + 1) % per;
        const top = lattice[ya + xa] + (lattice[ya + xb] - lattice[ya + xa]) * tx;
        const bot = lattice[yb + xa] + (lattice[yb + xb] - lattice[yb + xa]) * tx;
        out[y * size + x] += amp * (top + (bot - top) * ty);
      }
    }
    total += amp;
    amp *= 0.5;
  }
  for ( let i = 0; i < out.length; i++ ) out[i] /= total;
  return out;
}

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function makeCanvas(w, h) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

/** A soft round sprite used for glows (white, drawn with globalAlpha). */
export function glowSprite(size = 64, falloff = 2.2) {
  const c = makeCanvas(size, size);
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for ( let i = 0; i <= 8; i++ ) {
    const t = i / 8;
    g.addColorStop(t, `rgba(255,255,255,${Math.pow(1 - t, falloff).toFixed(3)})`);
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return c;
}

export class Sky {
  constructor() {
    this.key = "";
    this.glow = glowSprite(32, 2.6);
    this.meteor = null;
    this.nextMeteor = 0;
  }

  prepare(map) {
    const s = map.style;
    const theme = THEMES[s.theme] ?? THEMES.abismo;
    const key = `${s.theme}|${s.seed}|${s.stars.toFixed(2)}`;
    if ( key === this.key ) return;
    this.key = key;
    this.theme = theme;
    const r = rng(s.seed);
    const tint = hexToRgb(theme.star);
    // Star layers: far (many, faint), mid, near (few, bright, twinkling).
    const counts = [900, 260, 46].map(n => Math.round(n * s.stars));
    const sizes = [[0.35, 0.8], [0.6, 1.1], [0.9, 1.7]];
    this.layers = counts.map((count, li) => {
      const c = makeCanvas(TILE, TILE);
      const ctx = c.getContext("2d");
      const bright = [];
      for ( let i = 0; i < count; i++ ) {
        const x = r() * TILE;
        const y = r() * TILE;
        const rad = sizes[li][0] + r() * (sizes[li][1] - sizes[li][0]);
        const warm = r();
        const col = warm < 0.15 ? [255, 214, 170] : (warm < 0.32 ? [170, 200, 255] : tint);
        const a = (li === 0 ? 0.25 : 0.4) + r() * (li === 0 ? 0.45 : 0.6);
        ctx.fillStyle = `rgba(${col[0]},${col[1]},${col[2]},${a.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x, y, rad, 0, Math.PI * 2);
        ctx.fill();
        if ( li === 2 ) bright.push({ x, y, rad, col: `rgb(${col[0]},${col[1]},${col[2]})`, w: 0.6 + r() * 2.2, ph: r() * 6.28 });
      }
      return { canvas: c, bright };
    });
    // Nebula tile.
    this.nebula = null;
    if ( theme.neb ) {
      const n1 = tileNoise(NEB, 3, s.seed + 11, 6);
      const n2 = tileNoise(NEB, 4, s.seed + 29, 5);
      const n3 = tileNoise(NEB, 8, s.seed + 47, 4);
      const c1 = hexToRgb(theme.neb[0]);
      const c2 = hexToRgb(theme.neb[1]);
      const c = makeCanvas(NEB, NEB);
      const ctx = c.getContext("2d");
      const img = ctx.createImageData(NEB, NEB);
      for ( let i = 0; i < NEB * NEB; i++ ) {
        const a = smooth(0.42, 0.85, n1[i]) * (0.65 + 0.5 * n3[i]);
        const b = smooth(0.5, 0.9, n2[i]) * (0.6 + 0.5 * n3[i]);
        const dust = smooth(0.62, 0.9, n3[i]) * 0.25;
        img.data[i * 4] = Math.min(255, c1[0] * a + c2[0] * b + 30 * dust);
        img.data[i * 4 + 1] = Math.min(255, c1[1] * a + c2[1] * b + 30 * dust);
        img.data[i * 4 + 2] = Math.min(255, c1[2] * a + c2[2] * b + 40 * dust);
        img.data[i * 4 + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
      this.nebula = c;
    }
  }

  /** Fill a layer tiled across the screen with a pixel offset. */
  tiled(ctx, img, W, H, ox, oy, scale) {
    const size = img.width * scale;
    let sx = ((ox % size) + size) % size - size;
    let sy = ((oy % size) + size) % size - size;
    for ( let y = sy; y < H; y += size ) {
      for ( let x = sx; x < W; x += size ) ctx.drawImage(img, x, y, size, size);
    }
    return { sx, sy, size };
  }

  /**
   * cam = { x, y, zoom } in map units; px = device pixels per css pixel; t = seconds; anim = "full"|"reduced"|"off"
   */
  draw(ctx, W, H, cam, map, t, anim, px) {
    const s = map.style;
    const theme = this.theme ?? THEMES.abismo;
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    const g = ctx.createRadialGradient(W * 0.5, H * 0.45, 0, W * 0.5, H * 0.5, Math.hypot(W, H) * 0.6);
    g.addColorStop(0, theme.bg[1]);
    g.addColorStop(1, theme.bg[0]);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    const panX = cam.x * cam.zoom * px;
    const panY = cam.y * cam.zoom * px;
    const drift = anim === "off" ? 0 : t;

    if ( this.nebula && s.nebula > 0 ) {
      ctx.globalCompositeOperation = "screen";
      ctx.globalAlpha = Math.min(1, s.nebula * 0.62);
      this.tiled(ctx, this.nebula, W, H, -panX * 0.035 + drift * 2.2 * px, -panY * 0.035 + drift * 0.8 * px, 4.2 * px);
      ctx.globalAlpha = Math.min(1, s.nebula * 0.34);
      this.tiled(ctx, this.nebula, W, H, -panX * 0.02 - drift * 1.4 * px + 300, -panY * 0.02 + drift * 1.1 * px + 170, 6.6 * px);
    }

    ctx.globalCompositeOperation = "lighter";
    const factors = [0.01, 0.025, 0.06];
    this.layers?.forEach((layer, i) => {
      ctx.globalAlpha = i === 0 ? 0.85 : 1;
      const { sx, sy, size } = this.tiled(ctx, layer.canvas, W, H, -panX * factors[i], -panY * factors[i], px);
      if ( i !== 2 || anim === "off" ) return;
      // Twinkle: the near layer's bright stars get a pulsing glow.
      for ( let y = sy; y < H; y += size ) {
        for ( let x = sx; x < W; x += size ) {
          for ( const b of layer.bright ) {
            const a = 0.5 + 0.5 * Math.sin(t * b.w + b.ph);
            if ( a < 0.35 ) continue;
            const gx = x + b.x * px;
            const gy = y + b.y * px;
            if ( gx < -20 || gy < -20 || gx > W + 20 || gy > H + 20 ) continue;
            const rad = (b.rad * 3.2 + a * 2.5) * px;
            ctx.globalAlpha = (a - 0.3) * 0.75;
            ctx.drawImage(this.glow, gx - rad, gy - rad, rad * 2, rad * 2);
            if ( a > 0.95 && b.rad > 1.45 ) {
              ctx.globalAlpha = (a - 0.95) * 9;
              ctx.fillStyle = b.col;
              ctx.fillRect(gx - rad * 1.1, gy - 0.35 * px, rad * 2.2, 0.7 * px);
              ctx.fillRect(gx - 0.35 * px, gy - rad * 1.1, 0.7 * px, rad * 2.2);
            }
          }
        }
      }
    });

    if ( anim === "full" ) this.drawMeteor(ctx, W, H, t, px);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
  }

  drawMeteor(ctx, W, H, t, px) {
    if ( !this.meteor && t > this.nextMeteor ) {
      const fromLeft = Math.random() < 0.5;
      this.meteor = {
        x: Math.random() * W, y: Math.random() * H * 0.6,
        vx: (fromLeft ? 1 : -1) * (500 + Math.random() * 500) * px, vy: (180 + Math.random() * 260) * px,
        born: t, life: 0.55 + Math.random() * 0.4
      };
      this.nextMeteor = t + 6 + Math.random() * 14;
    }
    const m = this.meteor;
    if ( !m ) return;
    const age = t - m.born;
    if ( age > m.life || age < 0 ) {
      this.meteor = null;
      return;
    }
    const k = age / m.life;
    const hx = m.x + m.vx * age;
    const hy = m.y + m.vy * age;
    const tx = hx - m.vx * 0.12;
    const ty = hy - m.vy * 0.12;
    const grad = ctx.createLinearGradient(hx, hy, tx, ty);
    const a = Math.sin(k * Math.PI) * 0.9;
    grad.addColorStop(0, `rgba(255,255,255,${a})`);
    grad.addColorStop(1, "rgba(160,200,255,0)");
    ctx.globalAlpha = 1;
    ctx.strokeStyle = grad;
    ctx.lineWidth = 1.6 * px;
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.lineTo(tx, ty);
    ctx.stroke();
  }
}

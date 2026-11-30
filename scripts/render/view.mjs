/**
 * Lancer Stelar Map: the map engine. Three stacked canvases:
 *   under (2D)  sky, image, grid, nebulae, regions, zones, orbits, routes, belts, fields, comets, trails
 *   gl (WebGL2) stars, pulsars, black holes, planets, moons
 *   over (2D)   satellites in front, structures, labels, selection, ruler, pings, scale bar
 * Positions come from the map's shared clock, so every screen shows the orbits in the same place.
 * Framework-free: the window (app.mjs) feeds it the map and the pointer, and it draws.
 */
import { DEG, TAU, clamp, glColor, hexToRgba, lerp, mix, now } from "../constants.mjs";
import { LIGHT_TYPES, ROUTE_STYLES, STAR_VARIANTS, UNITS, baseRadius, variantOf } from "../catalog.mjs";
import { mapTime } from "../store.mjs";
import { HZ } from "../generator.mjs";
import { describe, measure } from "../travel.mjs";
import { BodyGL, KIND } from "./gl.mjs";
import { Sky } from "./sky.mjs";
import * as G from "./glyphs.mjs";

const MIN_PX = { star: 3.2, neutron: 2.6, blackhole: 3.4, planet: 2, moon: 1.1, gate: 4.5, station: 3.5, fleet: 4.5, ship: 5, beacon: 3, wreck: 3, anomaly: 5, comet: 1.5 };
const GL_TYPES = new Set(["star", "neutron", "blackhole", "planet", "moon"]);
const STRUCTS = new Set(["gate", "station", "fleet", "ship", "beacon", "wreck", "anomaly"]);
const SCALED = new Set([...GL_TYPES, ...STRUCTS, "comet"]);
const ease = f => (f < 0.5 ? 4 * f * f * f : 1 - Math.pow(-2 * f + 2, 3) / 2);
const LABEL_PRIO = { star: 60, blackhole: 60, neutron: 55, gate: 58, ship: 70, station: 45, planet: 40, fleet: 42, anomaly: 44, nebula: 35, field: 25, belt: 20, beacon: 24, wreck: 22, comet: 18, moon: 12 };

export class StarView {
  constructor(host, opts = {}) {
    this.host = host;
    host.classList.add("lsm-view");
    const mk = cls => {
      const c = document.createElement("canvas");
      c.className = cls;
      host.append(c);
      return c;
    };
    this.cUnder = mk("lsm-c lsm-c-under");
    this.cGl = mk("lsm-c lsm-c-gl");
    this.cOver = mk("lsm-c lsm-c-over");
    this.fxEl = document.createElement("div");
    this.fxEl.className = "lsm-scan";
    host.append(this.fxEl);
    this.ctxU = this.cUnder.getContext("2d");
    this.ctxO = this.cOver.getContext("2d");
    this.gl = new BodyGL(this.cGl);
    this.sky = new Sky();
    this.cam = { x: 0, y: 0, zoom: 1 };
    this.flight = null;
    this.map = null;
    this.byId = new Map();
    this.showHidden = false;
    this.selection = new Set();
    this.hover = null;
    this.pings = [];
    this.ruler = null;
    this.draft = null;
    this.snap = null;
    this.travelPreview = null;
    this.overrides = new Map();
    this.anim = opts.anim ?? "full";
    this.quality = opts.quality ?? 1;
    this.onView = opts.onView ?? (() => null);
    this.W = 1;
    this.H = 1;
    this.k = 1;
    this.dirty = true;
    this.last = 0;
    this.hits = [];
    this.images = new Map();
    this.pos = new Map();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    this.loop = this.loop.bind(this);
    this.raf = requestAnimationFrame(this.loop);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    try {
      this.gl.gl?.getExtension("WEBGL_lose_context")?.loseContext();
    } catch ( err ) { /* ignore */ }
  }

  /* ---------------------------------------------------------------------------------------------- */
  /* Setup                                                                                            */
  /* ---------------------------------------------------------------------------------------------- */

  resize() {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    const k = (window.devicePixelRatio || 1) * this.quality;
    this.cssW = w;
    this.cssH = h;
    this.k = k;
    this.W = Math.max(1, Math.round(w * k));
    this.H = Math.max(1, Math.round(h * k));
    for ( const c of [this.cUnder, this.cOver] ) {
      if ( c.width !== this.W ) c.width = this.W;
      if ( c.height !== this.H ) c.height = this.H;
    }
    this.dirty = true;
  }

  setPrefs({ anim, quality, scan } = {}) {
    if ( anim ) this.anim = anim;
    if ( Number.isFinite(quality) && quality !== this.quality ) {
      this.quality = quality;
      this.resize();
    }
    if ( typeof scan === "boolean" ) this.scanPref = scan;
    this.applyScan();
    this.dirty = true;
  }

  applyScan() {
    const on = !!(this.scanPref !== false && this.map?.style?.scan);
    this.host.classList.toggle("lsm-scan-on", on);
    this.host.classList.toggle("lsm-hud-on", !!this.map?.style?.hud);
  }

  setMap(map, { showHidden = false } = {}) {
    this.map = map;
    this.showHidden = showHidden;
    this.byId = new Map((map?.objects ?? []).map(o => [o.id, o]));
    if ( map ) this.sky.prepare(map);
    this.overrides.clear();
    this.applyScan();
    this.dirty = true;
  }

  visible(o) {
    return this.showHidden || !o.hidden;
  }

  unknown(o) {
    return !this.showHidden && o.unknown;
  }

  factionColor(id) {
    if ( !id ) return null;
    return this.map?.factions?.find(f => f.id === id)?.color ?? null;
  }

  /* ---------------------------------------------------------------------------------------------- */
  /* Camera                                                                                           */
  /* ---------------------------------------------------------------------------------------------- */

  /** World → device pixels. */
  toScreen(x, y) {
    const z = this.cam.zoom * this.k;
    return [(x - this.cam.x) * z + this.W / 2, (y - this.cam.y) * z + this.H / 2];
  }

  /** CSS pixels (relative to the host) → world. */
  toWorld(cx, cy) {
    const z = this.cam.zoom * this.k;
    return [(cx * this.k - this.W / 2) / z + this.cam.x, (cy * this.k - this.H / 2) / z + this.cam.y];
  }

  setCam(cam, { silent = false } = {}) {
    this.cam = { x: cam.x, y: cam.y, zoom: clamp(cam.zoom, 1e-5, 2e3) };
    this.dirty = true;
    if ( !silent ) this.onView(this.cam);
  }

  zoomAt(cx, cy, factor) {
    this.flight = null;
    const [wx, wy] = this.toWorld(cx, cy);
    const zoom = clamp(this.cam.zoom * factor, 1e-5, 2e3);
    const z = zoom * this.k;
    this.setCam({ zoom, x: wx - (cx * this.k - this.W / 2) / z, y: wy - (cy * this.k - this.H / 2) / z });
  }

  panCss(dx, dy) {
    this.flight = null;
    this.setCam({ x: this.cam.x - dx / this.cam.zoom, y: this.cam.y - dy / this.cam.zoom, zoom: this.cam.zoom });
  }

  flyTo(target, ms = 650) {
    const to = { x: target.x ?? this.cam.x, y: target.y ?? this.cam.y, zoom: clamp(target.zoom ?? this.cam.zoom, 1e-5, 2e3) };
    if ( ms <= 0 || document.hidden ) {
      this.flight = null;
      this.setCam(to);
      return;
    }
    const flight = { from: { ...this.cam }, to, start: performance.now(), ms };
    this.flight = flight;
    // Background tabs get no animation frames: land anyway, so the view is right when the tab comes back.
    setTimeout(() => {
      if ( this.flight !== flight ) return;
      this.flight = null;
      this.setCam(to);
    }, ms + 120);
  }

  /** Bounds of what can be seen (orbiting things included). */
  bounds() {
    if ( !this.map ) return null;
    const t = mapTime(this.map, now());
    const pos = this.computePositions(t, now());
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    const add = (x, y, r = 0) => {
      x0 = Math.min(x0, x - r);
      y0 = Math.min(y0, y - r);
      x1 = Math.max(x1, x + r);
      y1 = Math.max(y1, y + r);
    };
    for ( const o of this.map.objects ) {
      if ( !this.visible(o) ) continue;
      if ( o.pts && o.type === "region" ) for ( let i = 0; i < o.pts.length; i += 2 ) add(o.pts[i], o.pts[i + 1]);
      const p = pos.get(o.id);
      if ( !p ) continue;
      let r = o.type === "belt" ? (o.R ?? 0) + (o.w ?? 0) : (o.type === "nebula" || o.type === "field" ? o.r : baseRadius(o) * (SCALED.has(o.type) ? this.map.style.bodyScale : 1));
      if ( o.type === "belt" && o.p ) {
        const c = pos.get(o.p);
        if ( c ) add(c[0], c[1], r);
        continue;
      }
      add(p[0], p[1], r);
    }
    if ( !Number.isFinite(x0) ) return null;
    return { x0, y0, x1, y1 };
  }

  fitZoom(b, pad = 0.12) {
    const w = Math.max(b.x1 - b.x0, 1);
    const h = Math.max(b.y1 - b.y0, 1);
    return Math.min(this.cssW / (w * (1 + pad * 2)), this.cssH / (h * (1 + pad * 2)));
  }

  fit(ms = 500) {
    const b = this.bounds();
    if ( !b ) return this.flyTo({ x: 0, y: 0, zoom: 1 }, ms);
    this.flyTo({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, zoom: this.fitZoom(b) }, ms);
  }

  /* ---------------------------------------------------------------------------------------------- */
  /* Positions                                                                                        */
  /* ---------------------------------------------------------------------------------------------- */

  /** Map id → [x, y] for every point object at map time t (s) and server time nowMs. */
  computePositions(t, nowMs) {
    const pos = new Map();
    const visiting = new Set();
    const get = o => {
      const known = pos.get(o.id);
      if ( known ) return known;
      if ( visiting.has(o.id) ) return [o.x ?? 0, o.y ?? 0];
      visiting.add(o.id);
      const ov = this.overrides.get(o.id);
      const src = ov ? { ...o, ...ov } : o;
      let p;
      const tr = src.travel;
      if ( tr && nowMs >= tr.start && nowMs < tr.start + tr.dur * 1000 ) {
        const f = ease((nowMs - tr.start) / (tr.dur * 1000));
        p = [lerp(tr.x0, tr.x1, f), lerp(tr.y0, tr.y1, f)];
      }
      else if ( src.orbit && this.byId.has(src.orbit.p) ) {
        const c = get(this.byId.get(src.orbit.p));
        const a = ((src.orbit.a + src.orbit.s * t) % 360) * DEG;
        p = [c[0] + Math.cos(a) * src.orbit.r, c[1] + Math.sin(a) * src.orbit.r];
      }
      else p = [src.x ?? 0, src.y ?? 0];
      visiting.delete(o.id);
      pos.set(o.id, p);
      return p;
    };
    for ( const o of this.map?.objects ?? [] ) if ( o.type !== "region" && o.type !== "route" ) get(o);
    return pos;
  }

  posOf(id) {
    return this.pos.get(id) ?? null;
  }

  /** Where an orbiting thing will be at map time t (used to aim a journey at a moving world). */
  futurePos(id, t, nowMs) {
    return this.computePositions(t, nowMs).get(id) ?? null;
  }

  heading(o, p) {
    const tr = o.travel;
    const nowMs = this.nowMs ?? now();
    if ( tr && nowMs < tr.start + tr.dur * 1000 ) return Math.atan2(tr.y1 - tr.y0, tr.x1 - tr.x0);
    if ( o.orbit && this.byId.has(o.orbit.p) ) {
      const c = this.pos.get(o.orbit.p);
      if ( c ) return Math.atan2(p[1] - c[1], p[0] - c[0]) + (o.orbit.s >= 0 ? Math.PI / 2 : -Math.PI / 2);
    }
    if ( tr ) return Math.atan2(tr.y1 - tr.y0, tr.x1 - tr.x0);
    return -Math.PI / 2;
  }

  radiusPx(o) {
    const base = baseRadius(o) * (SCALED.has(o.type) ? this.map.style.bodyScale : 1);
    let px = base * this.cam.zoom * this.k;
    if ( this.map.style.minPx && MIN_PX[o.type] ) px = Math.max(px, MIN_PX[o.type] * this.k);
    return px;
  }

  lightFor(o, p) {
    let best = null;
    let bd = Infinity;
    for ( const s of this.lights ) {
      if ( s.id === o.id ) continue;
      const d = (s.p[0] - p[0]) ** 2 + (s.p[1] - p[1]) ** 2;
      if ( d < bd ) {
        bd = d;
        best = s;
      }
    }
    if ( !best ) return null;
    return [best.p[0] - p[0], best.p[1] - p[1]];
  }

  /* ---------------------------------------------------------------------------------------------- */
  /* Loop                                                                                             */
  /* ---------------------------------------------------------------------------------------------- */

  loop(ts) {
    this.raf = requestAnimationFrame(this.loop);
    if ( !this.host.isConnected || document.hidden || !this.host.clientWidth ) return;
    if ( this.flight ) {
      const f = clamp((performance.now() - this.flight.start) / this.flight.ms, 0, 1);
      const e = ease(f);
      const a = this.flight.from;
      const b = this.flight.to;
      const zoom = Math.exp(lerp(Math.log(a.zoom), Math.log(b.zoom), e));
      this.setCam({ x: lerp(a.x, b.x, e), y: lerp(a.y, b.y, e), zoom });
      if ( f >= 1 ) this.flight = null;
    }
    const busy = this.pings.length || this.travelling;
    if ( this.anim === "off" && !this.dirty && !busy ) return;
    if ( this.anim === "reduced" && !this.dirty && ts - this.last < 33 ) return;
    this.last = ts;
    this.dirty = false;
    try {
      this.render();
    } catch ( err ) {
      if ( !this.errShown ) console.error("lancer-stelar-map | render", err);
      this.errShown = true;
    }
  }

  /* ---------------------------------------------------------------------------------------------- */
  /* Render                                                                                           */
  /* ---------------------------------------------------------------------------------------------- */

  render() {
    const { W, H, k } = this;
    const u = this.ctxU;
    const o2 = this.ctxO;
    u.setTransform(1, 0, 0, 1, 0, 0);
    o2.setTransform(1, 0, 0, 1, 0, 0);
    o2.clearRect(0, 0, W, H);
    const map = this.map;
    this.hits = [];
    if ( !map ) {
      u.fillStyle = "#03050a";
      u.fillRect(0, 0, W, H);
      this.gl.clear(W, H);
      return;
    }
    const nowMs = now();
    this.nowMs = nowMs;
    const t = mapTime(map, nowMs);
    const rt = performance.now() / 1000;
    this.t = t;
    this.rt = rt;
    const anim = this.anim;
    const vfx = anim === "off" ? 0 : rt;
    this.pos = this.computePositions(t, nowMs);
    const pos = this.pos;

    this.sky.draw(u, W, H, this.cam, map, rt, anim, k);
    this.drawImageBg(u);
    this.drawGrid(u);

    const objs = map.objects.filter(o => this.visible(o));
    this.lights = objs.filter(o => LIGHT_TYPES.has(o.type) && pos.has(o.id)).map(o => ({ id: o.id, p: pos.get(o.id) }));
    const scr = new Map();
    const margin = 60 * k;
    const onScreen = (x, y, r) => x + r > -margin && y + r > -margin && x - r < W + margin && y - r < H + margin;
    this.travelling = false;

    // Screen data for point objects.
    for ( const o of objs ) {
      const p = pos.get(o.id);
      if ( !p ) continue;
      const [x, y] = this.toScreen(p[0], p[1]);
      const r = ["nebula", "field"].includes(o.type) ? o.r * this.cam.zoom * k : (o.type === "belt" || o.type === "label" ? 0 : this.radiusPx(o));
      scr.set(o.id, { x, y, r, o, p });
      if ( o.travel && nowMs < o.travel.start + o.travel.dur * 1000 ) this.travelling = true;
    }
    // Children crowded into their parent when zoomed out are skipped (unless selected).
    const crowded = new Set();
    for ( const s of scr.values() ) {
      const o = s.o;
      if ( !o.orbit || this.selection.has(o.id) ) continue;
      const ps = scr.get(o.orbit.p);
      if ( !ps ) continue;
      const d = Math.hypot(s.x - ps.x, s.y - ps.y);
      if ( d < (ps.r + s.r) * 0.95 || crowded.has(o.orbit.p) ) crowded.add(o.id);
    }
    const shown = o => !crowded.has(o.id);
    this.scr = scr;

    // Nebulae.
    for ( const o of objs ) {
      if ( o.type !== "nebula" ) continue;
      const s = scr.get(o.id);
      if ( !s || !onScreen(s.x, s.y, s.r) ) continue;
      G.drawNebula(u, o, s.x, s.y, s.r, vfx);
      this.hits.push({ o, prio: 1, kind: "circle", x: s.x, y: s.y, r: s.r * 0.5 });
    }

    // Regions.
    const regionLabels = [];
    for ( const o of objs ) {
      if ( o.type !== "region" ) continue;
      const pts = [];
      for ( let i = 0; i < o.pts.length; i += 2 ) pts.push(...this.toScreen(o.pts[i], o.pts[i + 1]));
      const color = o.color ?? this.factionColor(o.faction) ?? "#6fa8dc";
      G.drawRegion(u, o, pts, color, vfx, k, this.selection.has(o.id));
      this.hits.push({ o, prio: 0, kind: "poly", pts });
      if ( o.name && o.label !== "nunca" ) regionLabels.push({ o, pts, color });
    }

    // Habitable zones.
    for ( const o of objs ) {
      if ( o.type !== "star" || !o.zone ) continue;
      const s = scr.get(o.id);
      if ( !s ) continue;
      const hz = baseRadius(o) * (HZ[o.variant] ?? 8) * this.cam.zoom * k;
      if ( hz < 4 ) continue;
      u.strokeStyle = "rgba(90, 220, 140, 0.07)";
      u.lineWidth = hz * 0.85;
      u.beginPath();
      u.arc(s.x, s.y, hz * 1.17, 0, TAU);
      u.stroke();
      u.setLineDash([4 * k, 6 * k]);
      u.strokeStyle = "rgba(90, 220, 140, 0.3)";
      u.lineWidth = 1 * k;
      for ( const f of [0.75, 1.6] ) {
        u.beginPath();
        u.arc(s.x, s.y, hz * f, 0, TAU);
        u.stroke();
      }
      u.setLineDash([]);
    }

    // Orbits.
    if ( map.style.orbits ) {
      for ( const o of objs ) {
        if ( !o.orbit || !shown(o) ) continue;
        const ps = scr.get(o.orbit.p);
        if ( !ps ) continue;
        const R = o.orbit.r * this.cam.zoom * k;
        if ( R < 4 * k || R > 30000 * k ) continue;
        const hot = this.selection.has(o.id) || this.selection.has(o.orbit.p) || this.hover === o.id;
        const fc = this.factionColor(o.faction);
        u.strokeStyle = hot ? "rgba(120, 210, 255, 0.55)" : hexToRgba(fc ?? "#8fb4d8", o.type === "moon" ? 0.1 : 0.16);
        u.lineWidth = (hot ? 1.4 : 1) * k;
        if ( o.type === "comet" || STRUCTS.has(o.type) ) u.setLineDash([3 * k, 5 * k]);
        u.beginPath();
        u.arc(ps.x, ps.y, R, 0, TAU);
        u.stroke();
        u.setLineDash([]);
      }
    }

    // Routes.
    for ( const o of objs ) {
      if ( o.type !== "route" ) continue;
      const path = this.routeScreen(o);
      if ( !path ) continue;
      const style = ROUTE_STYLES[o.style] ?? ROUTE_STYLES.blink;
      const color = o.color ?? style.color;
      G.drawRoute(u, o, path, style, color, vfx, k, this.selection.has(o.id), anim);
      this.hits.push({ o, prio: 2, kind: "route", path });
      if ( (o.info || this.selection.has(o.id) || this.hover === o.id) ) {
        const m = G.midOfRoute(path);
        const wl = this.routeLength(o);
        const blink = o.style === "blink" && map.scale.blink;
        const label = `${o.name ? `${o.name} · ` : ""}${describe(measure(map, wl, { blink }))}`;
        G.text(o2, label, m[0], m[1] - 6 * k, { size: 10.5 * k, color: mix(color, "#ffffff", 0.5), base: "bottom", k });
      }
    }

    // Trails of ships and fleets.
    for ( const o of objs ) {
      if ( (o.type !== "ship" && o.type !== "fleet") || !o.trail ) continue;
      const s = scr.get(o.id);
      if ( !s ) continue;
      const color = o.color ?? this.factionColor(o.faction) ?? "#ffd34d";
      const pts = [];
      for ( let i = 0; i < o.path.length; i += 2 ) pts.push(this.toScreen(o.path[i], o.path[i + 1]));
      const tr = o.travel;
      if ( tr && nowMs < tr.start + tr.dur * 1000 ) pts.push(this.toScreen(tr.x0, tr.y0));
      if ( pts.length ) {
        pts.push([s.x, s.y]);
        u.strokeStyle = hexToRgba(color, 0.45);
        u.lineWidth = 1.3 * k;
        u.setLineDash([2 * k, 5 * k]);
        u.beginPath();
        pts.forEach((p, i) => (i ? u.lineTo(p[0], p[1]) : u.moveTo(p[0], p[1])));
        u.stroke();
        u.setLineDash([]);
        u.fillStyle = hexToRgba(color, 0.7);
        for ( const p of pts.slice(0, -1) ) {
          u.beginPath();
          u.arc(p[0], p[1], 2 * k, 0, TAU);
          u.fill();
        }
      }
    }

    // Belts and fields.
    for ( const o of objs ) {
      if ( o.type === "belt" ) {
        const c = o.p ? scr.get(o.p) : null;
        const p = c ? [c.x, c.y] : this.toScreen(o.x, o.y);
        const R = (o.R ?? 160) * this.cam.zoom * k;
        const w = (o.w ?? 24) * this.cam.zoom * k;
        if ( R + w < 2 ) continue;
        if ( p[0] + R + w < -margin || p[1] + R + w < -margin || p[0] - R - w > W + margin || p[1] - R - w > H + margin ) continue;
        G.drawBelt(u, o, p[0], p[1], R, w, Math.max(0.4, Math.min(3, this.cam.zoom * map.style.bodyScale)) * k, t, k, this);
        this.hits.push({ o, prio: 3, kind: "ring", x: p[0], y: p[1], R, w: Math.max(w, 10 * k) });
        scr.set(o.id, { x: p[0] + R, y: p[1], r: 0, o, ring: { x: p[0], y: p[1], R } });
      }
      else if ( o.type === "field" ) {
        const s = scr.get(o.id);
        if ( !s || !shown(o) || !onScreen(s.x, s.y, s.r) ) continue;
        G.drawField(u, o, s.x, s.y, s.r, Math.max(0.4, Math.min(3, this.cam.zoom * map.style.bodyScale)) * k, t, k, this);
        this.hits.push({ o, prio: 4, kind: "circle", x: s.x, y: s.y, r: Math.max(s.r, 8 * k) });
      }
    }

    // Comets.
    for ( const o of objs ) {
      if ( o.type !== "comet" ) continue;
      const s = scr.get(o.id);
      if ( !s || !shown(o) || !onScreen(s.x, s.y, s.r * (o.tail ?? 10)) ) continue;
      const l = this.lightFor(o, s.p);
      let away = l ? [-l[0], -l[1]] : [1, 0.35];
      const len = Math.hypot(away[0], away[1]) || 1;
      away = [away[0] / len, away[1] / len];
      if ( this.unknown(o) ) {
        G.drawUnknown(o2, s.x, s.y, Math.max(s.r, 8 * k), vfx, k, o.id);
      }
      else G.drawComet(u, o, s.x, s.y, s.r, away, vfx, k);
      this.hits.push({ o, prio: 6, kind: "circle", x: s.x, y: s.y, r: Math.max(s.r * 2, 7 * k) });
    }

    // Round bodies.
    const order = { blackhole: 0, star: 1, neutron: 1, planet: 2, moon: 3 };
    const bodies = objs.filter(o => GL_TYPES.has(o.type) && scr.has(o.id) && shown(o)).sort((a, b) => order[a.type] - order[b.type]);
    const glList = [];
    for ( const o of bodies ) {
      const s = scr.get(o.id);
      const b = this.glBody(o, s, t, rt);
      if ( !onScreen(s.x, s.y, s.r * b.extent) ) {
        this.hits.push({ o, prio: 7 + order[o.type], kind: "circle", x: s.x, y: s.y, r: Math.max(s.r, 6 * k) });
        continue;
      }
      if ( this.unknown(o) ) {
        G.drawUnknown(o2, s.x, s.y, Math.max(s.r, 9 * k), vfx, k, o.id);
        this.hits.push({ o, prio: 10, kind: "circle", x: s.x, y: s.y, r: Math.max(s.r, 9 * k) });
        continue;
      }
      glList.push(b);
      this.hits.push({ o, prio: 7 + order[o.type], kind: "circle", x: s.x, y: s.y, r: Math.max(s.r, 6 * k) });
      if ( o.type === "planet" || o.type === "moon" ) {
        if ( o.moonlets > 0 && s.r > 5 * k ) G.drawSatellites(u, o, s.x, s.y, s.r, t, "back", "moonlet", o.moonlets);
        if ( variantOf(o)?.debris && s.r > 5 * k ) G.drawSatellites(u, o, s.x, s.y, s.r, t, "back", "debris", 26);
      }
      if ( (o.type === "star" || o.type === "neutron") && s.r < 7 * k ) {
        G.glow(u, s.x, s.y, (12 + s.r * 2) * k * (0.9 + 0.1 * Math.sin(vfx * 2 + (o.seed % 7))), b.hex2, 0.55);
      }
    }
    if ( this.gl.ok && this.gl.begin(W, H) ) {
      for ( const b of glList ) this.gl.draw(b);
    }
    else {
      this.gl.clear?.(W, H);
      for ( const b of glList ) G.drawBodyFallback(u, b, b.x, b.y, b.r);
    }
    for ( const o of bodies ) {
      const s = scr.get(o.id);
      if ( this.unknown(o) || !onScreen(s.x, s.y, s.r * 3) ) continue;
      if ( o.moonlets > 0 && s.r > 5 * k ) G.drawSatellites(o2, o, s.x, s.y, s.r, t, "front", "moonlet", o.moonlets);
      if ( variantOf(o)?.debris && s.r > 5 * k ) G.drawSatellites(o2, o, s.x, s.y, s.r, t, "front", "debris", 26);
    }

    // Structures.
    for ( const o of objs ) {
      if ( !STRUCTS.has(o.type) ) continue;
      const s = scr.get(o.id);
      if ( !s || !shown(o) || !onScreen(s.x, s.y, s.r * 3) ) continue;
      const fc = this.factionColor(o.faction);
      if ( this.unknown(o) ) G.drawUnknown(o2, s.x, s.y, Math.max(s.r, 9 * k), vfx, k, o.id);
      else this.drawStructure(o2, o, s, vfx, fc, nowMs);
      this.hits.push({ o, prio: 20, kind: "circle", x: s.x, y: s.y, r: Math.max(s.r * 1.2, 8 * k) });
    }

    // Text objects.
    for ( const o of objs ) {
      if ( o.type !== "label" ) continue;
      const s = scr.get(o.id);
      if ( !s ) continue;
      const size = Math.max(o.size * this.cam.zoom * k, 0);
      if ( size < 5 * k ) continue;
      o2.save();
      o2.translate(s.x, s.y);
      o2.rotate((o.rot ?? 0) * DEG);
      const w = G.text(o2, String(o.name).toUpperCase(), 0, 0, { size, color: o.color ?? "#cfe6ff", base: "middle", font: G.FONT_TITLE, weight: 400, spacing: size * (o.spacing ?? 0.3), k, alpha: 0.9 });
      o2.restore();
      this.hits.push({ o, prio: 15, kind: "rect", x: s.x - w / 2, y: s.y - size / 2, w, h: size });
    }

    // Region names.
    for ( const { o, pts, color } of regionLabels ) {
      let cx = 0;
      let cy = 0;
      let x0 = Infinity;
      let x1 = -Infinity;
      for ( let i = 0; i < pts.length; i += 2 ) {
        cx += pts[i];
        cy += pts[i + 1];
        x0 = Math.min(x0, pts[i]);
        x1 = Math.max(x1, pts[i]);
      }
      cx /= pts.length / 2;
      cy /= pts.length / 2;
      const name = String(o.name).toUpperCase();
      const size = o.size > 0 ? o.size * this.cam.zoom * k : clamp((x1 - x0) / Math.max(name.length * 1.1, 6), 9 * k, 30 * k) * map.style.labels;
      if ( size < 7 * k ) continue;
      G.text(u, name, cx, cy, { size, color: mix(color, "#ffffff", 0.35), base: "middle", font: G.FONT_TITLE, weight: 400, spacing: size * 0.35, k, alpha: 0.55 });
    }

    // Labels of things.
    this.drawLabels(o2, objs, scr, shown);

    // Selection, hover, snapping, drafts.
    for ( const id of this.selection ) {
      const s = scr.get(id);
      if ( !s ) continue;
      if ( s.ring ) {
        o2.strokeStyle = "rgba(95, 216, 255, 0.7)";
        o2.lineWidth = 1.5 * k;
        o2.setLineDash([4 * k, 5 * k]);
        o2.beginPath();
        o2.arc(s.ring.x, s.ring.y, s.ring.R, 0, TAU);
        o2.stroke();
        o2.setLineDash([]);
        continue;
      }
      if ( ["region", "route", "label"].includes(s.o.type) ) continue;
      G.drawReticle(o2, s.x, s.y, s.o.type === "nebula" || s.o.type === "field" ? s.r : s.r, rt, k);
    }
    if ( this.hover && !this.selection.has(this.hover) ) {
      const s = scr.get(this.hover);
      if ( s && !s.ring && !["region", "route", "label"].includes(s.o.type) ) {
        o2.strokeStyle = "rgba(160, 225, 255, 0.45)";
        o2.lineWidth = 1 * k;
        o2.beginPath();
        o2.arc(s.x, s.y, Math.max(s.r * 1.25, 10 * k), 0, TAU);
        o2.stroke();
      }
    }
    if ( this.snap ) {
      const c = scr.get(this.snap.p);
      if ( c ) {
        o2.strokeStyle = "rgba(120, 255, 190, 0.75)";
        o2.lineWidth = 1.4 * k;
        o2.setLineDash([5 * k, 4 * k]);
        o2.beginPath();
        o2.arc(c.x, c.y, this.snap.r * this.cam.zoom * k, 0, TAU);
        o2.stroke();
        o2.setLineDash([]);
      }
    }
    this.drawDraft(o2);
    this.drawRuler(o2);
    this.drawTravelPreview(o2);

    // Pings.
    this.pings = this.pings.filter(p => {
      const [x, y] = this.toScreen(p.x, p.y);
      return G.drawPing(o2, x, y, rt - p.born, p.color, p.name, k);
    });

    if ( map.style.hud ) this.drawScaleBar(o2);
  }

  glBody(o, s, t, rt) {
    const v = variantOf(o) ?? {};
    const seed = ((o.seed ?? 1) % 997) / 20;
    const sel = this.selection.has(o.id) ? 1 : (this.hover === o.id ? 0.5 : 0);
    const cap = ext => Math.max(1.05, Math.min(ext, 7000 / Math.max(s.r, 1)));
    const base = { x: s.x, y: s.y, r: s.r, time: rt % 3600, seed, sel };
    if ( o.type === "star" ) {
      const hex1 = o.color ?? v.c1 ?? "#ffe7a3";
      const hex2 = o.color2 ?? v.c2 ?? "#ffb547";
      const glow = o.glow ?? v.glow ?? 1;
      return { ...base, kind: KIND.star, hex1, hex2, c1: glColor(hex1), c2: glColor(hex2), glow, spikes: o.spikes !== false, extent: cap(1 + 2.4 * Math.max(glow, 0.2)), rot: 0 };
    }
    if ( o.type === "neutron" ) {
      const hex1 = o.color ?? "#d8f0ff";
      const hex2 = o.color2 ?? "#6fb8ff";
      return { ...base, kind: KIND.neutron, hex1, hex2, c1: glColor(hex1), c2: glColor(hex2), glow: 1, extent: cap(14), rot: (t * (o.spin ?? 1.6)) % TAU };
    }
    if ( o.type === "blackhole" ) {
      const hex1 = o.color ?? "#ffd9a0";
      const hex2 = o.color2 ?? "#ff6a20";
      return { ...base, kind: KIND.blackhole, hex1, hex2, c1: glColor(hex1), c2: glColor(hex2), tilt: (o.tilt ?? 74) * DEG, rot: o.spin ?? 1, extent: cap(4) };
    }
    const hex1 = o.color ?? v.c1 ?? "#1d4f8f";
    const hex2 = o.color2 ?? v.c2 ?? "#4f7f3a";
    const hex3 = o.color3 ?? v.c3 ?? "#8c7a5a";
    const atmoStr = o.atmoStr ?? v.atmoStr ?? 0.5;
    const l = this.lightFor(o, s.p);
    let light = [-0.5, 0.55, 0.67];
    if ( l ) {
      const len = Math.hypot(l[0], l[1]) || 1;
      const lx = l[0] / len;
      const ly = -l[1] / len;
      const n = Math.hypot(lx, ly, 0.3);
      light = [lx / n, ly / n, 0.3 / n];
    }
    const spin = o.spin ?? 0.25;
    const rings = !!o.rings;
    const ringOut = Math.max(o.ringOut ?? 2.4, (o.ringIn ?? 1.5) + 0.05);
    return {
      ...base, kind: KIND.planet, sv: v.sv ?? 0, hex1, hex2,
      c1: glColor(hex1), c2: glColor(hex2), c3: glColor(hex3), atmo: glColor(o.atmo ?? v.atmo ?? hex1), atmoStr,
      clouds: o.clouds ?? v.clouds ?? 0, emit: o.emit ?? v.emit ?? 0,
      rot: (t * spin * 0.35) % TAU, cloudRot: (t * spin * 0.42 + seed) % TAU, tilt: (o.tilt ?? 12) * DEG,
      light, ring: rings ? [1, o.ringIn ?? 1.5, ringOut, (o.ringIncl ?? 24) * DEG] : [0, 0, 0, 0],
      ringC: glColor(o.ringColor ?? mix(hex1, "#d8c8a8", 0.55)),
      extent: cap(Math.max(atmoStr > 0.01 ? 1.32 : 1.05, rings ? ringOut + 0.05 : 0))
    };
  }

  drawStructure(ctx, o, s, t, fc, nowMs) {
    const k = this.k;
    switch ( o.type ) {
      case "gate": return G.drawGate(ctx, o, s.x, s.y, s.r, t, k, this.anim);
      case "station": {
        let ang = null;
        if ( o.orbit ) {
          const c = this.scr.get(o.orbit.p);
          if ( c ) ang = Math.atan2(c.y - s.y, c.x - s.x);
        }
        return G.drawStation(ctx, o, s.x, s.y, s.r, t, k, fc, ang);
      }
      case "fleet": return G.drawFleet(ctx, o, s.x, s.y, s.r, this.heading(o, s.p), t, k, o.color ?? fc ?? "#c8d4e0");
      case "ship": {
        const tr = o.travel;
        const moving = !!(tr && nowMs < tr.start + tr.dur * 1000);
        return G.drawShip(ctx, o, s.x, s.y, s.r, this.heading(o, s.p), t, k, moving);
      }
      case "beacon": return G.drawBeacon(ctx, o, s.x, s.y, s.r, t, k);
      case "wreck": return G.drawWreck(ctx, o, s.x, s.y, s.r, t, k);
      case "anomaly": {
        const color = o.color ?? ({ paracausal: "#b06cff", fenda: "#ff4a6a", distorcao: "#4fe0ff", minhoca: "#7a8aff" }[o.variant] ?? "#b06cff");
        return G.drawAnomaly(ctx, o, s.x, s.y, s.r, t, k, color);
      }
      default: return null;
    }
  }

  drawLabels(ctx, objs, scr, shown) {
    const k = this.k;
    const style = this.map.style;
    const rects = [];
    const cands = [];
    for ( const o of objs ) {
      if ( ["region", "route", "label"].includes(o.type) ) continue;
      const s = scr.get(o.id);
      if ( !s || !shown(o) ) continue;
      const sel = this.selection.has(o.id) || this.hover === o.id;
      const unknown = this.unknown(o);
      const name = unknown ? "SINAL DESCONHECIDO" : o.name;
      if ( !name ) continue;
      if ( o.label === "nunca" && !sel ) continue;
      let prio = (LABEL_PRIO[o.type] ?? 10) + Math.min(20, s.r / k);
      if ( sel ) prio += 200;
      if ( o.label === "sempre" ) prio += 100;
      if ( o.label === "auto" && !sel ) {
        const need = o.type === "moon" ? 5 : (o.type === "nebula" ? 0 : 2.5);
        if ( s.r / k < need && !LABEL_PRIO[o.type] ) continue;
        if ( o.type === "moon" && s.r / k < 3.5 ) continue;
        if ( o.type === "belt" && this.cam.zoom * (o.R ?? 0) < 60 ) continue;
      }
      if ( s.x < -100 * k || s.y < -100 * k || s.x > this.W + 100 * k || s.y > this.H + 100 * k ) continue;
      cands.push({ o, s, name, prio, sel, unknown });
    }
    cands.sort((a, b) => b.prio - a.prio);
    for ( const c of cands ) {
      const { o, s } = c;
      const big = ["star", "gate", "blackhole", "neutron", "ship"].includes(o.type);
      const size = (big ? 11.5 : (o.type === "moon" ? 9.5 : 10.5)) * k * style.labels;
      const text = big || o.type === "station" ? c.name.toUpperCase() : c.name;
      ctx.font = `600 ${Math.round(size)}px ${G.FONT_BODY}`;
      const w = ctx.measureText(text).width + (big ? text.length * size * 0.12 : 0);
      const gap = o.type === "nebula" ? 0 : (o.type === "field" ? s.r * 0.6 : (o.type === "fleet" ? s.r * 1.9 : (o.type === "gate" ? s.r * 1.2 + 4 * k : s.r + 4 * k)));
      const x = s.x;
      const y = o.type === "nebula" ? s.y - size / 2 : s.y + gap;
      const rect = { x0: x - w / 2 - 2 * k, y0: y - 1 * k, x1: x + w / 2 + 2 * k, y1: y + size + 2 * k };
      if ( !c.sel && rects.some(r => r.x0 < rect.x1 && r.x1 > rect.x0 && r.y0 < rect.y1 && r.y1 > rect.y0) ) continue;
      rects.push(rect);
      const fc = this.factionColor(o.faction);
      const color = c.unknown ? "#ffc864" : (fc ? mix(fc, "#ffffff", 0.55) : "#dfeaff");
      G.text(ctx, text, x, y, { size, color, spacing: big ? size * 0.12 : 0, k, alpha: c.sel ? 1 : 0.92 });
      if ( o.link && !c.unknown ) {
        ctx.fillStyle = "rgba(95, 216, 255, 0.9)";
        ctx.beginPath();
        ctx.arc(x + w / 2 + 6 * k, y + size / 2, 2.4 * k, 0, TAU);
        ctx.fill();
      }
    }
  }

  routeEnd(o, key, idx) {
    const id = o[key];
    if ( id ) {
      const p = this.pos.get(id);
      if ( p ) return p;
    }
    return [o.pts[idx], o.pts[idx + 1]];
  }

  routeScreen(o) {
    const a = this.routeEnd(o, "a", 0);
    const b = this.routeEnd(o, "b", 2);
    const mids = [];
    for ( let i = 0; i + 1 < (o.mid?.length ?? 0); i += 2 ) mids.push(this.toScreen(o.mid[i], o.mid[i + 1]));
    return G.routePath(this.toScreen(a[0], a[1]), this.toScreen(b[0], b[1]), mids, o.curve ?? 0);
  }

  routeLength(o) {
    const pts = [this.routeEnd(o, "a", 0)];
    for ( let i = 0; i + 1 < (o.mid?.length ?? 0); i += 2 ) pts.push([o.mid[i], o.mid[i + 1]]);
    pts.push(this.routeEnd(o, "b", 2));
    let d = 0;
    for ( let i = 1; i < pts.length; i++ ) d += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if ( !o.mid?.length && o.curve ) d *= 1 + Math.abs(o.curve) * Math.abs(o.curve) * 0.33;
    return d;
  }

  drawImageBg(ctx) {
    const s = this.map.style;
    if ( !s.image ) return;
    let img = this.images.get(s.image);
    if ( !img ) {
      img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        this.dirty = true;
      };
      img.src = s.image;
      this.images.set(s.image, img);
    }
    if ( !img.complete || !img.naturalWidth ) return;
    const w = s.imageW;
    const h = w * (img.naturalHeight / img.naturalWidth);
    const [x0, y0] = this.toScreen(s.imageX - w / 2, s.imageY - h / 2);
    const [x1, y1] = this.toScreen(s.imageX + w / 2, s.imageY + h / 2);
    ctx.globalAlpha = s.imageOpacity;
    ctx.drawImage(img, x0, y0, x1 - x0, y1 - y0);
    ctx.globalAlpha = 1;
  }

  drawGrid(ctx) {
    const s = this.map.style;
    if ( s.grid === "nenhuma" ) return;
    const k = this.k;
    let cell = s.gridSize;
    while ( cell * this.cam.zoom < 36 ) cell *= 5;
    while ( cell * this.cam.zoom > 900 ) cell /= 5;
    const [wx0, wy0] = this.toWorld(0, 0);
    const [wx1, wy1] = this.toWorld(this.cssW, this.cssH);
    ctx.lineWidth = 1 * k;
    ctx.strokeStyle = "rgba(120, 190, 230, 0.09)";
    if ( s.grid === "quadrada" ) {
      ctx.beginPath();
      for ( let x = Math.floor(wx0 / cell) * cell; x <= wx1; x += cell ) {
        const [sx] = this.toScreen(x, 0);
        ctx.moveTo(sx, 0);
        ctx.lineTo(sx, this.H);
      }
      for ( let y = Math.floor(wy0 / cell) * cell; y <= wy1; y += cell ) {
        const [, sy] = this.toScreen(0, y);
        ctx.moveTo(0, sy);
        ctx.lineTo(this.W, sy);
      }
      ctx.stroke();
      ctx.fillStyle = "rgba(140, 200, 235, 0.45)";
      ctx.font = `600 ${Math.round(9 * k)}px ${G.FONT_BODY}`;
      ctx.textBaseline = "top";
      ctx.textAlign = "left";
      for ( let x = Math.floor(wx0 / cell) * cell; x <= wx1; x += cell ) {
        const [sx] = this.toScreen(x, 0);
        ctx.fillText(colName(Math.round(x / cell)), sx + 3 * k, 3 * k);
      }
      for ( let y = Math.floor(wy0 / cell) * cell; y <= wy1; y += cell ) {
        const [, sy] = this.toScreen(0, y);
        ctx.fillText(String(Math.round(y / cell)), 3 * k, sy + 3 * k);
      }
    }
    else if ( s.grid === "hex" ) {
      const R = cell / Math.sqrt(3);
      const w = cell;
      const h = R * 1.5;
      ctx.beginPath();
      const r0 = Math.floor(wy0 / h) - 1;
      const r1 = Math.ceil(wy1 / h) + 1;
      for ( let row = r0; row <= r1; row++ ) {
        const off = row % 2 ? w / 2 : 0;
        for ( let x = Math.floor(wx0 / w) * w - w; x <= wx1 + w; x += w ) {
          const cx = x + off;
          const cy = row * h;
          for ( let i = 0; i < 6; i++ ) {
            const a = (i / 6) * TAU + Math.PI / 6;
            const [px, py] = this.toScreen(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
            i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
          }
          ctx.closePath();
        }
      }
      ctx.stroke();
    }
    else if ( s.grid === "polar" ) {
      const [ox, oy] = this.toScreen(0, 0);
      const far = Math.max(Math.hypot(wx0, wy0), Math.hypot(wx1, wy1), Math.hypot(wx0, wy1), Math.hypot(wx1, wy0));
      ctx.beginPath();
      for ( let r = cell; r <= far; r += cell ) {
        ctx.moveTo(ox + r * this.cam.zoom * k, oy);
        ctx.arc(ox, oy, r * this.cam.zoom * k, 0, TAU);
      }
      for ( let i = 0; i < 12; i++ ) {
        const a = (i / 12) * TAU;
        ctx.moveTo(ox, oy);
        ctx.lineTo(ox + Math.cos(a) * far * this.cam.zoom * k, oy + Math.sin(a) * far * this.cam.zoom * k);
      }
      ctx.stroke();
    }
  }

  drawDraft(ctx) {
    const d = this.draft;
    if ( !d ) return;
    const k = this.k;
    ctx.strokeStyle = "rgba(120, 220, 255, 0.9)";
    ctx.fillStyle = "rgba(120, 220, 255, 0.12)";
    ctx.lineWidth = 1.5 * k;
    ctx.setLineDash([5 * k, 4 * k]);
    const pts = [...(d.pts ?? [])];
    if ( d.cursor ) pts.push(d.cursor);
    ctx.beginPath();
    pts.forEach((p, i) => {
      const [x, y] = this.toScreen(p[0], p[1]);
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    });
    if ( d.kind === "region" && pts.length > 2 ) {
      ctx.closePath();
      ctx.fill();
    }
    ctx.stroke();
    ctx.setLineDash([]);
    for ( const p of d.pts ?? [] ) {
      const [x, y] = this.toScreen(p[0], p[1]);
      ctx.fillStyle = "#7fdcff";
      ctx.fillRect(x - 3 * k, y - 3 * k, 6 * k, 6 * k);
    }
    if ( d.label && d.cursor ) {
      const [x, y] = this.toScreen(d.cursor[0], d.cursor[1]);
      G.text(ctx, d.label, x + 12 * k, y + 10 * k, { size: 11 * k, align: "left", color: "#bfeaff", k });
    }
  }

  drawRuler(ctx) {
    const r = this.ruler;
    if ( !r ) return;
    const k = this.k;
    const [ax, ay] = this.toScreen(r.a[0], r.a[1]);
    const [bx, by] = this.toScreen(r.b[0], r.b[1]);
    ctx.strokeStyle = "rgba(10, 14, 22, 0.8)";
    ctx.lineWidth = 4 * k;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
    ctx.strokeStyle = "#ffcf5a";
    ctx.lineWidth = 1.8 * k;
    ctx.setLineDash([8 * k, 5 * k]);
    ctx.stroke();
    ctx.setLineDash([]);
    for ( const [x, y] of [[ax, ay], [bx, by]] ) {
      ctx.fillStyle = "#ffcf5a";
      ctx.beginPath();
      ctx.arc(x, y, 3.5 * k, 0, TAU);
      ctx.fill();
    }
    if ( r.label ) {
      const lines = r.label.split("\n");
      const size = 11 * k;
      ctx.font = `600 ${Math.round(size)}px ${G.FONT_BODY}`;
      const w = Math.max(...lines.map(l => ctx.measureText(l).width)) + 14 * k;
      const h = lines.length * size * 1.35 + 8 * k;
      let x = bx + 12 * k;
      let y = by + 12 * k;
      if ( x + w > this.W ) x = bx - w - 12 * k;
      if ( y + h > this.H ) y = by - h - 12 * k;
      ctx.fillStyle = "rgba(8, 12, 20, 0.88)";
      ctx.strokeStyle = "rgba(255, 207, 90, 0.6)";
      ctx.lineWidth = 1 * k;
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.fill();
      ctx.stroke();
      lines.forEach((l, i) => G.text(ctx, l, x + 7 * k, y + 5 * k + i * size * 1.35, { size, align: "left", color: i ? "#e8eef8" : "#ffd98a", outline: null, k }));
    }
  }

  drawTravelPreview(ctx) {
    const p = this.travelPreview;
    if ( !p ) return;
    const k = this.k;
    const [ax, ay] = this.toScreen(p.from[0], p.from[1]);
    const [bx, by] = this.toScreen(p.to[0], p.to[1]);
    ctx.strokeStyle = "rgba(255, 211, 77, 0.85)";
    ctx.lineWidth = 1.6 * k;
    ctx.setLineDash([3 * k, 6 * k]);
    ctx.lineDashOffset = -this.rt * 20 * k;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(bx, by, 6 * k, 0, TAU);
    ctx.stroke();
    if ( p.label ) G.text(ctx, p.label, bx + 10 * k, by + 8 * k, { size: 11 * k, align: "left", color: "#ffe08a", k });
  }

  drawScaleBar(ctx) {
    const k = this.k;
    const map = this.map;
    const unit = UNITS[map.scale.unit] ?? UNITS.al;
    const targetUnits = 130 / this.cam.zoom;
    const dist = targetUnits / map.scale.per;
    const p10 = Math.pow(10, Math.floor(Math.log10(dist)));
    const nice = [1, 2, 5, 10].map(m => m * p10).reduce((a, b) => (Math.abs(b - dist) < Math.abs(a - dist) ? b : a));
    const px = nice * map.scale.per * this.cam.zoom * k;
    const x = 18 * k;
    const y = this.H - 22 * k;
    ctx.strokeStyle = "rgba(150, 215, 255, 0.8)";
    ctx.lineWidth = 1.5 * k;
    ctx.beginPath();
    ctx.moveTo(x, y - 5 * k);
    ctx.lineTo(x, y);
    ctx.lineTo(x + px, y);
    ctx.lineTo(x + px, y - 5 * k);
    ctx.stroke();
    const label = `${nice.toLocaleString("pt-BR", { maximumFractionDigits: 6 })} ${unit.short}`;
    G.text(ctx, label, x + px / 2, y - 7 * k, { size: 10 * k, base: "bottom", color: "#bfe4ff", k });
  }

  /* ---------------------------------------------------------------------------------------------- */
  /* Hit testing, signals                                                                             */
  /* ---------------------------------------------------------------------------------------------- */

  /** The thing under a CSS-pixel point (null if empty space). */
  hit(cx, cy, { filter = null } = {}) {
    const x = cx * this.k;
    const y = cy * this.k;
    const list = [...this.hits].sort((a, b) => b.prio - a.prio);
    let best = null;
    let bestD = Infinity;
    let bestPrio = -1;
    for ( const h of list ) {
      if ( filter && !filter(h.o) ) continue;
      if ( best && h.prio < bestPrio ) break;
      let d = Infinity;
      if ( h.kind === "circle" ) {
        const dd = Math.hypot(x - h.x, y - h.y);
        if ( dd <= h.r ) d = dd / Math.max(h.r, 1);
      }
      else if ( h.kind === "ring" ) {
        const dd = Math.abs(Math.hypot(x - h.x, y - h.y) - h.R);
        if ( dd <= h.w / 2 ) d = dd / h.w;
      }
      else if ( h.kind === "rect" ) {
        if ( x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h ) d = 0.5;
      }
      else if ( h.kind === "route" ) {
        const dd = distToPath(h.path, x, y);
        if ( dd <= 6 * this.k ) d = dd / (6 * this.k);
      }
      else if ( h.kind === "poly" ) {
        if ( pointInPoly(h.pts, x, y) ) d = 1;
      }
      if ( d < Infinity && (h.prio > bestPrio || d < bestD) ) {
        best = h.o;
        bestD = d;
        bestPrio = h.prio;
      }
    }
    return best;
  }

  ping(x, y, color, name) {
    this.pings.push({ x, y, color, name, born: performance.now() / 1000 });
    this.dirty = true;
  }

  /** The three layers flattened into one canvas (for PNG export). */
  snapshot() {
    this.render();
    const c = document.createElement("canvas");
    c.width = this.W;
    c.height = this.H;
    const ctx = c.getContext("2d");
    ctx.drawImage(this.cUnder, 0, 0);
    if ( this.gl.ok ) ctx.drawImage(this.cGl, 0, 0);
    ctx.drawImage(this.cOver, 0, 0);
    return c;
  }
}

function colName(i) {
  const neg = i < 0;
  let n = Math.abs(i);
  let s = "";
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while ( n >= 0 );
  return neg ? `-${s}` : s;
}

function pointInPoly(pts, x, y) {
  let inside = false;
  const n = pts.length / 2;
  for ( let i = 0, j = n - 1; i < n; j = i++ ) {
    const xi = pts[i * 2];
    const yi = pts[i * 2 + 1];
    const xj = pts[j * 2];
    const yj = pts[j * 2 + 1];
    if ( ((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-9) + xi) ) inside = !inside;
  }
  return inside;
}

function distSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const l = dx * dx + dy * dy;
  const t = l ? clamp(((px - ax) * dx + (py - ay) * dy) / l, 0, 1) : 0;
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

function distToPath(path, x, y) {
  const { pts, ctrl } = path;
  let d = Infinity;
  if ( ctrl ) {
    let prev = pts[0];
    for ( let i = 1; i <= 24; i++ ) {
      const f = i / 24;
      const u = 1 - f;
      const p = [u * u * pts[0][0] + 2 * u * f * ctrl[0] + f * f * pts[1][0], u * u * pts[0][1] + 2 * u * f * ctrl[1] + f * f * pts[1][1]];
      d = Math.min(d, distSeg(x, y, prev[0], prev[1], p[0], p[1]));
      prev = p;
    }
    return d;
  }
  for ( let i = 1; i < pts.length; i++ ) d = Math.min(d, distSeg(x, y, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]));
  return d;
}

export { STAR_VARIANTS };

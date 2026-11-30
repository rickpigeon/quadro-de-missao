/**
 * Lancer Stelar Map: generators. Pure functions: they return plain objects/maps, and the caller saves them.
 *
 *   generateSystem(seed, opts)   a star with planets, moons, belts, comets, a blink gate and stations
 *   generateField(seed, opts)    a loose asteroid field
 *   generateSector(seed, opts)   a whole sector map: systems, factions' space, blink and nearlight lanes, nebulae
 *   systemMapFor(star, opts)     the detailed map of a sector star (same seed = same system)
 */
import { DEG, clamp, rng, uid } from "./constants.mjs";
import { DEFAULT_FACTIONS, PLANET_VARIANTS, STAR_VARIANTS } from "./catalog.mjs";
import { anomalyName, gateName, moonName, nebulaName, planetName, sectorName, stationName, systemName, word } from "./names.mjs";

const pickW = (r, table) => {
  const total = Object.values(table).reduce((a, b) => a + b, 0);
  let x = r() * total;
  for ( const [k, w] of Object.entries(table) ) {
    x -= w;
    if ( x <= 0 ) return k;
  }
  return Object.keys(table)[0];
};
const between = (r, a, b) => a + (b - a) * r();
const seedOf = r => Math.floor(r() * 2 ** 31) + 1;

/** Angular speed (°/s at time rate 1) of a body at orbital radius `d`, Kepler-like. */
export function orbitSpeed(d, k = 4300) {
  return Math.round((k / Math.pow(Math.max(d, 4), 1.5)) * 1000) / 1000;
}

const STAR_WEIGHTS = { M: 34, K: 20, G: 16, F: 9, A: 5, B: 2.5, O: 1, gigante: 4, supergigante: 1, ana_branca: 3, ana_marrom: 3 };
/** How far (× star radius) the habitable band sits, per class. */
export const HZ = { O: 24, B: 18, A: 12, F: 9, G: 8, K: 7, M: 6.5, gigante: 3.4, supergigante: 3, ana_branca: 16, ana_marrom: 9 };

function zoneVariant(r, zone, big) {
  if ( r() < 0.02 ) return "cristalino";
  if ( r() < 0.03 ) return "destruido";
  if ( zone < 0.55 ) return big ? "quente" : pickW(r, { lava: 4, arido: 3, deserto: 2, toxico: 2 });
  if ( zone < 1.6 ) {
    if ( big ) return pickW(r, { gasoso: 3, quente: 1 });
    return pickW(r, { terrestre: 5, oceanico: 3, selva: 2, deserto: 3, tundra: 2, arido: 2, toxico: 1, ecumenopolis: 0.6 });
  }
  if ( zone < 4 ) return big ? pickW(r, { gasoso: 5, gelado: 2 }) : pickW(r, { gelo: 3, tundra: 2, arido: 3 });
  return big ? pickW(r, { gelado: 5, gasoso: 1 }) : pickW(r, { gelo: 4, arido: 2 });
}

/**
 * A star system around (cx, cy).
 * opts: { cx, cy, name, variant, planets: [min, max], gate, stations, belts, comets, faction, factions, kind }
 * kind "star" (default), "neutron" or "blackhole" changes the centre.
 */
export function generateSystem(seed, opts = {}) {
  const r = rng(seed);
  const cx = opts.cx ?? 0;
  const cy = opts.cy ?? 0;
  const name = opts.name || systemName(r);
  const objects = [];
  const faction = opts.faction ?? "";

  let kind = opts.kind ?? null;
  if ( !kind ) kind = r() < 0.03 ? "neutron" : (r() < 0.015 ? "blackhole" : "star");
  const variant = opts.variant && STAR_VARIANTS[opts.variant] ? opts.variant : pickW(r, STAR_WEIGHTS);

  let center;
  if ( kind === "neutron" ) center = { id: uid(), type: "neutron", name, x: cx, y: cy, r: 6, seed: seedOf(r) };
  else if ( kind === "blackhole" ) center = { id: uid(), type: "blackhole", name, x: cx, y: cy, r: 18, seed: seedOf(r), tilt: Math.round(between(r, 62, 80)) };
  else center = { id: uid(), type: "star", name, variant, x: cx, y: cy, seed: seedOf(r), zone: false };
  center.faction = faction;
  objects.push(center);
  const starR = kind === "star" ? STAR_VARIANTS[variant].r : center.r;
  const hz = kind === "star" ? starR * HZ[variant] : starR * 10;

  // Binary companion.
  let companion = null;
  if ( kind === "star" && r() < 0.12 ) {
    const cv = pickW(r, { M: 5, K: 3, ana_branca: 2, ana_marrom: 2 });
    companion = { id: uid(), type: "star", name: `${name} B`, variant: cv, seed: seedOf(r), x: cx, y: cy, orbit: null, faction };
    center.name = `${name} A`;
  }

  // Planets.
  const [pmin, pmax] = opts.planets ?? (kind === "star" ? [2, 9] : [0, 4]);
  const count = Math.round(between(r, pmin, pmax + 0.99) - 0.49);
  let d = starR * 2.6 + 26;
  const planets = [];
  let beltDone = opts.belts === false;
  for ( let i = 0; i < count; i++ ) {
    const zone = d / hz;
    const big = zone > 1.2 ? r() < 0.55 : r() < 0.12;
    const variantP = kind === "star" ? zoneVariant(r, zone, big) : pickW(r, { destruido: 3, arido: 3, cristalino: 1, gelo: 1, lava: 1 });
    const pv = PLANET_VARIANTS[variantP];
    const pr = Math.round(pv.r * between(r, 0.75, 1.3) * 10) / 10;
    d += pr * 2;
    const planet = {
      id: uid(), type: "planet", variant: variantP, name: planetName(r, name.replace(/ [AB]$/, ""), i),
      r: pr, seed: seedOf(r), spin: Math.round(between(r, 0.12, pv.gas ? 0.6 : 0.35) * 100) / 100,
      tilt: Math.round(between(r, -28, 28)), faction: r() < 0.5 ? faction : "",
      orbit: { p: center.id, r: Math.round(d), a: Math.round(r() * 360), s: orbitSpeed(d) }
    };
    if ( pv.gas && r() < 0.5 ) Object.assign(planet, { rings: true, ringIn: Math.round(between(r, 1.3, 1.7) * 100) / 100, ringOut: Math.round(between(r, 2, 2.8) * 100) / 100, ringIncl: Math.round(between(r, 14, 34)) });
    objects.push(planet);
    planets.push(planet);

    // Moons.
    const moons = pv.gas ? Math.floor(between(r, 1, 4.99)) : (r() < 0.45 ? Math.floor(between(r, 1, 2.6)) : 0);
    let md = pr * 2.2 + 4;
    for ( let m = 0; m < moons; m++ ) {
      const mv = zone > 2 ? (r() < 0.6 ? "gelada" : "rochosa") : pickW(r, { rochosa: 5, poeirenta: 2, vulcanica: 1, gelada: 1, habitada: zone > 0.7 && zone < 1.6 ? 1 : 0 });
      const mr = Math.round(between(r, 1.6, pv.gas ? 4.2 : 3) * 10) / 10;
      md += mr * 2 + between(r, 2, 6);
      objects.push({
        id: uid(), type: "moon", variant: mv, name: moonName(r, planet.name, m), r: mr, seed: seedOf(r),
        spin: 0.1, orbit: { p: planet.id, r: Math.round(md * 10) / 10, a: Math.round(r() * 360), s: orbitSpeed(md, 900) }
      });
    }
    planet._reach = md;

    // Asteroid belt in the first big gap after the habitable band.
    let gap = Math.max(pr * 3 + md, d * between(r, 0.16, 0.34));
    if ( !beltDone && zone > 1.3 && r() < 0.6 ) {
      const bd = d + gap * 0.55;
      objects.push({ id: uid(), type: "belt", name: `Cinturão de ${name.replace(/ [AB]$/, "")}`, p: center.id, R: Math.round(bd), w: Math.round(gap * 0.35), dens: 1, rock: 1, s: orbitSpeed(bd), seed: seedOf(r), color: "#9a8a78" });
      gap *= 1.25;
      beltDone = true;
    }
    d += gap + pr;
  }
  const edge = Math.max(d, starR * 6 + 60);

  if ( companion ) {
    const cd = edge * 1.12;
    companion.orbit = { p: center.id, r: Math.round(cd), a: Math.round(r() * 360), s: orbitSpeed(cd) * 0.6 };
    objects.push(companion);
  }

  // Comets.
  const comets = opts.comets ?? Math.floor(between(r, 0, 2.4));
  for ( let i = 0; i < comets; i++ ) {
    const cd = edge * between(r, 0.6, 1.2);
    objects.push({ id: uid(), type: "comet", name: `Cometa ${word(r)}`, r: Math.round(between(r, 1.5, 3.2) * 10) / 10, tail: Math.round(between(r, 7, 16)), seed: seedOf(r), orbit: { p: center.id, r: Math.round(cd), a: Math.round(r() * 360), s: -orbitSpeed(cd) * between(r, 0.8, 1.6) } });
  }

  // Blink gate at the edge of the system.
  const wantGate = opts.gate ?? r() < 0.65;
  let gate = null;
  if ( wantGate ) {
    const gd = edge * (companion ? 1.38 : 1.15);
    gate = { id: uid(), type: "gate", name: gateName(r, name.replace(/ [AB]$/, "")), r: 10, faction: faction || "union", orbit: { p: center.id, r: Math.round(gd), a: Math.round(r() * 360), s: orbitSpeed(gd) * 0.5 } };
    objects.push(gate);
  }

  // Stations around habitable/industrial worlds.
  const stations = opts.stations ?? (r() < 0.6 ? Math.floor(between(r, 1, 2.9)) : 0);
  const hosts = planets.filter(p => ["terrestre", "oceanico", "selva", "ecumenopolis", "deserto", "tundra", "gasoso"].includes(p.variant));
  for ( let i = 0; i < stations; i++ ) {
    const host = hosts.length ? hosts[Math.floor(r() * hosts.length)] : (gate ?? planets[0]);
    if ( !host ) break;
    const sd = (host._reach ?? (host.r ?? 10) * 2) + between(r, 5, 10);
    objects.push({
      id: uid(), type: "station", variant: pickW(r, { anel: 4, torre: 2, estaleiro: 2, posto: 2 }), name: stationName(r, host.name), r: 6,
      faction: host.faction || faction, orbit: { p: host.id, r: Math.round(sd), a: Math.round(r() * 360), s: orbitSpeed(sd, 1200) }
    });
  }
  for ( const p of planets ) delete p._reach;
  return { name, objects, radius: edge * 1.4, center };
}

/** A loose asteroid field. */
export function generateField(seed, opts = {}) {
  const r = rng(seed);
  return [{
    id: uid(), type: "field", name: opts.name ?? `Campo ${word(r)}`, x: opts.cx ?? 0, y: opts.cy ?? 0,
    r: opts.r ?? Math.round(between(r, 30, 70)), dens: Math.round(between(r, 0.8, 1.6) * 100) / 100,
    rock: Math.round(between(r, 0.8, 1.6) * 100) / 100, s: Math.round(between(r, -0.8, 0.8) * 100) / 100, seed: seedOf(r)
  }];
}

/* ---------------------------------------------------------------------------------------------- */
/* Sector                                                                                           */
/* ---------------------------------------------------------------------------------------------- */

function poisson(r, w, h, minD, count, tries = 30) {
  const pts = [];
  let attempts = 0;
  while ( pts.length < count && attempts < count * tries ) {
    attempts++;
    const p = { x: between(r, -w / 2, w / 2), y: between(r, -h / 2, h / 2) };
    if ( pts.every(q => Math.hypot(q.x - p.x, q.y - p.y) >= minD) ) pts.push(p);
  }
  return pts;
}

function mst(nodes) {
  if ( nodes.length < 2 ) return [];
  const inTree = new Set([0]);
  const edges = [];
  while ( inTree.size < nodes.length ) {
    let best = null;
    for ( const i of inTree ) {
      for ( let j = 0; j < nodes.length; j++ ) {
        if ( inTree.has(j) ) continue;
        const d = Math.hypot(nodes[i].x - nodes[j].x, nodes[i].y - nodes[j].y);
        if ( !best || d < best.d ) best = { i, j, d };
      }
    }
    inTree.add(best.j);
    edges.push(best);
  }
  return edges;
}

function hull(points) {
  const pts = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if ( pts.length < 3 ) return pts;
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower = [];
  for ( const p of pts ) {
    while ( lower.length >= 2 && cross(lower.at(-2), lower.at(-1), p) <= 0 ) lower.pop();
    lower.push(p);
  }
  const upper = [];
  for ( const p of [...pts].reverse() ) {
    while ( upper.length >= 2 && cross(upper.at(-2), upper.at(-1), p) <= 0 ) upper.pop();
    upper.push(p);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/** A blob around a group of systems: a circle for one, a padded hull for more. */
function territory(points, pad, r) {
  const ring = [];
  if ( points.length < 3 ) {
    const c = points.reduce((a, p) => ({ x: a.x + p.x / points.length, y: a.y + p.y / points.length }), { x: 0, y: 0 });
    const rad = pad + (points.length === 2 ? Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y) / 2 : 0);
    for ( let i = 0; i < 10; i++ ) {
      const a = (i / 10) * Math.PI * 2;
      const k = between(r, 0.85, 1.1);
      ring.push(c.x + Math.cos(a) * rad * k, c.y + Math.sin(a) * rad * k);
    }
    return ring;
  }
  const h = hull(points);
  for ( let i = 0; i < h.length; i++ ) {
    const prev = h[(i - 1 + h.length) % h.length];
    const cur = h[i];
    const next = h[(i + 1) % h.length];
    // Two points per corner, pushed out along both edge normals, give a rounded padded outline.
    for ( const [a, b] of [[prev, cur], [cur, next]] ) {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = dy / len;
      const ny = -dx / len;
      const k = pad * between(r, 0.85, 1.1);
      ring.push(Math.round(cur.x + nx * k), Math.round(cur.y + ny * k));
    }
  }
  return ring;
}

/**
 * opts: { count, width, height, factions (list), claim (0..1), gates (0..1), nebulae, name }
 * Returns a partial map (name, kind, style, scale, factions, objects).
 */
export function generateSector(seed, opts = {}) {
  const r = rng(seed);
  const count = clamp(Math.round(opts.count ?? 18), 3, 80);
  const width = opts.width ?? 3600;
  const height = opts.height ?? 2200;
  const factions = (opts.factions?.length ? opts.factions : DEFAULT_FACTIONS).map(f => ({ ...f }));
  const name = opts.name || sectorName(r);
  const minD = Math.sqrt((width * height) / count) * 0.62;
  const pts = poisson(r, width, height, minD, count);
  const objects = [];
  const systems = [];

  // Factions: a few seeds, each claiming the systems closest to it.
  const claim = opts.claim ?? 0.75;
  const usable = factions.filter(f => !["diaspora", "hostil"].includes(f.id));
  const nFactions = clamp(Math.round(between(r, 2, 4.4)), 1, Math.max(1, usable.length));
  const chosen = [];
  const pool = [...usable];
  for ( let i = 0; i < nFactions && pool.length; i++ ) chosen.push(pool.splice(Math.floor(r() * pool.length), 1)[0]);
  const seeds = chosen.map(f => ({ f, p: pts[Math.floor(r() * pts.length)] }));

  for ( const p of pts ) {
    const sysSeed = seedOf(r);
    const sr = rng(sysSeed);
    const variant = pickW(sr, STAR_WEIGHTS);
    let owner = "";
    if ( seeds.length && r() < claim ) {
      const near = seeds.map(s => ({ s, d: Math.hypot(s.p.x - p.x, s.p.y - p.y) })).sort((a, b) => a.d - b.d)[0];
      if ( near.d < minD * 3.2 ) owner = near.s.f.id;
    }
    const sysName = systemName(sr);
    const scale = { O: 1.5, B: 1.35, A: 1.2, F: 1.1, G: 1, K: 0.9, M: 0.75, gigante: 1.6, supergigante: 1.9, ana_branca: 0.55, ana_marrom: 0.6 }[variant] ?? 1;
    const star = {
      id: uid(), type: "star", variant, name: sysName, x: Math.round(p.x), y: Math.round(p.y),
      r: Math.round(10 * scale * 10) / 10, seed: sysSeed, faction: owner, label: "auto"
    };
    const preview = generateSystem(sysSeed, { variant, name: sysName });
    const nPlanets = preview.objects.filter(o => o.type === "planet").length;
    const habitable = preview.objects.filter(o => o.type === "planet" && ["terrestre", "oceanico", "selva", "tundra", "ecumenopolis"].includes(o.variant)).length;
    const hasGate = r() < (opts.gates ?? 0.45) || (owner && r() < 0.35);
    star.gm = `Gerado: ${nPlanets} planeta(s)${habitable ? `, ${habitable} habitável(is)` : ""}. Use "Abrir mapa do sistema" para ver os detalhes.`;
    objects.push(star);
    const sys = { star, x: star.x, y: star.y, owner, gate: null };
    if ( hasGate ) {
      const gate = { id: uid(), type: "gate", name: `Blink ${sysName}`, r: 5, faction: owner || "union", label: "nunca", orbit: { p: star.id, r: Math.round(star.r * 2.8 + 10), a: Math.round(r() * 360), s: 3 } };
      objects.push(gate);
      sys.gate = gate;
    }
    systems.push(sys);
  }

  // Territories.
  for ( const f of chosen ) {
    const members = systems.filter(s => s.owner === f.id);
    if ( !members.length ) continue;
    objects.push({ id: uid(), type: "region", name: f.name, faction: f.id, opacity: 0.1, border: "tracejada", smooth: true, pts: territory(members, minD * 0.48, r) });
  }

  // Blink lanes between gates (tree + a couple of shortcuts) and nearlight lanes for the rest.
  const gated = systems.filter(s => s.gate);
  for ( const e of mst(gated) ) {
    objects.push({ id: uid(), type: "route", style: "blink", a: gated[e.i].gate.id, b: gated[e.j].gate.id, pts: [gated[e.i].x, gated[e.i].y, gated[e.j].x, gated[e.j].y], curve: 0 });
  }
  const lanes = mst(systems);
  for ( const e of lanes ) {
    const a = systems[e.i];
    const b = systems[e.j];
    if ( a.gate && b.gate ) continue;
    if ( r() < 0.35 ) continue;
    objects.push({ id: uid(), type: "route", style: r() < 0.25 ? "comercial" : "nearlight", a: a.star.id, b: b.star.id, pts: [a.x, a.y, b.x, b.y], curve: Math.round(between(r, -0.25, 0.25) * 100) / 100 });
  }

  // Nebulae and the odd anomaly / black hole.
  const nNeb = opts.nebulae ?? Math.floor(between(r, 1, 3.6));
  const nebColors = [["#3a6cff", "#c03aa0"], ["#ff5a3a", "#ffb040"], ["#20c0a0", "#3060ff"], ["#a040ff", "#ff40a0"], ["#40a0ff", "#a0f0ff"]];
  for ( let i = 0; i < nNeb; i++ ) {
    const c = nebColors[Math.floor(r() * nebColors.length)];
    objects.push({ id: uid(), type: "nebula", name: nebulaName(r), x: Math.round(between(r, -width / 2, width / 2)), y: Math.round(between(r, -height / 2, height / 2)), r: Math.round(between(r, 0.12, 0.26) * width), color: c[0], color2: c[1], dens: Math.round(between(r, 0.6, 1.2) * 100) / 100, seed: seedOf(r), spin: 0.2, label: "sempre" });
  }
  if ( r() < 0.6 ) {
    const p = { x: between(r, -width / 2, width / 2), y: between(r, -height / 2, height / 2) };
    objects.push({ id: uid(), type: "anomaly", variant: r() < 0.5 ? "paracausal" : "fenda", name: anomalyName(r), x: Math.round(p.x), y: Math.round(p.y), r: 16, unknown: true, seed: seedOf(r) });
  }
  if ( r() < 0.2 ) {
    objects.push({ id: uid(), type: "blackhole", name: `${word(r)} X-${Math.floor(1 + r() * 9)}`, x: Math.round(between(r, -width / 2, width / 2)), y: Math.round(between(r, -height / 2, height / 2)), r: 9, seed: seedOf(r), tilt: 72 });
  }

  return {
    name, kind: "setor",
    style: { theme: opts.theme ?? "abismo", nebula: 0.75, stars: 1.1, grid: "quadrada", gridSize: 400, orbits: false, labels: 1, bodyScale: 1, hud: true, seed: seedOf(r) },
    scale: { unit: "al", per: 600, speed: 0.995, blink: true },
    factions,
    objects,
    view: { x: 0, y: 0, zoom: 0.3 }
  };
}

/** The detailed map of a star from a sector map. */
export function systemMapFor(star, opts = {}) {
  const sys = generateSystem(star.seed ?? 1, { variant: star.type === "star" ? star.variant : undefined, kind: star.type === "star" ? "star" : star.type, name: star.name || undefined, faction: star.faction || "" });
  sys.center.desc = star.desc ?? "";
  if ( star.journal ) sys.center.journal = star.journal;
  return {
    name: `Sistema ${star.name || sys.name}`, kind: "sistema",
    style: { theme: opts.theme ?? "abismo", nebula: 0.55, stars: 1, grid: "nenhuma", orbits: true, labels: 1, bodyScale: 1.5, hud: true, seed: (star.seed ?? 7) + 13 },
    scale: { unit: "ua", per: 60, speed: 0.995, blink: true },
    objects: sys.objects,
    view: { x: 0, y: 0, zoom: Math.min(2, 560 / sys.radius) }
  };
}

/** Rough distance helper for the travel tool. */
export const angleTo = (ax, ay, bx, by) => Math.atan2(by - ay, bx - ax) / DEG;

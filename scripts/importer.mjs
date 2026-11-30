/**
 * Lancer Stelar Map: import from Stargazer (the-cartographer / stargazer.vercel.app).
 *
 * Stargazer keeps the maps you make in your own browser (IndexedDB), and lets you download them as
 * GeoJSON or TopoJSON (menu of the map → Download). This file turns that download into a map of the atlas:
 *   points   → stars, planets, moons, gates, stations… (by their `type`)
 *   polygons → regions (sectors, clusters, lines) with the faction colours
 *   lines    → routes
 *   text     → labels
 * Bodies that share one coordinate (Stargazer shows them as one "solar system") become a system:
 * the star in the middle and the rest in orbit around it.
 * The coordinates are longitude/latitude; they are projected like Stargazer (Web Mercator).
 */
import { DEFAULT_FACTIONS } from "./catalog.mjs";
import { color as toColor, fold, str, uid } from "./constants.mjs";
import { orbitSpeed } from "./generator.mjs";

const UNITS_PER_DEG = 200;
/** Stargazer's Lancer maps: km × 0.645220586 = light years, and 1° ≈ 111.195 km. */
const LY_PER_DEG = 111.195 * 0.645220586;

/* ---------- TopoJSON → GeoJSON (only what Stargazer writes: quantized arcs, points, polygons, lines) ---------- */

function decodeArcs(topo) {
  const t = topo.transform;
  return (topo.arcs ?? []).map(arc => {
    let x = 0;
    let y = 0;
    return arc.map(p => {
      if ( t ) {
        x += p[0];
        y += p[1];
        return [x * t.scale[0] + t.translate[0], y * t.scale[1] + t.translate[1]];
      }
      return [p[0], p[1]];
    });
  });
}

function topoToFeatures(topo) {
  const arcs = decodeArcs(topo);
  const t = topo.transform;
  const point = p => (t ? [p[0] * t.scale[0] + t.translate[0], p[1] * t.scale[1] + t.translate[1]] : p);
  const arc = i => (i < 0 ? [...arcs[~i]].reverse() : arcs[i]);
  const line = idx => {
    const out = [];
    idx.forEach((i, k) => {
      const pts = arc(i);
      out.push(...(k ? pts.slice(1) : pts));
    });
    return out;
  };
  const features = [];
  const walk = g => {
    if ( !g ) return;
    if ( g.type === "GeometryCollection" ) return g.geometries?.forEach(walk);
    let geometry = null;
    switch ( g.type ) {
      case "Point": geometry = { type: "Point", coordinates: point(g.coordinates) }; break;
      case "MultiPoint": geometry = { type: "MultiPoint", coordinates: g.coordinates.map(point) }; break;
      case "LineString": geometry = { type: "LineString", coordinates: line(g.arcs) }; break;
      case "MultiLineString": geometry = { type: "MultiLineString", coordinates: g.arcs.map(line) }; break;
      case "Polygon": geometry = { type: "Polygon", coordinates: g.arcs.map(line) }; break;
      case "MultiPolygon": geometry = { type: "MultiPolygon", coordinates: g.arcs.map(p => p.map(line)) }; break;
      default: return;
    }
    features.push({ type: "Feature", id: g.id, properties: g.properties ?? {}, geometry });
  };
  for ( const obj of Object.values(topo.objects ?? {}) ) walk(obj);
  return features;
}

/** Any of: GeoJSON FeatureCollection, TopoJSON Topology, a Stargazer map object ({ geojson }), a Feature list. */
export function readFeatures(data) {
  if ( !data || typeof data !== "object" ) throw new Error("o arquivo não é JSON de mapa");
  if ( data.type === "Topology" ) return topoToFeatures(data);
  if ( data.type === "FeatureCollection" ) return data.features ?? [];
  if ( data.geojson ) return readFeatures(data.geojson);
  if ( Array.isArray(data.features) ) return data.features;
  if ( Array.isArray(data) ) return data;
  throw new Error("não achei pontos nem regiões (esperava GeoJSON ou TopoJSON do Stargazer)");
}

/* ---------- types ---------- */

/** Stargazer type (or icon name) → our type and variant. */
function mapType(raw, props) {
  const t = fold(raw).replace(/[\s-]+/g, "_");
  const destroyed = props.destroyed === true;
  if ( destroyed && /planet|terrestrial|jovian|moon/.test(t) ) return { type: "planet", variant: "destruido" };
  if ( /black_?hole|^hole/.test(t) ) return { type: "blackhole" };
  if ( /neutron|pulsar/.test(t) ) return { type: "neutron" };
  if ( /^(star|sun)/.test(t) ) return { type: "star", variant: "G" };
  if ( /gate|blink/.test(t) ) return { type: "gate" };
  if ( /wormhole|warp|hyperspace|webway/.test(t) ) return { type: "anomaly", variant: "minhoca" };
  if ( /anomaly|unknown/.test(t) ) return { type: "anomaly", variant: "paracausal" };
  if ( /nebula/.test(t) ) return { type: "nebula" };
  if ( /comet/.test(t) ) return { type: "comet" };
  if ( /asteroid/.test(t) ) return { type: "field" };
  if ( /station|capital|orbit|guide/.test(t) ) return { type: "station", variant: /capital/.test(t) ? "torre" : "anel" };
  if ( /fleet/.test(t) ) return { type: "fleet" };
  if ( /ship/.test(t) ) return { type: "ship" };
  if ( /hulk|destroyed/.test(t) ) return { type: "wreck" };
  if ( /moon/.test(t) ) return { type: "moon", variant: "rochosa" };
  if ( /ringed/.test(t) ) return { type: "planet", variant: "gasoso", rings: true };
  if ( /jovian|gas/.test(t) ) return { type: "planet", variant: "gasoso" };
  if ( /ocean/.test(t) ) return { type: "planet", variant: "oceanico" };
  if ( /desert/.test(t) ) return { type: "planet", variant: "deserto" };
  if ( /ice/.test(t) ) return { type: "planet", variant: "gelo" };
  if ( /lava/.test(t) ) return { type: "planet", variant: "lava" };
  if ( /barren/.test(t) ) return { type: "planet", variant: "arido" };
  if ( /ecumenopolis|city/.test(t) ) return { type: "planet", variant: "ecumenopolis" };
  if ( /terrestrial|exoplanet|planet/.test(t) ) return { type: "planet", variant: "terrestre" };
  if ( /text|label/.test(t) ) return { type: "label" };
  if ( /galaxy|cluster/.test(t) ) return { type: "nebula" };
  return { type: "station", variant: "posto" };
}

const FACTION_ALIASES = {
  union: "union", "union coreworlds": "union", gms: "gms", "ips-n": "ipsn", ipsn: "ipsn", "interplanetary shipping-northstar": "ipsn",
  ssc: "ssc", "smith-shimano corpro": "ssc", horus: "horus", horis: "horus", ha: "ha", "harrison armory": "ha",
  ktb: "ktb", "karrakin trade baronies": "ktb", karrakin: "ktb", aun: "aun", "aunic ascendancy": "aun"
};

const PALETTE = ["#e0a040", "#40c0e0", "#e05090", "#80d040", "#a080ff", "#ff7050", "#50e0b0", "#d0d060"];

function project(lng, lat) {
  const clampLat = Math.max(-85, Math.min(85, lat));
  const x = lng * UNITS_PER_DEG;
  const y = -Math.log(Math.tan(Math.PI / 4 + (clampLat * Math.PI) / 360)) * (180 / Math.PI) * UNITS_PER_DEG;
  return [Math.round(x * 100) / 100, Math.round(y * 100) / 100];
}

/**
 * Build a map from Stargazer data.
 * Returns { map, report } where map is a partial StarMap ready for normalizeMap.
 */
export function importStargazer(data, { name = "Importado do Stargazer" } = {}) {
  const features = readFeatures(data);
  const factions = DEFAULT_FACTIONS.map(f => ({ ...f }));
  const factionByKey = new Map(factions.map(f => [fold(f.name), f.id]));
  const factionFor = (raw, fill) => {
    if ( !raw ) return "";
    const key = fold(String(raw)).trim();
    const alias = FACTION_ALIASES[key];
    if ( alias ) return alias;
    if ( factionByKey.has(key) ) return factionByKey.get(key);
    const f = { id: uid("f"), name: str(String(raw), "Facção", 80), color: toColor(fill, null) ?? PALETTE[factions.length % PALETTE.length] };
    factions.push(f);
    factionByKey.set(key, f.id);
    return f.id;
  };

  const objects = [];
  const report = { points: 0, regions: 0, routes: 0, labels: 0, systems: 0, skipped: 0 };
  const groups = new Map();

  for ( const f of features ) {
    const g = f?.geometry;
    const p = f?.properties ?? {};
    if ( !g ) {
      report.skipped++;
      continue;
    }
    const pname = str(p.name, "", 120);
    const desc = [str(p.description, "", 6000), p.capital ? "Capital." : "", Array.isArray(p.alias) ? `Também chamado: ${p.alias.join(", ")}.` : (p.alias ? `Também chamado: ${p.alias}.` : "")].filter(Boolean).join("\n\n");
    const tint = toColor(p.tint, null) ?? toColor(p.fill, null);
    if ( g.type === "Point" || g.type === "MultiPoint" ) {
      const coords = g.type === "Point" ? [g.coordinates] : g.coordinates;
      for ( const c of coords ) {
        if ( !Array.isArray(c) || !Number.isFinite(c[0]) || !Number.isFinite(c[1]) ) continue;
        const [x, y] = project(c[0], c[1]);
        const kind = mapType(p.type ?? p.icon ?? "", p);
        if ( kind.type === "label" ) {
          objects.push({ id: uid(), type: "label", name: pname || "Texto", x, y, size: 26, color: "#cfe6ff", spacing: 0.35 });
          report.labels++;
          continue;
        }
        const o = { id: uid(), ...kind, name: pname, x, y, desc, faction: factionFor(p.faction, p.fill) };
        if ( tint && ["planet", "moon", "station", "gate", "fleet", "anomaly"].includes(o.type) ) o.color = tint;
        if ( o.type === "star" ) o.r = 3;
        else if ( o.type === "planet" ) o.r = 1.4;
        else if ( o.type === "moon" ) o.r = 0.6;
        else if ( o.type === "gate" ) o.r = 2;
        else if ( o.type === "station" ) o.r = 1.4;
        else if ( o.type === "field" ) o.r = 8;
        else if ( o.type === "nebula" ) o.r = 60;
        else o.r = 1.6;
        objects.push(o);
        report.points++;
        const key = `${c[0].toFixed(5)},${c[1].toFixed(5)}`;
        if ( !groups.has(key) ) groups.set(key, []);
        groups.get(key).push(o);
        for ( const [m, moon] of (Array.isArray(p.moons) ? p.moons : []).entries() ) {
          const mname = typeof moon === "string" ? moon : str(moon?.name, `Lua ${m + 1}`, 120);
          const mo = { id: uid(), type: "moon", variant: "rochosa", name: mname, r: 0.5, orbit: { p: o.id, r: 2.6 + m * 1.3, a: (m * 97) % 360, s: orbitSpeed(2.6 + m * 1.3, 140) }, desc: typeof moon === "object" ? str(moon?.description, "", 4000) : "" };
          objects.push(mo);
          report.points++;
        }
      }
    }
    else if ( g.type === "Polygon" || g.type === "MultiPolygon" ) {
      const polys = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
      // Biggest outer ring of each polygon.
      for ( const poly of polys ) {
        const ring = poly?.[0];
        if ( !Array.isArray(ring) || ring.length < 3 ) continue;
        const pts = [];
        for ( const c of ring.slice(0, 1500) ) pts.push(...project(c[0], c[1]));
        if ( pts.length >= 4 && pts[0] === pts.at(-2) && pts[1] === pts.at(-1) ) pts.splice(-2, 2);
        const t = fold(p.type ?? "");
        const faction = factionFor(p.faction ?? (t === "sector" ? p.name : ""), p.fill);
        const fill = toColor(p.fill, null) ?? toColor(p.stroke, null);
        objects.push({
          id: uid(), type: "region", name: pname, desc, faction, pts,
          color: t === "cluster" ? (fill ?? "#2753f5") : (t === "line" ? (fill ?? "#ffffff") : fill),
          opacity: t === "line" ? 0.03 : (t === "cluster" ? 0.08 : 0.12),
          border: t === "cluster" ? "brilho" : (t === "line" ? "tracejada" : "solida"),
          smooth: false, size: t === "line" ? 10 : 0
        });
        report.regions++;
      }
    }
    else if ( g.type === "LineString" || g.type === "MultiLineString" ) {
      const lines = g.type === "LineString" ? [g.coordinates] : g.coordinates;
      for ( const line of lines ) {
        if ( !Array.isArray(line) || line.length < 2 ) continue;
        const pts = line.slice(0, 400).map(c => project(c[0], c[1]));
        const first = pts[0];
        const last = pts.at(-1);
        objects.push({ id: uid(), type: "route", name: pname, desc, style: /blink|gate/.test(fold(p.type ?? "")) ? "blink" : "nearlight", color: toColor(p.stroke, null), pts: [...first, ...last], mid: pts.slice(1, -1).flat() });
        report.routes++;
      }
    }
    else report.skipped++;
  }

  // Bodies at one coordinate → a system in orbit around the star (or the biggest body).
  const rank = o => ({ star: 0, neutron: 0, blackhole: 0, planet: 1, station: 3, gate: 4, moon: 5 }[o.type] ?? 2);
  for ( const group of groups.values() ) {
    if ( group.length < 2 ) continue;
    group.sort((a, b) => rank(a) - rank(b));
    const center = group[0];
    let d = (center.r ?? 2) * 2.4 + 2;
    let lastPlanet = null;
    let moonCount = 0;
    for ( const o of group.slice(1) ) {
      if ( o.type === "moon" && lastPlanet ) {
        moonCount++;
        const md = (lastPlanet.r ?? 1.4) * 2 + moonCount * 1.2;
        o.orbit = { p: lastPlanet.id, r: Math.round(md * 100) / 100, a: (moonCount * 83) % 360, s: orbitSpeed(md, 140) };
        continue;
      }
      d += (o.r ?? 1.5) * 2 + 1.5;
      o.orbit = { p: center.id, r: Math.round(d * 100) / 100, a: (d * 37) % 360, s: orbitSpeed(d, 600) };
      if ( o.type === "planet" ) {
        lastPlanet = o;
        moonCount = 0;
      }
    }
    report.systems++;
  }

  // Frame the view on the content.
  const xs = [];
  const ys = [];
  for ( const o of objects ) {
    if ( Number.isFinite(o.x) && !o.orbit ) {
      xs.push(o.x);
      ys.push(o.y);
    }
    if ( o.pts ) for ( let i = 0; i < o.pts.length; i += 2 ) {
      xs.push(o.pts[i]);
      ys.push(o.pts[i + 1]);
    }
  }
  const cx = xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : 0;
  const cy = ys.length ? (Math.min(...ys) + Math.max(...ys)) / 2 : 0;
  const span = xs.length ? Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 50) : 1000;

  return {
    map: {
      name, kind: "setor",
      style: { theme: "abismo", nebula: 0.6, stars: 1, grid: "nenhuma", orbits: true, labels: 1, bodyScale: 1, hud: true },
      scale: { unit: "al", per: UNITS_PER_DEG / LY_PER_DEG, speed: 0.995, blink: true },
      factions,
      objects,
      view: { x: cx, y: cy, zoom: 900 / span }
    },
    report
  };
}

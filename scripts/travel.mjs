/**
 * Lancer Stelar Map: distances and travel times.
 *
 * Lancer (core book, p. 342): blink gates make travel between gated worlds instantaneous; everybody else
 * crosses the void the old way, at near-light speed, and lives split between subjective time and realtime.
 * So the ruler gives both: the time that passes in the galaxy and the time the crew lives (Lorentz factor).
 */
import { UNITS } from "./catalog.mjs";
import { fmt } from "./constants.mjs";

export const SPEEDS = {
  0.995: "0,995c (nearlight, o padrão de Lancer)",
  0.9: "0,9c",
  0.5: "0,5c",
  0.1: "0,1c",
  0.01: "0,01c (subluz lenta)",
  0.001: "0,001c (cargueiro de sistema)"
};

const LY_PER_UNIT = map => UNITS[map?.scale?.unit ?? "al"]?.ly ?? 1;

/** Map units → the map's own unit. */
export function toMapUnit(map, units) {
  return units / (map?.scale?.per || 1);
}

export function measure(map, units, { blink = false } = {}) {
  const unit = UNITS[map?.scale?.unit ?? "al"] ?? UNITS.al;
  const dist = toMapUnit(map, units);
  const ly = dist * LY_PER_UNIT(map);
  const v = map?.scale?.speed ?? 0.995;
  const gamma = 1 / Math.sqrt(1 - v * v);
  const years = ly / v;
  return { dist, ly, v, gamma, years, subj: years / gamma, unit, blink };
}

/** Years → readable duration. */
export function formatYears(years) {
  if ( !Number.isFinite(years) ) return "—";
  const s = years * 365.25 * 86400;
  if ( s < 1 ) return "instantâneo";
  if ( s < 90 ) return `${fmt(s, 0)} s`;
  const min = s / 60;
  if ( min < 90 ) return `${fmt(min, 0)} min`;
  const h = min / 60;
  if ( h < 48 ) return `${fmt(h, 1)} h`;
  const d = h / 24;
  if ( d < 60 ) return `${fmt(d, 1)} dias`;
  if ( years < 1 ) return `${fmt(d / 30.44, 1)} meses`;
  if ( years < 2 ) return `${fmt(years, 1)} ano`;
  return `${fmt(years, years < 20 ? 1 : 0)} anos`;
}

export function formatDistance(m) {
  const digits = m.dist < 10 ? 2 : (m.dist < 100 ? 1 : 0);
  return `${fmt(m.dist, digits)} ${m.unit.short}`;
}

/** One line for the ruler and the chat. */
export function describe(m) {
  if ( m.blink ) return `${formatDistance(m)} · blink entre portões: instantâneo`;
  const sub = m.gamma > 1.0005 ? ` · subjetivo ${formatYears(m.subj)} (γ ${fmt(m.gamma, m.gamma < 10 ? 2 : 1)})` : "";
  return `${formatDistance(m)} · a ${fmt(m.v, 4)}c: tempo real ${formatYears(m.years)}${sub}`;
}

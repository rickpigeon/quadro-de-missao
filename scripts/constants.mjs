export const MODULE_ID = "quadro-de-missao";
export const MODULE_TITLE = "Quadro de Missão";
export const SOCKET = `module.${MODULE_ID}`;
export const TEMPLATES = `modules/${MODULE_ID}/templates`;

export const STATUSES = {
  afixada: { label: "Disponível", stamp: "" },
  aceita: { label: "Aceita", stamp: "Aceita" },
  cumprida: { label: "Cumprida", stamp: "Cumprida" },
  fracassou: { label: "Fracassou", stamp: "Fracassou" }
};

export const PINS = {
  vermelho: { label: "Vermelho", color: "#b8322a" },
  azul: { label: "Azul", color: "#2f5f9e" },
  verde: { label: "Verde", color: "#3f7d3a" },
  dourado: { label: "Dourado", color: "#c99a2e" },
  roxo: { label: "Roxo (Valkaria)", color: "#7b4bb0" },
  preto: { label: "Preto", color: "#2b2b2b" }
};

export const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g, c => (
  { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
));

export const choices = (catalog, value) => Object.entries(catalog).map(([key, v]) => ({
  value: key,
  label: typeof v === "string" ? v : v.label,
  selected: String(key) === String(value)
}));

export function random() {
  try {
    const fn = globalThis.CONFIG?.Dice?.randomUniform;
    if ( typeof fn === "function" ) {
      const value = fn();
      if ( Number.isFinite(value) && value >= 0 && value < 1 ) return value;
    }
  } catch {
  }
  return Math.random();
}

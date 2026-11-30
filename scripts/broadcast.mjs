/**
 * Lancer Stelar Map: messages between screens on `module.lancer-stelar-map` (nothing here writes to the world).
 *   { type: "open",  from, map }                     GM: open the map window on every screen
 *   { type: "view",  from, map, x, y, zoom }         GM: the GM's camera (players who follow it copy it)
 *   { type: "focus", from, map, x, y, zoom, id }     GM: bring every screen to this view (and flash `id`)
 *   { type: "ping",  from, map, x, y }               anyone (if allowed): a signal on the map for everyone
 *   { type: "drag",  from, map, id, x, y, orbit }    GM: live position while dragging (saved on release)
 */
import { SOCKET } from "./constants.mjs";
import { reportError } from "./errors.mjs";
import { setting } from "./store.mjs";

let handlers = {};

const send = data => {
  try {
    game.socket.emit(SOCKET, { ...data, from: game.user.id });
  } catch ( err ) {
    reportError(err, "socket");
  }
};

export function emitOpen(map) {
  if ( game.user.isGM ) send({ type: "open", map });
}

export function emitView(map, cam) {
  if ( game.user.isGM ) send({ type: "view", map, x: cam.x, y: cam.y, zoom: cam.zoom });
}

export function emitFocus(map, cam, id = null) {
  if ( game.user.isGM ) send({ type: "focus", map, x: cam.x, y: cam.y, zoom: cam.zoom, id });
}

export function emitPing(map, x, y) {
  if ( !game.user.isGM && !setting("pingJogadores", true) ) return false;
  send({ type: "ping", map, x, y });
  return true;
}

export function emitDrag(map, id, data) {
  if ( game.user.isGM ) send({ type: "drag", map, id, ...data });
}

const finite = (...v) => v.every(Number.isFinite);

export function listenSocket(h) {
  handlers = { ...handlers, ...h };
  game.socket.on(SOCKET, data => {
    try {
      const from = game.users.get(data?.from);
      if ( !from || from.id === game.user.id ) return;
      switch ( data.type ) {
        case "open":
          if ( from.isGM ) handlers.open?.(data.map);
          break;
        case "view":
          if ( from.isGM && finite(data.x, data.y, data.zoom) ) handlers.view?.(data);
          break;
        case "focus":
          if ( from.isGM && finite(data.x, data.y, data.zoom) ) handlers.focus?.(data);
          break;
        case "ping":
          if ( finite(data.x, data.y) && (from.isGM || setting("pingJogadores", true)) ) handlers.ping?.(data, from);
          break;
        case "drag":
          if ( from.isGM && typeof data.id === "string" ) handlers.drag?.(data);
          break;
        default:
          break;
      }
    } catch ( err ) {
      reportError(err, "socket");
    }
  });
}

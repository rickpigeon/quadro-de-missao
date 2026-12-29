import { SOCKET } from "./constants.mjs";
import { reportError } from "./errors.mjs";
import { BoardApp } from "./board-app.mjs";

export function showToAll(focus = null) {
  if ( !game.user.isGM ) return;
  game.socket.emit(SOCKET, { type: "show", focus, from: game.user.id });
  BoardApp.open({ focus });
}

const isFromGM = (data, senderId) => !!(game.users.get(senderId) ?? game.users.get(data?.from))?.isGM;

export function listenSocket() {
  game.socket.on(SOCKET, (data, senderId) => {
    try {
      if ( !data || typeof data !== "object" || data.type !== "show" ) return;
      if ( !isFromGM(data, senderId) ) return;
      BoardApp.open({ focus: typeof data.focus === "string" ? data.focus : null });
    } catch ( err ) {
      reportError(err, "socket");
    }
  });
}

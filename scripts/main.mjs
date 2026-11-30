/**
 * Lancer Stelar Map: entry point (Foundry VTT v13).
 *
 * Opening the map (everybody): the star button in the Token controls, the button at the top of the
 * Journal sidebar, a keybinding (unassigned by default) or `game.modules.get("lancer-stelar-map").api.open()`.
 * Only the GM edits; players look, measure travel and signal.
 */
import { MODULE_ID, MODULE_TITLE } from "./constants.mjs";
import { getAtlas, registerSettings } from "./store.mjs";
import { StarMapApp } from "./app.mjs";
import { emitOpen, listenSocket } from "./broadcast.mjs";
import { reportError, watchUncaught } from "./errors.mjs";
import { generateSector, generateSystem, systemMapFor } from "./generator.mjs";
import { importStargazer } from "./importer.mjs";
import { measure, describe } from "./travel.mjs";

Hooks.once("init", () => {
  watchUncaught();
  registerSettings();
  game.keybindings.register(MODULE_ID, "abrir", {
    name: `Abrir o ${MODULE_TITLE}`,
    editable: [],
    restricted: false,
    onDown: () => {
      StarMapApp.open();
      return true;
    }
  });
});

Hooks.once("ready", () => {
  listenSocket({
    open: map => StarMapApp.onSocket("open", map),
    view: data => StarMapApp.onSocket("view", data),
    focus: data => StarMapApp.onSocket("focus", data),
    ping: (data, user) => StarMapApp.onSocket("ping", data, user),
    drag: data => StarMapApp.onSocket("drag", data)
  });
  const module = game.modules.get(MODULE_ID);
  if ( module ) {
    module.api = {
      /** Open the window on this screen (optionally on a map id). */
      open: (mapId = null) => StarMapApp.open({ mapId }),
      /** GM: make a map the one players see and open it on every screen. */
      show: mapId => {
        const app = StarMapApp.open({ mapId });
        if ( mapId ) setTimeout(() => app.showToPlayers(mapId), 300);
        else emitOpen(getAtlas().shown);
      },
      /** A copy of the stored atlas. */
      atlas: () => getAtlas(),
      /** Pure generators and helpers, for macros. */
      generateSystem, generateSector, systemMapFor, importStargazer, measure, describe
    };
  }
});

function onSettingChanged(setting) {
  const key = String(setting?.key ?? "");
  if ( key !== `${MODULE_ID}.atlas` ) return;
  try {
    StarMapApp.onSetting();
  } catch ( err ) {
    reportError(err, "sincronizar");
  }
}
Hooks.on("createSetting", onSettingChanged);
Hooks.on("updateSetting", onSettingChanged);

/* v13+: controls is a record of controls, each with a record of tools. Visible to everybody. */
Hooks.on("getSceneControlButtons", controls => {
  const tokens = controls?.tokens;
  if ( !tokens?.tools ) return;
  tokens.tools.lancerStelarMap = {
    name: "lancerStelarMap",
    title: MODULE_TITLE,
    icon: "fa-solid fa-star",
    order: Object.keys(tokens.tools).length,
    button: true,
    visible: true,
    onChange: () => StarMapApp.open()
  };
});

/* A button at the top of the Journal sidebar, where players look for maps. */
Hooks.on("renderJournalDirectory", (app, html) => {
  try {
    const root = html instanceof HTMLElement ? html : html?.[0];
    if ( !root || root.querySelector(".lsm-open-journal") ) return;
    const bar = root.querySelector(".header-actions") ?? root.querySelector(".directory-header");
    if ( !bar ) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "lsm-open-journal";
    btn.innerHTML = `<i class="fa-solid fa-star"></i> ${MODULE_TITLE}`;
    btn.addEventListener("click", ev => {
      ev.preventDefault();
      StarMapApp.open();
    });
    bar.append(btn);
  } catch ( err ) {
    reportError(err, "barra do diário");
  }
});

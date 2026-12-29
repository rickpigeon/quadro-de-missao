import { MODULE_ID, MODULE_TITLE, random } from "./constants.mjs";
import { campaignContext, getPosters, registerSettings, upsertPoster } from "./store.mjs";
import { BoardApp } from "./board-app.mjs";
import { GeneratorApp, posterFromDraft } from "./generator-app.mjs";
import { listenSocket, showToAll } from "./broadcast.mjs";
import { watchUncaught } from "./errors.mjs";
import { rollEverything } from "./generator.mjs";

let refreshTimer = null;
function scheduleRefresh() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    BoardApp.refresh();
    const generator = foundry.applications.instances.get(`${MODULE_ID}-generator`);
    if ( generator?.rendered ) generator.render();
  }, 40);
}

Hooks.once("init", () => {
  watchUncaught();
  registerSettings(scheduleRefresh);
  game.keybindings.register(MODULE_ID, "open", {
    name: "Abrir o Quadro de Missão",
    editable: [],
    restricted: false,
    onDown: () => {
      BoardApp.open();
      return true;
    }
  });
  game.keybindings.register(MODULE_ID, "generate", {
    name: "Gerar missão (mestre)",
    editable: [],
    restricted: true,
    onDown: () => {
      GeneratorApp.open();
      return true;
    }
  });
});

Hooks.once("ready", () => {
  listenSocket();
  const module = game.modules.get(MODULE_ID);
  if ( module ) {
    module.api = {
      open: (focus = null) => BoardApp.open({ focus }),
      show: (focus = null) => showToAll(focus),
      generator: () => GeneratorApp.open(),
      generate: async ({ visible = true } = {}) => {
        if ( !game.user.isGM ) throw new Error(`${MODULE_TITLE}: só o mestre gera missões.`);
        const ctx = campaignContext();
        return upsertPoster(posterFromDraft(rollEverything(ctx, random), ctx, { visible }));
      },
      posters: () => getPosters()
    };
  }
});

function onSettingChanged(setting) {
  if ( String(setting?.key ?? "").startsWith(`${MODULE_ID}.`) ) scheduleRefresh();
}
Hooks.on("createSetting", onSettingChanged);
Hooks.on("updateSetting", onSettingChanged);

Hooks.on("getSceneControlButtons", controls => {
  const tokens = controls?.tokens;
  if ( !tokens?.tools ) return;
  tokens.tools.quadroDeMissao = {
    name: "quadroDeMissao",
    title: MODULE_TITLE,
    icon: "qdm-ic qdm-ic-scroll",
    order: Object.keys(tokens.tools).length,
    button: true,
    visible: true,
    onChange: () => BoardApp.open()
  };
});

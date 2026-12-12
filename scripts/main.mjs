import { TITLE } from "./sources.mjs";
import { install, refreshPrepared, registerSettings } from "./integration.mjs";
import { registerUI } from "./ui.mjs";

Hooks.once("init", () => {
  if (game.system.id === "dnd5e") registerSettings();
});
Hooks.once("setup", () => {
  if (game.system.id !== "dnd5e") return;
  try {
    install();
    registerUI();
    Hooks.once("ready", () => refreshPrepared());
    Hooks.on("canvasReady", () => refreshPrepared(false));
  } catch (error) {
    console.error(TITLE, error);
    Hooks.once("ready", () => ui.notifications.error(TITLE + " • " + error.message, { permanent: true }));
  }
});

import { ID, TITLE, changeRows, config, list, owner, preset, signed } from "./sources.mjs";
import { adjustment, capture, classBonuses, fieldsFor, supplementalBonuses } from "./bonuses.mjs";

const actors = new WeakMap();
const preparedDCs = new WeakMap();
const reportOnce = new Set();
let enabled = false;
function warn(message, error) {
  if (reportOnce.has(message)) return;
  reportOnce.add(message);
  console.warn(TITLE + " | " + message, error);
}
export const entriesFor = actor => actors.get(actor)?.entries ?? [];
// setup may run after a world document's first data preparation. Refresh only
// affected documents that have not already gone through our hooks. No DB writes.
export function refreshPrepared(includeWorld = true) {
  const candidates = new Set(list(globalThis.canvas?.tokens?.placeables).map(t => t.actor));
  if (includeWorld) for (const actor of list(game.actors)) candidates.add(actor);
  const affected = doc => doc?.flags?.[ID]?.rule || preset(doc) ||
    list(doc.effects).some(e => changeRows(e).some(row => fieldsFor(row).length));
  for (const actor of candidates) {
    if (!enabled || !actor || actors.has(actor) || !["character","npc"].includes(actor.type)) continue;
    try {
      if (affected(actor) || list(actor.items).some(affected)) actor.reset();
    } catch (e) { warn("Could not refresh an existing actor.", e); }
  }
}
export function options() {
  return {
    presets: game.settings.get(ID, "presets"), generic: game.settings.get(ID, "generic"),
    tiers: game.settings.get(ID, "tiers"), legacy: !game.modules.get("dnd5e-scoped-bonuses")?.active,
    dae: !!game.modules.get("dae")?.active
  };
}
export function registerSettings() {
  const settings = [
    ["presets", "Recognise class-specific items", "Use built-in class rules for six common items. Explicit choices take priority."],
    ["generic", "Separate other equipment bonuses", "Send other items’ supported passive spell bonuses to identified class spells only. Turn this off to keep Foundry’s normal handling for unconfigured items."],
    ["tiers", "Read explicit +1, +2 or +3 from recognised item names", "Only for equipped recognised items with no matching bonus changes. No bonus is inferred from rarity."],
    ["owners", "Allow owners to configure spell sources", "Give owners access to the editor. GMs can always manage an editable sheet.", false]
  ];
  for (const [id, name, hint, initial = true] of settings) {
    game.settings.register(ID, id, { name, hint, scope: "world", config: true, type: Boolean,
      default: initial, requiresReload: true });
  }
}

function actorPhase(wrapped, phase, ...args) {
  if (!enabled || phase !== "initial") return wrapped(phase, ...args);
  const state = { preparing: true, entries: [], settings: options() };
  actors.set(this, state);
  try {
    return wrapped(phase, ...args);
  } finally {
    state.preparing = false;
    try { supplementalBonuses(state, this); }
    catch (e) { warn("Could not read a supplemental item bonus.", e); }
  }
}
function applyChange(wrapped, doc, change, ...args) {
  if (enabled) {
    try {
      if (capture(actors.get(doc), change, args[0])) return {};
    } catch (e) { warn("Leaving an unsupported effect change to Foundry.", e); }
  }
  return wrapped(doc, change, ...args);
}
function classHeader(wrapped, ...args) {
  const result = wrapped(...args);
  if (!enabled || !["class", "subclass"].includes(this.type)) return result;
  try {
    const sc = this.system?.spellcasting;
    if (sc && sc.progression !== "none") {
      const diff = classBonuses(entriesFor(owner(this)), this);
      if (Number.isFinite(sc.save)) sc.save += diff.dc;
      if (Number.isFinite(sc.attack)) sc.attack += diff.attack;
    }
  } catch (e) { warn("Unable to update the class header.", e); }
  return result;
}

// Modern D&D copies the class header into newly crafted scrolls. Supply its
// unboosted defaults before opening the dialog. Explicit crafting values win.
function scrollDefaults(wrapped, spell, opts, cfg, ...args) {
  if (enabled && !spell?.pack && spell?.isOwned && game.dnd5e?.settings?.rulesVersion === "modern") {
    const cls = spell.actor?.spellcastingClasses?.[spell.system?.classIdentifier];
    const sc = cls?.spellcasting;
    if (sc) {
      const diff = classBonuses(entriesFor(spell.actor), cls);
      const values = {};
      if (diff.dc && Number.isFinite(sc.save)) values.dc = sc.save - diff.dc;
      if (diff.attack && Number.isFinite(sc.attack)) values.bonus = sc.attack - diff.attack;
      if (Object.keys(values).length) cfg = { ...cfg, values: { ...values, ...cfg?.values } };
    }
  }
  return wrapped(spell, opts, cfg, ...args);
}

export function attackStat(activity, attackMode) {
  if (activity.attack?.type?.classification !== "spell") return null;
  const action = activity.getActionType?.(attackMode);
  if (action === "msak" || action === "rsak") return action;
  return activity.attack.type.value === "melee" ? "msak" : "rsak";
}
export function eligibleSave(activity) {
  const calc = activity.save?.dc?.calculation;
  if (!calc) return false; // Flat and formula DCs are authoritative.
  if (calc === "spellcasting") return true;
  // A weapon or ability-based feature save isn't automatically a spell.
  return (activity.item?.type === "spell" || config(activity.item).scope === "self" || config(activity.item).fixedDC != null) &&
    (calc === "initial" || Object.hasOwn(CONFIG.DND5E.abilities ?? {}, calc));
}
function readAdjustment(activity, stat) {
  if (!enabled || !activity.item || !stat) return null;
  const actor = activity.actor ?? owner(activity.item);
  if (!actor) return null;
  try { return adjustment(entriesFor(actor), activity.item, stat); }
  catch (e) { warn("Unable to resolve a spell source.", e); return null; }
}

function savePreparation(wrapped, ...args) {
  const dc = this.save?.dc;
  if (!enabled || !dc) return wrapped(...args);
  // D&D 5e uses ??= when deriving DC. Restore the original input if the same
  // object is prepared twice without a reset. Preserve externally supplied inputs.
  const previous = preparedDCs.get(dc);
  if (previous && dc.value === previous.output) dc.value = previous.input;
  preparedDCs.delete(dc);
  if (!eligibleSave(this)) return wrapped(...args);
  const diff = readAdjustment(this, "dc");
  if (!diff) return wrapped(...args);
  const input = dc.value, oldBonus = dc.bonus;
  if (diff.fixed !== null) {
    dc.value = diff.fixed;
    dc.bonus = "";
  } else if (diff.bonus) {
    dc.bonus = oldBonus ? "(" + oldBonus + ")" + signed(diff.bonus) : String(diff.bonus);
  }
  try {
    const result = wrapped(...args);
    preparedDCs.set(dc, { input, output: dc.value });
    return result;
  } finally {
    dc.bonus = oldBonus;
  }
}
function attackData(wrapped, ...args) {
  if (!enabled || this.attack?.flat) return wrapped(...args);
  const diff = readAdjustment(this, attackStat(this, args[0]?.attackMode));
  if (!diff) return wrapped(...args);
  if (diff.fixed !== null) {
    // Use the system's own flat-attack branch, retaining native roll construction.
    const { flat, bonus } = this.attack;
    this.attack.flat = true;
    this.attack.bonus = String(diff.fixed);
    try { return wrapped(...args); }
    finally { this.attack.flat = flat; this.attack.bonus = bonus; }
  }
  const result = wrapped(...args);
  if (!diff.bonus || !Array.isArray(result?.parts)) return result;
  // Both the sheet and the actual roll use getAttackData. Never add a second roll hook.
  return { ...result, parts: [...result.parts, String(diff.bonus)] };
}

export function install() {
  if (enabled) return;
  const lw = globalThis.libWrapper;
  if (!lw?.register) throw Error("Enable libWrapper alongside this module.");
  const targets = [
    ["CONFIG.DND5E.activityTypes.save.documentClass.prototype.prepareFinalData", savePreparation],
    ["CONFIG.DND5E.activityTypes.attack.documentClass.prototype.getAttackData", attackData],
    ["CONFIG.Item.documentClass.prototype.prepareFinalAttributes", classHeader],
    ["CONFIG.Actor.documentClass.prototype.applyActiveEffects", actorPhase],
    ["CONFIG.ActiveEffect.documentClass.applyChange", applyChange, "MIXED"]
  ];
  if (typeof CONFIG.Item.documentClass.createScrollFromSpell === "function") {
    targets.push(["CONFIG.Item.documentClass.createScrollFromSpell", scrollDefaults]);
  }
  for (const [path] of targets) {
    if (typeof path.split(".").reduce((o, k) => o?.[k], globalThis) !== "function") {
      throw Error("Unsupported D&D 5e API at " + path + ". No bonuses have been diverted.");
    }
  }
  // All wrappers stay inert unless every registration succeeds.
  for (const [path, fn, mode = "WRAPPER"] of targets) lw.register(ID, path, fn, mode);
  enabled = true;
}

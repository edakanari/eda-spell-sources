// Headless contract test for the Foundry 14 / dnd5e 6 registration and preparation path.
// These are minimal stand-ins for the public methods, not a running Foundry world.
import test from "node:test";
import assert from "node:assert/strict";

const id = "eda-spell-sources";
const hooks = new Map(), settings = new Map();
function listen(key, fn) {
  if (!hooks.has(key)) hooks.set(key, []);
  hooks.get(key).push(fn);
}
globalThis.Hooks = { on: listen, once: listen };
globalThis.game = {
  system: { id: "dnd5e", version: "6.1.2" }, version: "14.370", release: { generation: 14 },
  user: { isGM: true }, actors: new Map(),
  modules: new Map([[id, { id, active: true }], ["lib-wrapper", { active: true }]]),
  settings: {
    register: (mod, key, config) => settings.set(mod + "." + key, config.default),
    get: (mod, key) => settings.get(mod + "." + key)
  }
};
globalThis.ui = { notifications: { error: assert.fail, warn: console.warn } };
globalThis.libWrapper = {
  register(mod, path, wrapper, kind) {
    assert.equal(mod, id);
    assert.ok(["MIXED", "WRAPPER"].includes(kind));
    const keys = path.split("."), key = keys.pop();
    const target = keys.reduce((o, k) => o[k], globalThis), previous = target[key];
    assert.equal(typeof previous, "function", path);
    target[key] = function (...args) { return wrapper.call(this, previous.bind(this), ...args); };
    return path;
  }
};
class Collection extends Map {
  [Symbol.iterator]() { return this.values(); }
  get contents() { return Array.from(this); }
}
class Effect {
  static applyChange(actor, change) {
    const keys = change.key.split("."), last = keys.pop();
    const obj = keys.reduce((o, key) => o[key], actor);
    obj[last] += Number(change.value);
    return { [change.key]: obj[last] };
  }
}
class Actor {
  documentName = "Actor";
  type = "character";
  items = new Collection();
  effects = new Collection();
  flags = {};
  statuses = new Set();
  *allApplicableEffects() {
    for (const item of this.items) for (const e of item.effects) if (e.transfer) yield e;
  }
  applyActiveEffects(phase) {
    if (phase === "initial") {
      for (const e of this.allApplicableEffects()) {
        if (!e.active) continue;
        for (const row of e.system.changes) Effect.applyChange(this, { ...row, effect: e }, {});
      }
    } else if (phase === "final") for (const item of this.items) item.prepareFinalAttributes();
  }
  prepare() {
    this.system = {
      attributes: { prof: 3, ac: { bonus: 0 }, spellcasting: "cha" },
      abilities: { cha: { mod: 4 } }, bonuses: { spell: { dc: 0 } },
      rolls: { attack: { rsak: { bonus: 0 }, msak: { bonus: 0 } } }
    };
    this.applyActiveEffects("initial");
    this.system.abilities.cha.dc = 15 + this.system.bonuses.spell.dc;
    this.applyActiveEffects("final");
  }
}
class Item {
  static createScrollFromSpell(spell, opts, cfg) {
    const sc = spell.actor.spellcastingClasses[spell.system.classIdentifier].system.spellcasting;
    return { dc: sc.save, bonus: sc.attack, ...cfg?.values };
  }
  get spellcasting() { return this.system.spellcasting; }
  documentName = "Item";
  effects = new Collection();
  flags = {};
  constructor(actor, type, key, system = {}) {
    Object.assign(this, { actor, parent: actor, type, id: key, name: key, identifier: key });
    this.system = { identifier: key, ...system };
    actor.items.set(key, this);
  }
  prepareFinalAttributes() {
    if (["class", "subclass"].includes(this.type)) this.system.spellcasting = {
      ability: "cha", progression: "full", save: this.actor.system.abilities.cha.dc,
      attack: 7 + this.actor.system.rolls.attack.rsak.bonus
    };
  }
  getFlag(mod, key) { return this.flags[mod]?.[key]; }
  get areEffectsSuppressed() { return this.system.equipped === false || this.system.attuned === false; }
}
class Save {
  constructor(item, calculation = "spellcasting") {
    Object.assign(this, { actor: item.actor, item, type: "save", labels: {}, isSpell: item.type === "spell" });
    this.save = { dc: { calculation, bonus: "", formula: "13" } };
  }
  prepareFinalData() {
    const dc = this.save.dc;
    dc.value ??= dc.calculation ? this.actor.system.abilities.cha.dc : Number(dc.formula);
    // Only deterministic additive integer terms occur in this fixture.
    for (const n of dc.bonus?.toString().match(/[+-]?\d+/g) ?? []) dc.value += Number(n);
    this.labels.save = "DC " + dc.value;
  }
}
class Attack {
  constructor(item, flat = false) {
    Object.assign(this, { actor: item.actor, item, type: "attack", isSpell: item.type === "spell" });
    this.attack = { type: { classification: "spell", value: "ranged" }, flat, bonus: flat ? "5" : "" };
  }
  getActionType() { return this.attack.type.value === "ranged" ? "rsak" : "msak"; }
  getAttackData() {
    const total = this.attack.flat ? Number(this.attack.bonus) : 7 + this.actor.system.rolls.attack[this.getActionType()].bonus;
    return { parts: [String(total)], data: {} };
  }
  total() {
    const { parts, data } = this.getAttackData();
    return parts.reduce((total, term) => total + Number(term.startsWith("@") ? data[term.slice(1)] : term), 0);
  }
}
globalThis.CONFIG = {
  Actor: { documentClass: Actor }, Item: { documentClass: Item }, ActiveEffect: { documentClass: Effect },
  DND5E: { abilities: { cha: {} }, activityTypes: { save: { documentClass: Save }, attack: { documentClass: Attack } } }
};
await import("../scripts/main.mjs");
for (const event of ["init", "setup", "ready"]) for (const listener of hooks.get(event) ?? []) await listener();

function fixture() {
  const actor = new Actor();
  const rod = new Item(actor, "equipment", "rod-of-the-pact-keeper", {
    equipped: true, attuned: true, attunement: "required", quantity: 1
  });
  rod.name = "Rod of the Pact Keeper +2";
  const changes = ["bonuses.spell.dc", "rolls.attack.msak.bonus", "rolls.attack.rsak.bonus", "attributes.ac.bonus"]
    .map(key => ({ key: "system." + key, value: "2", phase: "initial", type: "add" }));
  const effect = Object.assign(new Effect(), { id: "boost", flags: {}, parent: rod, item: rod, actor, transfer: true,
    applicableType: "Actor", disabled: false, system: { changes }, changes });
  Object.defineProperties(effect, {
    isSuppressed: { get: () => rod.areEffectsSuppressed },
    active: { get: () => !effect.disabled && !effect.isSuppressed }
  });
  rod.effects.set(effect.id, effect);
  actor.classes = actor.spellcastingClasses = {
    warlock: new Item(actor, "class", "warlock"), sorcerer: new Item(actor, "class", "sorcerer")
  };
  const spell = cls => new Item(actor, "spell", cls + "-spell", { sourceItem: "class:" + cls, classIdentifier: cls });
  const warlock = spell("warlock"), sorcerer = spell("sorcerer");
  actor.prepare();
  return { actor, rod, effect, warlock, sorcerer };
}
function check(item, dc, attack) {
  const s = new Save(item), a = new Attack(item);
  s.prepareFinalData();
  assert.equal(s.save.dc.value, dc);
  assert.equal(s.labels.save, "DC " + dc);
  s.prepareFinalData();
  assert.equal(s.save.dc.value, dc, "repreparing the same activity must not stack the bonus");
  assert.equal(a.total(), attack);
  assert.equal(a.total(), attack);
  a.attack.type.value = "melee";
  assert.equal(a.total(), attack);
}

test("registered wrappers scope a transferred effect, keep unrelated changes and refresh both headers", () => {
  const { actor, warlock, sorcerer } = fixture();
  for (let i = 0; i < 2; i++) {
    assert.equal(actor.system.attributes.ac.bonus, 2);
    assert.equal(actor.system.abilities.cha.dc, 15);
    check(warlock, 17, 9);
    check(sorcerer, 15, 7);
    const w = actor.classes.warlock.system.spellcasting, s = actor.classes.sorcerer.system.spellcasting;
    assert.deepEqual([w.save, w.attack, s.save, s.attack], [17, 9, 15, 7]);
    actor.prepare();
  }
});

test("item casts, consumables, flat rolls and fixed DCs stay separate", () => {
  const { actor, warlock } = fixture();
  const wand = new Item(actor, "equipment", "wand");
  const cast = new Item(actor, "spell", "cached", {
    sourceItem: "equipment:wand", linkedActivity: { item: wand }, classIdentifier: "warlock"
  });
  cast.flags.dnd5e = { cachedFor: ".Item.wand.Activity.cast" };
  check(cast, 15, 7);
  check(new Item(actor, "consumable", "scroll", { type: { value: "scroll" } }), 15, 7);
  check(new Item(actor, "spell", "orphan", { ability: "cha" }), 15, 7);
  const fixed = new Save(warlock, "");
  fixed.prepareFinalData();
  assert.equal(fixed.save.dc.value, 13);
  assert.equal(new Attack(warlock, true).total(), 5);
});

test("disabling, unequipping, or losing attunement drops the bonus and re-equipping restores it once", () => {
  const { actor, rod, effect, warlock } = fixture();
  for (const [obj, key] of [[effect, "disabled"], [rod.system, "equipped"], [rod.system, "attuned"]]) {
    obj[key] = !obj[key];
    actor.prepare();
    check(warlock, 15, 7);
    obj[key] = !obj[key];
    actor.prepare();
    check(warlock, 17, 9);
  }
});

test("a custom item can target consumables without affecting the same spell learned or cast from a wand", () => {
  const { actor, warlock, effect } = fixture();
  effect.flags[id] = { rule: { scope: "consumable" } };
  const scroll = new Item(actor, "consumable", "scroll", { type: { value: "scroll" } });
  const linked = new Item(actor, "spell", "linked", { sourceItem: "consumable:scroll", classIdentifier: "warlock" });
  const wand = new Item(actor, "consumable", "wand", { type: { value: "wand" } });
  actor.prepare();
  check(warlock, 15, 7);
  check(wand, 15, 7);
  check(scroll, 17, 9);
  check(linked, 17, 9);
});

test("a per-item DC and flat attack override carry through to the granted spell only", () => {
  const { actor, warlock } = fixture();
  const wand = new Item(actor, "equipment", "wand");
  wand.flags[id] = { rule: { fixedDC: 12, fixedAttack: 4 } };
  const linked = new Item(actor, "spell", "linked", { sourceItem: "equipment:wand" });
  actor.prepare();
  check(wand, 12, 4);
  check(linked, 12, 4);
  check(warlock, 17, 9);
  const ability = new Save(wand, "cha"), fixed = new Save(wand, "");
  ability.prepareFinalData();
  fixed.prepareFinalData();
  assert.equal(ability.save.dc.value, 12);
  assert.equal(fixed.save.dc.value, 13);
  assert.equal(new Attack(wand, true).total(), 5);
});

test("a subclass header and ability-based spell DC use the parent class, not the casting stat", () => {
  const { actor, warlock, sorcerer, rod } = fixture();
  const sub = new Item(actor, "subclass", "archfey", { classIdentifier: "warlock" });
  warlock.system.sourceItem = "subclass:archfey";
  actor.prepare();
  const sc = sub.system.spellcasting;
  assert.deepEqual([sc.save, sc.attack], [17, 9]);
  for (const [item, dc] of [[warlock, 17], [sorcerer, 15], [rod, 15]]) {
    const s = new Save(item, "cha");
    s.prepareFinalData();
    assert.equal(s.save.dc.value, dc);
  }
  const weapon = new Attack(warlock);
  weapon.attack.type.classification = "weapon";
  assert.equal(weapon.total(), 7);
});

test("the same activity keeps a local +1 through repreparation and removing the rod", () => {
  const { actor, warlock, rod } = fixture();
  const s = new Save(warlock);
  s.save.dc.bonus = "1";
  function verify(expected) {
    s.prepareFinalData();
    assert.equal(s.save.dc.value, expected);
    assert.equal(s.save.dc.bonus, "1");
  }
  verify(18);
  verify(18);
  actor.items.delete(rod.id);
  actor.prepare();
  verify(16);
  verify(16);
});

test("a named rod without transfer changes uses the tier once, then respects suppression", () => {
  const { actor, rod, warlock, sorcerer } = fixture();
  rod.effects.clear();
  actor.prepare();
  check(warlock, 17, 9);
  check(sorcerer, 15, 7);
  rod.system.equipped = false;
  actor.prepare();
  check(warlock, 15, 7);
});

test("generic gear defaults to native spells, then switches to item casts on request", () => {
  const { actor, rod, warlock, sorcerer } = fixture();
  rod.name = "Gilded Lens";
  rod.identifier = rod.system.identifier = "gilded-lens";
  const wand = new Item(actor, "equipment", "wand"), scroll = new Item(actor, "consumable", "scroll");
  actor.prepare();
  check(warlock, 17, 9);
  check(sorcerer, 17, 9);
  check(wand, 15, 7);
  check(scroll, 15, 7);
  rod.flags[id] = { rule: { scope: "item" } };
  actor.prepare();
  check(warlock, 15, 7);
  check(wand, 17, 9);
  check(scroll, 15, 7);
});

test("opt-out restores ordinary actor-wide handling, including unchanged non-spell rows", () => {
  const { actor, rod, warlock, sorcerer } = fixture();
  rod.flags[id] = { rule: { scope: "off" } };
  actor.prepare();
  assert.equal(actor.system.abilities.cha.dc, 17);
  assert.equal(actor.system.attributes.ac.bonus, 2);
  check(warlock, 17, 9);
  check(sorcerer, 17, 9);
});

test("scroll creation starts with unboosted values and preserves explicit overrides", () => {
  const { warlock } = fixture();
  game.dnd5e = { settings: { rulesVersion: "modern" } };
  warlock.isOwned = true;
  assert.deepEqual(Item.createScrollFromSpell(warlock), { dc: 15, bonus: 7 });
  assert.deepEqual(Item.createScrollFromSpell(warlock, {}, { values: { dc: 11, bonus: 3 } }), { dc: 11, bonus: 3 });
  check(warlock, 17, 9);
});

test("a preloaded actor is prepared in memory once without needing to edit an item", () => {
  const actor = new Actor();
  const item = new Item(actor, "equipment", "arcane-grimoire");
  item.name = "Arcane Grimoire +1";
  let count = 0;
  actor.reset = () => { count++; actor.prepare(); };
  game.actors.set("first", actor);
  for (const fn of hooks.get("ready")) fn();
  for (const fn of hooks.get("canvasReady")) fn();
  assert.equal(count, 1);
  assert.equal(game.modules.get(id).api.bonuses(actor).find(row => row.dc)?.dc, 1);
  game.actors.clear();
});

test("two competing equipment bonuses never mix and a second eligible source stacks", () => {
  const { actor, sorcerer, warlock, rod } = fixture();
  const vial = new Item(actor, "equipment", "bloodwell-vial");
  vial.name = "Bloodwell Vial +3";
  const boon = new Item(actor, "feat", "boon");
  boon.flags[id] = { rule: { scope: "class", classes: ["warlock"], dc: 1, attack: -1 } };
  actor.prepare();
  check(warlock, 18, 8);
  check(sorcerer, 18, 10);
  rod.system.attuned = false;
  actor.prepare();
  check(warlock, 16, 6);
  check(sorcerer, 18, 10);
});

test("a renamed homebrew class can be targeted independently on an imported spell", () => {
  const { rod, warlock, sorcerer, actor } = fixture();
  rod.effects.clear();
  rod.flags[id] = { rule: { scope: "class", classes: ["dream-weaver"] } };
  warlock.flags[id] = { rule: { source: "class", classId: "dream-weaver" } };
  actor.prepare();
  check(warlock, 17, 9);
  check(sorcerer, 15, 7);
  assert.equal(warlock.system.sourceItem, "class:warlock");
  rod.flags[id].rule.dc = 0;
  actor.prepare();
  check(warlock, 15, 9);
});

test("the actor overview distinguishes active, inactive, unsupported and unassigned entries", () => {
  const {actor, rod, effect} = fixture();
  const unknown = new Item(actor, "spell", "uncertain");
  const inspect = () => game.modules.get(id).api.review(actor);
  const row = () => inspect().grants.find(g => g.doc === rod);
  assert.equal(row().dc, "+2");
  assert.equal(row().note, "Active");
  assert.equal(inspect().casts.find(c => c.doc === unknown).attention, true);
  rod.system.equipped = false;
  actor.prepare();
  assert.equal(row().note, "Inactive");
  rod.system.equipped = true;
  effect.system.changes[0].value = "@prof + 1";
  assert.equal(row().attention, true);
});

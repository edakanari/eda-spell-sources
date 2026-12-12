// Optional DOM test with LinkeDOM. All Foundry documents and dialogs are stand-ins.
import assert from "node:assert/strict";
const {parseHTML} = await import(process.env.ESS_DOM || "linkedom");
const dom = parseHTML("<!DOCTYPE html><html><body></body></html>");
globalThis.document = dom.document;
Object.defineProperty(dom.HTMLSelectElement.prototype, "value", {
  get() { return this._selected ?? this.querySelector("option[selected]")?.value ?? this.querySelector("option")?.value; },
  set(v) { this._selected = v; }
});
dom.HTMLInputElement.prototype.setCustomValidity = function(msg) { this.validationMessage = msg; };
const mod = "eda-spell-sources";
globalThis.game = { user: { isGM: true }, settings: { get: (_, k) => k !== "owners" }, modules: new Map([[mod, {}]]) };
globalThis.ui = { notifications: { info() {}, error: console.error, warn: console.warn } };
globalThis.Hooks = { on: (event, f) => { globalThis.hook = f; } };
globalThis.foundry = { applications: { api: { DialogV2: class {
  constructor(config) { this.cfg = config; }
  async render() {
    const el = document.createElement("aside");
    const form = document.createElement("form");
    form.elements = { namedItem: key => form.querySelector('[name="' + key + '"]') };
    form.reportValidity = () => ![...form.querySelectorAll("input")].some(i => !i.disabled && i.validationMessage);
    el.style.width = this.cfg.position.width + "px";
    form.innerHTML = this.cfg.content.innerHTML + "<footer></footer>";
    for (const btn of this.cfg.buttons) {
      const b = document.createElement("button");
      b.form = form; b.type = "button"; b.textContent = btn.label;
      b.onclick = async e => {
        if (btn.action === "save" && !form.reportValidity()) return;
        await btn.callback?.(e, b, this);
        this.close();
      };
      form.querySelector("footer").append(b);
    }
    el.append(form); document.body.append(el); this.element = el; this.rendered = true;
    return this;
  }
  close() { this.rendered = false; this.element.remove(); }
} } } };
const { registerUI } = await import("../scripts/ui.mjs");
registerUI();
const actor = { documentName:"Actor", type:"character", name:"Test Caster", items:new Map(), isOwner:true };
function add(id, name, type, system) {
  const doc = { actor, id, identifier:id, name, type, system, flags:{}, effects:[], isOwner:true,
    documentName:"Item", async setFlag(id, k, v) { this.flags[id] = { [k]:v }; },
    async unsetFlag(id) { delete this.flags[id]; } };
  actor.items.set(id, doc); return doc;
}
for (const id of ["warlock","sorcerer"]) {
  add(id, id[0].toUpperCase()+id.slice(1), "class", {}).spellcasting =
    { progression:"full", attack:id === "warlock" ? 9 : 7, save:id === "warlock" ? 17 : 15 };
}
const save = n => ({ save: { dc: { value:n, calculation:"spellcasting" } } });
add("hold", "Hold Person", "spell", { sourceItem:"class:warlock", activities:[save(17)] });
add("slow","Slow","spell",{ sourceItem:"class:sorcerer", activities:[save(15)] });
add("scroll","Spell Scroll","consumable",{ type: { value:"scroll" }, activities:[{save:{dc:{value:13,calculation:""}}}] });
add("wand","Wand of Binding","equipment",{activities:[save(15)]});
add("mist","Mist <img src=x onerror=alert(1)>","spell",{activities:[save(15)]});
add("rod","Rod of the Pact Keeper +2","equipment",{});
globalThis.docs = actor.items;
globalThis.start = doc => { const c=[]; hook({document:doc},c); return c[0]?.onClick(); };
await start(actor);
const root = () => document.querySelector("aside:last-child");
const pick = sel => root().querySelector(sel);
const set = (sel, v, prop = "value") => {
  pick(sel)[prop] = v;
  pick(sel).dispatchEvent(new dom.Event("input", {bubbles:true}));
};
const visible = () => [...root().querySelectorAll("[data-ess-line]")].filter(el => !el.closest("[hidden]"));
const click = async elem => { elem.click(); await new Promise(resolve => setTimeout(resolve, 0)); };
const submit = async text => {
  const btn = [...root().querySelectorAll("footer button")].find(e => e.textContent === text);
  await btn.onclick({target:btn});
};
const read = id => docs.get(id).flags[mod]?.rule;
assert.equal(root().querySelectorAll("img").length, 0);
set("[data-ess-only]", true, "checked");
assert.equal(visible().length, 1);
await click(visible()[0].querySelector("button"));
set("[name=source]", "class");
await submit("Save");
assert.equal(read("mist"), undefined);
await click(pick('[data-ess-class="sorcerer"]'));
await submit("Save");
assert.equal(read("mist").classId, "sorcerer");
set("[data-ess-only]", false, "checked");
set("[data-ess-view]", "grants");
set("[data-ess-search]", "Wand");
assert.equal(visible().length, 1);
await click(visible()[0].querySelector("button"));
set("[name=scope]", "class");
await click(pick('[data-ess-class="warlock"]'));
await click(pick('[data-ess-class="sorcerer"]'));
set("[name=dc]", "2");
set("[name=fixedDC]", "14");
await submit("Save");
assert.deepEqual(read("wand").classes, ["warlock","sorcerer"]);
assert.equal(read("wand").dc, 2);
assert.equal(read("wand").fixedDC, 14);
await click(visible()[0].querySelector("button"));
await submit("Reset");
assert.equal(read("wand"), undefined);
game.user.isGM = false;
assert.equal(start(docs.get("wand")), undefined);
console.log("DOM tests passed • filtering, escaping, validation, class picker, fixed DC, reset and permissions");

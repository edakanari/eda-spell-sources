import { ID, TITLE, classes, config, identifier, isOneShot, key, list, number, owner, policy,
  scopeName, signed, sourceOf, tags, validScopes } from "./sources.mjs";
import { entriesFor, options } from "./integration.mjs";
import { originName, review, scan } from "./review.mjs";

const escape = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[ch]);
function html(markup) {
  const div = document.createElement("div");
  div.innerHTML = '<section class="ess-panel">' + markup + '</section>';
  return div;
}
const canEdit = doc => !!doc && !doc.pack?.locked && (game.user.isGM ||
  (doc.isOwner && game.settings.get(ID, "owners"))) && doc.compendium?.locked !== true;
const safe = fn => async (...args) => {
  try { return await fn(...args); }
  catch (e) { console.error(TITLE, e); ui.notifications.error(TITLE + " • " + e.message); }
};
const value = n => n === undefined || n === "" || n === null ? "—" : escape(n);
const select = (name, entries, chosen) => '<select name="' + name + '">' +
  Object.entries(entries).map(([id, label]) => '<option value="' + escape(id) + '"' +
    (chosen === id ? " selected" : "") + '>' + escape(label) + '</option>').join("") + '</select>';
const numeric = (name, label, n, min = -99) => '<label>' + label + '<input name="' + name +
  '" type="number" min="' + min + '" max="99" step="1" placeholder="—" value="' + escape(n) + '"></label>';
const subtitle = (title, text) => '<div class="ess-head"><strong>' + escape(title) +
  '</strong><span>' + escape(text) + '</span></div>';
function classChoices(doc) {
  const out = new Map();
  for (const cls of list(owner(doc)?.items).filter(i => i.type === "class")) {
    const id = identifier(cls);
    if (id) out.set(id, cls.name);
  }
  return out;
}
function showRows(rows) {
  if (!rows.length) return "";
  return '<details class="ess-rows"' + (rows.some(r => r.attention) ? " open" : "") + '><summary>' +
    rows.length + ' spell bonus change' + (rows.length === 1 ? "" : "s") + '</summary>' +
    rows.map(r => '<div class="ess-change"><span>' + escape(r.effect.name) + ' · ' +
      escape(r.stats.join(" / ").toUpperCase()) + ' ' + escape(r.row.value) + '</span><b>' + escape(r.state) +
      '</b></div>').join("") + '</details>';
}
function editorContent(doc) {
  const cfg = config(doc), choices = classChoices(doc);
  const spell = doc.type === "spell", effect = doc.documentName === "ActiveEffect";
  const hint = spell ? "Casting source" : effect ? "Active Effect" : "Item or feature";
  let content = subtitle(doc.name, hint);
  if (spell) {
    content += '<p>Current source · <b>' + escape(originName(sourceOf(doc))) + '</b></p>' +
      '<label>Use this origin for bonuses' +
      select("source", { auto: "Automatic", class: "Class spell", item: "Item", consumable: "Consumable",
        feature: "Feature", unknown: "Unassigned" }, cfg.source || "auto") + '</label>' +
      '<label data-ess-source>Class identifier<input name="classId" type="text" placeholder="e.g. warlock" value="' +
        escape(cfg.classId) + '"></label>' +
      '<p class="ess-tip">This choice controls which bonuses apply. Your casting ability, spell list and slot use stay as configured in D&D 5e.</p>';
  } else {
    const rule = policy(doc, options());
    const choices = { auto: effect ? "Inherit from item or Foundry" : "Automatic", off: "Leave with Foundry" };
    for (const k of validScopes) {
      if (k === "self" && effect && doc.parent?.documentName !== "Item") continue;
      choices[k] = tags[k];
    }
    content += '<p>Current rule · <b>' + escape(effect ? choices[cfg.scope ?? "auto"] : scopeName(rule)) + '</b></p>' +
      showRows(scan(doc)) + '<label>Apply spell bonuses to' + select("scope", choices, cfg.scope ?? "auto") + '</label>' +
      '<label data-ess-classes>Class identifiers<input name="classes" type="text" placeholder="e.g. druid, ranger" value="' +
        escape(classes(cfg.scope === "class" ? cfg : rule).join(", ")) + '"></label>';
  }
  content += '<div data-ess-picks>' + [...choices].map(([id, name]) =>
    '<button type="button" data-ess-class="' + escape(id) + '">' + escape(name) + '</button>').join("") +
    '<small>Use the class identifier from the class sheet, including for homebrew.</small></div>';
  if (!spell && !effect) {
    content += '<div data-ess-extra><h4>Missing bonuses</h4><div class="ess-pair">' +
      numeric("dc", "Save DC bonus", cfg.dc) + numeric("attack", "Spell attack bonus", cfg.attack) +
      '</div><p class="ess-tip">Use these only for missing bonuses. An existing effect for that stat takes priority, even when disabled.' +
      (isOneShot(doc) ? ' A consumable can supply manual bonuses to itself only.' : '') + '</p></div>';
  }
  if (!effect) {
    content += '<h4>Fixed values for this source</h4><div class="ess-pair">' +
      numeric("fixedDC", "Final save DC", cfg.fixedDC, 1) + numeric("fixedAttack", "Final spell attack", cfg.fixedAttack) +
      '</div><p class="ess-tip">Optional totals for calculated casts. Leave blank to use ordinary bonuses. Existing flat attacks and formula DCs always win.</p>';
  } else {
    content += '<p class="ess-tip">This rule applies to existing spell bonus changes on this effect. Other changes keep their normal behaviour.</p>';
  }
  return html(content);
}

export function readRule(form) {
  const get = s => form.elements.namedItem(s);
  const read = s => get(s)?.value?.trim() ?? "";
  const scope = read("scope") || "auto", source = read("source") || "auto";
  const ids = scope === "class" ? [...new Set(read("classes").split(",").map(key).filter(Boolean))] : [];
  const manual = get("dc") && !get("dc").disabled && validScopes.includes(scope);
  return { scope, classes: ids, source, classId: source === "class" ? key(read("classId")) : "",
    dc: manual ? number(read("dc")) : null, attack: manual ? number(read("attack")) : null,
    fixedDC: number(read("fixedDC"), 1), fixedAttack: number(read("fixedAttack")) };
}
function bindEditor(root, doc) {
  const field = name => root.querySelector('[name="' + name + '"]');
  const display = (attr, show) => {
    const el = root.querySelector("[data-ess-" + attr + "]");
    if (!el) return;
    el.hidden = !show;
    for (const input of el.querySelectorAll("input")) input.disabled = !show;
  };
  const refresh = () => {
    const scope = field("scope")?.value, source = field("source")?.value;
    display("classes", scope === "class");
    display("source", source === "class");
    display("picks", source === "class" || scope === "class");
    display("extra", validScopes.includes(scope) && (!isOneShot(doc) || scope === "self"));
    const target = field("classes") ?? field("classId");
    target.required = !target.disabled;
    const ids = target.value.split(",").map(key).filter(Boolean);
    const valid = ids.length > 0 && ids.every(id => /^[\p{L}\p{N}_-]+$/u.test(id)) && (field("classes") || ids.length === 1);
    target.setCustomValidity(!target.disabled && !valid ? "Enter a class identifier or choose a class below." : "");
  };
  root.addEventListener("input", refresh);
  root.addEventListener("change", refresh);
  for (const btn of root.querySelectorAll("[data-ess-class]")) btn.addEventListener("click", () => {
    const id = btn.dataset.essClass;
    if (field("classId")) field("classId").value = id;
    else {
      const current = new Set(field("classes").value.split(",").map(key).filter(Boolean));
      if (current.has(id)) current.delete(id); else current.add(id);
      field("classes").value = [...current].join(", ");
    }
    refresh();
  });
  refresh();
}
async function edit(doc, after) {
  if (!canEdit(doc)) return ui.notifications.warn("Only a GM or authorised owner can edit this source.");
  const save = safe(async (_event, button) => {
    if (!canEdit(doc) || !button.form.reportValidity()) return;
    const cfg = readRule(button.form);
    await doc.setFlag(ID, "rule", cfg);
    ui.notifications.info("Spell source saved.");
    await after?.();
  });
  const dialog = new foundry.applications.api.DialogV2({
    window: { title: TITLE }, position: { width: 480 }, content: editorContent(doc),
    buttons: [
      { action: "cancel", label: "Cancel", type: "button" },
      { action: "reset", label: "Reset", type: "button", callback: safe(async () => {
        if (!canEdit(doc)) return;
        await doc.unsetFlag(ID, "rule");
        await after?.();
      }) },
      { action: "save", label: "Save", default: true, callback: save }
    ]
  });
  await dialog.render({ force: true });
  bindEditor(dialog.element.querySelector(".ess-panel"), doc);
  return dialog;
}

function tableRows(records, tab) {
  return records.map((row, idx) => {
    const editButton = canEdit(row.doc) ? '<button type="button" data-ess-edit="' + tab + '-' + idx +
      '" aria-label="Edit ' + escape(row.doc.name) + '">Edit</button>' : "<span></span>";
    return '<div class="ess-row" data-ess-line data-ess-attention="' + Number(row.attention) + '"><span><b>' +
      escape(row.doc.name) + '</b>' + (row.note ? '<small>' + escape(row.note) + '</small>' : "") +
      '</span><span>' + escape(row.label) + '</span><span>' + value(row.dc) + '</span><span>' +
      value(row.attack) + '</span>' + editButton + '</div>';
  }).join("");
}
function reviewContent(actor, data) {
  const classes = data.classes.map(c => '<div><strong>' + escape(c.name) + '</strong><span>DC ' + value(c.dc) +
    ' &nbsp; · &nbsp; Attack ' + (Number.isFinite(c.attack) ? signed(c.attack) : "—") + '</span></div>').join("");
  let body = subtitle(actor.name, "Spell sources") +
    (classes ? '<div class="ess-classes">' + classes + '</div>' : "") +
    '<div class="ess-filter"><select aria-label="View" data-ess-view><option value="casts">Spells &amp; casts</option>' +
    '<option value="grants">Items &amp; bonuses</option></select><input type="search" placeholder="Find a name or class" aria-label="Filter by name or class" data-ess-search>' +
    '<label><input type="checkbox" data-ess-only> Needs review</label></div>';
  for (const tab of ["casts", "grants"]) {
    const casts = tab === "casts";
    body += '<div data-ess-tab="' + tab + '"' + (casts ? "" : " hidden") + '><p class="ess-tip">' +
      (casts ? "Prepared values per activity. Check unassigned spells before applying class bonuses."
        : "Active bonuses from this module. Check formulas or modes that still use Foundry’s normal handling.") +
      '</p><div class="ess-row ess-labels"><span>' + (casts ? "Spell or cast" : "Bonus source") + '</span><span>' +
      (casts ? "Origin" : "Applies to") + '</span><span>DC</span><span>Attack</span><span></span></div>' +
      '<div class="ess-results">' + tableRows(data[tab], tab) + '<p data-ess-empty hidden>No matches in this view.</p></div></div>';
  }
  return html(body);
}
async function overview(actor, initial = {}) {
  if (!actor || !actor.isOwner && !game.user.isGM) return;
  const data = review(actor);
  const dialog = new foundry.applications.api.DialogV2({
    window: { title: TITLE }, position: { width: 710 }, content: reviewContent(actor, data),
    buttons: [{ action: "close", label: "Close", default: true }]
  });
  await dialog.render({ force: true });
  const root = dialog.element.querySelector(".ess-panel");
  const find = attr => root.querySelector("[data-ess-" + attr + "]");
  const view = find("view"), search = find("search"), only = find("only");
  view.value = initial.tab ?? "casts";
  search.value = initial.filter ?? "";
  only.checked = !!initial.only;
  const refresh = () => {
    const text = key(search.value);
    for (const el of root.querySelectorAll("[data-ess-tab]")) {
      el.hidden = view.value !== el.dataset.essTab;
      if (el.hidden) continue;
      let count = 0;
      for (const line of el.querySelectorAll("[data-ess-line]")) {
        line.hidden = !key(line.textContent).includes(text) || (only.checked && line.dataset.essAttention !== "1");
        if (!line.hidden) count++;
      }
      el.querySelector("[data-ess-empty]").hidden = count > 0;
    }
    dialog.setPosition?.({ height: "auto" });
  };
  root.addEventListener("input", refresh);
  root.addEventListener("change", refresh);
  for (const button of root.querySelectorAll("[data-ess-edit]")) button.addEventListener("click", safe(async () => {
    const [tab, idx] = button.dataset.essEdit.split("-");
    const doc = data[tab][idx].doc;
    await edit(doc, async () => {
      if (!dialog.rendered) return;
      const state = { tab: view.value, filter: search.value, only: only.checked };
      await dialog.close();
      await overview(actor, state);
    });
  }));
  refresh();
  return dialog;
}
export function registerUI() {
  const open = safe(doc => doc?.documentName === "Actor" ? overview(doc) : edit(doc));
  game.modules.get(ID).api = Object.freeze({ open, sourceOf, review, bonuses: actor => structuredClone(entriesFor(actor)) });
  const addControl = (app, controls) => {
    const doc = app.document;
    if (!doc || controls.some(c => c.action === ID)) return;
    const actor = doc.documentName === "Actor";
    if (actor) {
      if (!["character", "npc"].includes(doc.type) || !(doc.isOwner || game.user.isGM)) return;
    } else {
      if (!["Item","ActiveEffect"].includes(doc.documentName) || !canEdit(doc) || app.isEditable === false) return;
      if (doc.documentName === "ActiveEffect" && doc.applicableType === "Item") return;
    }
    controls.push({ action: ID, label: "Spell Sources", icon: "fa-solid fa-book-open", onClick: () => open(doc) });
  };
  for (const sheet of ["ActorSheetV2", "ItemSheetV2", "ActiveEffectConfig", "ApplicationV2"]) {
    Hooks.on("getHeaderControls" + sheet, addControl);
  }
}

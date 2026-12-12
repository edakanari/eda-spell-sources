import { available, changeRows, config, isPhysical, list, policy, scopeName, signed, sourceOf, tags } from "./sources.mjs";
import { fieldsFor, inspectRow } from "./bonuses.mjs";
import { entriesFor, options } from "./integration.mjs";

export function originName(source) {
  if (source.kind === "native") return source.classId || "Unassigned class";
  return { feature: "Feature", item: "Item", consumable: "Consumable", unknown: "Unassigned" }[source.kind];
}
export function scan(doc) {
  const settings = options(), alone = doc.documentName === "ActiveEffect";
  const effects = alone ? [doc] : list(doc.effects);
  const rows = [];
  for (const effect of effects) {
    if (effect.applicableType === "Item" || (effect.parent?.documentName === "Item" && effect.transfer === false)) continue;
    for (const row of changeRows(effect)) {
      if (!fieldsFor(row).length) continue;
      const info = inspectRow(row, effect, settings);
      const managed = info.rule.scope !== "off";
      const state = effect.disabled || effect.isSuppressed || effect.active === false ? "Inactive"
        : !managed ? "Foundry" : !info.supported ? "Check formula or mode" : scopeName(info.rule);
      rows.push({ effect, row, ...info, state, attention: managed && !info.supported });
    }
  }
  return rows;
}

function activitySummary(item) {
  const dcs = new Set(), attacks = new Set(), fixed = [];
  for (const activity of list(item.system?.activities)) {
    if (activity.save?.dc && Number.isFinite(activity.save.dc.value)) {
      dcs.add(String(activity.save.dc.value));
      if (!activity.save.dc.calculation) fixed.push("DC");
    }
    if (activity.attack?.type?.classification === "spell" && activity.labels?.toHit) {
      attacks.add(activity.labels.toHit);
      if (activity.attack.flat) fixed.push("attack");
    }
  }
  return { dc: [...dcs].join(" / "), attack: [...attacks].join(" / "), fixed: [...new Set(fixed)] };
}
function bonusSummary(entries) {
  const sum = stat => entries.reduce((n, e) => n + (e[stat] ?? 0), 0);
  const m = sum("msak"), r = sum("rsak"), dc = sum("dc");
  return { dc: dc ? signed(dc) : "", attack: m === r ? (m ? signed(m) : "") : "M " + signed(m) + " / R " + signed(r) };
}
export function review(actor) {
  const settings = options(), entries = entriesFor(actor);
  const items = list(actor.items).filter(i => game.user.isGM || (!i.isHidden && i.system?.identified !== false));
  const classes = items.filter(i => i.type === "class" && i.spellcasting && i.spellcasting.progression !== "none")
    .map(doc => ({ name: doc.name, dc: doc.spellcasting.save, attack: doc.spellcasting.attack }));
  const casts = [], grants = [];
  const actorEffects = list(actor.effects).filter(e => (game.user.isGM || !e.isConcealed) &&
    (changeRows(e).some(row => fieldsFor(row).length) || config(e).scope));
  for (const doc of [...items, ...actorEffects]) {
    const isEffect = doc.documentName === "ActiveEffect";
    const acts = list(doc.system?.activities);
    if (!isEffect && (doc.type === "spell" || acts.some(a => a.save?.dc || a.attack?.type?.classification === "spell"))) {
      const source = sourceOf(doc);
      const note = source.doc && source.doc !== doc && source.kind !== "native" && items.includes(source.doc)
        ? source.doc.name : source.reason;
      const summary = activitySummary(doc);
      const protectedNote = summary.fixed.length ? "Fixed " + summary.fixed.join(" & ") : "";
      casts.push({ doc, label: originName(source), ...summary, attention: source.kind === "unknown" ||
        source.reason === "Source unresolved" || (source.kind === "native" && !source.classId),
        note: [note, protectedNote].filter(Boolean).join(" · ") });
    }
    if (doc.type === "spell" || ["class","subclass"].includes(doc.type)) continue;
    const rows = scan(doc);
    const records = entries.filter(e => isEffect ? !e.itemId && e.effectId === doc.id : e.itemId === doc.id);
    const rule = isEffect ? config(doc) : policy(doc, settings);
    const concern = rows.some(r => r.attention);
    const special = !settings.legacy && rows.some(r => r.row.key.startsWith("flags.dnd5e-scoped-bonuses."));
    const inactive = !isEffect && !available(doc);
    const missing = !inactive && !records.length && (rows.some(r => r.supported && r.state !== "Inactive") ||
      (rule.detected && rule.classes && !rows.length));
    const relevant = records.length || rows.length || config(doc).scope || rule.classes;
    if (!relevant && !isPhysical(doc) && !["feat","race","background"].includes(doc.type)) continue;
    const note = concern ? "Unsupported change stays with Foundry" : special ? "Other class module active"
      : records.length ? "Active" : missing ? "No bonus detected · check values and conditions"
      : inactive && relevant ? "Inactive" : rows.length ? [...new Set(rows.map(r => r.state))].join(", ")
        : rule.classes ? "No active bonus" : "";
    const names = [...new Set(records.map(scopeName))];
    grants.push({ doc, label: names.join(" / ") || (relevant ? scopeName(rule) : tags.auto),
      note, ...bonusSummary(records), attention: !!(concern || special || missing), relevant: !!relevant });
  }
  const sort = (a,b) => Number(b.attention) - Number(a.attention) ||
    Number(!!b.relevant) - Number(!!a.relevant) || a.doc.name.localeCompare(b.doc.name);
  return { classes, casts: casts.sort(sort), grants: grants.sort(sort) };
}

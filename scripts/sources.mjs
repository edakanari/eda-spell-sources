// The source of a cast is independent of the item which grants a bonus.
export const ID = "eda-spell-sources";
export const TITLE = "Eda’s Spell Sources";
export const list = collection => collection?.contents ?? Array.from(collection?.values?.() ?? collection ?? []);
export const key = s => typeof s === "string" ? s.trim().toLowerCase() : "";
export const identifier = doc => key(doc?.identifier || doc?.system?.identifier);
export const config = doc => doc?.flags?.[ID]?.rule ?? {};
export const owner = doc => doc?.actor ?? doc?.parent?.actor ??
  (doc?.parent?.documentName === "Actor" ? doc.parent : undefined);
export const classes = rule => Array.isArray(rule?.classes) ? rule.classes.map(key).filter(Boolean) : [];
export const isPhysical = doc => ["equipment", "weapon", "consumable", "tool", "loot", "container"].includes(doc?.type);
export const isOneShot = doc => doc?.type === "consumable" && !["wand", "rod", "trinket"].includes(doc.system?.type?.value);
export const changeRows = effect => list(effect?.system?.changes ?? effect?.changes);
export const number = (v, min = -99, max = 99) => {
  if (!["number","string"].includes(typeof v) || !/^[+-]?\d+$/.test(String(v).trim())) return null;
  const n = Number(v);
  return Number.isSafeInteger(n) && n >= min && n <= max ? n : null;
};
export const signed = n => n > 0 ? "+" + n : String(n);
export const validScopes = ["class", "native", "item", "consumable", "feature", "self", "all"];
export const tags = { native: "Class spells", class: "Selected classes", item: "Magic items",
  consumable: "Consumables", feature: "Features", unknown: "Unassigned", self: "This source only",
  all: "All supported sources", off: "Foundry defaults", auto: "Automatic" };

const presets = new Map([
  ["rod-of-the-pact-keeper", ["warlock"]], ["bloodwell-vial", ["sorcerer"]],
  ["arcane-grimoire", ["wizard"]], ["all-purpose-tool", ["artificer"]],
  ["moon-sickle", ["druid","ranger"]], ["rhythm-makers-drum", ["bard"]]
]);
function slug(name) {
  return key(name).replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
export function preset(item) {
  if (!isPhysical(item)) return null;
  const name = item.name ?? "";
  for (const candidate of [identifier(item), name]) {
    const bare = slug(candidate).replace(/^(?:plus-)?[123]-/, "").replace(/-(?:plus-)?[123]$/, "");
    if (presets.has(bare)) return {
      scope: "class", classes: presets.get(bare),
      tier: number(name.match(/\+\s*([123])\b/)?.[1], 1, 3)
    };
  }
  return null;
}
export function policy(item, settings = {}) {
  const explicit = config(item);
  const matched = settings.presets !== false && preset(item);
  if (explicit.scope && explicit.scope !== "auto") return { ...explicit, tier: matched?.tier };
  if (matched) return { ...matched, detected: true };
  if (settings.generic !== false && isPhysical(item)) return { scope: "native", detected: true };
  return { scope: "off" };
}
export function scopeName(rule) {
  return rule.scope === "class" ? classes(rule).join(", ") || "No class selected" : tags[rule.scope] ?? "Automatic";
}
export function available(item) {
  if (!item || item.areEffectsSuppressed || item.isHidden || item.system?.quantity === 0) return false;
  const sys = item.system ?? {};
  if ((sys.attunement === "required" || sys.attunement === 1) && !sys.attuned) return false;
  if (!isOneShot(item) && sys.equipped === false) return false;
  if (isPhysical(item) && owner(item)?.statuses?.has("antimagic")) return false;
  return true;
}

function findBySource(actor, raw) {
  if (!raw || !actor) return null;
  const indexed = actor.identifiedItems?.get?.(raw);
  if (indexed) return list(indexed).length === 1 ? list(indexed)[0] : null;
  const [type, id] = raw.split(":");
  if (!id) return actor.items?.get?.(type);
  const found = list(actor.items).filter(i => i.type === type && (identifier(i) === id || i.id === id));
  return found.length === 1 ? found[0] : null;
}
function origin(kind, doc, classId = "", reason = "") {
  return { kind, doc, classId: key(classId), reason };
}
function fromDocument(doc) {
  if (isPhysical(doc)) return origin(isOneShot(doc) ? "consumable" : "item", doc);
  if (doc?.type === "class") return origin("native", doc, identifier(doc));
  if (doc?.type === "subclass") return origin("native", doc, doc.system?.classIdentifier || identifier(doc.class));
  return origin("feature", doc);
}
export function sourceOf(item) {
  if (!item) return origin("unknown");
  if (item.type !== "spell") return fromDocument(item);
  const rule = config(item), actor = owner(item), sys = item.system ?? {}, flags = item.flags?.dnd5e ?? {};
  const raw = typeof sys.sourceItem === "string" ? sys.sourceItem : "";
  const [type, id] = raw.split(":");
  const cached = flags.cachedFor;
  const linkedId = typeof cached === "string" ? cached.match(/(?:^|\.)Item\.([^.]+)\./)?.[1] : null;
  let linked = linkedId && actor?.items?.get?.(linkedId);
  if (!linked) {
    try { linked = sys.linkedActivity?.item; } catch { /* Broken links must not become class spells. */ }
  }
  const direct = linked || findBySource(actor, raw);
  const granted = actor?.items?.get?.(flags.advancementOrigin?.split?.(".")?.[0]) ?? sys.advancementRootItem;
  const source = direct || granted;
  if (rule.source === "class" && key(rule.classId)) return origin("native", item, rule.classId, "Manual");
  if (["item","consumable","feature","unknown"].includes(rule.source)) {
    return origin(rule.source, direct || item, "", "Manual");
  }
  if (linked) return fromDocument(linked);
  if (isPhysical(direct)) return fromDocument(direct);
  if (isPhysical({ type })) return origin(type === "consumable" ? "consumable" : "item", null, "", "Source unresolved");
  if (cached) return direct && !["class","subclass"].includes(direct.type)
    ? fromDocument(direct) : origin("unknown", null, "", "Missing linked item");
  if (isPhysical(granted)) return fromDocument(granted);
  if (type === "class" && id) return origin("native", direct || item, id);
  if (["feat","race","background","species","facility"].includes(type)) return origin("feature", direct || item);
  if (["class", "subclass"].includes(source?.type)) return fromDocument(source);
  const classId = key(sys.classIdentifier || sys.sourceClass);
  if (classId) return origin("native", source || item, classId);
  if (source) return origin("feature", source);
  return origin("unknown", item, "", "No recorded class or grant");
}
export function matches(entry, source, item) {
  switch (entry.scope) {
    case "class": return source.kind === "native" && !!source.classId && classes(entry).includes(source.classId);
    case "self": return !!entry.itemId && [source.doc?.id, item?.id].includes(entry.itemId);
    case "all": return true;
    case "native": case "consumable": case "feature": case "item": return entry.scope === source.kind;
    default: return false;
  }
}
export function fixedFor(item, source, stat) {
  const prop = stat === "dc" ? "fixedDC" : "fixedAttack";
  const of = doc => number(config(doc)[prop], stat === "dc" ? 1 : -99);
  return of(item) ?? (source.kind !== "native" ? of(source.doc) : null);
}

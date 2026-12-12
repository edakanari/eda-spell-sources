import { available, changeRows, classes, config, fixedFor, identifier, isOneShot, key, list,
  matches, number, policy, sourceOf, validScopes } from "./sources.mjs";

const keys = new Map([
  ["system.bonuses.spell.dc", ["dc"]],
  ["system.bonuses.msak.attack", ["msak"]], ["system.bonuses.rsak.attack", ["rsak"]],
  ["system.rolls.attack.msak.bonus", ["msak"]], ["system.rolls.attack.rsak.bonus", ["rsak"]],
  ["system.bonuses.spell.attack", ["msak","rsak"]], ["system.rolls.attack.spell.bonus", ["msak","rsak"]]
]);
const legacy = /^flags\.dnd5e-scoped-bonuses\.class\.spell\.(dc|attack)\.([\w-]+)$/i;
export function fieldsFor(row) {
  const match = row?.key?.match?.(legacy);
  if (match) return match[1] === "dc" ? ["dc"] : ["msak","rsak"];
  return keys.get(row?.key) ?? [];
}
function describe(effect, item, scope, stats, value) {
  return { scope: scope.scope, classes: classes(scope), itemId: item?.id, effectId: effect?.id,
    name: item?.name ?? effect?.name ?? "Bonus", effectName: effect?.name,
    ...Object.fromEntries(stats.map(stat => [stat, value])) };
}
function changeAmount(row, item, options, settings) {
  let mode = row.type ?? row.mode;
  // DAE's old combined selectors convert custom changes to two additive rows.
  if (mode === "custom" && settings.dae && keys.get(row.key)?.length === 2) mode = "add";
  if (!["add", "subtract", 2, "2"].includes(mode)) return null;
  let n = number(row.value);
  // Only unambiguous item enhancement references. Never evaluate arbitrary world formulas.
  if (n === null && /^\+?@(item|sourceItem)\.magicalBonus$/.test(String(row.value).trim())) {
    n = number(options?.replacementData?.sourceItem?.magicalBonus ?? item?.system?.magicalBonus);
  }
  return n === null ? null : mode === "subtract" ? -n : n;
}
function grantingItem(effect) {
  if (effect?.parent?.documentName === "Item") return effect.parent;
  return effect?.item ?? null;
}
export function ruleForChange(row, effect, settings) {
  const item = grantingItem(effect);
  const match = row.key?.match?.(legacy);
  if (match && settings.legacy === false) return { scope: "off" };
  const specific = config(effect);
  if (specific.scope && specific.scope !== "auto") return specific;
  if (match && config(item).scope !== "off") {
    return { scope: "class", classes: [key(match[2])] };
  }
  return match ? { scope: "off" } : policy(item, settings);
}
export function inspectRow(row, effect, settings, options) {
  const stats = fieldsFor(row);
  if (!stats.length) return null;
  const rule = ruleForChange(row, effect, settings);
  const value = changeAmount(row, grantingItem(effect), options, settings);
  const supported = value !== null && (!row.phase || row.phase === "initial") &&
    validScopes.includes(rule.scope) && (rule.scope !== "class" || classes(rule).length > 0);
  return { stats, rule, supported, value };
}
function active(effect) {
  return !effect.disabled && !effect.isSuppressed && effect.active !== false && effect.applicableType !== "Item";
}

// Called only by the running actor effect pass, after system suppression and condition checks.
// Returning true diverts this single change. The rest of its effect still applies normally.
export function capture(state, row, options = {}) {
  const effect = row?.effect;
  if (!state?.preparing || !effect || options.modifyTarget === false || !fieldsFor(row).length) return false;
  const info = inspectRow(row, effect, state.settings, options);
  if (!info?.supported || !active(effect)) return false;
  const item = grantingItem(effect);
  if (item && effect.transfer === false && effect.parent === item) return false;
  if (!item && info.rule.scope === "self") return false;
  if (item && !available(item)) return true;
  state.entries.push(describe(effect, item, info.rule, info.stats, info.value));
  return true;
}

function supplemental(state, item) {
  const rule = policy(item, state.settings);
  if (!validScopes.includes(rule.scope) || !available(item)) return;
  const effects = list(item.effects);
  const rows = effects.filter(effect => effect.transfer !== false && effect.applicableType !== "Item")
    .flatMap(changeRows).flatMap(fieldsFor);
  // A disabled or conditional bonus must never be revived by the fallback.
  const captured = state.entries.filter(entry => entry.itemId === item.id);
  const anyExisting = captured.length || effects.some(e => changeRows(e).some(row => fieldsFor(row).length));
  for (const stat of ["dc","msak","rsak"]) if (captured.some(e => stat in e)) rows.push(stat);
  const tier = !anyExisting && !isOneShot(item) && state.settings.tiers !== false ? rule.tier : null;
  const dc = number(rule.dc) ?? tier;
  const attack = number(rule.attack) ?? tier;
  if (dc && !rows.includes("dc")) state.entries.push(describe(null, item, rule, ["dc"], dc));
  if (attack && !rows.includes("msak") && !rows.includes("rsak")) {
    state.entries.push(describe(null, item, rule, ["msak", "rsak"], attack));
  }
}
export function supplementalBonuses(state, actor) {
  // Passive values live on Items. A consumable in a backpack should never grant a manual buff.
  for (const item of list(actor.items)) {
    if (isOneShot(item) && config(item).scope !== "self") continue;
    if (item.type === "spell") continue;
    if (!config(item).scope && !["equipment","weapon","tool","consumable","loot","container"].includes(item.type)) continue;
    supplemental(state, item);
  }
}
export function total(entries, source, item, stat) {
  return entries.reduce((sum, row) => sum + (matches(row, source, item) ? row[stat] || 0 : 0), 0);
}
export function adjustment(entries, item, stat) {
  const source = sourceOf(item);
  const fixed = fixedFor(item, source, stat);
  return { source, fixed, bonus: fixed === null ? total(entries, source, item, stat) : 0 };
}
export function classBonuses(entries, item) {
  const classId = item.type === "class" ? identifier(item) : key(item.system.classIdentifier || identifier(item.class));
  const source = { kind: "native", classId };
  const msak = total(entries, source, null, "msak");
  const rsak = total(entries, source, null, "rsak");
  return { dc: total(entries, source, null, "dc"), attack: msak === rsak ? msak : 0 };
}

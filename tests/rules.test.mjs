import test from "node:test";
import assert from "node:assert/strict";
import { ID, available, matches, policy, preset, sourceOf, number } from "../scripts/sources.mjs";
import { adjustment, capture, classBonuses, inspectRow, supplementalBonuses } from "../scripts/bonuses.mjs";

const classItem = id => ({type:"class", id, identifier:id, system:{identifier:id}});
const magic = (name, extra = {}) => ({documentName:"Item", name, id:name, type:"equipment", system:{equipped:true}, ...extra});
function spelling(origin, sys = {}, items = [], extra = {}) {
  return {type:"spell", actor:{items:new Map(items.map(i => [i.id,i]))}, system:{sourceItem:origin,...sys}, ...extra};
}
const state = settings => ({entries:[], preparing:true, settings:settings ?? {}});
const row = (item, key = "system.bonuses.spell.dc", value = "1") =>
  ({ key, value, type:"add", effect:{ parent:item, active:true, transfer:true, system:{} } });

test("all conventional classes plus homebrew use their own identifier with identical casting stats", () => {
  for (const id of "artificer barbarian bard cleric druid fighter monk paladin ranger rogue sorcerer warlock wizard runesmith".split(" ")) {
    const source = sourceOf(spelling("class:"+id,{ability:"cha"}));
    assert.equal(source.classId, id);
    assert.ok(matches({scope:"class",classes:[id]},source));
    assert.ok(!matches({scope:"class",classes:["different"]},source));
  }
});

test("six presets identify class targets, preserve two eligible classes and decline broad name guesses", () => {
  for (const [name, ids] of [
    ["+1 Rod of the Pact Keeper","warlock"], ["Bloodwell Vial (+2)","sorcerer"],
    ["Arcane Grimoire +1","wizard"], ["All-Purpose Tool +3","artificer"],
    ["Moon Sickle +2","druid,ranger"], ["Rhythm-Maker’s Drum, +1","bard"]
  ]) {
    const match = preset(magic(name));
    assert.equal(match.classes.join(","),ids);
    assert.ok(match.tier);
  }
  assert.equal(preset(magic("Replica of the Moon Sickle +1")),null);
  assert.equal(preset(magic("Moon Sickle")).tier,null);
  assert.equal(policy(magic("Moon Sickle"),{presets:false,generic:false}).scope,"off");
});

test("physical links, feats, species and orphaned casts take priority over a derived class", () => {
  const cls = {classIdentifier:"wizard"};
  const wand = magic("w1");
  const linked = spelling("class:wizard",cls,[wand],{flags:{dnd5e:{cachedFor:".Item.w1.Activity.cast"}}});
  assert.equal(sourceOf(linked).kind,"item");
  linked.actor.items.clear();
  assert.equal(sourceOf(linked).kind,"unknown");
  for (const type of ["feat","race","background","species"]) assert.equal(sourceOf(spelling(type+":x",cls)).kind,"feature");
  assert.equal(sourceOf(spelling("consumable:scroll",cls)).kind,"consumable");
  assert.equal(sourceOf(spelling("weapon:staff",cls)).kind,"item");
  assert.equal(sourceOf(spelling("",{ability:"wis",method:"pact"})).kind,"unknown");
  assert.equal(sourceOf(spelling("",{sourceClass:"cleric"})).classId,"cleric");
});

test("duplicate identifiers require a link for self-only bonuses", () => {
  const wands = ["a","b"].map(id => magic(id,{identifier:"twin"}));
  const spell = spelling("equipment:twin",{},wands);
  const entries = [{scope:"self",itemId:"a",dc:3},{scope:"self",itemId:"b",dc:1}];
  assert.equal(adjustment(entries,spell,"dc").bonus,0);
  spell.flags = {dnd5e:{cachedFor:".Item.b.Activity.cast"}};
  assert.equal(adjustment(entries,spell,"dc").bonus,1);
});

test("an unconsumed potion doesn't grant a manual passive, but explicit self-only rules work", () => {
  const potion = magic("potion",{type:"consumable",system:{type:{value:"potion"}, equipped:false,quantity:1},
    flags:{[ID]:{rule:{scope:"native",dc:9}}}});
  const s = state();
  supplementalBonuses(s,{items:[potion]});
  assert.equal(s.entries.length,0);
  potion.flags[ID].rule.scope = "self";
  supplementalBonuses(s,{items:[potion]});
  assert.equal(adjustment(s.entries,potion,"dc").bonus,9);
  assert.equal(adjustment(s.entries,spelling("class:cleric"),"dc").bonus,0);
  potion.system.quantity = 0;
  assert.equal(available(potion),false);
});

test("actor effects can opt in and separate melee and ranged changes without affecting the opposite attack", () => {
  const s = state(), effect = { parent:{documentName:"Actor"}, flags:{[ID]:{rule:{scope:"class",classes:["wizard"]}}}};
  assert.ok(capture(s,{key:"system.bonuses.msak.attack",mode:2,value:"+2",effect}));
  assert.equal(adjustment(s.entries,spelling("class:wizard"),"msak").bonus,2);
  assert.equal(adjustment(s.entries,spelling("class:wizard"),"rsak").bonus,0);
  assert.equal(classBonuses(s.entries,classItem("wizard")).attack,0);
  assert.ok(capture(s,{key:"system.rolls.attack.rsak.bonus",type:"add",value:"2",effect}));
  assert.equal(classBonuses(s.entries,classItem("wizard")).attack,2);
});

test("combined attack keys and item enhancement references work, previews and unrelated rows pass through", () => {
  const s = state(), tool = magic("All-Purpose Tool",{system:{magicalBonus:2}});
  assert.ok(capture(s,row(tool,"system.rolls.attack.spell.bonus","@item.magicalBonus")));
  assert.equal(classBonuses(s.entries,classItem("artificer")).attack,2);
  assert.equal(capture(s,row(tool),{modifyTarget:false}),false);
  assert.equal(capture(s,row(tool,"system.rolls.attack.bonus")),false);
  assert.equal(capture(s,row(tool,"system.attributes.ac.bonus")),false);
  assert.equal(capture(s,{...row(tool),phase:"final"}),false);
  assert.equal(capture(s,{...row(tool),type:"override"}),false);
  assert.equal(capture(s,{...row(tool),type:"subtract"}),true);
  assert.equal(classBonuses(s.entries,classItem("artificer")).dc,-1);
  s.preparing=false;
  assert.equal(capture(s,row(tool)),false);
});

test("legacy class flags bridge only when the original module is inactive", () => {
  const r = row(null,"flags.dnd5e-scoped-bonuses.class.spell.attack.Druid","3");
  const s = state();
  assert.ok(capture(s,r));
  assert.equal(classBonuses(s.entries,classItem("druid")).attack,3);
  assert.equal(capture(state({legacy:false}),r),false);
});

test("unsupported expressions stay with Foundry, never execute or duplicate a fallback", () => {
  const book = magic("Arcane Grimoire +2");
  const r = row(book,"system.bonuses.spell.dc","1d4");
  assert.equal(inspectRow(r,r.effect,{}).supported,false);
  assert.equal(capture(state(),r),false);
  book.effects = [{transfer:true,system:{changes:[r]}}];
  const s = state();
  supplementalBonuses(s,{items:[book]});
  assert.deepEqual(s.entries,[]);
  for (const v of [true, null, undefined, "0x10", "1); bad()", "", 0.5, 100]) assert.equal(number(v),null);
});

test("legacy DAE selectors require DAE, and non-transferring rows suppress automatic tier guesses", () => {
  const rod = magic("Rod of the Pact Keeper +2");
  const roll = { ...row(rod,"system.bonuses.spell.attack","2"), type:"custom" };
  assert.equal(capture(state(),roll),false);
  const s = state({dae:true});
  assert.ok(capture(s,roll));
  assert.equal(classBonuses(s.entries,classItem("warlock")).attack,2);
  const skipped = state();
  rod.effects = [{transfer:false,system:{changes:[roll]}}];
  supplementalBonuses(skipped,{items:[rod]});
  assert.deepEqual(skipped.entries,[]);
});

test("a second class module retains control of its flags even with an explicit effect rule", () => {
  const effect = { flags:{[ID]:{rule:{scope:"all"}}} };
  const r = { ...row(null,"flags.dnd5e-scoped-bonuses.class.spell.dc.wizard"), effect };
  assert.equal(capture(state({legacy:false}),r),false);
});

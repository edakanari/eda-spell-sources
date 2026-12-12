# Eda’s Spell Sources

**Version 0.1.0 · Test build for Foundry VTT 14 and D&D 5e**

Separate spell save DCs and spell attack bonuses by where a spell comes from. Two classes can share a casting ability and still receive different bonuses. You can use any class identifier, including homebrew.

## Install

Use a test world or a copy of your usual world for the first run. The default rules affect the whole world. Install [libWrapper](https://foundryvtt.com/packages/lib-wrapper) 1.13.5.1 or newer.

### Foundry manifest

In **Setup → Add-on Modules → Install Module**, paste the following address into **Manifest URL** and click **Install**.

```text
https://raw.githubusercontent.com/edakanari/eda-spell-sources/main/module.json
```

### Manual installation

Download the [module ZIP](https://raw.githubusercontent.com/edakanari/eda-spell-sources/main/dist/eda-spell-sources-v0.1.0.zip). Create a folder called `eda-spell-sources` under `Data/modules` in your Foundry user data folder. Extract the ZIP directly into that folder. The final path should end in `Data/modules/eda-spell-sources/module.json`. Restart the server.

On The Forge, you can import the extracted folder as a custom module using the [Import Wizard](https://forums.forge-vtt.com/t/edit-a-file-in-a-module/16584/4).

### Enable in your world

1. In **Manage Modules**, enable **libWrapper** and **Eda’s Spell Sources**. Disable any other module doing the same class-bonus calculation during the test. Save and reload.
2. Open a character and choose **Spell Sources** from the sheet’s header menu. Switch between **Spells & casts** and **Items & bonuses**. Use **Needs review** in each view.

## Start with one multiclass character

On the test character, check the class printed next to each spell. If a spell lacks a reliable origin, use **Edit → Class spell**, pick the matching class and save. This choice controls bonus eligibility. Set the casting ability on the D&D 5e spell sheet if that needs correction too.

For a **Rod of the Pact Keeper +2**, equip and attune it as required. In **Items & bonuses**, check that it says **warlock** and shows the correct bonus. A standard numerical bonus on a recognised item should work automatically. Only add a missing value if the item has no corresponding effect.

| Example with the same casting ability | Rod off | Rod +2 on |
| --- | ---: | ---: |
| Warlock spell save DC | 15 | 17 |
| Warlock spell attack | +7 | +9 |
| Sorcerer spell save DC | 15 | 15 |
| Sorcerer spell attack | +7 | +7 |
| Fixed scroll DC | 13 | 13 |
| Wand using the unmodified caster DC | 15 | 15 |

These numbers are illustrative. Check a save card and an actual attack roll from each class, then try the wand and scroll. Unequip and re-equip the Rod and reload once. The bonus should disappear and return exactly once. Test again with your usual Midi-QOL and DAE configuration. The module only adjusts calculations that use the D&D 5e activity methods.

## Automatic behaviour

| Item identified by English name or identifier | Eligible native class spells |
| --- | --- |
| Rod of the Pact Keeper | Warlock |
| Bloodwell Vial | Sorcerer |
| Arcane Grimoire | Wizard |
| All-Purpose Tool | Artificer |
| Moon Sickle | Druid and Ranger |
| Rhythm-Maker’s Drum | Bard |

The six presets are shortcuts. Any other equipment can be configured. By default, other supported item bonuses apply to **identified class spells only**. For example, a generic +1 DC effect benefits both classes but leaves a calculated item or consumable DC alone. Change an item to **All supported sources** if its magic should also affect other casts. Choose **Leave with Foundry** to keep normal global behaviour for that item. In **Configure Settings**, turn off **Separate other equipment bonuses** to leave unconfigured general items alone across the world.

For a recognised item without any corresponding bonus changes, the module can read an explicit +1, +2 or +3 in the name. It never infers strength from rarity. There are world toggles for this shortcut and the presets. Equipped, required attunement, quantity and suppression matter. Foundry must reflect whether a character is using the item.

Class tags, linked casts and typed grants determine origin. A linked wand still counts as an item even if its cached spell has a class identifier. Foundry can store rods, wands and trinkets as consumables. These reusable subtypes count as items here. Scrolls and other one-use consumables have a separate category. Spells explicitly granted by feats, backgrounds or species count as features. Use a spell override for an exception such as a class feature that should count as native.

**Unassigned** spells receive no class-only bonuses. No class is guessed from an ability, a slot, a spell name or a spell list. If the same spell is learned twice, assign the two copies separately. This module uses the recorded source of each copy.

## Custom items and homebrew

1. Open the item’s **Spell Sources** menu or find it under **Items & bonuses → Edit**.
2. Choose **Selected classes** and click one or more class buttons, or type comma-separated identifiers such as `cleric, dream-weaver`. Other choices include all class spells, items, consumables, features and this source only.
3. If the item already has supported spell bonus changes, save without adding numbers. The existing changes supply the values. To provide a missing stat, enter a signed whole number in **Missing bonuses**. A DC-only item can leave attack blank. Enter 0 to suppress a name-derived value.
4. For a wand that always casts at DC 14 with a +6 attack, enter **14** and **6** in **Fixed values for this source**. This replaces calculated totals on that source and its linked casts. A per-spell fixed value takes priority. An existing formula DC or flat attack always wins.

**This source only** lets an item or feature enhance just its own eligible activities and linked spells. One-use consumables can supply a manual bonus only to themselves. For a lasting potion buff, configure the spell bonus changes on the applied Active Effect. Actor effects without a rule keep normal handling. An explicit effect rule takes priority over an item rule.

The module accepts signed whole-number bonuses from −99 to 99 and DC totals from 1 to 99. A bonus with different melee and ranged values appears separately in the overview. The class header can display only one shared attack bonus.

## Troubleshooting

- **No menu** — Check libWrapper and both modules’ activation. As a GM, open an editable sheet. The actor overview also works from a script macro with a selected token using the code below.
- **No change** — Check the spell source, item state, transfer, effect conditions and the actual activity’s DC calculation. Check for a fixed formula or flat attack before changing the item.
- **Unexpected global bonus** — Look for a separate actor-wide change, a custom rules engine, an unsupported formula or another module applying a second bonus. Avoid adding a manual copy of an existing effect.
- **Renamed or translated item** — Select the class or source explicitly. Enter any missing values manually.
- **An item has two copies** — Only a unique item reference or a linked cast can reliably use that specific copy’s settings. Check the source in the overview.
- **Undo** — Reset removes only this module’s rule from the selected document. Disabling the module and reloading restores ordinary calculations. Saved module flags remain dormant until re-enabled. No spells, original effects or actor base stats are rewritten by automatic detection.

```js
const actor = canvas.tokens.controlled[0]?.actor ?? game.user.character;
if (actor) await game.modules.get("eda-spell-sources").api.open(actor);
else ui.notifications.warn("Select a token first.");
```

## Limits and verification

Targets Foundry 14.367 onward within v14, especially 14.370, with D&D 5e 5.3.3 through 6.x. This is a pre-release. Live-world behaviour with Foundry, Midi-QOL, DAE, other sheets and custom automation still needs verification. See [technical notes](TECHNICAL.md) for scope, supported effect keys, tests and diagnostics.

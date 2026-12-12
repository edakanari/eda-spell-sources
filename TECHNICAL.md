# Technical notes

## Calculation path

During the actor's initial effect pass, the module intercepts eligible individual Active Effect changes through libWrapper. Captured changes are held per actor in a WeakMap. Other changes in the same effect still go to Foundry. This keeps the actor’s global ability DC free of the scoped change. Settings and flags select where the adjustment returns.

- A save uses the native activity's temporary DC bonus. The prepared total and localised label come from D&D 5e. Repeated preparation restores the original input.
- Spell attacks use getAttackData for both the sheet and rolls. An additional Midi-QOL roll hook would risk counting twice.
- Class and subclass headers are updated after normal item preparation. The module removes its own header contribution from modern scroll creation defaults while respecting explicit crafting choices.
- Fixed DC formulas and flat attacks are preserved. Ordinary non-spell attacks are excluded. Ability-based saves on a non-spell activity are left alone unless the source itself has an explicit fixed DC or a self-only rule.
- Recalculation operates on prepared data. Saving or resetting a rule changes only the selected document’s module flag. The UI is GM-managed by default. The optional owner editor uses existing Foundry document permissions.

## Supported changes

| Key | Effect |
| --- | --- |
| `system.bonuses.spell.dc` | Spell save DC |
| `system.rolls.attack.msak.bonus` or `system.bonuses.msak.attack` | Melee spell attack |
| `system.rolls.attack.rsak.bonus` or `system.bonuses.rsak.attack` | Ranged spell attack |
| `system.rolls.attack.spell.bonus` or `system.bonuses.spell.attack` | Both spell attacks |
| `flags.dnd5e-scoped-bonuses.class.spell.dc.wizard` | Example legacy Wizard DC |
| `flags.dnd5e-scoped-bonuses.class.spell.attack.wizard` | Example legacy Wizard attack |

The legacy bridge reads standard class keys only when the original module is inactive. It never migrates an effect. Existing legacy flags and separate bonuses stack if both are supplied. Avoid duplicate sources.

Initial additive or subtractive integer changes, legacy Add mode 2 and simple `@item.magicalBonus` or `@sourceItem.magicalBonus` references are supported. With DAE active, its combined spell attack selectors also accept the old custom mode. A disabled, suppressed or conditional change is never replaced by an automatic tier.

Unsupported formulas, dice, overrides, final-phase changes and custom macros remain under their existing handler. They may still affect the whole actor. The overview can flag unsupported changes on recognised keys. It cannot inspect every third-party macro, special rule or separate actor-wide bonus. The module does not recalculate damage, healing, spell slots, spell lists, concentration, summoning statistics, generic saving throws, item uses or resource consumption. Conditional or situational modifiers can change the final rolled result.

## Diagnostic API

Use the browser console with a token selected. The commands below read the prepared state.

```js
const api = game.modules.get("eda-spell-sources").api;
const actor = canvas.tokens.controlled[0].actor;
console.table(api.bonuses(actor));
console.table(api.review(actor).casts.map(({doc, label, dc, attack, note}) =>
  ({ name: doc.name, label, dc, attack, note })));
```

## Checks

The [test suite](https://github.com/edakanari/eda-spell-sources/tree/main/tests) uses stand-ins for Foundry documents, hooks and libWrapper. The installable ZIP excludes tests. To run them, clone the repository and run this command in its root directory with a recent Node.js release.

```sh
node --test tests/*.test.mjs
```

The optional DOM test uses LinkeDOM and a simulated DialogV2. With LinkeDOM installed in a development environment, run `node tests/editor.mjs`. No Node packages are required in Foundry.

For this build, 26 automated tests passed. The DOM test covered filtering, escaping, class selection, validation, editing, reset and permissions. A separate local check ran 14 scenarios against each version’s actual save preparation and attack data methods with surrounding Foundry services simulated. Third-party system code is not included. The next verification step is the in-world roll check in the README.

## Reference points

- [Foundry module manifests](https://foundryvtt.com/article/module-development/)
- [Foundry 14 ActiveEffect](https://foundryvtt.com/api/v14/classes/foundry.documents.ActiveEffect.html)
- [Foundry 14 DialogV2](https://foundryvtt.com/api/v14/classes/foundry.applications.api.DialogV2.html)
- [D&D 5e 6.1.2 activity models](https://github.com/foundryvtt/dnd5e/tree/release-6.1.2/module/data/activity)
- [D&D 5e 5.3.3 activity models](https://github.com/foundryvtt/dnd5e/tree/release-5.3.3/module/data/activity)
- [Class-specific bonus key reference](https://foundryvtt.com/packages/dnd5e-scoped-bonuses)

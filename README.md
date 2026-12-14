# MK · Fabula Ultima Encounter Builder

Version 0.2.1 is a GM tool for Foundry VTT 13 and 14. It uses
[Project FU](https://foundryvtt.com/packages/projectfu) Actors and ranks.
Supply your own NPC Actors. No additional modules or services are required.

See the [changelog](./CHANGELOG.md) for version history.

| Foundry VTT | Project FU target | Placement |
| --- | --- | --- |
| 13 (13.351 reference) | 4.16.2 or later 4.x | Viewed scene |
| 14 | 5.x (5.0.1 reference) | Viewed scene and level |

Both use the same ZIP. The implementation was checked against the published
APIs and simulated worlds. Verify it in a test world before using it in play.

## Install

Once a public release is available, open **Add-on Modules → Install Module**
in Foundry Setup and paste this **Manifest URL**:

```text
https://github.com/fchrysoulas/MK-FU-Encounter-Builder/releases/latest/download/module.json
```

For manual installation, download `mk-fu-encounter-builder.zip` from
[Releases](https://github.com/fchrysoulas/MK-FU-Encounter-Builder/releases),
not GitHub's automatically generated source archive. Close Foundry and extract
the ZIP contents into a folder named `mk-fu-encounter-builder` under the Foundry
user data directory's `Data/modules`. Check that the manifest is at
`Data/modules/mk-fu-encounter-builder/module.json`.

As GM, open a Project FU world, go to **Game Settings → Manage Modules**,
enable **MK • Fabula Ultima Encounter Builder**, and save. Open **Actors →
Encounter Builder** or use the dice icon in Project FU's controls by the player
list. An optional Script macro can open the same window.

```js
game.modules.get("mk-fu-encounter-builder").api.open()
```

If you installed an older version without a manifest URL, install it from
the URL above or replace the old module folder while Foundry is closed. The
local draft key and format are unchanged. Updating the module does not upgrade
Foundry, Project FU, or world data.

## Prepare a fight

1. Select the participating PC tokens and choose **Detect**. With no selection the
   builder prefers scene PCs, then player-owned characters. Tick individual PCs
   to adjust the roster. Friendly Soldier NPC tokens can join as full-turn allies.
   The highest participating PC sets party level. A change to participants resets
   the suggested enemy level range to party level through five levels higher.
2. Choose difficulty and composition. **Mixed group** allows any combination.
   **Boss + Soldiers** requires one Elite or Champion with at least one Soldier.
   A solo boss often works well at Normal difficulty. For four level 5 PCs
   try Normal, levels 5–10, then an Elite and two Soldiers for a total of four.
3. **Sources** starts with world Actors. Check Actor compendiums to load them.
   Large packs may take time. Unchecking a source drops its NPCs from the current
   draft. Companions, custom ranks, invalid ranks and copies marked by this module
   stay out of the generator. Use species and search words to narrow the results.
   For an environment such as Forest, include it in a folder name or NPC traits.
   No habitat is inferred. Set **Party damage** to the types currently available
   to the heroes to check for poor matchups.
4. Choose **Generate** or select NPCs and press **Add**. The generator samples
   with replacement. Duplicate creatures are possible. Check unique Villains,
   multipart enemies, form changes, shared resources and synergy yourself.
   The shuffle button replaces one enemy at the same cost. **Reroll all** replaces
   the current group. The generator reports impossible combinations.
5. The rank menu on a Soldier lets you promote it. **Allow Soldier promotions**
   also lets automatic generation and shuffle suggest promoted copies. Each new
   rank skill defaults to Improved HP. Review each slot. A neutral damage type
   may instead gain Damage Immunity once. These are a subset of NPC skills.
   The UI shows projected HP, MP, weaknesses, resistances, immunities and
   absorptions. Consider the effect of stacking HP or blocking common attacks.
6. Name the encounter and choose **Save** for a local draft keyed to this
   browser, Foundry origin, world and GM. Drafts contain Actor references, choices
   and filters. Clearing site data removes them. Reloading resolves the current
   sources and restores the safer placement defaults. **Refresh** rechecks Actor
   sources and party data. Review unavailable entries before resaving.

## Place a reviewed encounter

Pan to the intended location. The budget must match before **Review & place**
is available. A confirmation shows the viewed scene, enemy list, visibility,
number of Actor copies and tracker choice. Cancelling leaves the world alone.

- In V14 choose the intended [scene level](https://foundryvtt.com/api/v14/classes/foundry.canvas.Canvas.html#level)
  before using **Detect**. The builder checks participants and free space on
  that floor. Tokens below or above it do not block placement. The confirmation
  names the floor. A level switch during confirmation cancels placement.
  New tokens start at the floor's lower elevation or, for an unbounded floor,
  at zero adjusted to the level's range. Adjust flying tokens after placement.
- Tokens are unlinked, hostile and hidden by default. Placement checks map
  bounds and existing token rectangles near the viewport center. It uses
  square grid-size increments, including on gridless or hex scenes. Adjust for
  walls, terrain, unusual token shapes and hex alignment before revealing.
- Ordinary world NPCs keep their current values. Promotions and compendium
  entries create GM-only world Actors marked `[MK]`. Identical copies are shared
  within one placement. Copies remain after deleting tokens. Check for other
  uses before removing these Actors. The original source documents stay intact.
- **Prepare tracker** requires exactly one identifiable friendly scene token per
  participant. Select one token per PC if duplicates exist, then use **Detect**.
  Existing active combat blocks this option. It creates a new encounter with
  both sides and stops before initiative and round one. Project FU and other
  enabled modules may run their usual combatant hooks, including adversary
  registration or pressure effects. For a private rehearsal keep this off.
- If creation fails the module attempts to undo only the documents it created.
  Check the scene and world after a failure. Side effects of other modules
  and system hooks cannot be rolled back reliably.

## Rules and implementation boundaries

The module uses the Fabula Ultima Core Rulebook 1.1 as a design reference.
Printed and one-based PDF pages are listed separately. The module does not
include the rulebook, NPC compendiums, or artwork.

| Reference | Printed | PDF | Use |
| --- | --- | --- | --- |
| Conflict Scene Tips | 63 | 65 | Initial turn difference |
| Party Level and Enemy Levels, Creature Ranks | 293–295 | 295–297 | Enemy levels, Soldier budgets and rank adjustments |
| Levels and Ranks, Damage Types, Boss Battles | 296, 300 | 298, 302 | Matchup and solo boss warnings |
| NPC Skills, Damage Immunity, Improved Hit Points | 306, 308 | 308, 310 | Available promotion choices |

A normal budget equals the number of participating PCs and full-turn allies.
Easy subtracts one and Hard adds one. Soldier, Elite and Champion X cost
1, 2 and X. The level bands, turn and affinity warnings guide GM review.
Requiring an exact budget for placement and offering particular compositions
are tool choices. The module does not adjudicate outcomes or advance time.

Project FU's [NPC model](https://github.com/League-of-Fabulous-Developers/FoundryVTT-Fabula-Ultima/blob/v4.16.2/module/documents/actors/npc/npc-data-model.mjs)
applies the rank multiplier after HP bonuses and doubles MP for Champions.
The builder offers Champion sizes 2 through 6 for promotions, matching the
model's upper limit. It respects valid native Champion 1 entries as written.
The [derived values model](https://github.com/League-of-Fabulous-Developers/FoundryVTT-Fabula-Ultima/blob/v4.16.2/module/documents/actors/common/derived-values-data-model.mjs)
and [combatant implementation](https://github.com/League-of-Fabulous-Developers/FoundryVTT-Fabula-Ultima/blob/v4.16.2/module/ui/combatant.mjs)
supply initiative and turns. The builder does not add these bonuses twice.
Custom effects overriding derived values may change projections.
The [Project FU 5 NPC model](https://github.com/League-of-Fabulous-Developers/FoundryVTT-Fabula-Ultima/blob/v5.0.1/module/documents/actors/npc/npc-data-model.mjs)
and [combatant implementation](https://github.com/League-of-Fabulous-Developers/FoundryVTT-Fabula-Ultima/blob/v5.0.1/module/ui/combatant.mjs)
use the same rank fields. The builder supplies the V14
[Token level ID](https://foundryvtt.com/api/v14/interfaces/foundry.documents.types.TokenData.html#level)
only on that generation.

## First-use verification

In a disposable scene, select four friendly PCs, add four Soldiers, save the
plan and reopen it. Verify the budget, then replace two Soldiers with one Elite.
Cancel placement and verify there are no new documents. Repeat with hidden
tokens and tracker enabled. Check that the Elite has two turns, the original
NPC is unchanged, and the tracker has both sides at round zero.
On V14 repeat this check on an upper level. Confirm the floor in the dialog,
then verify the placed tokens and tracker use the party on that level.

## Development

Run `node --test` from the repository root with Node.js 24 or later. No npm
install is needed. The tests use synthetic game data. For a live check, follow
the first-use steps above in a disposable world.

## Release

Run `node tools/package-module.mjs` to build a local
`mk-fu-encounter-builder.zip`. Its root contains the manifest, README, scripts,
and styles. Tests and development files are not included. The script uses
Windows' built-in `tar.exe`, or `zip` on macOS and Linux.

For a GitHub release, update both `version` and the version in `download` in
`module.json` and add a matching version heading to the changelog. Push a tag
matching that version (for example, `v0.2.1`). The release workflow runs the
tests and publishes the manifest and ZIP with that version's release notes.
Keep the `manifest` URL stable for updates. Both assets must be downloadable
without signing into GitHub for Foundry's installer.

For an official Foundry listing, use the
[Package Submission Form](https://foundryvtt.com/creators/submit/). When
[registering a version](https://foundryvtt.com/article/package-management/),
use the tagged release's manifest URL, ending in
`/releases/download/v0.2.1/module.json` for this version. The author handles
submission and attestation under Foundry's
[package-development license](https://foundryvtt.com/article/license/#license-for-package-development)
and [AI Content Policy](https://foundryvtt.com/article/ai-policy/).

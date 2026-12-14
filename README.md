# MK · Fabula Ultima Encounter Builder

A GM tool for building and placing encounters with your own NPC Actors in
[Project FU](https://foundryvtt.com/packages/projectfu). Supports Foundry VTT
13 with Project FU 4.16.2+ in the 4.x series, and Foundry VTT 14 with Project FU
5.x. See the [changelog](./CHANGELOG.md).

## Install

In Foundry Setup, open **Add-on Modules → Install Module** and paste:

```text
https://github.com/fchrysoulas/MK-FU-Encounter-Builder/releases/latest/download/module.json
```

For manual installation, extract `mk-fu-encounter-builder.zip` from
[Releases](https://github.com/fchrysoulas/MK-FU-Encounter-Builder/releases)
so the manifest is at `Data/modules/mk-fu-encounter-builder/module.json`.
Use the release asset, not the source archive.

Enable the module in a Project FU world under **Game Settings → Manage
Modules**. As GM, open **Actors → Encounter Builder** above the Actors list.
The optional Script macro is `game.modules.get("mk-fu-encounter-builder").api.open()`.

## Build an encounter

1. **Party:** Select PC tokens and click **Detect**, or tick participants
   manually. Friendly Soldier NPC tokens can join as full-turn allies.
   **Save party** stores the roster, difficulty, and damage types as a
   named preset. The last selection is remembered per browser, world, and GM.
2. **Opposition:** Choose a composition and filter the World Actors or Actor
   compendiums under **Sources**. **Generate** fills the Soldier budget;
   **Add** picks individual NPCs. Lock any enemy to keep it on **Reroll
   unlocked**. **Prefer different enemies** favors distinct Actor sources.
3. **Review ranks:** Promote Soldiers to Elite or Champion. Extra rank
   skills default to Improved HP; a neutral damage type can gain immunity
   instead. Review projected HP, MP, turns, and affinities.
4. **Save or back up:** **Save** records a local draft. **Backups → Export
   JSON** saves party presets and drafts; **Import JSON** adds new names
   without overwriting existing ones. Backups store references for the same
   world, not Actor documents.

Party level is the highest participating PC level. The Normal budget
equals PCs plus full-turn allies; Easy subtracts one and Hard adds one.
Soldier, Elite, and Champion X cost 1, 2, and X. Exact budgets and composition
filters are tool choices based on the Fabula Ultima Core Rulebook 1.1
(printed pp. 63, 293–296, 300, 306, 308).

## Place tokens

On V14, select the intended scene level first. Choose **Set monster area**
and click opposite corners inside the map. The dashed outline snaps to the
grid, and the area is remembered in this browser for the current GM, scene,
and floor. Use **Redraw area** to replace it.

Click **Place** once the budget matches. Enemies are added directly, hidden
from players. Only each creature's token base must fit inside the area;
oversized artwork may extend past its edge. Escape cancels area picking
without changing the saved area.

- Placement checks map bounds and token occupancy. Check walls, terrain,
  and hex alignment before revealing the enemies. Enemies are hostile and
  unlinked.
- **Prepare tracker** requires one identifiable friendly token per
  participant and no active encounter. The builder names blocked participants.
  Select one token per PC if needed, then **Refresh** without changing the
  roster. The tracker stops before initiative; enabled hooks may still run.
- Promotions and compendium NPCs create GM-only `[MK]` Actor copies that
  remain after token deletion. Source Actors are not edited.

## First-use verification

In a disposable world, save two parties with different preferences and
reopen the builder to verify restoration. Lock an Elite in a four-turn
encounter, reroll the rest, and round-trip a backup. Set a monster area and
cancel a redraw; confirm that no documents were created. Click **Place**
with tracker enabled; check that the token bases are inside the area,
the enemies are hidden from players, the source Actor is unchanged, and the
tracker is at round zero. On V14, repeat on an upper level.

## Release

Run `node --test` with Node.js 24+ (no npm install), then
`node tools/package-module.mjs` to build the ZIP. Tests simulate Foundry;
use the first-use checks for live validation.

For a release, update the version and download URL in
[module.json](./module.json), add a matching changelog heading, and push
the `v<version>` tag. The workflow publishes the manifest and ZIP; keep the
latest-manifest URL stable. An official Foundry listing requires a separate
[submission](https://foundryvtt.com/creators/submit/); use the tagged manifest
URL when [registering the version](https://foundryvtt.com/article/package-management/).

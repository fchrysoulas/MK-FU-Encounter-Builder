# MK Fabula Ultima Encounter Builder

This is a GM-only Foundry VTT module for Project FU. Preserve support for
Foundry V13 with Project FU 4.x and V14 with Project FU 5.x as declared in
the [manifest](./module.json). Keep the module ID stable so existing worlds
and saved drafts continue to recognize it.

## Code layout

- [scripts/encounter.mjs](./scripts/encounter.mjs): encounter rules, generation,
  rank promotion, and review. Keep this logic independent of Foundry globals.
- [scripts/foundry.mjs](./scripts/foundry.mjs): Actor sources, party detection,
  scene and level handling, and document creation.
- [scripts/main.mjs](./scripts/main.mjs): Foundry entry point, builder UI, and
  local drafts. Styles are in [styles/](./styles).

Keep world document writes behind GM checks and explicit placement confirmation.
Recheck the destination after confirmation, including the viewed level on V14.
Preserve source Actors; on failure, roll back only documents created by that
placement. Keep existing local drafts readable when changing the draft format.

## Verification

- Run `node --test` from the repository root with Node.js 24 or later. No npm
  install is needed.
- The tests simulate Foundry. For runtime changes, use the [first-use checks](./README.md#first-use-verification)
  in a disposable world. Report which Foundry and Project FU versions were
  actually tested; do not treat simulated tests as live verification.

## Packaging

- Keep [module.json](./module.json) at the archive root and update its
  entry-point paths and the packager's file list when runtime files move.
- Run `node tools/package-module.mjs` to build the ZIP. Inspect the archive
  after changing the layout. Ship only module files and user documentation,
  not tests, development files, rulebooks, or NPC content.
- When preparing a release, match the versioned download URL and `v<version>`
  tag to the manifest version. Keep the latest-manifest URL stable. See the
  [release notes for maintainers](./README.md#release).

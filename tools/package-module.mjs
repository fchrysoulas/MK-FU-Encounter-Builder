import { execFileSync } from 'node:child_process';
import { readFileSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('../', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('module.json', root), 'utf8'));
const tag = process.argv[2];

if (tag && tag !== `v${manifest.version}`) {
  throw new Error(`Release tag ${tag} does not match manifest version ${manifest.version}.`);
}

const files = [
  'module.json',
  manifest.readme,
  'CHANGELOG.md',
  ...manifest.esmodules,
  ...manifest.styles,
  'scripts/encounter.mjs',
  'scripts/foundry.mjs',
  'scripts/saves.mjs',
  'scripts/area-view.mjs',
];
const archive = `${manifest.id}.zip`;
const temporaryArchive = `${manifest.id}-${process.pid}.zip`;

try {
  if (process.platform === 'win32') {
    execFileSync('tar.exe', ['-a', '-cf', temporaryArchive, ...files], { cwd: root, stdio: 'inherit' });
  } else {
    execFileSync('zip', [temporaryArchive, ...files], { cwd: root, stdio: 'inherit' });
  }
  renameSync(new URL(temporaryArchive, root), new URL(archive, root));
  console.log(join(import.meta.dirname, '..', archive));
} finally {
  rmSync(new URL(temporaryArchive, root), { force: true });
}

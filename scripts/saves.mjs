import { ID, TYPES } from './encounter.mjs';

const difficulties = ['easy', 'normal', 'hard'];
const styles = ['mixed', 'soldiers', 'boss', 'solo'];
const isName = value => typeof value === 'string' && value.trim().length > 0;
const isStringList = value => Array.isArray(value) && value.every(item => typeof item === 'string');

export function partyPreferences(profile) {
  const damage = Array.isArray(profile?.damage) ? profile.damage : [];
  return {
    difficulty: difficulties.includes(profile?.difficulty) ? profile.difficulty : 'normal',
    damage: TYPES.filter(type => damage.includes(type)),
  };
}

export function readPartyStore(storage, key) {
  const stored = JSON.parse(storage.getItem(key) ?? '{"presets":[]}');
  if (!Array.isArray(stored?.presets) || !stored.presets.every(p => isName(p?.name) && isStringList(p.members)) ||
      (stored.selection && !isStringList(stored.selection.members))) {
    throw new Error('Invalid saved parties');
  }
  return stored;
}

function readDraft(draft) {
  if (!isName(draft?.name) || !Array.isArray(draft.plan) || !Number.isFinite(draft.min) ||
      !Number.isFinite(draft.max) || typeof draft.query !== 'string' || !styles.includes(draft.style) ||
      ![draft.party, draft.species, draft.sources, draft.damage].every(isStringList)) {
    throw new Error('The backup contains an invalid encounter draft.');
  }
  const plan = draft.plan.map(entry => {
    if (!isName(entry?.uuid) || !['soldier', 'elite', 'champion'].includes(entry.rank) ||
        !Number.isInteger(entry.cost) || entry.cost < 1 || entry.cost > 6 ||
        !isStringList(entry.skills) || entry.skills.some(skill => skill !== 'hp' && !TYPES.includes(skill))) {
      throw new Error('The backup contains an invalid enemy entry.');
    }
    return { uuid: entry.uuid, rank: entry.rank, cost: entry.cost, skills: entry.skills, locked: entry.locked === true };
  });
  const { name, min, max, query, style, party, species, sources } = draft;
  return {
    name, min, max, query, style, party, species, sources, plan,
    ...partyPreferences(draft), promote: draft.promote === true, preferVariety: draft.preferVariety === true,
    hidden: true, tracker: false,
  };
}

export function parseBackup(text, world) {
  const backup = JSON.parse(text);
  if (backup?.module !== ID || backup.version !== 1 || !Array.isArray(backup.drafts) ||
      !Array.isArray(backup.parties?.presets)) throw new Error('Choose an Encounter Builder backup (version 1).');
  if (backup.world !== world) throw new Error('This backup belongs to a different world. Actor and token references are world-specific.');

  const toParty = ({ name, members, ...profile }) => ({ name, members, ...partyPreferences(profile) });
  const { presets, selection } = backup.parties;
  if (!presets.every(p => isName(p?.name) && isStringList(p.members)) ||
      (selection && (typeof selection.name !== 'string' || !isStringList(selection.members)))) {
    throw new Error('The backup contains an invalid party.');
  }
  return {
    drafts: backup.drafts.map(readDraft),
    parties: { presets: presets.map(toParty), selection: selection ? toParty(selection) : null },
  };
}

export function mergeNamed(existing, imported) {
  const byName = new Map(existing.map(entry => [entry.name, entry]));
  for (const entry of imported) if (!byName.has(entry.name)) byName.set(entry.name, entry);
  return [...byName.values()];
}

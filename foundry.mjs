import { ID, profile, reviewRow, rankName, TYPES } from './encounter.mjs';

export function checkGM() {
  if (!game.user?.isGM || game.system.id !== 'projectfu') throw new Error('GM access in a Project FU world is required.');
}

// Foundry 14 stores all floors in one Scene. Only the displayed Level participates.
function viewedLevel() {
  return game.release?.generation >= 14 && canvas.ready ? canvas.level : null;
}

export function destination() {
  if (!canvas.ready || !canvas.scene) return 'No scene';
  const level = viewedLevel();
  return level ? canvas.scene.name + ' · ' + level.name : canvas.scene.name;
}

function onLevel(token, level) {
  if (!level) return true;
  const id = token.level?.id ?? token.level ?? token._source?.level;
  return id === level.id;
}

function playerOwned(actor) {
  return game.users?.players?.some(user => actor.testUserPermission(user, 'OWNER')) ?? actor.hasPlayerOwner;
}

export function partyOptions() {
  const level = viewedLevel();
  const sceneTokens = canvas.ready ? canvas.scene.tokens.contents : [];
  const tokens = sceneTokens.filter(t => onLevel(t, level));
  const controlled = new Set(canvas.ready ? canvas.tokens.controlled.map(t => t.document.id) : []);
  const pcs = game.actors.contents.filter(a => a.type === 'character').map(a => {
    const matches = tokens.filter(t => t.actorId === a.id);
    const selected = matches.filter(t => controlled.has(t.id));
    const token = selected.length === 1 ? selected[0] : matches.length === 1 ? matches[0] : null;
    const s = token?.actor?.system ?? a.system;
    return {
      id: a.uuid, name: a.name, level: s.level.value, extra: s.bonuses?.turns ?? 0,
      selected: selected.length > 0, onScene: !!matches.length,
      owner: playerOwned(a) && !(level && !matches.length && sceneTokens.some(t => t.actorId === a.id)),
      tokenId: token?.id,
    };
  });
  const allies = tokens.filter(t => t.disposition === CONST.TOKEN_DISPOSITIONS.FRIENDLY &&
    t.actor?.type === 'npc' && t.actor.system.rank.value === 'soldier').map(t => ({
    id: t.uuid, name: t.name, tokenId: t.id, extra: t.actor.system.bonuses?.turns ?? 0,
  }));
  const preferred = ['selected', 'onScene', 'owner'].find(field => pcs.some(p => p[field]));
  return { pcs, allies, initial: pcs.filter(p => p[preferred]).map(p => p.id) };
}

export async function library(sources) {
  checkGM();
  const profiles = [];
  for (const id of sources) {
    const pack = game.packs.get(id);
    if (id !== 'world' && pack?.documentName !== 'Actor') throw new Error('Actor pack unavailable: ' + id);
    const docs = id === 'world' ? game.actors.contents : await pack.getDocuments();
    for (const actor of docs) {
      const p = profile(actor);
      if (p) profiles.push({ ...p, source: id === 'world' ? 'World' : pack.title });
    }
  }
  return profiles.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
}

// Use the viewed map's playable bounds, respecting existing and multi-cell tokens.
export function positions(scene, sizes, center, level = null) {
  const { sceneX, sceneY, sceneWidth, sceneHeight, size } = scene.dimensions;
  const cols = Math.floor(sceneWidth / size);
  const rows = Math.floor(sceneHeight / size);
  const occupied = scene.tokens.contents.filter(t => onLevel(t, level)).map(t => ({
    x: t.x, y: t.y, w: t.width * size, h: t.height * size,
  }));
  const startX = Math.max(0, Math.min(cols - 1, Math.floor((center.x - sceneX) / size)));
  const startY = Math.max(0, Math.min(rows - 1, Math.floor((center.y - sceneY) / size)));
  function* cells() {
    for (let r = 0; r < Math.max(cols, rows); r++) {
      for (let dy = -r; dy <= r; dy++) {
        const y = startY + dy;
        if (y < 0 || y >= rows) continue;
        for (let dx = -r; dx <= r; dx += Math.abs(dy) === r ? 1 : r * 2) {
          const x = startX + dx;
          if (x >= 0 && x < cols) yield { x: sceneX + x * size, y: sceneY + y * size };
        }
      }
    }
  }
  return sizes.map(({ width, height }) => {
    const w = Math.max(1, width) * size;
    const h = Math.max(1, height) * size;
    for (const { x, y } of cells()) {
      if (x + w > sceneX + sceneWidth || y + h > sceneY + sceneHeight) continue;
      if (occupied.some(t => x < t.x + t.w && x + w > t.x && y < t.y + t.h && y + h > t.y)) continue;
      occupied.push({ x, y, w, h });
      return { x, y };
    }
    throw new Error('No free space for this formation on the viewed scene.');
  });
}

export function copyData(actor, entry) {
  const p = reviewRow(profile(actor), entry);
  const data = actor.pack ? game.actors.fromCompendium(actor, { keepId: false }) : actor.toObject();
  delete data._id;
  delete data._stats;
  data.folder = null;
  data.ownership = { default: 0 };
  data.flags ??= {};
  data.flags[ID] = { copy: true, source: actor.uuid, skills: entry.skills };
  data.prototypeToken.actorLink = false;
  data.name = actor.name + (entry.skills.length ? ' · ' + rankName(entry) : '') + ' [MK]';
  if (entry.skills.length) {
    const s = data.system;
    s.rank = { value: entry.rank, replacedSoldiers: entry.cost };
    s.resources.hp.bonus = (s.resources.hp.bonus ?? 0) + p.bonus;
    s.resources.hp.value = p.hp;
    s.resources.mp.value = p.mp;
    for (const type of entry.skills) if (TYPES.includes(type)) s.affinities[type].base = 2;
    data.prototypeToken.name = actor.name + ' · ' + rankName(entry);
  }
  return data;
}

function friendTokens(scene, party, level) {
  const tokens = party.map(pc => scene.tokens.get(pc.tokenId));
  if (tokens.some((t, i) => !t || !onLevel(t, level) || t.disposition !== CONST.TOKEN_DISPOSITIONS.FRIENDLY ||
      (t.uuid !== party[i].id && 'Actor.' + t.actorId !== party[i].id))) {
    throw new Error('Tracker needs a friendly token for each participant. Select one per PC and refresh, or disable tracker setup.');
  }
  return tokens;
}

function checkScene(scene, tracker, level) {
  checkGM();
  if (!scene || !canvas.ready || canvas.scene !== scene) throw new Error('View the intended scene first.');
  if (game.release?.generation >= 14 && (!level?.id || viewedLevel()?.id !== level.id)) {
    throw new Error('The viewed level changed or is unavailable. Select the intended floor and refresh the party.');
  }
  if (tracker && game.combat) throw new Error('There is already an active encounter. Disable tracker setup or close that encounter first.');
}

// Confirm only after the actual source documents, scene and participants are known.
export async function deploy({ plan, index, party, hidden, tracker, confirm }) {
  const scene = canvas.scene;
  const level = viewedLevel();
  checkScene(scene, tracker, level);
  if (!plan.length) throw new Error('Build an encounter first.');
  if (tracker) friendTokens(scene, party, level);
  const sources = new Map();
  for (const entry of plan) {
    if (!sources.has(entry.uuid)) {
      const expected = index.get(entry.uuid);
      if (!expected) throw new Error('Unknown source. Refresh the library.');
      const actor = await foundry.utils.fromUuid(entry.uuid);
      const current = actor && profile(actor);
      const { source, ...snapshot } = expected;
      if (!current || JSON.stringify(current) !== JSON.stringify(snapshot)) {
        throw new Error('Source changed or missing. Refresh and review ' + expected.name + '.');
      }
      sources.set(entry.uuid, actor);
    }
    reviewRow(index.get(entry.uuid), entry);
  }
  const copies = new Map();
  const keys = plan.map(entry => {
    const actor = sources.get(entry.uuid);
    if (!actor.pack && !entry.skills.length) return null;
    const key = JSON.stringify(entry);
    if (!copies.has(key)) copies.set(key, copyData(actor, entry));
    return key;
  });
  const point = canvas.canvasCoordinatesFromClient({ x: window.innerWidth / 2, y: window.innerHeight / 2 });
  checkScene(scene, tracker, level);
  const sizes = plan.map(e => sources.get(e.uuid).prototypeToken);
  positions(scene, sizes, point, level);
  if (!(await confirm(destination(), copies.size))) return false;
  checkScene(scene, tracker, level);
  const friends = tracker ? friendTokens(scene, party, level) : [];
  const spots = positions(scene, sizes, point, level);
  const created = [];
  let placed = [];
  let combat;
  try {
    for (const [key, data] of copies) {
      const actor = await CONFIG.Actor.documentClass.create(data, { renderSheet: false });
      if (!actor) throw new Error('Actor creation was cancelled.');
      created.push(actor);
      copies.set(key, actor);
    }
    const tokenData = await Promise.all(plan.map(async (entry, i) => {
      const actor = copies.get(keys[i]) ?? sources.get(entry.uuid);
      const options = { ...spots[i], actorLink: false, hidden, disposition: CONST.TOKEN_DISPOSITIONS.HOSTILE };
      if (level) {
        options.level = level.id;
        const bottom = level.elevation.bottom;
        options.elevation = Number.isFinite(bottom) ? bottom : level.clampElevation(0);
      }
      const token = await actor.getTokenDocument(options, { parent: scene });
      return token.toObject();
    }));
    checkScene(scene, tracker, level);
    placed = await scene.createEmbeddedDocuments('Token', tokenData);
    if (placed.length !== plan.length) throw new Error('Some tokens could not be placed.');
    checkScene(scene, tracker, level);
    if (placed.some(token => !onLevel(token, level))) throw new Error('Token placement on the intended level failed.');
    if (tracker) {
      friendTokens(scene, party, level);
      combat = await CONFIG.Combat.documentClass.create({ scene: scene.id, active: true });
      if (!combat) throw new Error('Tracker creation was cancelled.');
      const participants = [...friends, ...placed];
      const added = await combat.createEmbeddedDocuments('Combatant', participants.map(t => ({
        tokenId: t.id, sceneId: scene.id, actorId: t.actorId, hidden: t.hidden,
      })));
      if (added.length !== participants.length) throw new Error('Some combatants could not be added.');
    }
    return true;
  } catch (error) {
    // Limit rollback to documents created by this request, in reverse dependency order.
    try {
      if (combat) await combat.delete();
      if (placed.length) await scene.deleteEmbeddedDocuments('Token', placed.map(t => t.id));
      for (const actor of created) await actor.delete();
    } catch (cleanup) {
      throw new Error(error.message + ' Cleanup incomplete. Check the scene and [MK] copies. ' + cleanup.message);
    }
    throw error;
  }
}

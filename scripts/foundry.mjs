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

export function placementContext() {
  const scene = canvas.scene;
  const level = viewedLevel();
  if (!canvas.ready || !scene || (game.release?.generation >= 14 && !level?.id)) return null;
  return { scene, levelId: level?.id };
}

export function isPlacementContextCurrent(context) {
  const current = placementContext();
  return !!context && !!current && current.scene === context.scene && current.levelId === context.levelId;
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

function sceneBounds(scene) {
  const { sceneRect, sceneX, sceneY, sceneWidth, sceneHeight, size } = scene.dimensions ?? {};
  const { x, y, width, height } = sceneRect ?? { x: sceneX, y: sceneY, width: sceneWidth, height: sceneHeight };
  if (![x, y, width, height, size].every(Number.isFinite) || width <= 0 || height <= 0 || size <= 0) {
    throw new Error('The scene has no usable map or grid dimensions.');
  }
  return { x, y, width, height, size };
}

function inside(area, point) {
  return Number.isFinite(point?.x) && Number.isFinite(point?.y) &&
    point.x >= area.x && point.x < area.x + area.width && point.y >= area.y && point.y < area.y + area.height;
}

function placementBounds(bounds, area) {
  if (!area) return bounds;
  if (!inside(bounds, area) || !Number.isFinite(area.width) || !Number.isFinite(area.height) ||
      area.width <= 0 || area.height <= 0 ||
      area.x + area.width > bounds.x + bounds.width || area.y + area.height > bounds.y + bounds.height) {
    throw new Error('The saved monster area no longer fits this map. Set it again.');
  }
  return area;
}

export function monsterArea(scene, first, second) {
  const bounds = sceneBounds(scene);
  if (!inside(bounds, first) || !inside(bounds, second)) {
    throw new Error('Set both corners inside the playable map, not in the surrounding padding.');
  }
  const { x, y, width, height, size } = bounds;
  const snap = (value, origin) => origin + Math.floor((value - origin) / size) * size;
  const left = snap(Math.min(first.x, second.x), x);
  const top = snap(Math.min(first.y, second.y), y);
  const right = Math.min(x + width, snap(Math.max(first.x, second.x), x) + size);
  const bottom = Math.min(y + height, snap(Math.max(first.y, second.y), y) + size);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

function baseFootprint(token, gridSize) {
  // Foundry's document size describes the base, not the scaled or offset artwork.
  const pixels = token.getSize?.();
  const w = pixels?.width ?? (token.width ?? 1) * gridSize;
  const h = pixels?.height ?? (token.height ?? 1) * gridSize;
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
    throw new Error('A token has an invalid base size. Check its prototype token dimensions.');
  }
  return { w, h };
}

// Keep token footprints inside the chosen area (or the playable map for callers without an area).
export function positions(scene, sizes, center, level = null, area = null) {
  const bounds = sceneBounds(scene);
  const limit = placementBounds(bounds, area);
  const { size } = bounds;
  const sceneX = bounds.x + Math.ceil((limit.x - bounds.x) / size) * size;
  const sceneY = bounds.y + Math.ceil((limit.y - bounds.y) / size) * size;
  const right = limit.x + limit.width;
  const bottom = limit.y + limit.height;
  const occupied = scene.tokens.contents.filter(t => onLevel(t, level)).map(t => ({
    x: t.x, y: t.y, ...baseFootprint(t, size),
  }));
  function* cells(w, h) {
    // Keep normal tokens on grid steps and allow sub-grid bases to share a square.
    const stepX = Math.max(1, size / Math.max(1, Math.floor(size / w)));
    const stepY = Math.max(1, size / Math.max(1, Math.floor(size / h)));
    const cols = Math.floor((right - sceneX - w) / stepX) + 1;
    const rows = Math.floor((bottom - sceneY - h) / stepY) + 1;
    if (cols <= 0 || rows <= 0) return;
    const startX = Math.max(0, Math.min(cols - 1, Math.floor((center.x - sceneX) / stepX)));
    const startY = Math.max(0, Math.min(rows - 1, Math.floor((center.y - sceneY) / stepY)));
    for (let r = 0; r < Math.max(cols, rows); r++) {
      for (let dy = -r; dy <= r; dy++) {
        const y = startY + dy;
        if (y < 0 || y >= rows) continue;
        for (let dx = -r; dx <= r; dx += Math.abs(dy) === r ? 1 : r * 2) {
          const x = startX + dx;
          if (x >= 0 && x < cols) yield { x: sceneX + x * stepX, y: sceneY + y * stepY };
        }
      }
    }
  }
  const footprints = sizes.map((token, index) => ({ ...baseFootprint(token, size), index }));
  // Fit larger bases first in a tight zone, but keep the tokens in roster order.
  if (area) footprints.sort((a, b) => b.w * b.h - a.w * a.h);
  const result = [];
  for (const { w, h, index } of footprints) {
    for (const { x, y } of cells(w, h)) {
      if (x + w > right || y + h > bottom) continue;
      if (occupied.some(t => x < t.x + t.w && x + w > t.x && y < t.y + t.h && y + h > t.y)) continue;
      occupied.push({ x, y, w, h });
      result[index] = { x, y };
      break;
    }
    if (!result[index]) {
      throw new Error(area ? 'Not enough free space in the monster area. Set a larger area or clear occupied tiles.'
        : 'No free space for this formation on the viewed scene.');
    }
  }
  return result;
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

function trackerRoster(scene, party, level) {
  const issues = [];
  const tokens = [];
  for (const { id, name, tokenId } of party) {
    const matches = scene.tokens.contents.filter(t => t.uuid === id || 'Actor.' + t.actorId === id);
    const onFloor = matches.filter(t => onLevel(t, level));
    const friendly = onFloor.filter(t => t.disposition === CONST.TOKEN_DISPOSITIONS.FRIENDLY);
    const chosen = friendly.find(t => t.id === tokenId);
    if (!matches.length) issues.push(name + ': no token on this scene.');
    else if (!onFloor.length) issues.push(name + ': token is on a different floor.');
    else if (!friendly.length) issues.push(name + ': no friendly token on the viewed floor.');
    else if (!chosen && friendly.length > 1) issues.push(name + ': multiple friendly tokens. Select one and refresh.');
    else if (!chosen) issues.push(name + ': the friendly token changed. Refresh the party.');
    else tokens.push(chosen);
  }
  return { issues, tokens };
}

export function trackerIssues(party) {
  const scene = canvas.scene;
  const level = viewedLevel();
  if (!canvas.ready || !scene) return ['View the intended scene first.'];
  if (game.release?.generation >= 14 && !level) return ['Select the intended floor.'];
  const { issues } = trackerRoster(scene, party, level);
  if (game.combat) issues.unshift('There is already an active encounter.');
  return issues;
}

function friendTokens(scene, party, level) {
  const { issues, tokens } = trackerRoster(scene, party, level);
  if (issues.length) throw new Error('Tracker needs a friendly token for each participant. ' + issues.join(' '));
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

async function formationSources(plan, index) {
  if (!plan.length) throw new Error('Build an encounter first.');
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
  return sources;
}

// The GM's Place click is the write authorization. Revalidate after asynchronous preparation.
export async function deploy({ plan, index, party, tracker, area }) {
  const scene = canvas.scene;
  const level = viewedLevel();
  checkScene(scene, tracker, level);
  if (!area) throw new Error('Set the monster area on this scene first.');
  if (tracker) friendTokens(scene, party, level);
  const sources = await formationSources(plan, index);
  checkScene(scene, tracker, level);
  if (tracker) friendTokens(scene, party, level);
  const point = { x: area.x + area.width / 2, y: area.y + area.height / 2 };
  positions(scene, plan.map(e => sources.get(e.uuid).prototypeToken), point, level, area);
  const copies = new Map();
  const keys = plan.map(entry => {
    const actor = sources.get(entry.uuid);
    if (!actor.pack && !entry.skills.length) return null;
    const key = JSON.stringify([entry.uuid, entry.rank, entry.cost, entry.skills]);
    if (!copies.has(key)) copies.set(key, copyData(actor, entry));
    return key;
  });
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
    const tokens = await Promise.all(plan.map((entry, i) => {
      const actor = copies.get(keys[i]) ?? sources.get(entry.uuid);
      const options = { actorLink: false, hidden: true, disposition: CONST.TOKEN_DISPOSITIONS.HOSTILE };
      if (level) {
        options.level = level.id;
        const bottom = level.elevation.bottom;
        options.elevation = Number.isFinite(bottom) ? bottom : level.clampElevation(0);
      }
      return actor.getTokenDocument(options, { parent: scene });
    }));
    checkScene(scene, tracker, level);
    if (tracker) friendTokens(scene, party, level);
    const spots = positions(scene, tokens, point, level, area);
    const tokenData = tokens.map((token, i) => ({ ...token.toObject(), ...spots[i], hidden: true }));
    placed = await scene.createEmbeddedDocuments('Token', tokenData);
    if (placed.length !== plan.length) throw new Error('Some tokens could not be placed.');
    checkScene(scene, tracker, level);
    if (placed.some(token => !onLevel(token, level))) throw new Error('Token placement on the intended level failed.');
    if (placed.some(token => !token.hidden)) throw new Error('A token was not created hidden. Placement was cancelled.');
    const { size } = sceneBounds(scene);
    if (placed.some(token => {
      const { w, h } = baseFootprint(token, size);
      return !inside(area, token) || token.x + w > area.x + area.width || token.y + h > area.y + area.height;
    })) throw new Error('A token base moved outside the monster area during creation.');
    if (tracker) {
      const friends = friendTokens(scene, party, level);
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

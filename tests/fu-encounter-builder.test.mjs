import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  ID, TYPES, partyBudget, profile, row, reviewRow, eligible, generate, assess,
} from '../scripts/encounter.mjs';
import { checkGM, copyData, deploy, destination, library, partyOptions, positions } from '../scripts/foundry.mjs';

const npc = (id, rank = 'soldier', replacedSoldiers = 1, level = 5) => ({
  id, uuid: 'Actor.' + id, type: 'npc', name: 'Foe ' + id, folder: { name: 'Woods' },
  system: {
    level: { value: level }, rank: { value: rank, replacedSoldiers }, bonuses: { turns: 0 },
    traits: { value: 'nocturnal' }, species: { value: 'plant' },
    resources: { hp: { max: 45, bonus: 5, value: 40 }, mp: { max: 30, value: 25 } },
    affinities: Object.fromEntries(TYPES.map(t => [t, { base: t === 'fire' ? -1 : 0 }])),
  },
  ownership: { default: 3 }, prototypeToken: { width: 1, height: 1, actorLink: true },
  toObject() { return JSON.parse(JSON.stringify(this)); },
});
const soldier = profile(npc('a'));
const elite = profile(npc('b', 'elite'));
const champ = profile(npc('c', 'champion', 3));
const roster = [soldier, elite, champ];
const rng = () => 0.1;

test('standalone module manifest and entry points agree', async () => {
  const dir = new URL('../', import.meta.url);
  const pkg = JSON.parse(await readFile(new URL('module.json', dir)));
  assert.equal(pkg.id, ID);
  assert.deepEqual(pkg.compatibility, { minimum: '13', verified: '14', maximum: '14' });
  assert.equal(pkg.relationships.systems[0].id, 'projectfu');
  assert.deepEqual(pkg.relationships.systems[0].compatibility, { minimum: '4.16.2', verified: '5.0.1' });
  assert.equal(pkg.manifest, `${pkg.url}/releases/latest/download/module.json`);
  assert.equal(pkg.download, `${pkg.url}/releases/download/v${pkg.version}/${pkg.id}.zip`);
  for (const file of [...pkg.esmodules, ...pkg.styles, pkg.readme]) {
    assert.ok((await readFile(new URL(file, dir))).length);
  }
});

test('highest PC sets PL and full-turn allies change only the budget', () => {
  const pcs = [{ level: 5 }, { level: 7 }, { level: 6 }];
  for (const [i, d] of ['easy', 'normal', 'hard'].entries()) {
    assert.deepEqual(partyBudget(pcs, [{ level: 45 }], d), { size: 4, level: 7, target: i + 3 });
  }
  assert.throws(() => partyBudget([], [], 'hard'), /PC/);
  assert.throws(() => partyBudget([{ level: NaN }], [], 'easy'), /level/);
  assert.throws(() => generate(roster, 0, 'mixed', true), /no enemy/);
});

test('only valid Project FU enemies enter the library and filters combine', () => {
  assert.deepEqual(roster.map(p => p.cost), [1, 2, 3]);
  for (const actor of [npc('d', 'custom'), npc('e', 'companion'), npc('f', 'champion', 7),
    npc('g', 'champion', 0), { ...npc('h'), flags: { [ID]: { copy: true } } }, { type: 'character' }]) {
    assert.equal(profile(actor), null);
  }
  const filters = { min: 5, max: 7, query: 'woods NOCT', species: ['plant'] };
  assert.deepEqual(eligible([soldier, { ...elite, level: 9 }, { ...champ, species: 'beast' }], filters), [soldier]);
});

test('generation meets exact constraints with sparse sources, repeated Soldiers and native ranks', () => {
  for (let target = 1; target <= 14; target++) {
    for (const style of ['mixed', 'soldiers', 'boss', 'solo']) {
      if ((style === 'boss' && target < 3) || (style === 'solo' && (target < 2 || target > 6))) continue;
      const plan = generate([soldier], target, style, true, rng);
      assert.equal(plan.reduce((n, r) => n + r.cost, 0), target);
      if (style === 'boss') {
        assert.notEqual(plan[0].rank, 'soldier');
        assert.ok(plan.slice(1).every(r => r.rank === 'soldier'));
      }
      if (style === 'solo') assert.deepEqual(plan.map(r => r.rank), ['champion']);
    }
  }
  assert.deepEqual(generate([elite, champ], 5, 'mixed', false, rng).map(r => r.cost), [2, 3]);
  assert.throws(() => generate([elite], 5, 'mixed', false), /No exact/);
  assert.throws(() => generate([soldier], 3, 'solo', false), /No exact/);
  assert.throws(() => generate([soldier], 7, 'solo', true), /No exact/);
  assert.equal(generate([champ], 3, 'solo', false)[0].skills.length, 0);
  assert.throws(() => generate([{ ...soldier, hp: 0 }], 3, 'solo', true), /No exact/);
});

test('promotion preserves the source and scales prepared totals once with explicit new skills', () => {
  const actor = npc('a');
  const before = actor.toObject();
  const entry = row(soldier, 'champion', 3);
  entry.skills = ['hp', 'ice', 'bolt'];
  const copy = copyData(actor, entry);
  assert.deepEqual(copy.system.rank, { value: 'champion', replacedSoldiers: 3 });
  assert.equal(copy.system.resources.hp.value, 165);
  assert.equal(copy.system.resources.hp.bonus, 15);
  assert.equal(copy.system.resources.mp.value, 60);
  assert.equal(copy.system.affinities.ice.base, 2);
  assert.equal(copy.ownership.default, 0);
  assert.equal(copy.prototypeToken.actorLink, false);
  assert.deepEqual(actor.toObject(), before);
  const boosted = reviewRow(soldier, row(soldier, 'elite', 2));
  assert.deepEqual([boosted.hp, boosted.mp], [110, 30]);
  assert.throws(() => row(elite, 'champion', 4), /Soldiers/);
  assert.throws(() => reviewRow(soldier, { ...entry, skills: ['fire', 'hp', 'hp'] }), /neutral/);
  assert.throws(() => reviewRow(soldier, { ...entry, skills: ['ice', 'ice', 'hp'] }), /neutral/);
  assert.throws(() => reviewRow(soldier, { ...entry, cost: 1 }), /review/);
  assert.throws(() => reviewRow({ ...soldier, hp: 0 }, entry), /standard HP/);
});

test('turn bonuses, actual affinities, level difference and solo boss warnings remain visible', () => {
  const foe = { ...champ, level: 16, extra: 2, affinities: { ...champ.affinities, ice: 1 } };
  const report = assess([row(foe)], new Map([[foe.uuid, foe]]), { level: 5, size: 3 }, [], ['ice']);
  assert.deepEqual([report.spent, report.turns, report.friendly], [3, 5, 3]);
  for (const text of ['11+', 'Solo', 'gap', 'resists', 'weakness']) assert.ok(report.warnings.some(w => w.includes(text)));
});

const scene = (tokens = []) => ({
  id: 's', name: 'Synthetic', tokens: { contents: tokens, get: id => tokens.find(t => t.id === id) },
  dimensions: { size: 100, sceneX: 100, sceneY: 100, sceneWidth: 400, sceneHeight: 400 },
});

test('placement stays in bounds, skips occupied space and respects large tokens', () => {
  const world = scene([{ x: 100, y: 100, width: 2, height: 2 }]);
  const size = { width: 2, height: 2 };
  const pos = positions(world, [size, size, size], { x: -100, y: -100 });
  assert.deepEqual(pos, [{ x: 300, y: 100 }, { x: 100, y: 300 }, { x: 300, y: 300 }]);
  assert.throws(() => positions(world, [size, size, size, size], { x: 500, y: 500 }), /space/);
});

async function mockWorld(t, generation = 13) {
  const calls = [];
  const hero = { type: 'character', name: 'PC', id: 'hero', uuid: 'Actor.hero', system: { level: { value: 5 } } };
  const doc = { id: 'pc', actorId: hero.id, actor: hero, disposition: 1, x: 100, y: 100, width: 1, height: 1 };
  const map = scene([doc]);
  const level = { id: 'upper', name: 'Gallery', elevation: { bottom: 10, top: 20 } };
  if (generation === 14) {
    doc.level = level;
    hero.testUserPermission = (user, permission) => user.id === 'p1' && permission === 'OWNER';
  }
  map.createEmbeddedDocuments = async (type, data) => {
    calls.push([type, data]);
    return data.map((e, i) => ({ ...e, id: 't' + i }));
  };
  map.deleteEmbeddedDocuments = async (type, ids) => calls.push(['undo ' + type, ids]);
  const source = npc('a');
  const pack = { documentName: 'Actor', title: 'Extras', getDocuments: async () => [source] };
  const globals = {
    game: {
      user: { isGM: true }, release: { generation }, users: generation === 14 ? { players: [{ id: 'p1' }] } : {},
      system: { id: 'projectfu', version: generation === 14 ? '5.0.1' : '4.16.2' },
      actors: { contents: [hero, source], fromCompendium: actor => actor.toObject() },
      packs: new Map([['extras', pack]]),
    },
    window: { innerWidth: 800, innerHeight: 600 },
    canvas: { ready: true, scene: map, tokens: { controlled: [{ document: doc }] }, canvasCoordinatesFromClient: p => p },
    foundry: { utils: { fromUuid: async id => id === source.uuid ? source : null } },
    CONST: { TOKEN_DISPOSITIONS: { FRIENDLY: 1, HOSTILE: -1 } },
    CONFIG: {
      Actor: { documentClass: { create: async data => {
        calls.push(['Actor', data]);
        return {
          getTokenDocument: async opts => ({ toObject: () => ({ ...opts, actorId: 'clone' }) }),
          delete: async () => calls.push(['undo Actor']),
        };
      } } },
      Combat: { documentClass: { create: async data => {
        calls.push(['Combat', data]);
        return { createEmbeddedDocuments: map.createEmbeddedDocuments, delete: async () => calls.push(['undo Combat']) };
      } } },
    },
  };
  if (generation === 14) globals.canvas.level = level;
  Object.assign(globalThis, globals);
  t.after(() => { for (const key of Object.keys(globals)) delete globalThis[key]; });
  const people = partyOptions();
  assert.deepEqual(people.initial, [hero.uuid]);
  const index = new Map((await library(['world'])).map(p => [p.uuid, p]));
  const args = {
    plan: [row(soldier, 'elite', 2)], index, party: people.pcs, hidden: true, tracker: true,
    confirm: async () => true,
  };
  return { calls, source, args };
}

test('GM gate, cancellation, stale sources, changed scenes and existing combats prevent writes', async t => {
  const { calls, source, args } = await mockWorld(t);
  game.user.isGM = false;
  assert.throws(checkGM, /GM/);
  await assert.rejects(deploy(args), /GM/);
  game.user.isGM = true;
  assert.equal(await deploy({ ...args, confirm: async () => false }), false);
  game.combat = { id: 'other' };
  await assert.rejects(deploy(args), /already/);
  game.combat = null;
  const original = canvas.scene;
  await assert.rejects(deploy({ ...args, confirm: async () => { canvas.scene = scene(); return true; } }), /scene/);
  canvas.scene = original;
  source.system.level.value = 6;
  await assert.rejects(deploy(args), /changed/);
  assert.deepEqual(calls, []);
});

test('confirmed placement creates hidden hostile unlinked tokens and an unstarted tracker with PCs', async t => {
  const { calls, args } = await mockWorld(t);
  assert.equal(await deploy(args), true);
  assert.deepEqual(calls.map(c => c[0]), ['Actor', 'Token', 'Combat', 'Combatant']);
  const token = calls[1][1][0];
  assert.deepEqual([token.actorLink, token.hidden, token.disposition], [false, true, -1]);
  assert.equal(Object.hasOwn(token, 'level'), false);
  assert.equal(Object.hasOwn(token, 'elevation'), false);
  assert.deepEqual(calls[3][1].map(c => c.tokenId), ['pc', 't0']);
});

test('a repeated compendium NPC uses one permission-restricted copy per deployment', async t => {
  const { calls, args, source } = await mockWorld(t);
  source.pack = 'extras';
  const [p] = await library(['extras']);
  await deploy({ ...args, index: new Map([[p.uuid, p]]), plan: [row(p), row(p)], tracker: false });
  assert.deepEqual(calls.map(c => c[0]), ['Actor', 'Token']);
  assert.equal(calls[0][1].ownership.default, 0);
  assert.equal(calls[1][1].length, 2);
});

test('partial tracker failure cleans up only documents made by this request', async t => {
  const { calls, args } = await mockWorld(t);
  CONFIG.Combat.documentClass.create = async () => ({
    createEmbeddedDocuments: async () => [],
    delete: async () => calls.push(['undo Combat']),
  });
  await assert.rejects(deploy(args), /combatants/);
  assert.deepEqual(calls.map(c => c[0]), ['Actor', 'Token', 'undo Combat', 'undo Token', 'undo Actor']);
  assert.deepEqual(calls[3][1], ['t0']);
});

test('V14 detection scopes duplicate PCs and allies to the displayed floor, with a player ownership fallback', async t => {
  await mockWorld(t, 14);
  const tokens = canvas.scene.tokens.contents;
  const [hero] = tokens;
  canvas.tokens.controlled = [];
  tokens.push({ ...hero, id: 'pc2', level: 'lower' });
  const ally = { ...hero, id: 'ally', uuid: 'Scene.s.Token.ally', actor: npc('ally'), actorId: 'ally', level: 'upper' };
  tokens.push(ally, { ...ally, id: 'ally2', level: 'lower' });
  const detected = partyOptions();
  assert.equal(detected.pcs[0].tokenId, 'pc');
  assert.deepEqual(detected.allies.map(a => a.tokenId), ['ally']);
  tokens.shift();
  assert.deepEqual(partyOptions().initial, []);
  canvas.ready = false;
  assert.deepEqual(partyOptions().initial, ['Actor.hero']);
});

test('V14 deploys on the viewed level, ignores occupancy below and prepares Project FU 5 combatants', async t => {
  const { args, calls, source } = await mockWorld(t, 14);
  source.pack = 'extras';
  const [p] = await library(['extras']);
  args.index = new Map([[p.uuid, p]]);
  canvas.scene.tokens.contents.push({ x: 400, y: 300, width: 1, height: 1, level: 'lower' });
  let prompt;
  args.confirm = async name => { prompt = name; return true; };
  assert.equal(await deploy(args), true);
  assert.equal(prompt, 'Synthetic · Gallery');
  const token = calls[1][1][0];
  assert.deepEqual([token.level, token.elevation, token.x, token.y], ['upper', 10, 400, 300]);
  assert.equal(calls[0][1].system.rank.replacedSoldiers, 2);
  assert.deepEqual(calls[3][1].map(c => [c.sceneId, c.tokenId]), [['s', 'pc'], ['s', 't0']]);
});

test('V14 cancels if the GM changes levels, a friendly token switches floors or there is no viewed level', async t => {
  const { args, calls } = await mockWorld(t, 14);
  const original = canvas.level;
  await assert.rejects(deploy({ ...args, confirm: async () => { canvas.level = { id: 'lower' }; return true; } }), /level changed/);
  canvas.level = original;
  await assert.rejects(deploy({ ...args, confirm: async () => { canvas.scene.tokens.get('pc').level = 'lower'; return true; } }), /friendly token/);
  canvas.level = null;
  await assert.rejects(deploy(args), /unavailable/);
  assert.deepEqual(calls, []);
});

test('V14 handles a floor without a finite bottom and rolls back wrong-level placements', async t => {
  const { args, calls } = await mockWorld(t, 14);
  canvas.level.elevation.bottom = -Infinity;
  canvas.level.clampElevation = value => Math.min(-5, value);
  const create = canvas.scene.createEmbeddedDocuments;
  canvas.scene.createEmbeddedDocuments = async (...params) => {
    const docs = await create(...params);
    docs[0].level = 'wrong';
    return docs;
  };
  assert.equal(destination(), 'Synthetic · Gallery');
  await assert.rejects(deploy(args), /intended level/);
  assert.equal(calls[1][1][0].elevation, -5);
  assert.deepEqual(calls.map(c => c[0]), ['Actor', 'Token', 'undo Token', 'undo Actor']);
});

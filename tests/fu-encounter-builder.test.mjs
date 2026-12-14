import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  ID, TYPES, partyBudget, profile, row, reviewRow, eligible, generate, assess,
} from '../scripts/encounter.mjs';
import { checkGM, copyData, deploy, destination, library, monsterArea, partyOptions, positions, previewPlacement, trackerIssues } from '../scripts/foundry.mjs';
import { mergeNamed, parseBackup } from '../scripts/saves.mjs';
import { MapPreview } from '../scripts/preview.mjs';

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

test('reroll keeps locked promotions and fills the budget, preferring other Actor sources when possible', () => {
  const boss = { ...row(soldier, 'elite', 2), locked: true };
  boss.skills[0] = 'ice';
  const second = { ...soldier, uuid: 'Actor.second' };
  const [kept, ...replacements] = generate([soldier, second], 4, 'boss', false, rng, {
    locked: [boss], preferVariety: true,
  });
  assert.deepEqual(kept, boss);
  assert.deepEqual(replacements.map(r => [r.uuid, r.cost]), [[second.uuid, 1], [soldier.uuid, 1]]);
  assert.throws(() => generate(roster, 1, 'mixed', false, rng, { locked: [boss] }), /exceed/);
  assert.throws(() => generate(roster, 3, 'soldiers', false, rng, { locked: [boss] }), /locks/);
  assert.throws(() => generate(roster, 2, 'boss', false, rng, { locked: [boss] }), /locks/);
  assert.deepEqual(generate([], 2, 'mixed', false, rng, { locked: [boss] }), [boss]);
  const soldierLead = { ...row(soldier), locked: true };
  assert.deepEqual(generate([elite], 3, 'boss', false, rng, { locked: [soldierLead] }), [soldierLead, row(elite)]);
  assert.deepEqual(generate([], 3, 'solo', false, rng, { locked: [row(champ)] }), [row(champ)]);
  assert.deepEqual(generate([soldier, champ], 3, 'mixed', false, rng, { preferVariety: true }), [row(champ)]);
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

test('named parties, the latest roster, and older drafts survive reopening the builder', async t => {
  await mockWorld(t, 14);
  const hero = game.actors.contents[0];
  const other = { ...hero, id: 'other', uuid: 'Actor.other', name: 'Other PC', system: { level: { value: 9 } } };
  game.actors.contents.push(other);
  const ally = {
    id: 'ally', uuid: 'Scene.s.Token.ally', name: 'Ally', level: canvas.level, disposition: 1, actor: npc('ally'),
  };
  canvas.scene.tokens.contents.push(ally);
  game.world = { id: 'world-a' };
  game.user.id = 'gm-a';
  game.packs.contents = [];
  const key = `${ID}.world-a.gm-a`;
  const storage = new Map();
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: name => storage.get(name), setItem: (name, value) => storage.set(name, value) },
  });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else delete globalThis.localStorage;
  });
  const hooks = new Map();
  globalThis.Hooks = { once() {}, on: (hook, handler) => hooks.set(hook, handler) };
  t.after(() => { delete globalThis.Hooks; });
  let name = 'North';
  let opened = false;
  foundry.applications = { api: {
    ApplicationV2: class { render() { opened = true; } },
    DialogV2: {
      prompt: options => options.ok.callback(null, { form: { elements: { namedItem: () => ({ value: name }) } } }),
      confirm: async () => true,
    },
  } };
  const { Builder } = await import('../scripts/main.mjs');
  const makeBuilder = () => new Builder({
    querySelector: selector => selector === '[data-saved]' ? { value: 'Old draft' } : {},
    querySelectorAll: () => [],
    setAttribute() {},
    removeAttribute() {},
  });
  const check = (builder, value, checked) => builder.change({
    dataset: { field: 'party' }, closest: () => null, value, checked,
  });
  const choose = (builder, value) => builder.change({ dataset: { field: 'party-preset' }, value });
  const memberIds = builder => builder.participants.party.map(p => p.id);

  storage.set(key, JSON.stringify([{
    ...makeBuilder().state, name: 'Old draft', plan: [row(soldier)], min: 6, max: 8, tracker: true,
  }]));
  let builder = makeBuilder();
  await builder.act('init');
  await builder.act('party-preference', { difficulty: 'hard', damage: ['ice'] });
  await check(builder, ally.uuid, true);
  await builder.act('save-party');
  await check(builder, hero.uuid, false);
  await check(builder, ally.uuid, false);
  await check(builder, other.uuid, true);
  await builder.act('party-preference', { difficulty: 'easy', damage: ['fire'] });
  name = 'South';
  await builder.act('save-party');
  assert.deepEqual(memberIds(builder), [other.uuid]);
  assert.equal(builder.budget.level, 9);
  assert.deepEqual(builder.partyPresets.map(p => p.name), ['North', 'South']);

  builder = makeBuilder();
  assert.equal(builder.partyName, 'South');
  assert.deepEqual(memberIds(builder), [other.uuid]);
  assert.deepEqual([builder.state.difficulty, builder.state.damage], ['easy', ['fire']]);
  await choose(builder, 'North');
  assert.deepEqual(memberIds(builder), [hero.uuid, ally.uuid]);
  assert.equal(builder.budget.target, 3);
  assert.deepEqual([builder.state.difficulty, builder.state.damage], ['hard', ['ice']]);

  const originalLevel = canvas.level;
  canvas.level = { id: 'lower', name: 'Lower' };
  builder = makeBuilder();
  await builder.act('init');
  assert.equal(builder.partyName, 'North');
  assert.deepEqual(memberIds(builder), [hero.uuid]);
  assert.match(builder.root.innerHTML, /Unavailable · Scene\.s\.Token\.ally/);
  canvas.level = originalLevel;
  await builder.act('refresh');
  assert.deepEqual(memberIds(builder), [hero.uuid, ally.uuid]);
  assert.deepEqual([builder.state.difficulty, builder.state.damage], ['hard', ['ice']]);

  const snapshot = builder.readDrafts()[0];
  const backup = {
    module: ID, version: 1, world: game.world.id,
    parties: { presets: [{ name: 'South', members: [hero.uuid] }, { name: 'East', members: [hero.uuid], damage: ['bolt'] }] },
    drafts: [snapshot, { ...snapshot, name: 'Imported draft', hidden: false, tracker: true }],
  };
  await builder.act('import', { text: async () => JSON.stringify(backup) });
  assert.equal(builder.partyPresets.find(p => p.name === 'South').members[0], other.uuid);
  assert.deepEqual(builder.partyPresets.find(p => p.name === 'East').damage, ['bolt']);
  const restored = builder.saved.find(d => d.name === 'Imported draft');
  assert.deepEqual([restored.hidden, restored.tracker], [true, false]);

  await builder.act('delete-party');
  assert.deepEqual(memberIds(builder), [hero.uuid, ally.uuid]);
  assert.deepEqual(builder.partyPresets.map(p => p.name), ['South', 'East']);
  await builder.act('load');
  assert.deepEqual(memberIds(builder), [hero.uuid]);
  assert.equal(builder.state.min, 6);
  assert.equal(builder.state.tracker, false);
  await check(builder, hero.uuid, false);
  assert.deepEqual(memberIds(makeBuilder()), []);
  game.user.id = 'gm-b';
  assert.deepEqual(memberIds(makeBuilder()), [hero.uuid]);
  assert.equal(makeBuilder().partyPresets.length, 0);

  const sidebarButtons = [];
  const directory = {
    ownerDocument: { createElement: () => ({}) },
    querySelector: selector => selector === '.mk-fu-open' ? sidebarButtons[0] : null,
    prepend: button => sidebarButtons.push(button),
  };
  const renderDirectory = hooks.get('renderActorDirectory');
  game.user.isGM = false;
  renderDirectory(null, directory);
  assert.equal(sidebarButtons.length, 0);
  game.user.isGM = true;
  renderDirectory(null, directory);
  renderDirectory(null, directory);
  assert.equal(sidebarButtons.length, 1);
  assert.match(sidebarButtons[0].innerHTML, /Encounter Builder/);
  sidebarButtons[0].onclick();
  assert.equal(opened, true);
  assert.equal(hooks.has('projectfu.getSystemControlTools'), false);
});

test('backup validation rejects malformed and cross-world saves before merging', () => {
  const backup = {
    module: ID, version: 1, world: 'here',
    parties: { presets: [{ name: 'North', members: ['Actor.hero'] }] }, drafts: [],
  };
  assert.throws(() => parseBackup(JSON.stringify(backup), 'away'), /different world/);
  assert.throws(() => parseBackup(JSON.stringify({ ...backup, drafts: [{ name: 'Bad draft' }] }), 'here'), /invalid encounter/);
  const parsed = parseBackup(JSON.stringify(backup), 'here');
  assert.deepEqual(parsed.parties.presets[0].damage, []);
  const existing = [{ name: 'North', members: ['Actor.local'] }];
  assert.deepEqual(mergeNamed(existing, parsed.parties.presets), existing);
});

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

test('map preview flags bad anchors, places at the reviewed coordinates, and rejects new obstructions', async t => {
  const { args, calls } = await mockWorld(t, 14);
  await assert.rejects(previewPlacement(args.plan, args.index, { x: 10, y: 10 }), /outside/);
  const blocked = await previewPlacement(args.plan, args.index, { x: 120, y: 120 });
  assert.equal(blocked.blocked, true);
  const point = { x: 210, y: 310 };
  const preview = await previewPlacement(args.plan, args.index, point);
  assert.deepEqual(preview.markers, [{ x: 200, y: 300, width: 100, height: 100 }]);
  assert.deepEqual(calls, []);
  const tokens = canvas.scene.tokens.contents;
  await assert.rejects(deploy({ ...args, preview, confirm: async () => {
    tokens.push({ x: 200, y: 300, width: 1, height: 1, level: canvas.level });
    return true;
  } }), /previewed positions/);
  assert.deepEqual(calls, []);
  tokens.pop();
  assert.equal(await deploy({ ...args, preview }), true);
  const [token] = calls.find(([type]) => type === 'Token')[1];
  assert.deepEqual([token.x, token.y, token.level], [200, 300, 'upper']);
});

test('monster areas snap to the map grid and constrain preview, multi-cell tokens and deployment', async t => {
  const { args, calls } = await mockWorld(t, 14);
  const map = canvas.scene;
  map.dimensions.sceneRect = { x: 100, y: 100, width: 400, height: 400 };
  const area = monsterArea(map, { x: 480, y: 390 }, { x: 220, y: 210 });
  assert.deepEqual(area, { x: 200, y: 200, width: 300, height: 200 });
  assert.throws(() => monsterArea(map, { x: 90, y: 220 }, { x: 350, y: 310 }), /padding/);

  const spots = positions(map, [{ width: 1, height: 1 }, { width: 2, height: 2 }],
    { x: 355, y: 250 }, canvas.level, area);
  assert.deepEqual(spots, [{ x: 200, y: 200 }, { x: 300, y: 200 }]);
  const tight = { x: 200, y: 200, width: 100, height: 100 };
  assert.throws(() => positions(map, [{ width: 2, height: 1 }], tight, canvas.level, tight), /monster area/);
  await assert.rejects(previewPlacement(args.plan, args.index, { x: 180, y: 225 }, area), /marked monster area/);

  canvas.canvasCoordinatesFromClient = () => ({ x: NaN, y: NaN });
  const preview = await previewPlacement(args.plan, args.index, undefined, tight);
  assert.deepEqual(preview.markers, [{ x: 200, y: 200, width: 100, height: 100 }]);
  const tokens = map.tokens.contents;
  await assert.rejects(deploy({ ...args, preview, confirm: async () => {
    tokens.push({ x: 200, y: 200, width: 1, height: 1, level: canvas.level });
    return true;
  } }), /monster area/);
  assert.deepEqual(calls, []);
  tokens.pop();
  await deploy({ ...args, preview });
  const [token] = calls.find(([type]) => type === 'Token')[1];
  assert.deepEqual([token.x, token.y, token.level], [200, 200, 'upper']);
});

test('map markers move with the camera, and the two-corner picker remembers floor-specific areas', async t => {
  const { args } = await mockWorld(t, 14);
  const placement = await previewPlacement(args.plan, args.index, { x: 210, y: 310 });
  const listeners = new Map();
  const rect = { left: 10, top: 20, width: 1000, height: 800 };
  class Element extends EventTarget {
    style = {};
    children = [];
    classList = new Set();
    constructor() { super(); this.classList.remove = this.classList.delete; }
    setAttribute() {}
    append(child) { this.children.push(child); }
    remove() { this.removed = true; }
  }
  globalThis.document = {
    body: new Element(),
    getElementById: () => ({ getBoundingClientRect: () => rect }),
    createElement: () => new Element(),
  };
  globalThis.Hooks = { on: (hook, handler) => listeners.set(hook, handler), off: hook => listeners.delete(hook) };
  t.after(() => { delete globalThis.document; delete globalThis.Hooks; });
  const windowEvents = new EventTarget();
  window.addEventListener = (...params) => windowEvents.addEventListener(...params);
  let pan = 0;
  canvas.clientCoordinatesFromCanvas = ({ x, y }) => ({ x: x + pan, y });
  let picked;
  const view = new MapPreview(placement, args.plan, point => { picked = point; }, () => view.close());
  assert.equal(view.markers[0].style.left, '190px');
  pan = 40;
  listeners.get('canvasPan')();
  assert.equal(view.markers[0].style.left, '230px');
  view.pickPoint();
  view.element.dispatchEvent(Object.assign(new Event('click'), { clientX: 140, clientY: 210 }));
  assert.deepEqual(picked, { x: 140, y: 210 });
  assert.equal(view.element.classList.has('mk-picking'), false);
  canvas.level = { id: 'lower' };
  listeners.get('canvasPan')();
  assert.equal(view.element.removed, true);
  assert.equal(listeners.size, 0);

  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const storage = new Map();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true, value: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
  });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else delete globalThis.localStorage;
  });
  game.world = { id: 'preview-world' };
  game.user.id = 'gm';
  game.packs.contents = [];
  const { Builder } = await import('../scripts/main.mjs');
  const makeBuilder = () => new Builder({
    querySelector: () => ({}), querySelectorAll: () => [], setAttribute() {}, removeAttribute() {},
  });
  const builder = makeBuilder();
  await builder.act('init');
  await builder.act('set-area');
  const click = (element, clientX, clientY) =>
    element.dispatchEvent(Object.assign(new Event('click'), { clientX, clientY }));
  const picker = builder.areaView.element;
  click(picker, 210, 210);
  assert.equal(storage.size, 0);
  click(picker, 390, 390);
  const savedArea = { x: 200, y: 200, width: 200, height: 200 };
  assert.deepEqual(builder.areaView.placement.outline, savedArea);
  assert.equal(builder.areaView.outline.style.width, '200px');
  await builder.act('set-area');
  click(builder.areaView.element, 310, 310);
  windowEvents.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
  assert.deepEqual(builder.areaView.placement.outline, savedArea);
  builder.clearAreaView();
  const reopened = makeBuilder();
  await reopened.act('init');
  assert.deepEqual(reopened.areaView.placement.outline, savedArea);
  canvas.level = { id: 'elsewhere' };
  reopened.restoreArea();
  assert.equal(reopened.areaView, null);
});

test('tracker diagnostics identify missing, duplicate, nonfriendly and wrong-floor participants', async t => {
  await mockWorld(t, 14);
  const [hero] = canvas.scene.tokens.contents;
  canvas.scene.tokens.contents.push(
    { ...hero, id: 'hero-copy' },
    { ...hero, id: 'downstairs', actorId: 'below', level: 'lower' },
    { ...hero, id: 'enemy', actorId: 'unfriendly', disposition: -1 },
  );
  assert.deepEqual(trackerIssues([
    { id: 'Actor.hero', name: 'Hero' },
    { id: 'Actor.absent', name: 'Absent' },
    { id: 'Actor.below', name: 'Below' },
    { id: 'Actor.unfriendly', name: 'Unfriendly' },
  ]), [
    'Hero: multiple friendly tokens. Select one and refresh.',
    'Absent: no token on this scene.',
    'Below: token is on a different floor.',
    'Unfriendly: no friendly token on the viewed floor.',
  ]);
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

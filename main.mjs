import { ID, TYPES, partyBudget, rankName, eligible, row, generate, variants, assess } from './encounter.mjs';
import { checkGM, partyOptions, library, deploy, destination } from './foundry.mjs';

const esc = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const checked = state => state ? 'checked' : '';
const disabled = state => state ? 'disabled' : '';
const opt = (key, name, value) => `<option value="${esc(key)}" ${key === value ? 'selected' : ''}>${esc(name)}</option>`;
const tick = (field, value, label, active) =>
  `<label class="mk-tick"><input type="checkbox" data-field="${field}" value="${esc(value)}" ${checked(active)}>${esc(label)}</label>`;
const icon = name => `<i class="fa-solid fa-${name}" aria-hidden="true"></i>`;
const rankKey = x => x.rank + '-' + x.cost;
const describe = p => `Lv ${p.level} · ${p.name} · ${rankName(p)} · ${p.source}${p.folder ? ' / ' + p.folder : ''}`;
const cap = s => s[0].toUpperCase() + s.slice(1);

function affinityLine(p) {
  const values = [[-1, 'Weak', 'weak'], [1, 'Resist', 'resist'], [2, 'Immune', 'immune'], [3, 'Absorb', 'absorb']];
  return values.map(([value, name, cls]) => {
    const types = TYPES.filter(t => p.affinities[t] === value);
    return types.length ? `<span class="${cls}">${name} · ${types.join(', ')}</span>` : '';
  }).join('') || '<span>No special affinities recorded</span>';
}

function rosterCard(entry, i, p, source) {
  const skills = entry.skills.map((skill, n) => {
    const available = TYPES.filter(t => source.affinities[t] === 0 && (skill === t || !entry.skills.includes(t)));
    return `<select data-field="skill" data-skill="${n}" aria-label="Extra skill ${n + 1}">
      ${opt('hp', 'Improved HP', skill)}${available.map(t => opt(t, 'Immune · ' + t, skill)).join('')}</select>`;
  }).join('');
  const ranks = variants([source], true, 6);
  return `<article data-index="${i}">
    <div class="mk-line">
      <span class="mk-cost" title="Soldier cost">${entry.cost}</span>
      <div class="mk-grow">
        <strong>${esc(p.name)}</strong>
        <small>Lv ${p.level} · ${esc(cap(p.species))} · ${p.hp ?? '—'} HP · ${p.mp ?? '—'} MP · ${esc(source.source)}</small>
      </div>
      <select class="mk-rank" data-field="rank" aria-label="Rank" ${disabled(ranks.length === 1)}>
        ${ranks.map(r => opt(rankKey(r), rankName(r), rankKey(p))).join('')}
      </select>
      <button data-cmd="swap" title="Replace with another filtered NPC of equal cost" aria-label="Replace ${esc(p.name)}">${icon('shuffle')}</button>
      <button data-cmd="remove" title="Remove" aria-label="Remove ${esc(p.name)}">${icon('xmark')}</button>
    </div>
    <div class="mk-aff">${affinityLine(p)}</div>
    ${skills ? `<div class="mk-skills"><small>Rank skills</small>${skills}</div>` : ''}
  </article>`;
}

const defaults = () => ({
  difficulty: 'normal', style: 'mixed', promote: false, min: 5, max: 10, species: [], query: '',
  sources: ['world'], damage: [], hidden: true, tracker: false, party: [], name: '', plan: [],
});

export class Builder {
  constructor(root) {
    this.root = root;
    this.state = defaults();
    this.key = [ID, game.world.id, game.user.id].join('.');
    this.index = new Map();
    this.saved = [];
    try {
      const saved = JSON.parse(localStorage.getItem(this.key) || '[]');
      if (!Array.isArray(saved)) throw new Error('Invalid encounter list');
      this.saved = saved;
    } catch (error) {
      this.storageError = 'Local saves are unavailable. Check browser storage.';
      console.warn(ID, error);
    }
    this.people = partyOptions();
    this.state.party = this.people.initial;
    this.setLevels();
    root.onclick = e => {
      const button = e.target.closest('[data-cmd]');
      if (button && !this.busy) this.act(button.dataset.cmd, Number(button.closest('article')?.dataset.index));
    };
    root.onchange = e => {
      if (!this.busy && e.target.dataset.field) this.change(e.target);
    };
    root.oninput = e => {
      if (e.target.dataset.field === 'name') this.state.name = e.target.value;
      if (e.target.dataset.field === 'query') {
        this.state.query = e.target.value;
        this.catalog();
      }
    };
  }

  get participants() {
    const selected = this.state.party;
    const pcs = this.people.pcs.filter(p => selected.includes(p.id));
    const allies = this.people.allies.filter(p => selected.includes(p.id));
    return { pcs, allies, party: [...pcs, ...allies] };
  }

  get budget() {
    const { pcs, allies } = this.participants;
    return partyBudget(pcs, allies, this.state.difficulty);
  }

  setLevels() {
    const { pcs } = this.participants;
    this.state.min = Math.max(5, ...pcs.map(pc => pc.level));
    this.state.max = this.state.min + 5;
  }

  get matches() {
    return eligible(this.profiles || [], this.state);
  }

  async refresh(state) {
    const profiles = await library(state.sources);
    const people = partyOptions();
    const available = new Set([...people.pcs, ...people.allies].map(p => p.id));
    const missing = state.party.filter(id => !available.has(id));
    const index = new Map(profiles.map(p => [p.uuid, p]));
    const retained = state.plan.filter(e => index.has(e.uuid));
    const removed = state.plan.length - retained.length;
    const notices = [];
    if (missing.length) notices.push(missing.length + ' participant(s) unavailable.');
    if (removed) notices.push(removed + ' unavailable NPC(s) dropped from the draft.');
    this.people = people;
    this.state = { ...state, party: state.party.filter(id => available.has(id)), plan: retained };
    this.profiles = profiles;
    this.index = index;
    return notices.join(' ');
  }

  catalog() {
    const list = this.matches;
    const el = this.root.querySelector('[data-list]');
    el.innerHTML = list.map(p => opt(p.uuid, describe(p))).join('') || opt('', 'No NPCs match the filters');
    this.root.querySelector('[data-cmd="add"]').disabled = !list.length;
    this.root.querySelector('[data-count]').textContent = list.length + ' matching NPCs';
    const pool = variants(list, this.state.promote, 6);
    for (const button of this.root.querySelectorAll('[data-cmd="swap"]')) {
      const entry = this.state.plan[Number(button.closest('article').dataset.index)];
      button.disabled = !pool.some(x => x.cost === entry.cost && x.uuid !== entry.uuid);
    }
  }

  change(input) {
    const field = input.dataset.field;
    if (field === 'name' || field === 'query') return;
    const s = this.state;
    const entry = s.plan[Number(input.closest('article')?.dataset.index)];
    if (field === 'rank') {
      const options = variants([this.index.get(entry.uuid)], true, 6);
      Object.assign(entry, options.find(r => rankKey(r) === input.value));
    } else if (field === 'skill') {
      entry.skills[Number(input.dataset.skill)] = input.value;
    } else if (Array.isArray(s[field])) {
      const values = input.checked ? [...s[field], input.value] : s[field].filter(x => x !== input.value);
      if (field === 'sources') {
        this.act('sources', values);
        return;
      }
      s[field] = values;
      if (field === 'party') this.setLevels();
    } else {
      s[field] = input.type === 'checkbox' ? input.checked : input.type === 'number' ? Number(input.value) : input.value;
    }
    this.draw();
  }

  async act(cmd, arg) {
    if (this.busy) return;
    this.busy = true;
    this.root.inert = true;
    this.root.setAttribute('aria-busy', 'true');
    let message = '';
    try {
      checkGM();
      const s = this.state;
      const selected = this.root.querySelector('[data-saved]')?.value;
      switch (cmd) {
        case 'init':
        case 'refresh':
          message = await this.refresh(s) || this.storageError || '';
          break;
        case 'sources':
          message = await this.refresh({ ...s, sources: arg });
          break;
        case 'detect':
          this.people = partyOptions();
          s.party = this.people.initial;
          this.setLevels();
          break;
        case 'add': {
          const p = this.index.get(this.root.querySelector('[data-list]').value);
          if (p) s.plan.push(row(p));
          break;
        }
        case 'generate':
          s.plan = generate(this.matches, this.budget.target, s.style, s.promote);
          break;
        case 'swap': {
          const old = s.plan[arg];
          const choices = variants(this.matches, s.promote, old.cost).filter(x => x.cost === old.cost && x.uuid !== old.uuid);
          if (!choices.length) throw new Error('No other matching NPC of this cost. Broaden the filters.');
          s.plan[arg] = choices[Math.floor(Math.random() * choices.length)];
          break;
        }
        case 'remove': s.plan.splice(arg, 1); break;
        case 'clear': s.plan = []; break;
        case 'save': {
          const name = s.name.trim();
          if (!name || !s.plan.length) throw new Error('Give the encounter a name and add at least one enemy.');
          if (this.saved.some(d => d.name === name) && !await this.ask('Replace saved encounter?', esc(name))) break;
          const saved = [{ ...s, name }, ...this.saved.filter(d => d.name !== name)];
          localStorage.setItem(this.key, JSON.stringify(saved));
          this.saved = JSON.parse(JSON.stringify(saved));
          s.name = name;
          message = 'Saved in this browser for this world and GM.';
          break;
        }
        case 'load': {
          const draft = this.saved.find(d => d.name === selected);
          if (!draft) throw new Error('Select a saved encounter.');
          message = await this.refresh({ ...structuredClone(draft), hidden: true, tracker: false });
          break;
        }
        case 'delete': {
          if (!selected || !await this.ask('Delete saved encounter?', esc(selected))) break;
          const kept = this.saved.filter(d => d.name !== selected);
          localStorage.setItem(this.key, JSON.stringify(kept));
          this.saved = kept;
          break;
        }
        case 'deploy': {
          const { party } = this.participants;
          const live = partyOptions();
          const now = [...live.pcs, ...live.allies].filter(p => s.party.includes(p.id));
          const snapshot = ({ id, level, extra, tokenId }) => [id, level, extra, tokenId];
          if (JSON.stringify(now.map(snapshot)) !== JSON.stringify(party.map(snapshot))) {
            throw new Error('Party or scene changed. Refresh and review the roster.');
          }
          const report = assess(s.plan, this.index, this.budget, party, s.damage);
          if (report.spent !== this.budget.target) throw new Error('Match the target budget before placing tokens.');
          const placed = await deploy({
            plan: s.plan, index: this.index, party, hidden: s.hidden, tracker: s.tracker,
            confirm: (scene, copies) => this.ask('Deploy encounter?', `
              <p>Place <b>${s.plan.length} ${s.hidden ? 'hidden' : 'visible'} enemies</b> near the center of your view on <b>${esc(scene)}</b>?</p>
              <p>${report.foes.map(p => esc(p.name) + ' (' + rankName(p) + ')').join(', ')}</p>
              <p>${copies} new GM-only [MK] Actor copies will remain in the world. Check the positions for terrain and walls.</p>
              ${s.tracker ? `<p>Create an unstarted encounter with the enemies and ${party.map(p => esc(p.name)).join(', ')}. Project FU combatant hooks will run.</p>` : ''}
              ${report.warnings.map(w => `<p>${esc(w)}</p>`).join('')}`),
          });
          if (placed) message = 'Encounter placed' + (s.hidden ? ' with hidden enemies.' : '.') + ' Check positions before play.';
          break;
        }
      }
    } catch (error) {
      message = error.message;
      console.warn(ID, error);
    } finally {
      this.busy = false;
      this.root.inert = false;
      this.root.removeAttribute('aria-busy');
      this.draw(message);
    }
  }

  ask(title, content) {
    return foundry.applications.api.DialogV2.confirm({ window: { title }, content, rejectClose: false, defaultYes: false });
  }

  draw(message = '') {
    const s = this.state;
    const { party } = this.participants;
    let budget, report;
    try {
      budget = this.budget;
      report = assess(s.plan, this.index, budget, party, s.damage);
    } catch (error) {
      message ||= error.message;
    }
    const spent = report?.spent ?? s.plan.reduce((n, r) => n + r.cost, 0);
    const ready = !!report && spent === budget.target && spent > 0;
    const difference = (budget?.target ?? 0) - spent;
    const left = this.root.querySelector('aside')?.scrollTop ?? 0;
    const top = this.root.querySelector('.mk-roster')?.scrollTop ?? 0;
    const details = [...this.root.querySelectorAll('details')].map(d => d.open);
    const packs = game.packs.contents.filter(p => p.documentName === 'Actor');
    const species = [...new Set([...(this.profiles ?? []).map(p => p.species), ...s.species])].sort();
    const card = (r, i) => {
      const p = this.index.get(r.uuid);
      const foe = report?.foes[i];
      if (!foe) return `<article data-index="${i}" class="mk-line"><b class="mk-grow">${esc(p?.name ?? 'Unknown NPC')} · ${rankName(r)}</b>
        <button data-cmd="remove">Remove</button></article>`;
      return rosterCard(r, i, foe, p);
    };
    this.root.innerHTML = `
      <header class="mk-line">
        <div class="mk-grow"><span class="mk-caption">ENCOUNTER NAME</span>
          <input data-field="name" aria-label="Encounter name" maxlength="80" placeholder="Untitled encounter" value="${esc(s.name)}">
        </div>
        <button data-cmd="save" title="Save encounter in this browser" ${disabled(this.storageError)}>${icon('bookmark')} Save</button>
        <select data-saved aria-label="Saved encounters">${opt('', 'Saved encounters…', '')}${this.saved.map(d => opt(d.name, d.name, s.name)).join('')}</select>
        <button data-cmd="load" ${disabled(!this.saved.length)}>Load</button>
        <button data-cmd="delete" title="Delete saved encounter" aria-label="Delete saved encounter" ${disabled(!this.saved.length)}>${icon('trash-can')}</button>
      </header>
      <div class="mk-columns">
        <aside>
          <div class="mk-line"><b class="mk-grow">Party</b><button data-cmd="detect" title="Use selected PCs, scene PCs or player-owned PCs">${icon('users')} Detect</button></div>
          <div class="mk-party">${this.people.pcs.map(p => tick('party', p.id, p.name + ' · Lv ' + p.level, s.party.includes(p.id))).join('') || '<small>No PC Actors found.</small>'}
            ${this.people.allies.map(p => tick('party', p.id, p.name + ' · Ally', s.party.includes(p.id))).join('')}</div>
          <div class="mk-divider"></div>
          <label>Difficulty<select data-field="difficulty">
            ${['easy', 'normal', 'hard'].map((d, i) => opt(d, cap(d) + ['  (−1)', '  (equal)', '  (+1)'][i], s.difficulty)).join('')}
          </select></label>
          <label>Composition<select data-field="style">
            ${[['mixed', 'Mixed group'], ['soldiers', 'Soldiers only'], ['boss', 'Boss + Soldiers'], ['solo', 'Solo Champion']].map(([key, name]) => opt(key, name, s.style)).join('')}
          </select></label>
          <div class="mk-line">
            <label>Min level<input data-field="min" type="number" min="5" max="60" value="${s.min}"></label>
            <label>Max level<input data-field="max" type="number" min="5" max="60" value="${s.max}"></label>
          </div>
          ${tick('promote', 'on', 'Allow Soldier promotions', s.promote)}
          <div class="mk-divider"></div>
          <div class="mk-line"><b class="mk-grow">NPC library</b><button data-cmd="refresh" title="Refresh participants and NPC sources" aria-label="Refresh">${icon('rotate')}</button></div>
          <details><summary>Sources · ${s.sources.length}</summary>
            ${tick('sources', 'world', 'World Actors', s.sources.includes('world'))}
            ${packs.map(p => tick('sources', p.collection, p.title, s.sources.includes(p.collection))).join('')}
          </details>
          <details><summary>Species · ${s.species.length || 'Any'}</summary>
            ${species.map(t => tick('species', t, cap(t), s.species.includes(t))).join('') || '<small>Select a source first.</small>'}
          </details>
          <details><summary>Party damage · ${s.damage.length || 'Unknown'}</summary>
            ${TYPES.map(t => tick('damage', t, cap(t), s.damage.includes(t))).join('')}
          </details>
          <input data-field="query" type="search" aria-label="Search enemies" placeholder="Name, trait or folder…" value="${esc(s.query)}">
          <small data-count></small>
        </aside>

        <section class="mk-main">
          <div class="mk-summary">
            <div><small>Party level</small><strong>${budget?.level ?? '—'}</strong></div>
            <div><small>Friendly turns</small><strong>${report?.friendly ?? '—'}</strong></div>
            <div><small>Enemy turns</small><strong>${report?.turns ?? '—'}</strong></div>
            <div><small>Soldier budget</small><strong class="${ready ? 'mk-good' : 'mk-gold'}">${spent} / ${budget?.target ?? '—'}</strong></div>
          </div>
          <div class="mk-line">
            <select class="mk-grow" data-list aria-label="Available NPCs"></select>
            <button data-cmd="add">${icon('plus')} Add</button>
            <button class="mk-primary" data-cmd="generate" ${disabled(!budget)}>${icon('dice')} ${s.plan.length ? 'Reroll all' : 'Generate'}</button>
          </div>
          <div class="mk-line mk-subhead"><b class="mk-grow">Opposition · ${s.plan.length}</b>
            <small>${ready ? 'Budget matched' : budget ? Math.abs(difference) + (difference < 0 ? ' over budget' : ' remaining') : 'No party'}</small>
            <button data-cmd="clear" ${disabled(!s.plan.length)}>Clear</button>
          </div>
          <div class="mk-roster">
            ${s.plan.map(card).join('') || `<div class="mk-empty">${icon('chess-rook')}<b>Build your opposition</b>
            <span>Generate a group from the filtered library or add individual NPCs.</span>
            <small>Try a Normal encounter with enemies at party level.</small></div>`}
          </div>
          ${report?.warnings.length ? `<div class="mk-notes">${report.warnings.map(w => `<div>${icon('triangle-exclamation')} ${esc(w)}</div>`).join('')}</div>` : ''}
        </section>
      </div>
      ${message ? `<div class="mk-message" role="status">${esc(message)}</div>` : ''}
      <footer class="mk-line">
        ${tick('hidden', 'on', 'Hidden enemies', s.hidden)}
        ${tick('tracker', 'on', 'Prepare tracker', s.tracker)}
        <small class="mk-grow">${esc(destination())}</small>
        <button data-cmd="deploy" class="mk-primary" ${disabled(!ready)}>${icon('map-pin')} Review &amp; place</button>
      </footer>`;
    this.catalog();
    this.root.querySelectorAll('details').forEach((el, i) => { el.open = !!details[i]; });
    this.root.querySelector('aside').scrollTop = left;
    this.root.querySelector('.mk-roster').scrollTop = top;
  }
}

class EncounterWindow extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: ID, classes: ['mk-fu-window'],
    position: { width: 940, height: 730 },
    window: { title: 'MK · Encounter Builder', icon: 'fa-solid fa-dice', resizable: true },
  };

  async _renderHTML() {
    checkGM();
    if (!this.builder) {
      this.builder = new Builder(document.createElement('div'));
      this.builder.root.className = 'mk-fu';
      await this.builder.act('init');
    }
    return this.builder.root;
  }

  _replaceHTML(result, content) {
    content.replaceChildren(result);
  }
}

let app;
function openBuilder() {
  checkGM();
  if (!app?.rendered) {
    app = new EncounterWindow();
    return app.render({ force: true });
  }
  app.maximize();
  app.bringToFront();
}

Hooks.once('init', () => {
  game.modules.get(ID).api = { open: openBuilder };
});

Hooks.on('projectfu.getSystemControlTools', tools => {
  if (game.user.isGM) tools.push({ name: 'Encounter Builder', icon: 'fa-solid fa-dice', onClick: openBuilder });
});

Hooks.on('renderActorDirectory', (_app, html) => {
  if (!game.user.isGM) return;
  const header = (html[0] ?? html).querySelector('.directory-header');
  if (!header || header.querySelector('.mk-fu-open')) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'mk-fu-open';
  button.textContent = 'Encounter Builder';
  button.onclick = openBuilder;
  header.append(button);
});

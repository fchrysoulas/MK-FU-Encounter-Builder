import { ID, TYPES, partyBudget, rankName, eligible, row, generate, variants, assess } from './encounter.mjs';
import {
  checkGM, partyOptions, library, deploy, destination, monsterArea, placementContext,
  previewPlacement, previewIsCurrent, trackerIssues,
} from './foundry.mjs';
import { MapPreview } from './preview.mjs';
import { mergeNamed, parseBackup, partyPreferences, readPartyStore } from './saves.mjs';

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

const lockButton = entry => `<button data-cmd="lock" title="${entry.locked ? 'Unlock enemy' : 'Lock enemy'}"
  aria-label="Lock enemy for rerolls" aria-pressed="${!!entry.locked}">${icon(entry.locked ? 'lock' : 'lock-open')}</button>`;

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
      ${lockButton(entry)}
      <button data-cmd="swap" title="Replace with another filtered NPC of equal cost" aria-label="Replace ${esc(p.name)}">${icon('shuffle')}</button>
      <button data-cmd="remove" title="Remove" aria-label="Remove ${esc(p.name)}">${icon('xmark')}</button>
    </div>
    <div class="mk-aff">${affinityLine(p)}</div>
    ${skills ? `<div class="mk-skills"><small>Rank skills</small>${skills}</div>` : ''}
  </article>`;
}

const defaults = () => ({
  difficulty: 'normal', style: 'mixed', promote: false, min: 5, max: 10, species: [], query: '',
  sources: ['world'], damage: [], hidden: true, tracker: false, preferVariety: false, party: [], name: '', plan: [],
});

export class Builder {
  constructor(root) {
    this.root = root;
    this.state = defaults();
    this.key = [ID, game.world.id, game.user.id].join('.');
    this.partyKey = this.key + '.parties';
    this.index = new Map();
    this.saved = [];
    try {
      this.saved = this.readDrafts();
    } catch (error) {
      this.storageError = 'Local saves are unavailable. Check browser storage.';
      console.warn(ID, error);
    }
    this.people = partyOptions();
    this.partyPresets = [];
    this.partyName = '';
    this.state.party = this.people.initial;
    try {
      const { presets, selection } = readPartyStore(localStorage, this.partyKey);
      this.partyPresets = presets;
      if (selection) {
        this.partyName = presets.some(p => p.name === selection.name) ? selection.name : '';
        this.state.party = selection.members;
        Object.assign(this.state, partyPreferences(selection));
      }
    } catch (error) {
      this.partyStorageError = 'Saved parties are unavailable. Check browser storage.';
      console.warn(ID, error);
    }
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

  readDrafts() {
    const saved = JSON.parse(localStorage.getItem(this.key) ?? '[]');
    if (!Array.isArray(saved)) throw new Error('Invalid encounter list');
    return saved;
  }

  savePartySelection(name = '', updatePresets = presets => presets) {
    try {
      const presets = updatePresets(readPartyStore(localStorage, this.partyKey).presets);
      const selection = {
        name: presets.some(p => p.name === name) ? name : '', members: this.state.party, ...partyPreferences(this.state),
      };
      localStorage.setItem(this.partyKey, JSON.stringify({ presets, selection }));
      this.partyPresets = presets;
      this.partyName = selection.name;
      this.partyStorageError = '';
    } catch (error) {
      throw new Error('Could not save parties in this browser.', { cause: error });
    }
  }

  clearPreview() {
    this.mapPreview?.close();
    this.mapPreview = null;
  }

  clearAreaView() {
    this.areaView?.close();
    this.areaView = null;
    this.areaPicking = false;
  }

  areaKey({ scene, levelId }) {
    return `${this.key}.monster-area.${scene.id}.${levelId ?? 'scene'}`;
  }

  showArea(context, outline) {
    this.clearAreaView();
    this.areaView = new MapPreview({ ...context, outline, markers: [] }, null, null, () => {
      this.clearAreaView();
      if (!this.busy && !this.closed) this.draw();
    });
  }

  restoreArea() {
    const context = placementContext();
    if (previewIsCurrent(this.areaView?.placement)) return;
    this.clearAreaView();
    if (!context) return;
    try {
      const area = JSON.parse(localStorage.getItem(this.areaKey(context)) ?? 'null');
      if (area && [area.x, area.y, area.width, area.height].every(Number.isFinite) &&
          area.width > 0 && area.height > 0) this.showArea(context, area);
    } catch (error) {
      console.warn(ID, error);
    }
  }

  async importBackup(file) {
    const backup = parseBackup(await file.text(), game.world.id);
    const current = readPartyStore(localStorage, this.partyKey);
    const drafts = this.readDrafts();
    const nextDrafts = mergeNamed(drafts, backup.drafts);
    const presets = mergeNamed(current.presets, backup.parties.presets);
    const selection = current.selection ?? backup.parties.selection;
    if (!current.selection && selection && current.presets.some(p => p.name === selection.name)) selection.name = '';
    const storedDrafts = localStorage.getItem(this.key);
    localStorage.setItem(this.key, JSON.stringify(nextDrafts));
    try {
      localStorage.setItem(this.partyKey, JSON.stringify({ presets, selection }));
    } catch (error) {
      if (storedDrafts == null) localStorage.removeItem(this.key);
      else localStorage.setItem(this.key, storedDrafts);
      throw error;
    }
    this.saved = nextDrafts;
    this.partyPresets = presets;
    if (!current.selection && selection) {
      this.state.party = selection.members;
      this.partyName = presets.some(p => p.name === selection.name) ? selection.name : '';
      Object.assign(this.state, partyPreferences(selection));
      this.setLevels();
    }
    return `Imported ${presets.length - current.presets.length} parties and ${nextDrafts.length - drafts.length} drafts. Existing names kept.`;
  }

  get matches() {
    return eligible(this.profiles || [], this.state);
  }

  async refresh(state) {
    const profiles = await library(state.sources);
    const index = new Map(profiles.map(p => [p.uuid, p]));
    const retained = state.plan.filter(e => index.has(e.uuid));
    const removed = state.plan.length - retained.length;
    this.people = partyOptions();
    this.state = { ...state, plan: retained };
    this.profiles = profiles;
    this.index = index;
    return removed ? removed + ' unavailable NPC(s) dropped from the draft.' : '';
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
      button.disabled = entry.locked || !pool.some(x => x.cost === entry.cost && x.uuid !== entry.uuid);
    }
  }

  change(input) {
    const field = input.dataset.field;
    if (field === 'name' || field === 'query') return;
    const s = this.state;
    if (field === 'party-preset') return this.act('select-party', input.value);
    if (field === 'import-file') return input.files[0] && this.act('import', input.files[0]);
    if (field === 'difficulty') return this.act('party-preference', { difficulty: input.value });
    const entry = s.plan[Number(input.closest('article')?.dataset.index)];
    if (field === 'rank') {
      const options = variants([this.index.get(entry.uuid)], true, 6);
      Object.assign(entry, options.find(r => rankKey(r) === input.value));
    } else if (field === 'skill') {
      entry.skills[Number(input.dataset.skill)] = input.value;
    } else if (Array.isArray(s[field])) {
      const values = input.checked ? [...s[field], input.value] : s[field].filter(x => x !== input.value);
      if (field === 'party') return this.act('set-party', values);
      if (field === 'damage') return this.act('party-preference', { damage: values });
      if (field === 'sources') {
        this.act('sources', values);
        return;
      }
      s[field] = values;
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
          this.restoreArea();
          // Also load the current library and party on first open.
        case 'refresh':
          message = await this.refresh(s) || this.storageError || this.partyStorageError || '';
          break;
        case 'sources':
          message = await this.refresh({ ...s, sources: arg });
          break;
        case 'detect':
          this.people = partyOptions();
          s.party = this.people.initial;
          this.partyName = '';
          this.setLevels();
          this.savePartySelection();
          break;
        case 'set-party':
          s.party = arg;
          this.partyName = '';
          this.setLevels();
          this.savePartySelection();
          break;
        case 'party-preference':
          Object.assign(s, arg);
          this.partyName = '';
          this.savePartySelection();
          break;
        case 'select-party': {
          const preset = readPartyStore(localStorage, this.partyKey).presets.find(p => p.name === arg);
          this.people = partyOptions();
          s.party = preset ? [...preset.members] : s.party;
          if (preset) Object.assign(s, partyPreferences(preset));
          this.partyName = preset?.name ?? '';
          this.setLevels();
          this.savePartySelection(this.partyName);
          break;
        }
        case 'save-party': {
          if (!s.party.length) throw new Error('Select participants before saving a party.');
          const name = await foundry.applications.api.DialogV2.prompt({
            window: { title: 'Save party' },
            content: `<label>Party name <input name="name" maxlength="80" required autofocus value="${esc(this.partyName)}"></label>`,
            ok: { label: 'Save', callback: (_event, button) => button.form.elements.namedItem('name').value.trim() },
            rejectClose: false,
          });
          if (name == null) break;
          if (!name) throw new Error('Enter a party name.');
          const exists = readPartyStore(localStorage, this.partyKey).presets.some(p => p.name === name);
          if (exists && !await this.ask('Replace saved party?', esc(name))) break;
          this.savePartySelection(name, presets => [
            ...presets.filter(p => p.name !== name), { name, members: [...s.party], ...partyPreferences(s) },
          ]);
          message = 'Party saved in this browser.';
          break;
        }
        case 'delete-party': {
          const name = this.partyName;
          if (!name || !await this.ask('Delete saved party?', esc(name))) break;
          this.savePartySelection('', presets => presets.filter(p => p.name !== name));
          break;
        }
        case 'add': {
          const p = this.index.get(this.root.querySelector('[data-list]').value);
          if (p) s.plan.push(row(p));
          break;
        }
        case 'generate':
          s.plan = generate(this.matches, this.budget.target, s.style, s.promote, Math.random, {
            locked: s.plan.filter(e => e.locked), preferVariety: s.preferVariety,
          });
          break;
        case 'lock':
          s.plan[arg].locked = !s.plan[arg].locked;
          break;
        case 'swap': {
          const old = s.plan[arg];
          if (old.locked) break;
          let choices = variants(this.matches, s.promote, old.cost).filter(x => x.cost === old.cost && x.uuid !== old.uuid);
          if (!choices.length) throw new Error('No other matching NPC of this cost. Broaden the filters.');
          if (s.preferVariety) {
            const used = new Set(s.plan.map(e => e.uuid));
            const unused = choices.filter(e => !used.has(e.uuid));
            if (unused.length) choices = unused;
          }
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
          message = await this.refresh({ ...defaults(), ...structuredClone(draft), hidden: true, tracker: false });
          this.partyName = '';
          this.savePartySelection();
          break;
        }
        case 'delete': {
          if (!selected || !await this.ask('Delete saved encounter?', esc(selected))) break;
          const kept = this.saved.filter(d => d.name !== selected);
          localStorage.setItem(this.key, JSON.stringify(kept));
          this.saved = kept;
          break;
        }
        case 'export': {
          const data = {
            module: ID, version: 1, world: game.world.id,
            parties: readPartyStore(localStorage, this.partyKey), drafts: this.readDrafts(),
          };
          const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
          const link = this.root.ownerDocument.createElement('a');
          link.href = url;
          link.download = ID + '-backup.json';
          link.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          message = 'Party and encounter backup exported.';
          break;
        }
        case 'import':
          message = await this.importBackup(arg);
          break;
        case 'set-area': {
          const context = placementContext();
          if (!context) throw new Error('View the intended scene and floor first.');
          this.clearPreview();
          const outline = previewIsCurrent(this.areaView?.placement) ? this.areaView.placement.outline : null;
          this.showArea(context, outline);
          this.areaPicking = true;
          this.areaView.pickArea(
            (first, second) => this.act('save-area', { context, first, second }),
            () => this.draw('Click the opposite corner of the monster area.'),
            () => {
              this.areaPicking = false;
              if (!outline) this.clearAreaView();
              this.draw('Cancelled. The monster area was not changed.');
            },
          );
          message = 'Click two opposite corners of the monster area. Press Escape to cancel.';
          break;
        }
        case 'save-area': {
          this.areaPicking = false;
          const { context, first, second } = arg;
          if (!previewIsCurrent(context)) throw new Error('The scene or floor changed. Set the area again.');
          const area = monsterArea(context.scene, first, second);
          this.showArea(context, area);
          message = 'Monster area set. Use Preview placement to arrange the creatures inside it.';
          try {
            localStorage.setItem(this.areaKey(context), JSON.stringify(area));
          } catch (error) {
            console.warn(ID, error);
            message = 'Monster area set for this session, but browser storage is unavailable.';
          }
          break;
        }
        case 'preview': {
          const view = this.areaView?.placement;
          if (this.areaPicking || !previewIsCurrent(view) || !view.outline) {
            throw new Error('Set the monster area on this scene first.');
          }
          const placement = await previewPlacement(s.plan, this.index, arg, view.outline);
          if (this.closed) break;
          this.clearPreview();
          this.mapPreview = new MapPreview(placement, s.plan, point => this.act('preview', point), () => {
            this.clearPreview();
            if (!this.busy) this.draw('Scene or level changed. Preview placement again.');
          });
          message = placement.blocked
            ? 'The chosen spot is occupied or too close to the area edge. Preview shows the nearest fit inside it.'
            : 'Preview only. Check the marked positions for walls and terrain before confirming.';
          break;
        }
        case 'clear-preview':
          this.clearPreview();
          break;
        case 'move-preview':
          this.mapPreview?.pickPoint();
          message = 'Click inside the monster area to move the preview. Press Escape to cancel picking.';
          break;
        case 'deploy': {
          const { party } = this.participants;
          const preview = this.mapPreview?.placement;
          if (!previewIsCurrent(preview, s.plan) || !preview.area || preview.area !== this.areaView?.placement.outline) {
            throw new Error('Preview placement inside the current monster area first.');
          }
          this.mapPreview.cancelPicking();
          if (s.tracker && party.length !== s.party.length) throw new Error('Remove unavailable participants or disable tracker setup.');
          const live = partyOptions();
          const now = [...live.pcs, ...live.allies].filter(p => s.party.includes(p.id));
          const snapshot = ({ id, level, extra, tokenId }) => [id, level, extra, tokenId];
          if (JSON.stringify(now.map(snapshot)) !== JSON.stringify(party.map(snapshot))) {
            throw new Error('Party or scene changed. Refresh and review the roster.');
          }
          const report = assess(s.plan, this.index, this.budget, party, s.damage);
          if (report.spent !== this.budget.target) throw new Error('Match the target budget before placing tokens.');
          const placed = await deploy({
            plan: s.plan, index: this.index, party, hidden: s.hidden, tracker: s.tracker, preview,
            confirm: (scene, copies) => this.ask('Deploy encounter?', `
              <p>Place <b>${s.plan.length} ${s.hidden ? 'hidden' : 'visible'} enemies</b> at the previewed positions on <b>${esc(scene)}</b>?</p>
              <ol>${report.foes.map(p => `<li>${esc(p.name)} (${rankName(p)})</li>`).join('')}</ol>
              <p>${copies} new GM-only [MK] Actor copies will remain in the world. Check the positions for terrain and walls.</p>
              ${s.tracker ? `<p>Create an unstarted encounter with the enemies and ${party.map(p => esc(p.name)).join(', ')}. Project FU combatant hooks will run.</p>` : ''}
              ${report.warnings.map(w => `<p>${esc(w)}</p>`).join('')}`),
          });
          if (placed) {
            this.clearPreview();
            message = 'Encounter placed' + (s.hidden ? ' with hidden enemies.' : '.') + ' Check positions before play.';
          }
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
      if (!this.closed) this.draw(message);
    }
  }

  ask(title, content) {
    return foundry.applications.api.DialogV2.confirm({ window: { title }, content, rejectClose: false, defaultYes: false });
  }

  draw(message = '') {
    const s = this.state;
    const view = this.areaView?.placement;
    const area = previewIsCurrent(view) ? view.outline : null;
    if (this.mapPreview && (!previewIsCurrent(this.mapPreview.placement, s.plan) ||
        this.mapPreview.placement.area !== area)) this.clearPreview();
    const { party } = this.participants;
    const available = new Set(party.map(p => p.id));
    const unavailable = s.party.filter(id => !available.has(id));
    const trackerBlocks = s.tracker
      ? [...trackerIssues(party), ...unavailable.map(id => 'Unavailable participant: ' + id)]
      : [];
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
        ${lockButton(r)}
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
          <div class="mk-line">
            <select class="mk-grow" data-field="party-preset" aria-label="Saved parties">
              ${opt('', 'Current selection', this.partyName)}
              ${this.partyPresets.map(p => opt(p.name, p.name, this.partyName)).join('')}
            </select>
            <button data-cmd="save-party" title="Save party" aria-label="Save party" ${disabled(!s.party.length)}>${icon('floppy-disk')}</button>
            <button data-cmd="delete-party" title="Delete saved party" aria-label="Delete saved party" ${disabled(!this.partyName)}>${icon('trash-can')}</button>
          </div>
          <div class="mk-party">${this.people.pcs.map(p => tick('party', p.id, p.name + ' · Lv ' + p.level, s.party.includes(p.id))).join('') || '<small>No PC Actors found.</small>'}
            ${this.people.allies.map(p => tick('party', p.id, p.name + ' · Ally', s.party.includes(p.id))).join('')}
            ${unavailable.map(id => tick('party', id, 'Unavailable · ' + id, true)).join('')}</div>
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
          ${tick('preferVariety', 'on', 'Prefer different enemies', s.preferVariety)}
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
          <details>
            <summary>Backups</summary>
            <div class="mk-line">
              <button data-cmd="export">Export JSON</button>
              <label class="mk-backup-import">Import JSON<input data-field="import-file" type="file" accept=".json,application/json"></label>
            </div>
          </details>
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
            <button class="mk-primary" data-cmd="generate" ${disabled(!budget)}>${icon('dice')}
              ${s.plan.some(e => e.locked) ? 'Reroll unlocked' : s.plan.length ? 'Reroll all' : 'Generate'}</button>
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
          ${trackerBlocks.length ? `<div class="mk-notes"><b>Tracker setup blocked</b>
            ${trackerBlocks.map(issue => `<div>${esc(issue)}</div>`).join('')}</div>` : ''}
        </section>
      </div>
      ${message ? `<div class="mk-message" role="status">${esc(message)}</div>` : ''}
      <footer class="mk-line">
        ${tick('hidden', 'on', 'Hidden enemies', s.hidden)}
        ${tick('tracker', 'on', 'Prepare tracker', s.tracker)}
        <small class="mk-grow">${esc(destination())}</small>
        <button data-cmd="set-area" ${disabled(!placementContext())}>${icon('vector-square')} ${area ? 'Redraw area' : 'Set monster area'}</button>
        ${this.mapPreview
          ? `<button data-cmd="move-preview">Move preview</button>
             <button data-cmd="clear-preview" title="Clear preview" aria-label="Clear preview">${icon('xmark')}</button>`
          : `<button data-cmd="preview" ${disabled(!area || this.areaPicking || !s.plan.length)}>${icon('map-pin')} Preview placement</button>`}
        <button data-cmd="deploy" class="mk-primary" ${disabled(!ready || !this.mapPreview || trackerBlocks.length)}>Review &amp; place</button>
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

  _onClose(options) {
    if (this.builder) {
      this.builder.closed = true;
      this.builder.clearPreview();
      this.builder.clearAreaView();
    }
    return super._onClose(options);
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

Hooks.on('canvasReady', () => {
  const builder = app?.builder;
  if (!builder || builder.closed) return;
  builder.restoreArea();
  if (!builder.busy) builder.draw();
});

Hooks.on('renderActorDirectory', (_app, html) => {
  if (!game.user.isGM || game.system.id !== 'projectfu') return;
  const directory = html[0] ?? html;
  if (directory.querySelector('.mk-fu-open')) return;
  const header = directory.querySelector('.directory-header, [data-application-part="header"]');
  const button = directory.ownerDocument.createElement('button');
  button.type = 'button';
  button.className = 'mk-fu-open';
  button.innerHTML = icon('dice') + ' Encounter Builder';
  button.onclick = openBuilder;
  if (header) header.after(button);
  else directory.prepend(button);
});

// Pure encounter math. Core 1.1, pp. 63, 292–300, 306, 308.
export const ID = 'mk-fu-encounter-builder';
export const TYPES = ['physical', 'air', 'bolt', 'dark', 'earth', 'fire', 'ice', 'light', 'poison'];

export function partyBudget(pcs, allies, difficulty) {
  if (!pcs.length || pcs.some(pc => !Number.isInteger(pc.level) || pc.level < 5 || pc.level > 50)) {
    throw new Error('Choose at least one PC with a valid level (5–50).');
  }
  const offset = { easy: -1, normal: 0, hard: 1 }[difficulty];
  if (!Number.isInteger(offset)) throw new Error('Choose a difficulty.');
  const size = pcs.length + allies.length;
  return { size, level: Math.max(...pcs.map(pc => pc.level)), target: size + offset };
}

export function profile(actor) {
  if (actor.type !== 'npc' || actor.flags?.[ID]?.copy) return null;
  const s = actor.system;
  const rank = s.rank?.value;
  const cost = rank === 'soldier' ? 1 : rank === 'elite' ? 2 :
    rank === 'champion' ? s.rank.replacedSoldiers : 0;
  const level = s.level?.value;
  if (!Number.isInteger(cost) || cost < 1 || cost > 6 ||
      !Number.isInteger(level) || level < 5 || level > 60) return null;
  const affinities = Object.fromEntries(TYPES.map(type => {
    const value = s.affinities?.[type];
    return [type, value?.current ?? value?.base ?? null];
  }));
  return {
    uuid: actor.uuid, name: actor.name, level, rank, cost, affinities,
    species: s.species?.value || 'unknown', traits: s.traits?.value || '',
    folder: actor.folder?.name || '', extra: s.bonuses?.turns ?? 0,
    hp: s.resources?.hp?.max, mp: s.resources?.mp?.max,
    currentHp: s.resources?.hp?.value, currentMp: s.resources?.mp?.value,
    special: !!(s.multipart?.value || s.phases?.value > 1 || s.villain?.value),
  };
}

export function eligible(list, { min, max, species, query }) {
  const words = query.toLowerCase().trim().split(/\s+/);
  return list.filter(p => p.level >= min && p.level <= max &&
    (!species.length || species.includes(p.species)) &&
    words.every(word => [p.name, p.folder, p.traits, p.species].some(s => s.toLowerCase().includes(word))));
}

export function rankName({ rank, cost }) {
  return rank === 'champion' ? 'Champion ' + cost : rank === 'elite' ? 'Elite' : 'Soldier';
}

export function skillCount(p, rank, cost) {
  if (p.rank === rank && p.cost === cost) return 0;
  if (p.rank !== 'soldier') throw new Error('Only Soldiers can be promoted.');
  if (rank === 'elite' && cost === 2) return 1;
  if (rank === 'champion' && Number.isInteger(cost) && cost >= 1 && cost <= 6) return cost;
  throw new Error('Invalid rank or Champion size.');
}

// Plans refer to source UUIDs. No Actor data is serialized.
export function row(p, rank = p.rank, cost = p.cost) {
  const count = skillCount(p, rank, cost);
  return { uuid: p.uuid, rank, cost, skills: Array(count).fill('hp') };
}

function canPromote(p) {
  return p.rank === 'soldier' && Number.isFinite(p.hp) && p.hp > 0 && Number.isFinite(p.mp);
}

export function variants(list, promote, limit) {
  const options = [];
  for (const p of list) {
    if (p.cost <= limit) options.push(row(p));
    if (promote && limit >= 2 && canPromote(p)) {
      options.push(row(p, 'elite', 2));
      for (let n = 2; n <= Math.min(limit, 6); n++) options.push(row(p, 'champion', n));
    }
  }
  return options;
}

const pick = (list, rng) => list[Math.floor(rng() * list.length)];

export function generate(list, target, style, promote, rng = Math.random) {
  if (!Number.isInteger(target) || target < 1) throw new Error('This budget has no enemy turns. Choose another difficulty.');
  const pool = variants(list, promote, target);
  const soldiers = pool.filter(x => x.rank === 'soldier');
  const fill = n => Array.from({ length: n }, () => ({ ...pick(soldiers, rng) }));
  if (style === 'soldiers' && soldiers.length) return fill(target);
  if (style === 'solo') {
    const solo = pool.filter(x => x.rank === 'champion' && x.cost === target);
    if (solo.length) return [pick(solo, rng)];
  }
  if (style === 'boss' && soldiers.length) {
    const leads = pool.filter(x => x.rank !== 'soldier' && x.cost < target);
    if (leads.length) {
      const lead = pick(leads, rng);
      return [lead, ...fill(target - lead.cost)];
    }
  }
  if (style === 'mixed') {
    // Work backwards from reachable totals so sparse libraries cannot strand the last turn.
    const costs = [...new Set(pool.map(x => x.cost))];
    const possible = [true];
    for (let n = 1; n <= target; n++) possible[n] = costs.some(c => possible[n - c]);
    if (possible[target]) {
      const rows = [];
      for (let n = target; n > 0;) {
        const choices = pool.filter(x => possible[n - x.cost] && (rows.length === 0 || x.rank !== 'champion'));
        const options = choices.length ? choices : pool.filter(x => possible[n - x.cost]);
        const native = options.filter(x => !x.skills.length);
        const chosen = pick(native.length && rng() < 0.7 ? native : options, rng);
        rows.push({ ...chosen, skills: [...chosen.skills] });
        n -= chosen.cost;
      }
      return rows;
    }
  }
  throw new Error('No exact match. Broaden the filters, change composition or enable Soldier promotions (Champion limit 6).');
}

export function reviewRow(p, entry) {
  if (!p || p.uuid !== entry.uuid) throw new Error('NPC unavailable. Refresh the library or remove this entry.');
  const { rank, cost, skills } = entry;
  const count = skillCount(p, rank, cost);
  if (!Array.isArray(skills) || skills.length !== count) throw new Error('Rank skills need review.');
  if (count && !canPromote(p)) {
    throw new Error('Promotion requires standard HP and MP. Remove this special NPC and choose another.');
  }
  const affinities = { ...p.affinities };
  let bonus = 0;
  for (const skill of skills) {
    if (skill === 'hp') bonus += 10;
    else if (TYPES.includes(skill) && affinities[skill] === 0) affinities[skill] = 2;
    else throw new Error('Choose a different neutral damage type for each immunity.');
  }
  return {
    ...p, rank, cost, affinities, bonus,
    hp: count ? (p.hp + bonus) * cost : p.hp,
    mp: count && rank === 'champion' ? p.mp * 2 : p.mp,
  };
}

export function assess(plan, index, budget, party, damage) {
  const foes = plan.map(entry => reviewRow(index.get(entry.uuid), entry));
  const warnings = new Set();
  const spent = foes.reduce((sum, p) => sum + p.cost, 0);
  const turns = spent + foes.reduce((sum, p) => sum + p.extra, 0);
  const friendly = budget.size + party.reduce((sum, p) => sum + (p.extra ?? 0), 0);
  if (foes.length && Math.abs(turns - friendly) >= 2) warnings.add('Turn gap of two or more. Revisit the roster or turn bonuses.');
  if (foes.length === 1 && foes[0].rank === 'champion') warnings.add('Solo Champion keeps all its turns. Consider a Normal budget.');
  for (const p of foes) {
    const diff = p.level - budget.level;
    if (diff < 0) warnings.add(p.name + ' is below party level.');
    if (diff > 5) warnings.add(p.name + (diff > 10 ? ' is 11+ levels higher. Likely too strong.' : ' is a significant threat (+6 to +10).'));
    if (p.special) warnings.add('Check Villain, phase and multipart rules before play.');
    if (damage.length && damage.every(t => p.affinities[t] > 0)) warnings.add(p.name + ' resists or negates all selected damage types.');
    if (p.rank === 'champion' && !TYPES.some(t => p.affinities[t] === -1 && (!damage.length || damage.includes(t)))) {
      warnings.add(p.name + ' has no known exploitable weakness' + (damage.length ? ' among the selected types.' : '.'));
    }
    if (p.bonus >= 20) warnings.add('Stacked Improved HP is multiplied by rank. Review the projected HP.');
    if (p.hp === 0 || !Number.isFinite(p.hp)) warnings.add('Review special or missing HP values on the NPC sheet.');
    if (p.rank === index.get(p.uuid).rank && (p.currentHp < p.hp || p.currentMp < p.mp)) {
      warnings.add(p.name + ' starts below the displayed maximum. Check its current HP and MP.');
    }
  }
  return { foes, spent, turns, friendly, warnings: [...warnings] };
}

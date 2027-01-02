/**
 * The Jelly Operator worked out: what a layout does in one operation, the layout that does the most damage, and the
 * fewest operations (with what to buy before each) that beat the obstruction. Pure: it takes readComputed("jelly",
 * "state") and never touches the game.
 *
 * The game's rules, from _event_Jelly, _customEvent_JellyStuff and _customBlock_JellyOperation:
 * - The dish is 18 wide and 10 high, the obstruction on the 16 slots in its middle. A cell stands on its core slot plus
 *   its shape's other slots. 60 times a second each cell gains 0.65 × its speed, and attacks at its cooldown, then
 *   starts from 0: so it attacks every ceil(cooldown / gain) ticks, and speed past a whole tick is lost.
 * - Passives count cells by type, every third one twice (upgrade 14; not Viruses): Amoeba +10% and Ribosome +50% damage,
 *   Gigacyst +200% (its own multiplier), Plasmid +15% and Organelle +25% speed, Mitochondria +50% (its own multiplier).
 * - An Organelle speeds up each cell with a slot on its ring (×1.5 or more). A Virus infects every slot of each cell it
 *   touches; each infected slot adds 10% damage. A core beside the obstruction gains upgrade 13's bonus twice, as damage
 *   and as speed. With upgrade 28 each Amoeba hit adds 1% damage for the rest of the operation.
 * - Out of time with upgrade 36, a slot dies every BossAtkCD ticks, Immunoid slots first (each holds the next off for
 *   three), and a cell stops once its core dies, while the passives stay. A Revival Shot (upgrade 35) brings one slot
 *   back; used on the strongest cells' cores as they die, it is worth the time that cell then has left.
 * - The steroid does most right at the start: the Amoebas it speeds up weaken the obstruction for the whole operation.
 *
 * Kept twice, byte for byte: src/cheats/helpers/jellyPlan.js for Jelly auto-play in the game, and
 * src/ui/components/views/account/jellyPlan.js for the Planner tab, as neither side imports from the other
 * (scripts/jelly-planner.test.mjs holds them equal).
 */

export const WIDTH = 18;
export const SLOTS = 180;
const AMOEBA = 0;
const PLASMID = 1;
const RIBOSOME = 2;
const ORGANELLE = 3;
const IMMUNOID = 4;
const VIRUS = 5;
const MITOCHONDRIA = 6;
const GIGACYST = 7;
const TYPES = 8;

const DAMAGE = [1, 1.2, 12, 6, 20, 1, 2, 4];
const COOLDOWN = [145, 60, 400, 160, 750, 200, 10, 20].map((ticks) => ticks * 1.5);
const GAIN = 0.65;
const TICKS = 60;
const STEROID_SECONDS = 300 / 0.61 / TICKS;
const OBSTRUCTION = new Set([61, 62, 63, 64, 79, 80, 81, 82, 97, 98, 99, 100, 115, 116, 117, 118]);
const BESIDE = new Set([43, 44, 45, 46, 60, 65, 78, 83, 96, 101, 114, 119, 133, 134, 135, 136]);
const FLIGHT_SECONDS = 1.1; // a shot flies 0.6 s plus its distance / 400

/** What each fever does: damage, speed, Bloodcells and EXP multipliers. Fever 0 gains 1% a second, so it is about half. */
export const FEVERS = [
    { name: "+1% damage every second", damage: 1.25, speed: 1, blood: 1, exp: 1 },
    { name: "2x damage", damage: 2, speed: 1, blood: 1, exp: 1 },
    { name: "4x Bloodcells", damage: 1, speed: 1, blood: 4, exp: 1 },
    { name: "2x EXP", damage: 1, speed: 1, blood: 1, exp: 2 },
    { name: "1.5x damage and 1.25x speed", damage: 1.5, speed: 1.25, blood: 1, exp: 1 },
    { name: "1.4x speed", damage: 1, speed: 1.4, blood: 1, exp: 1 },
];
const NO_FEVER = { damage: 1, speed: 1, blood: 1, exp: 1 };

const upgradeMaps = new WeakMap();
const upgradesById = (state) => {
    if (!upgradeMaps.has(state))
        upgradeMaps.set(state, new Map(state.upgrades.map((upgrade) => [upgrade.id, upgrade])));
    return upgradeMaps.get(state);
};
const levelsOf = (state) => Object.fromEntries(state.upgrades.map(({ id, level }) => [id, level]));
const feverNow = (state) => (state.upgrades.find((u) => u.id === 16)?.level > 0 ? FEVERS[state.fever] : NO_FEVER);

/** The slots a cell of `type` with its core on `core` takes, or null where the game (or the dish's edge) refuses it. */
export function footprint(state, type, core, unlocked = state.slots) {
    const taken = [];
    for (const offset of state.shapes[type]) {
        const slot = core + offset;
        if (slot < 0 || slot >= SLOTS || !unlocked[slot] || OBSTRUCTION.has(slot)) return null;
        // The game lets the widest cells wrap round the edge; the plan keeps every cell in one piece.
        if (Math.abs((slot % WIDTH) - (core % WIDTH)) > 3) return null;
        taken.push(slot);
    }
    return taken;
}

/** The numbers a layout is scored with. `levels` are upgrade levels by id; `fever` is one of FEVERS. */
export function battle(state, levels, fever, { steroid = true, cellLevels = state.cellLevels } = {}) {
    const byId = upgradesById(state);
    const worth = (id) => (levels[id] ?? 0) * (byId.get(id)?.each ?? 0);
    const now = feverNow(state);
    // The steroid is +50% and upgrade 29's percent; a settings override on top of it is kept.
    const steroidNow = 1 + (50 + (byId.get(29)?.level ?? 0) * (byId.get(29)?.each ?? 0)) / 100;
    return {
        speed: (state.cellSpeed / now.speed) * fever.speed,
        beside: worth(13) >= 1 ? 1 + worth(13) / 100 : 1,
        thirds: worth(14) >= 1,
        weakens: worth(28) >= 1,
        critical: worth(36) >= 1,
        revives: worth(35),
        boosts: Array.from({ length: TYPES }, (_, t) => cellBoost(state, levels, t, cellLevels)),
        steroid: steroid && worth(29) >= 1 ? (state.steroid / steroidNow) * (1 + (50 + worth(29)) / 100) : 0,
        organelle: state.organelleSpeed,
        seconds: state.seconds,
        killSeconds: Math.ceil(state.killTicks) / TICKS,
    };
}

/** The passives and the infected and sped-up slots of a layout: `cells` is [{ type, core, slots }]. */
function passives(cells, thirds) {
    const counts = Array(TYPES).fill(0);
    const ring = new Uint8Array(SLOTS + 80);
    const viral = new Uint8Array(SLOTS + 80);
    const mark = (map, slot) => slot >= 0 && slot < map.length && (map[slot] = 1);
    for (const { type, core } of cells) {
        counts[type]++;
        const column = core % WIDTH;
        if (type === ORGANELLE) {
            for (const offset of [-36, -19, -17, 17, 19, 36]) mark(ring, core + offset);
            if (column > 1) mark(ring, core - 2);
            if (column < 16) mark(ring, core + 2);
        } else if (type === VIRUS) {
            mark(viral, core - WIDTH);
            mark(viral, core + WIDTH);
            if (column > 0) mark(viral, core - 1);
            if (column < 17) mark(viral, core + 1);
        }
    }
    const n = counts.map((count, type) => (thirds && type !== VIRUS ? count + Math.floor(count / 3) : count));
    let infected = 0;
    const fast = cells.map(({ slots }) => {
        if (slots.some((slot) => viral[slot])) infected += slots.length;
        return slots.some((slot) => ring[slot]);
    });
    return {
        fast,
        infected,
        speed: (1 + 0.5 * n[MITOCHONDRIA]) * (1 + (25 * n[ORGANELLE] + 15 * n[PLASMID]) / 100),
        damage: (1 + 2 * n[GIGACYST]) * (1 + (50 * n[RIBOSOME] + 10 * n[AMOEBA]) / 100) * (1 + infected / 10),
    };
}

/**
 * One operation with a layout: for each cell type, `damage` before the cell's level and CellDMG, and its `hits`. The
 * whole is `phases` of steady attack, so when the obstruction falls can be told too.
 */
export function operate(cells, rules) {
    const { fast, infected, damage: boost, speed } = passives(cells, rules.thirds);
    const cooldown = COOLDOWN.map((ticks) => ticks / rules.speed / speed);
    const rate = () => ({ damage: Array(TYPES).fill(0), hits: Array(TYPES).fill(0) });
    const normal = rate();
    const steroid = rate();
    let immune = 0;
    let slotsTaken = 0;
    const strong = [];
    const add = (to, type, gain, hit) => {
        const hits = TICKS / Math.max(1, Math.ceil(cooldown[type] / gain - 1e-9));
        to.hits[type] += hits;
        to.damage[type] += hits * hit;
    };
    for (let i = 0; i < cells.length; i++) {
        const { type, core, slots } = cells[i];
        const beside = BESIDE.has(core) ? rules.beside : 1;
        const gain = GAIN * (fast[i] ? rules.organelle : 1) * beside;
        const hit = 5 * DAMAGE[type] * boost * beside;
        add(normal, type, gain, hit);
        if (rules.critical && rules.revives && type !== AMOEBA) {
            const hits = TICKS / Math.max(1, Math.ceil(cooldown[type] / gain - 1e-9));
            strong.push({ type, core, hits, damage: hits * hit, worth: hits * hit * rules.boosts[type] });
        }
        if (rules.steroid) add(steroid, type, gain * Math.max(1, rules.steroid), hit);
        slotsTaken += slots.length;
        if (type === IMMUNOID) immune += slots.length;
    }

    // Each phase attacks for `seconds` at its full rate (a phase that fades to nothing counts as half as long).
    const phases = [];
    const boosted = rules.steroid ? Math.min(STEROID_SECONDS, rules.seconds) : 0;
    const phase = (at, seconds, length = seconds) => seconds > 0 && phases.push({ ...at, seconds, length });
    phase(steroid, boosted);
    phase(normal, rules.seconds - boosted - (rules.critical ? 0 : FLIGHT_SECONDS));
    let reviveCores = [];
    if (rules.critical) {
        phase(normal, rules.killSeconds * (1 + 3 * immune));
        const shots = strong.length ? rules.revives : 0;
        const fading = rules.killSeconds * Math.max(0, slotsTaken - immune - 1 + shots);
        phase(normal, fading / 2, fading);
        if (shots) {
            const { cores, cells: back, share } = revived(strong, shots);
            const extra = rate();
            for (const cell of back) {
                extra.hits[cell.type] += cell.hits / back.length;
                extra.damage[cell.type] += cell.damage / back.length;
            }
            phase(extra, (share * fading) / 2, 0);
            reviveCores = cores;
        }
    }

    const damage = Array(TYPES).fill(0);
    const hits = Array(TYPES).fill(0);
    let weakened = 0;
    for (const part of phases) {
        const perSecond = rules.weakens ? part.hits[AMOEBA] / 100 : 0;
        part.start = Math.max(0, weakened - perSecond * FLIGHT_SECONDS);
        part.perSecond = perSecond;
        const factor = part.seconds * (1 + part.start + (perSecond * part.seconds) / 2);
        for (let t = 0; t < TYPES; t++) {
            damage[t] += part.damage[t] * factor;
            hits[t] += part.hits[t] * part.seconds;
        }
        weakened += perSecond * part.seconds;
    }
    return { damage, hits, phases, infected, reviveCores };
}

/**
 * Which cells to keep Revival Shots for. Slots die in random order, so of the `n` strongest cells the next core dies
 * after 1/(n + 1) of the time left on average: a longer list uses a shot sooner, a shorter one on a better cell.
 * `share` is the time the revived cells get, in whole fades.
 */
function revived(strong, shots) {
    const ranked = [...strong].sort((a, b) => b.worth - a.worth || a.core - b.core);
    let best = { value: -1 };
    let total = 0;
    for (let n = 1; n <= ranked.length; n++) {
        total += ranked[n - 1].worth;
        let share = 0;
        for (let shot = 1; shot <= shots; shot++) share += (n / (n + 1)) ** shot;
        const value = (total / n) * share;
        if (value > best.value) best = { value, n, share };
    }
    const cells = ranked.slice(0, best.n);
    return { cells, cores: cells.map(({ core }) => core), share: best.share };
}

const cellBoost = (state, levels, t, cellLevels) => {
    const each = upgradesById(state).get(17)?.each ?? 0;
    return 1 + (cellLevels[t] * (1 + (levels[17] ?? 0) * each)) / 100;
};
const sum = (list) => list.reduce((total, value) => total + value, 0);
const levelTotal = (cellLevels) => sum(cellLevels.map(Math.floor));

/** What the upgrades and cell levels multiply: damage, Bloodcells per damage and EXP per hit, with a fever on. */
export function multipliers(state, levels, cellLevels, fever) {
    const byId = upgradesById(state);
    const parts = (at, cells) => {
        const worth = (id) => (at[id] ?? 0) * (byId.get(id)?.each ?? 0);
        const total = levelTotal(cells);
        return {
            damage:
                (1 + (worth(18) + worth(19) + worth(20) + state.paletteDamage) / 100) *
                (1 + worth(21) / 100) *
                (1 + worth(22) / 100) *
                (1 + (worth(32) * Math.floor(total / 100)) / 100),
            blood:
                (1 + (worth(23) + worth(24) + worth(25) + worth(33) * total + 11) / 100) *
                (1 + worth(26) / 100) *
                (1 + worth(27) / 100),
            exp: (1 + (worth(30) + worth(31) + worth(10)) / 100) * (1 + worth(11) / 100),
            cheaper: 1 / (1 + worth(34) / 100),
        };
    };
    const now = parts(levelsOf(state), state.cellLevels);
    const next = parts(levels, cellLevels);
    const on = feverNow(state);
    const ratio = (key) => next[key] / now[key];
    return {
        damage: (state.cellDamage / on.damage) * ratio("damage") * fever.damage,
        blood: (state.bloodPerDamage / on.blood) * ratio("blood") * fever.blood,
        exp: (state.expPerHit / on.exp) * ratio("exp") * fever.exp,
        price: ratio("cheaper"),
    };
}

/** A layout's cells from the game's list (Research[14]): slot → cell type, -1 for none. */
export const cellsOf = (state, layout = state.layout) =>
    layout.flatMap((type, core) =>
        type >= 0 && type < TYPES ? [{ type, core, slots: state.shapes[type].map((offset) => core + offset) }] : []
    );
export const layoutOf = (cells) => {
    const layout = Array(SLOTS).fill(-1);
    for (const { type, core } of cells) layout[core] = type;
    return layout;
};

const totalDamage = (state, levels, cellLevels, operation) =>
    sum(operation.damage.map((damage, t) => damage * cellBoost(state, levels, t, cellLevels)));

/** One whole operation: its damage, Bloodcells, hits by cell, and the seconds until `hp` is gone (null if it isn't). */
export function outcome(
    state,
    cells,
    { levels = levelsOf(state), cellLevels = state.cellLevels, fever, steroid } = {}
) {
    const with_ = fever ?? feverNow(state);
    const operation = operate(cells, battle(state, levels, with_, { steroid }));
    const by = multipliers(state, levels, cellLevels, with_);
    const damage = totalDamage(state, levels, cellLevels, operation) * by.damage;
    return { damage, blood: damage * by.blood, hits: operation.hits, seconds: fallsAfter(), exp: by.exp };

    function fallsAfter() {
        if (damage < state.hp) return null;
        let left = state.hp;
        let time = 0;
        for (const phase of operation.phases) {
            const perSecond = sum(phase.damage.map((d, t) => d * cellBoost(state, levels, t, cellLevels))) * by.damage;
            const whole = perSecond * phase.seconds * (1 + phase.start + (phase.perSecond * phase.seconds) / 2);
            if (whole < left) {
                left -= whole;
                time += phase.length;
                continue;
            }
            // left = perSecond × (s × (1 + start) + weakening × s² / 2)
            const a = phase.perSecond / 2;
            const b = 1 + phase.start;
            const c = left / perSecond;
            const s = a > 0 ? (-b + Math.sqrt(b * b + 4 * a * c)) / (2 * a) : c / b;
            return time + s * (phase.length / phase.seconds) + FLIGHT_SECONDS;
        }
        return time;
    }
}

/** A small seeded random source, so the same dish gives the same answer. */
const randomFrom = (seed) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** The slots open with these slot groups unlocked on top of the ones the game has. */
export const openSlots = (state, extraGroups = []) => {
    const slots = [...state.slots];
    for (const group of extraGroups) {
        const [start, wide, high] = state.groups[group];
        for (let y = 0; y < high; y++) for (let x = 0; x < wide; x++) slots[start + x + y * WIDTH] = 1;
    }
    return slots;
};

/**
 * The layout that does the most damage in one operation: simulated annealing over where every cell but the Amoeba
 * stands, with an Amoeba on each slot left (one more is never worse). It starts from the player's own layout and from
 * an empty dish and keeps the best seen, so the answer is never below what the player has. It isn't proof that nothing
 * is better. `pause` is awaited every so often, so a page stays responsive; `stopped` ends it early.
 */
export async function bestLayout(
    state,
    {
        levels = levelsOf(state),
        fever = FEVERS[4],
        steroid = true,
        slots = state.slots,
        start = state.layout,
        virusLimit = state.virusLimit,
    } = {},
    { steps = 60000, seeds = [1], pause = null, stopped = () => false, onProgress = null } = {}
) {
    const rules = battle(state, levels, fever, { steroid });
    const { boosts } = rules;
    const owned = Array.from({ length: Math.min(TYPES, state.cellsOwned) }, (_, t) => t);
    if (!owned.length) return { cells: [], score: 0 };
    const places = owned.map((type) =>
        Array.from({ length: SLOTS }, (_, core) => footprint(state, type, core, slots)).flatMap((taken, core) =>
            taken ? [{ type, core, slots: taken }] : []
        )
    );
    const movable = owned.filter((type) => type !== AMOEBA && places[type].length);
    const amoebaAt = new Map(places[AMOEBA].map((cell) => [cell.core, cell]));
    const filled = (cells) => {
        const taken = new Uint8Array(SLOTS);
        for (const cell of cells) for (const slot of cell.slots) taken[slot] = 1;
        const all = [...cells];
        for (const [slot, cell] of amoebaAt) if (!taken[slot]) all.push(cell);
        return all;
    };
    const score = (cells) => {
        const { damage } = operate(filled(cells), rules);
        let total = 0;
        for (let t = 0; t < TYPES; t++) total += damage[t] * boosts[t];
        return total;
    };
    const legal = (cells) => cells.filter(({ type, core }) => type !== AMOEBA && footprint(state, type, core, slots));
    const own = legal(cellsOf(state, start));

    let best = { cells: own, score: score(own) };
    const runs = seeds.flatMap((seed) => [
        { seed, from: own, warm: 0.02 },
        { seed: seed + 100, from: [], warm: 0.12 },
        { seed: seed + 200, from: [], warm: 0.3 },
    ]);
    for (const [r, { seed, from, warm }] of runs.entries()) {
        const random = randomFrom(seed);
        const pick = (list) => list[Math.floor(random() * list.length)];
        let cells = from;
        let current = score(cells);
        if (!movable.length) break;
        for (let step = 0; step < steps; step++) {
            if (step % 500 === 0) {
                if (stopped()) return { cells: filled(best.cells), score: best.score };
                onProgress?.((r + step / steps) / runs.length);
                if (pause) await pause();
            }
            const heat = warm * (1 - step / steps) ** 2 + 0.0002;
            let next;
            const roll = random();
            const old = cells.length ? Math.floor(random() * cells.length) : -1;
            if (roll < 0.12 && old >= 0) next = cells.filter((_, i) => i !== old);
            else {
                // A new cell, one of the same kind a slot or two away, or another kind in its place.
                let add = pick(places[pick(movable)]);
                let kept = cells;
                if (roll > 0.5 && old >= 0) {
                    const { type, core } = cells[old];
                    const to = core + pick([-1, 1, -WIDTH, WIDTH, -2, 2, WIDTH + 1, WIDTH - 1, 1 - WIDTH, -1 - WIDTH]);
                    const moved = roll > 0.8 ? pick(movable) : type;
                    const at = roll > 0.8 ? core : to;
                    const taken = footprint(state, moved, at, slots);
                    if (!taken) continue;
                    add = { type: moved, core: at, slots: taken };
                    kept = cells.filter((_, i) => i !== old);
                }
                const room = new Set(add.slots);
                next = kept.filter((cell) => !cell.slots.some((slot) => room.has(slot)));
                if (add.type === VIRUS && next.filter(({ type }) => type === VIRUS).length >= virusLimit) {
                    const drop = next.findIndex(({ type }) => type === VIRUS);
                    next = next.filter((_, i) => i !== drop);
                }
                next.push(add);
            }
            const value = score(next);
            if (value >= current || random() < Math.exp(Math.log(value / current) / heat)) {
                cells = next;
                current = value;
                if (value > best.score) best = { cells, score: value };
            }
        }
    }
    return { cells: filled(best.cells), score: best.score };
}

/** The slot groups to unlock with `count` unlocks: each time the one whose slots, as Amoebas, add the most damage. */
export function bestGroups(state, cells, count, options) {
    const chosen = [];
    let current = cells;
    for (let i = 0; i < count; i++) {
        let top = null;
        state.groups.forEach((_, group) => {
            if (state.ownedGroups.includes(group) || chosen.includes(group)) return;
            const slots = openSlots(state, [...chosen, group]);
            const taken = new Set(current.flatMap((cell) => cell.slots));
            const extra = slots.flatMap((open, slot) =>
                open && !taken.has(slot) && !OBSTRUCTION.has(slot) ? [{ type: AMOEBA, core: slot, slots: [slot] }] : []
            );
            const next = [...current, ...extra];
            const { damage } = outcome(state, next, options);
            if (!top || damage > top.damage) top = { group, damage, cells: next };
        });
        if (!top) break;
        chosen.push(top.group);
        current = top.cells;
    }
    return chosen;
}

// Attacks start at random points and dying cells are drawn at random, so an operation lands around
// 2% under the plan's number, give or take SPREAD (1200 runs of the game's own code, with 0 to 5 Revival Shots).
const SPREAD = 0.045;
const BIAS = 1.02;
const ROUNDS = 4; // playing out again with the last levels wanted from the start settles by then
const SAFETY = BIAS + 1.7 * SPREAD; // the plan's last operation wins about 19 times in 20

/** The chance an operation planned to do `ratio` × the obstruction's HP beats it. */
export const winChance = (ratio) => 1 / (1 + Math.exp((-1.7 * (ratio - BIAS)) / SPREAD));

/** Cells after an operation's hits: each level takes 1.3 × the EXP of the last. */
function trained(state, cells, hits, expPerHit) {
    const levels = [...cells.levels];
    const exp = cells.exp.map((have, t) => have + hits[t] * expPerHit);
    for (let t = 0; t < TYPES; t++) {
        let need = state.expNeeded[t] * 1.3 ** (levels[t] - state.cellLevels[t]);
        while (exp[t] >= need) {
            exp[t] -= need;
            levels[t]++;
            need *= 1.3;
        }
    }
    return { levels, exp };
}

/**
 * The fewest operations that beat the obstruction with a layout, and what to buy before each. For every number of
 * operations spent earning first (0, 1, 2, ...) and every split of those between Bloodcells and EXP, it plays them out:
 * before an earning operation it buys what the ones still to come pay back, what the last one needs anyway (the price
 * is the same, and the damage earns Bloodcells until then), or what trains the cells for less than damage costs; before
 * the last one, the most damage its Bloodcells buy. The first number that wins is the answer.
 *
 * Buying is greedy (the best gain for its price each time). Slot unlocks and Viruses are only worth buying with a new
 * layout, so they count only with `dishes` from betterDishes; a step that changes the dish carries it as `dish`. It
 * buys new cells only as prerequisites and keeps the existing layout until the next search.
 */
export async function planOperations(state, cells, { steroid = true, most = 40, pause = null, dishes = null } = {}) {
    const byId = upgradesById(state);
    const cache = new Map();
    const base = { cells, groups: [] };
    const dishFor = (levels) => {
        if (!dishes) return base;
        const more = (id) => Math.max(0, (levels[id] ?? 0) - (byId.get(id)?.level ?? 0));
        const row = dishes[Math.min(more(8), dishes.length - 1)];
        return row[Math.min(more(15), row.length - 1)];
    };
    const operation = (levels, fever) => {
        const key = [FEVERS.indexOf(fever), ...[8, 13, 14, 15, 28, 29, 35, 36].map((id) => levels[id])].join();
        if (!cache.has(key)) cache.set(key, operate(dishFor(levels).cells, battle(state, levels, fever, { steroid })));
        return cache.get(key);
    };
    const open = (run, id) => id < (run.levels[16] ?? 0) * (byId.get(16)?.each ?? 0);
    const start = {
        levels: levelsOf(state),
        blood: state.blood,
        cells: { levels: [...state.cellLevels], exp: [...state.cellExp] },
        best: state.bestBlood,
        left: state.operations,
        day: 0,
    };

    const play = (run, fever) => {
        const by = multipliers(state, run.levels, run.cells.levels, fever);
        const fought = operation(run.levels, fever);
        const damage = totalDamage(state, run.levels, run.cells.levels, fought) * by.damage;
        return { fever, damage, blood: damage * by.blood, hits: fought.hits, exp: by.exp };
    };
    const strongest = (run, better = "damage") => {
        const fevers = FEVERS.filter((_, id) => open(run, id) && (id > 0 || !open(run, 1)));
        const plays = (fevers.length ? fevers : [NO_FEVER]).map((fever) => play(run, fever));
        return plays.reduce((top, one) => (one[better] > top[better] ? one : top));
    };

    // Buys the best gain for its price until nothing it can pay for is worth it. `gain(levels)` is what a set of
    // levels is worth; `worthIt(gained, cost)` is whether a step is.
    const shop = (run, ids, gain, worthIt) => {
        const bought = new Map();
        for (let guard = 0; guard < 4000; guard++) {
            const { price } = multipliers(state, run.levels, run.cells.levels, NO_FEVER);
            const now = gain(run.levels);
            let top = null;
            state.upgrades.forEach((upgrade, place) => {
                const { id } = upgrade;
                const level = run.levels[id];
                if (!ids.includes(id) || !upgrade.open || (upgrade.max !== null && level >= upgrade.max)) return;
                let cost = upgrade.cost * price * upgrade.growth ** (level - upgrade.level);
                if (cost > run.blood) return;
                // Each shelf entry needs one level of its predecessor. Price and score the entire
                // chain before buying any of it, including unlocks with no direct benefit.
                const levels = { ...run.levels, [id]: level + 1 };
                let first = place;
                while (first > 0) {
                    const prior = state.upgrades[first - 1];
                    if (run.levels[prior.id] >= 1) break;
                    if (!prior.open || prior.max === 0) return;
                    cost += prior.cost * price;
                    if (cost > run.blood) return;
                    levels[prior.id] = 1;
                    first--;
                }
                const gained = gain(levels) - now;
                if (!(gained > 0) || !worthIt(gained, cost, id)) return;
                if (!top || gained / cost > top.gained / top.cost) top = { first, place, cost, gained };
            });
            if (!top) break;
            for (let i = top.first; i <= top.place; i++) {
                const { id, name, cost, growth, level } = state.upgrades[i];
                const from = run.levels[id];
                const paid = cost * price * growth ** (from - level);
                run.blood -= paid;
                const line = bought.get(id) ?? { id, name, from, cost: 0 };
                line.to = ++run.levels[id];
                line.cost += paid;
                bought.set(id, line);
            }
        }
        return [...bought.values()];
    };
    // 16 opens the next fever; with 36 the cells go on for a while once the time is up.
    const POWER = [8, 13, 15, 16, 17, 18, 19, 20, 21, 22, 28, 29, 32, 34, 35, 36];
    const INCOME = [...POWER, 23, 24, 25, 26, 27, 33];
    const TRAINING = [10, 11, 30, 31];

    // A new day when the operations run out: the daily operations, and the Bloodcells upgrade 38 gives a day.
    const spend = (run) => {
        if (run.left < 1) {
            run.day++;
            run.left = Math.max(1, state.dailyOperations);
            run.blood += (run.best * (run.levels[38] ?? 0) * (byId.get(38)?.each ?? 0)) / 100;
        }
        // The first two obstructions cost no operation.
        if (state.boss > 1) run.left--;
    };
    const merge = (lists) => {
        const all = new Map();
        for (const line of lists.flat()) {
            const seen = all.get(line.id);
            all.set(line.id, seen ? { ...seen, to: line.to, cost: seen.cost + line.cost } : line);
        }
        // Autoplay presses the buttons in this order. A costly upgrade may still be locked.
        return [...all.values()];
    };

    // `wanted`: the levels an earlier playing out ended with, bought as soon as they can be paid for.
    const playOut = (earning, training, wanted = null) => {
        const run = structuredCloneOf(start);
        const steps = [];
        let dish = dishFor(run.levels);
        for (let i = 0; i <= earning; i++) {
            spend(run);
            const last = i === earning;
            const lists = [];
            // As training counts for the cells' next levels, the EXP operations come first.
            const wantsExp = !last && i < training && open(run, 3);
            const left = earning - i;
            if (!last) {
                const bloodOf = (levels) => strongest({ ...run, levels }, "blood").blood;
                lists.push(
                    shop(
                        run,
                        INCOME,
                        bloodOf,
                        (gained, cost, id) =>
                            run.levels[id] < (wanted?.[id] ?? 0) ||
                            gained * (wantsExp ? Math.max(0, left - training) : left) > cost
                    )
                );
                const hits = operation(run.levels, FEVERS[wantsExp ? 3 : 2]).hits;
                const after = (levels) => {
                    const { exp } = multipliers(state, levels, run.cells.levels, wantsExp ? FEVERS[3] : NO_FEVER);
                    const grown = hits.map((n, t) => {
                        const need = state.expNeeded[t] * 1.3 ** (run.cells.levels[t] - state.cellLevels[t]);
                        const total = run.cells.exp[t] + n * exp * left;
                        return run.cells.levels[t] + Math.log(1 + (0.3 * total) / need) / Math.log(1.3);
                    });
                    return Math.log(totalDamage(state, levels, grown, operation(levels, FEVERS[1])));
                };
                const powerOf = (levels) => Math.log(strongest({ ...run, levels }).damage);
                const rate = bestRate(run, powerOf);
                lists.push(shop(run, TRAINING, after, (gained, cost) => gained / cost > rate));
            } else {
                // Only what the win needs: the rest is worth more against the next obstruction.
                const enough = () => strongest(run).damage >= state.hp * SAFETY;
                const powerOf = (levels) => Math.log(strongest({ ...run, levels }).damage);
                lists.push(shop(run, POWER, powerOf, () => !enough()));
            }
            const fight = last ? strongest(run) : wantsExp ? play(run, FEVERS[3]) : strongest(run, "blood");
            const wins = fight.damage >= state.hp * SAFETY;
            const next = dishFor(run.levels);
            steps.push({
                day: run.day,
                buy: merge(lists),
                fever: FEVERS.indexOf(fight.fever),
                damage: fight.damage,
                blood: Math.min(fight.damage, state.hp) * (fight.blood / fight.damage),
                cellLevels: [...run.cells.levels],
                dish: next === dish ? null : next,
                revive: operation(run.levels, fight.fever).reviveCores,
                wins,
            });
            dish = next;
            if (wins) return { steps, wins: true, ratio: fight.damage / state.hp, levels: run.levels };
            run.blood += fight.blood;
            run.best = Math.max(run.best, fight.blood);
            run.cells = trained(state, run.cells, fight.hits, fight.exp);
        }
        return { steps, wins: false, ratio: steps[steps.length - 1].damage / state.hp, levels: run.levels };
    };
    // What the best damage upgrade gives for its price now: training has to beat it.
    function bestRate(run, powerOf) {
        const now = powerOf(run.levels);
        const { price } = multipliers(state, run.levels, run.cells.levels, NO_FEVER);
        return Math.max(
            0,
            ...state.upgrades
                .filter(
                    ({ id, open: ready, max }) => POWER.includes(id) && ready && (max === null || run.levels[id] < max)
                )
                .map(({ id, cost, growth, level }) => {
                    const at = run.levels[id];
                    return (powerOf({ ...run.levels, [id]: at + 1 }) - now) / (cost * price * growth ** (at - level));
                })
        );
    }

    const tried = new Map();
    const tryOut = async (earning) => {
        if (tried.has(earning)) return tried.get(earning);
        let top = null;
        for (const training of new Set([0, Math.round(earning / 2), earning])) {
            // What the last operation buys, bought early: the Bloodcells that earns buy more, so play it out again.
            let run = null;
            for (let round = 0; round < (earning ? ROUNDS : 1); round++) {
                await pause?.();
                const wanted = run?.levels;
                run = playOut(earning, training, wanted);
                const better =
                    !top ||
                    (run.wins !== top.wins
                        ? run.wins
                        : run.wins
                          ? run.steps.length < top.steps.length
                          : run.ratio > top.ratio);
                if (better) top = run;
                // Nothing new to want: another round would play out the same.
                if (wanted && Object.keys(wanted).every((id) => run.levels[id] === wanted[id])) break;
            }
        }
        tried.set(earning, top);
        return top;
    };
    // More earning never makes the last operation weaker, so step up fast, then look between the last two.
    const now = await tryOut(0);
    let low = 0;
    let high = 0;
    while (!(await tryOut(high)).wins && high < most) {
        low = high;
        high = Math.min(most, Math.max(high + 1, Math.ceil(high * 1.6)));
    }
    if ((await tryOut(high)).wins)
        while (high - low > 1) {
            const middle = Math.floor((low + high) / 2);
            if ((await tryOut(middle)).wins) high = middle;
            else low = middle;
        }
    return { ...(await tryOut(high)), now };
}

/** The cores to keep Revival Shots for in the operation the game would start now. */
export const coresToRevive = (state) =>
    operate(cellsOf(state), battle(state, levelsOf(state), feverNow(state))).reviveCores;

/**
 * The best dish after buying slot unlocks and Viruses: [slot unlocks][Virus upgrades] → { cells, groups }, up to three
 * unlocks. `cells` is the best dish now and `groups` the slot groups it already waits for.
 */
export async function betterDishes(
    state,
    cells,
    groups,
    { fever, steps = 15000, pause = null, onProgress = null } = {}
) {
    const byId = upgradesById(state);
    const canBuy = (id, most) => {
        const upgrade = byId.get(id);
        return upgrade?.open ? Math.min(most, (upgrade.max ?? Infinity) - upgrade.level) : 0;
    };
    const search = (from, unlocked, virusLimit) =>
        bestLayout(
            state,
            { fever, slots: openSlots(state, unlocked), start: layoutOf(from), virusLimit },
            { steps, pause }
        );
    const unlocks = canBuy(8, 3);
    const viruses = canBuy(15, 2);
    const order = bestGroups(state, cells, groups.length + unlocks * (byId.get(8)?.each ?? 1), { fever });
    const dishes = [];
    for (let more = 0; more <= unlocks; more++) {
        const unlocked = more ? order.slice(0, groups.length + more * byId.get(8).each) : groups;
        const row = [];
        for (let extra = 0; extra <= viruses; extra++) {
            onProgress?.((more + extra / (viruses + 1)) / (unlocks + 1));
            const from = extra ? row[extra - 1] : more ? dishes[more - 1][0] : { cells };
            const virusLimit = state.virusLimit + extra * (byId.get(15)?.each ?? 0);
            const found = more || extra ? (await search(from.cells, unlocked, virusLimit)).cells : cells;
            row.push({ cells: found, groups: unlocked });
        }
        dishes.push(row);
    }
    return dishes;
}

// Chromium 87 has no structuredClone; a run is plain data.
const structuredCloneOf = (run) => JSON.parse(JSON.stringify(run));

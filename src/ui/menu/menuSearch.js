/**
 * What the menu's search finds, and in what order. Pure functions only, so Node tests can import it.
 *
 * Every word of a search has to be found in an entry: in its name, in the words it is also known by (its page's
 * keywords and menu/playerWords.js), in where it is or in its description. How it was found is the order (`TIERS`): its
 * exact name, a name that starts with it, its words in a name, in the name and the place together, inside a word of the
 * name, by another word for it, by its place alone. Things that only mention it in their description come last, and only
 * while there is room.
 *
 * A typed word finds the words that start with it, its plural, its short form's meaning ("dr") and, when nothing in the
 * menu is called that, what the closest word finds, always under what was found as typed. Words that only say what to do
 * ("unlock", "max", "how") help an entry that has them, and never hide one that doesn't.
 *
 * An entry says itself how it reads: its `name` (else its `label`) and `where`, the path the sidebar has it at. A line
 * that was found by what it gives goes by that, with its own name at the path's end: "Drop Rate %",
 * "World 1 › Stamps › Clover Stamp".
 *
 * scripts/menu-search-finds.test.mjs measures it on what players really looked for; menu-search-order.test.mjs has the
 * order, the way every answer reads and the typos.
 */

import { BESIDE_OTHERS, PLAYER_WORDS, SHORT_FORMS, SPELLINGS, SYNONYMS } from "./playerWords.js";

const MAX_RESULTS = 8;
/** What shows before "Show more": with this many real hits, one that only mentions the words has nothing to add. */
export const ENOUGH = 7;
// Account Options' slots shown at most, then one line for the rest, so 700 slots never push pages and cheats out.
const MAX_OPTIONS = 3;
// What stands on one page and isn't found by its name alone, before everything else that was found.
const MAX_PARTS = 2;
// Lines with the same name, and values of one command ("Drop Copper Ore"), that keep their place among other things.
const MAX_SAME = 2;
const MAX_VALUES = 3;
// Another word for it that more than this many things go by names none of them ("Gem shop", "Autobuy").
const MAX_NAMED = 2;
// Entries taken apart in one go: well under a frame on a slow PC.
const SLICE = 60;
// The words a typo may stand for that are tried.
const MOST_MEANT = 3;

/** How an entry was found, the best first. */
const TIERS = { EXACT: 0, STARTS: 1, WORDS: 2, PLACED: 3, INSIDE: 4, OTHER: 5, PLACE: 6, RAW: 7, MENTION: 8, TYPO: 10 };

// Dropped from a search that says anything else.
const FILLER = new Set(
    "a an and are be can do does for from get give have how i in is it me my of on or the there to via what where with".split(
        " "
    )
);
// What to do with the thing looked for, not its name.
const ACTIONS = new Set(
    (
        "add all any anything buy change cheat cheats edit enable every free infinite inf instant max maximum more " +
        "new no option remove set setting show turn unlimited unlock use wipe without"
    ).split(" ")
);

// What is wrong with it ("pets not showing"); on their own they are what's looked for ("cheats not working").
const TROUBLE = new Set(["not", "showing", "working"]);

// Maps: "constructor" typed is a word like any other.
const SPELLED = new Map(Object.entries(SPELLINGS));
const SHORT = new Map(Object.entries(SHORT_FORMS));
const SAME = new Map(Object.entries(SYNONYMS));
const BESIDE = new Map(Object.entries(BESIDE_OTHERS));

/** Lower-case words of a text in one spelling, a setting key's glued words apart ("FeatherGen" -> feather, gen). */
const wordsOf = (text) =>
    text
        .replace(/([a-z])([A-Z])/g, "$1 $2")
        .toLowerCase()
        .replace(/['’]/g, "")
        .split(/[^a-z0-9%]+/)
        .filter(Boolean)
        .map((word) => SPELLED.get(word) ?? word);

/** The top bar's words for a page's row: lower case, runs of spaces and underscores as one space (pageSearch.js). */
export const pageWords = (text) =>
    text
        .toLowerCase()
        .replace(/[_\s]+/g, " ")
        .trim();

/** A place's own path: "World 1 › Pets". */
const pathOf = ({ where, label }) => (where ? `${where} › ${label}` : label);

/** An entry's key in PLAYER_WORDS: a place by its path, a cheat by its command, a setting by its key. */
export const entryKey = (entry) => {
    if (entry.kind === "Setting") return entry.target.setting ?? "";
    return entry.kind ? entry.command : pathOf(entry);
};

const singular = (word) => (word.length > 3 ? word.replace(/s+$/, "") : word);
const samePlural = (a, b) => (a.endsWith("s") || b.endsWith("s")) && singular(a) === singular(b);
const same = (a, b) => a === b || samePlural(a, b);

/**
 * How many letters are wrong, missing, extra or swapped between `typed` and the start of `word`, or `most` + 1 when
 * more than `most`. A word much longer than what was typed counts as half typed only from five letters on.
 */
const typos = (typed, word, most) => {
    const n = typed.length;
    const m = Math.min(word.length, n + most);
    if (m < n - most) return most + 1;
    let before = [];
    let last = Array.from({ length: m + 1 }, (_, j) => j);
    for (let i = 1; i <= n; i++) {
        const row = [i];
        let best = i;
        for (let j = 1; j <= m; j++) {
            const isSame = typed[i - 1] === word[j - 1];
            let cost = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (isSame ? 0 : 1));
            if (i > 1 && j > 1 && typed[i - 1] === word[j - 2] && typed[i - 2] === word[j - 1])
                cost = Math.min(cost, before[j - 2] + 1);
            row.push(cost);
            if (cost < best) best = cost;
        }
        if (best > most) return most + 1;
        before = last;
        last = row;
    }
    const whole = word.length <= m ? last[m] : most + 1;
    return n < 5 ? whole : Math.min(whole, ...last.slice(n - most));
};

/** Whether `word` is another word of the menu with `typed` glued to it: "nanochip", not "arrange" for "range". */
const isGlued = (found, typed, word) =>
    typed.length > 3 &&
    word.length > typed.length + 2 &&
    word.endsWith(typed) &&
    found.has(word.slice(0, -typed.length));

const endsIn = (typed, word) => typed.length > 2 && singular(word).endsWith(singular(typed));
const ENDINGS = /^(e?s|.?(ing|ed|ers?))$/;
/** How well the typed word finds `word`, 0 to 1. `glued`: words stand in it with no space ("stampcost"). */
const closeness = (typed, word, glued) => {
    if (word === typed) return 1;
    // Words that start differently have nothing in common, but for the ends of glued ones.
    if (word[0] !== typed[0]) return glued && endsIn(typed, word) ? 0.75 : 0;
    if (samePlural(word, typed)) return 0.97;
    if (word.startsWith(typed)) return 0.65 + 0.25 * (typed.length / word.length);
    // "trapping" finds "trap".
    if (word.length > 3 && typed.startsWith(word) && ENDINGS.test(typed.slice(word.length))) return 0.7;
    return glued && endsIn(typed, word) ? 0.75 : 0;
};

// How much a word counts by where it stands in an entry.
const NAME = 1;
const ALSO = 0.95;
const PLACE = 0.6;
const ABOUT = 0.5;

// Commands that list the same items again; "drop" is the one people mean.
const REPEATS = /^(nomore|multiplestacks|gga|ggk|eggk|bags|chests|search|list) /;
const isAutomation = (entry) => entry.target.world === "automation" && Boolean(entry.target.page);
const isPart = (entry) => Boolean(entry.target.part);
const isLine = (entry) => entry.target.bonus !== undefined;
/** What comes first of two entries that match as well. */
const rankOf = (entry) => {
    if (entry.kind === "Option") return 0;
    if (entry.kind === "Setting") return 2;
    if (entry.kind && REPEATS.test(entry.command)) return -45;
    if (entry.kind && entry.command.startsWith("automation ")) return -5;
    // "exp" is more of it, not a reset of a broken one.
    if (entry.kind && entry.command.startsWith("wipe ")) return 8;
    if (entry.kind) return entry.target.fill ? -25 : 18;
    if (entry.target.part) return 6;
    if (isAutomation(entry)) return entry.target.tab ? 14 : 18;
    return entry.target.tab ? 18 : 24;
};

/** Everything the search needs to know about a list of entries, worked out once, a slice at each step. */
function* buildIndex(entries) {
    const found = new Map(); // word -> [entry, weight, entry, weight, ...]
    const glued = new Set();
    // Words of a page or cheat's own name or words: a typed word among them is no typo.
    const known = new Set();
    // Each entry's texts by what they are (tierOf, nameBonus), each as a phrase.
    const own = [];
    // Thousands of items share their texts: each is taken apart once.
    const read = new Map();
    const textOf = (text) => {
        if (!read.has(text)) {
            read.set(text, phrase(wordsOf(text)));
        }
        return read.get(text);
    };
    const playerWords = (entry) => PLAYER_WORDS[entryKey(entry)] ?? [];
    const alsoOf = (entry) => [...(entry.words ?? []), ...playerWords(entry)];
    const goBy = new Map();
    for (const { kind, words } of entries)
        if (!kind) for (const word of new Set(words)) goBy.set(word, (goBy.get(word) ?? 0) + 1);
    // A page's words also find what stands on it, as its name does ("Wind Walker" and the Compass's Dust).
    const pageWordsOf = new Map();
    for (const entry of entries)
        if (!entry.kind && entry.target.page && !entry.target.tab && !entry.target.part)
            pageWordsOf.set(entry.target.page, wordsOf(alsoOf(entry).join(" ")));
    for (const [at, entry] of entries.entries()) {
        if (at % SLICE === 0) yield;
        const put = (word, weight) => {
            if (!found.has(word)) found.set(word, []);
            found.get(word).push(at, weight);
        };
        // One of the thousands of values a command takes ("Drop Copper Ore"): found by its names alone.
        const isValue = Boolean(entry.target.fill);
        const itemLike = isValue || (Boolean(entry.kind) && (entry.kind === "Option" || rankOf(entry) <= 0));
        const nameTexts = [entry.label, entry.name, entry.command].filter(Boolean);
        if (isAutomation(entry)) nameTexts.push(`${entry.label} automation`);
        // "lab chips" is Chips on the Laboratory's pages, "power statue" is Power on Statues.
        const path = entry.kind ? [] : (entry.where ?? "").split(" › ");
        // A command without its group too: "portals" is "unlock portals".
        const also = entry.command ? [...alsoOf(entry), entry.command.replace(/^\S+ /, "")] : alsoOf(entry);
        const putAll = (texts, weight) =>
            texts.map((text) => {
                const read = textOf(text);
                for (const word of read.words) {
                    put(word, weight);
                    if (!itemLike) known.add(word);
                }
                // "equipmenthats7" finds EquipmentHats7.
                for (const code of text.split(/[^A-Za-z0-9]+/))
                    if (/[a-z][A-Z]/.test(code)) put(code.toLowerCase(), weight);
                // "deathnote" finds "Death Note".
                if (!isValue && read.words.length > 1 && read.words.length < 4) put(read.glued, weight * 0.97);
                return read;
            });
        const texts = { names: putAll(nameTexts, NAME), also: putAll(also, ALSO), place: [], gives: null, full: null };
        // A page's in any order, what stands on it only when it is all of it: "compass dust" is more than "De Dust I".
        const on = path[path.length - 1];
        if (path.length > 1)
            texts.full = isPart(entry)
                ? { text: textOf(`${entry.label} ${on}`), least: TIERS.EXACT }
                : { text: textOf(`${on} ${entry.label}`), least: TIERS.WORDS };
        // Its other full names, old ones too: "Owl" is Orion.
        const isOwn = (_, i) => i >= (entry.words ?? []).length || (!entry.kind && goBy.get(also[i]) <= MAX_NAMED);
        texts.known = texts.also.filter(isOwn);
        texts.asked = playerWords(entry).map(textOf);
        if (entry.gives) [texts.gives] = putAll([entry.gives], NAME);
        own.push(texts);
        if (isValue) continue;
        if (entry.kind && entry.kind !== "Option")
            // A setting's key, not what it is about ("Offering" for "ring").
            for (const word of [
                entry.command,
                ...(entry.words ?? []).slice(0, entry.kind === "Setting" ? 1 : undefined),
            ]
                .join(" ")
                .toLowerCase()
                .split(/[^a-z0-9]+/))
                if (word) glued.add(word);
        texts.place = textOf(entry.where ?? "").words;
        for (const word of texts.place) put(word, PLACE);
        for (const word of textOf(entry.description ?? "").words) put(word, ABOUT);
        if (entry.target.tab || entry.target.part)
            for (const word of pageWordsOf.get(entry.target.page) ?? []) put(word, PLACE);
    }
    const options = entries.flatMap((entry, at) => (entry.kind === "Option" ? [at] : []));
    return { found, glued, known, own, options, vocabulary: [...found.keys()], asked: new Map() };
}

const indexes = new WeakMap();
const indexOf = (entries) => {
    if (!indexes.has(entries)) {
        const steps = buildIndex(entries);
        let step = steps.next();
        while (!step.done) step = steps.next();
        indexes.set(entries, step.value);
    }
    return indexes.get(entries);
};

/**
 * Reads `entries` ahead between other work, so no key waits for it; resolves once a search in them is quick. Stops
 * when `wanted` says they are no longer needed.
 */
export const primeSearch = async (entries, wanted = () => true) => {
    if (indexes.has(entries)) return;
    const steps = buildIndex(entries);
    for (let step = steps.next(); wanted(); ) {
        const until = performance.now() + 4;
        while (!step.done && performance.now() < until) step = steps.next();
        if (step.done) return void indexes.set(entries, step.value);
        await new Promise((next) => setTimeout(next));
    }
};

/**
 * Every entry one typed word finds, with how well (0 to 1), and whether something in the menu goes by it (`isWord`).
 * The words before the one being typed are the same at the next key: what they found is kept.
 */
const findWord = (index, typed) => {
    const { asked, found, glued, known, vocabulary } = index;
    if (asked.has(typed)) return asked.get(typed);
    const hits = new Map();
    let isWord = false;
    for (const word of vocabulary) {
        // One it is glued to the end of ("chip" in "nanochip") counts only in a name.
        const quality = closeness(typed, word, glued.has(word));
        const least = quality ? 0 : ALSO;
        if (!quality && !isGlued(found, typed, word)) continue;
        if (quality && known.has(word)) isWord = true;
        const list = found.get(word);
        for (let i = 0; i < list.length; i += 2) {
            const score = (quality || 0.4) * list[i + 1];
            if (list[i + 1] > least && score > (hits.get(list[i]) ?? 0)) hits.set(list[i], score);
        }
    }
    if (asked.size > 40) asked.clear();
    asked.set(typed, { hits, isWord });
    return asked.get(typed);
};

/** The words of the menu a mistyped word is closest to, the most used first. */
const meantBy = ({ found, known, vocabulary }, typed, anyStart = false) => {
    if (typed.length < 4 || typed.length > 30 || /\d/.test(typed)) return [];
    let closest = [];
    let least = 3;
    for (const word of vocabulary) {
        const isKnown = known.has(word);
        if (word.length < 4 || word === typed) continue;
        // Another first letter only in what the menu itself names: one swapped, left out or too many ("tsamps"), and
        // when nothing else is close, any other one.
        const isStart = word[0] === typed[0];
        const isShifted = word[0] === typed[1] || word[1] === typed[0];
        if (!isStart && !(isKnown && typed.length > 4 && (anyStart || isShifted))) continue;
        // Two typos only in a longer word, and only for what the menu itself names: 10,000 items are close to anything.
        const most = Math.min(least, isStart && typed.length > 5 && isKnown ? 2 : 1);
        const wrong = typos(typed, word, most);
        if (wrong > most) continue;
        if (wrong < least) closest = [];
        least = wrong;
        closest.push(word);
    }
    const used = (word) => (known.has(word) ? 1e6 : 0) + found.get(word).length;
    // "stamps" stands for "stamp" as well.
    return closest
        .sort((a, b) => used(b) - used(a))
        .filter((word, i, all) => !all.slice(0, i).some((other) => same(other, word)))
        .slice(0, MOST_MEANT);
};

/** Two words of the menu typed as one: "copperore". */
const halvesOf = ({ found }, typed) => {
    for (let i = 3; i <= typed.length - 3; i++)
        if (found.has(typed.slice(0, i)) && found.has(typed.slice(i))) return [typed.slice(0, i), typed.slice(i)];
    return null;
};

/** Words as a text: as they are, with spaces, without. Thousands of names are compared with the typed ones. */
const phrase = (words) => ({ words, joined: words.join(" "), glued: words.join("") });

/** How the typed words stand in one text: as all of it, as its start, each somewhere in it; null when they don't. */
const standsIn = ({ words, joined, glued }, { words: typed, joined: text, glued: whole }) => {
    if (glued === whole) return TIERS.EXACT;
    const last = typed.length - 1;
    let at = 0;
    while (at < last && at < words.length && same(typed[at], words[at])) at++;
    if (at === last && at < words.length) {
        const isWhole = same(typed[last], words[last]);
        if (isWhole && words.length === typed.length) return TIERS.EXACT;
        if (isWhole || words[last].startsWith(typed[last])) return TIERS.STARTS;
    }
    if (joined.startsWith(text) || (last > 0 && glued.startsWith(whole))) return TIERS.STARTS;
    for (const word of typed) if (!words.some((other) => closeness(word, other))) return null;
    return TIERS.WORDS;
};

const standsAll = (text, asked) => standsIn(text, asked) === TIERS.EXACT;

/** The other words and places a short start of a word finds are any: "lu" isn't Lucky Coins. */
const tells = (typed, word) => (typed.length > 2 ? closeness(typed, word) > 0 : same(typed, word));

/** How an entry that has every typed word was found (TIERS), and whether by what it gives instead of its name. */
const tierOf = ({ names, full, gives, known, also, place }, asked) => {
    const typed = asked.words;
    let tier = TIERS.MENTION;
    for (const text of names) tier = Math.min(tier, standsIn(text, asked) ?? tier);
    // Another full name for it counts like a name that starts with the words: "Owl" is Orion.
    if (tier > TIERS.STARTS && known.some((text) => standsAll(text, asked))) tier = TIERS.STARTS;
    if (full && typed.length > 1) {
        const stands = standsIn(full.text, asked) ?? tier;
        if (stands <= full.least) tier = Math.min(tier, stands);
    }
    const given = gives && standsIn(gives, asked);
    if (given !== null && given < tier) return { tier: given, given: true };
    if (tier < TIERS.MENTION) return { tier, given: false };
    const inName = (word, texts = names) => texts.some(({ words }) => words.some((other) => closeness(word, other)));
    const inPlace = (word) => place.some((other) => tells(word, other));
    const isInside = (texts) =>
        texts.some(({ words }) => typed.every((word) => words.some((other) => closeness(word, other, true))));
    const placed = (texts) =>
        typed.every((word) => inName(word, texts) || inPlace(word)) && typed.some((word) => inName(word, texts));
    if (placed(names)) return { tier: TIERS.PLACED, given: false };
    if (gives && placed([...names, gives])) return { tier: TIERS.PLACED, given: true };
    if (isInside(names)) return { tier: TIERS.INSIDE, given: false };
    if (gives && isInside([gives])) return { tier: TIERS.INSIDE, given: true };
    if (typed.every(inPlace)) return { tier: TIERS.PLACE, given: false };
    const isOther = (word) => also.some(({ words }) => words.some((other) => tells(word, other)));
    if (typed.every((word) => isOther(word) || inName(word) || inPlace(word)))
        return { tier: TIERS.OTHER, given: false };
    return { tier: TIERS.MENTION, given: false };
};

/** What the typed words add when they are (the start of) one of the entry's names, or all of it. */
const nameBonus = ({ names, gives, also }, { words: typed, joined: text, glued: whole }) => {
    let best = 0;
    const read = ({ words, joined, glued }, weight) => {
        let bonus = 0;
        if (joined === text || glued === whole) bonus = 60;
        else if (joined.startsWith(`${text} `)) bonus = 42;
        else if (words.length === typed.length && words.every((word) => typed.some((t) => closeness(t, word) > 0.9)))
            bonus = 50;
        else if (joined.startsWith(text)) bonus = 22;
        else bonus = 20 * (words.filter((word) => typed.some((t) => closeness(t, word) > 0.6)).length / words.length);
        best = Math.max(best, bonus * weight);
    };
    for (const name of names) read(name, NAME);
    if (gives) read(gives, NAME);
    for (const other of also) read(other, ALSO * 0.9);
    return best;
};

/** The ways to read the typed words: as they are, with a short form or an older name in full, two words as one. */
const readings = (index, typed) => {
    const out = [{ words: typed }];
    typed.forEach((word, i) => {
        const instead = (meaning, isOther) =>
            out.push({ words: [...typed.slice(0, i), ...wordsOf(meaning), ...typed.slice(i + 1)], isOther });
        for (const meaning of SHORT.get(word) ?? []) instead(meaning, false);
        for (const meaning of SAME.get(word) ?? []) instead(meaning, true);
    });
    if (typed.length > 1) {
        const beside = typed.map((word) => BESIDE.get(word) ?? word);
        if (beside.some((word, i) => word !== typed[i])) out.push({ words: beside });
        // "auto loot" finds "autoloot".
        if (index.found.has(typed.join(""))) out.push({ words: [typed.join("")] });
    }
    return out;
};

/** The typed words with the mistyped ones put right, the closest first; [] when none is a typo. */
const corrected = (index, typed, foundNothing) => {
    const isWrong = (word) => !SHORT.has(word) && !SAME.has(word) && !findWord(index, word).isWord;
    // "cape vein": both are words of the menu, but nothing has the two.
    const some = typed.some(isWrong);
    const wrong = typed.map((word) => (some ? isWrong(word) : foundNothing && typed.length > 1));
    let out = [[]];
    const each = typed.map((word, i) => {
        if (!wrong[i]) return [[word]];
        const halves = halvesOf(index, word);
        if (halves) return [halves];
        const meant = meantBy(index, word);
        const close = meant.length || !foundNothing ? meant : meantBy(index, word, true);
        return some && close.length ? close.map((other) => [other]) : [[word], ...close.map((other) => [other])];
    });
    for (const choices of each) out = out.flatMap((start) => choices.map((choice) => [...start, ...choice]));
    return out.filter((words) => words.join(" ") !== typed.join(" ")).slice(0, MOST_MEANT * 3);
};

/** What `typed` finds in `entries`: at -> { tier, score, given }, the best of every way to read it. */
const findAll = (index, entries, { needed, typed, all }, only) => {
    const out = new Map();
    const actions = typed.filter((word) => !needed.includes(word)).map((word) => findWord(index, word).hits);
    const oneLetter = needed.join("").length < 2;
    // "bags on", the star sign "A-1": the small word is part of the name.
    const hasSmall = all.length > typed.length;
    const isWhole = (at) => hasSmall && index.own[at].names.some(({ joined }) => joined === all.join(" "));
    // "drop" is its command, not each of the thousands of things it drops.
    const has = (word, others) => others.some((other) => closeness(word, other));
    const isOnlyVerb = (verbs, cheat, { names: [fill, says] }, words) => {
        if (!verbs.has(cheat)) {
            const verb = [cheat, ...says.words.filter((word) => !fill.words.includes(word))];
            verbs.set(
                cheat,
                words.every((word) => has(word, verb))
            );
        }
        return verbs.get(cheat) && !words.some((word) => has(word, fill.words));
    };
    for (const { words, isOther } of readings(index, needed)) {
        const verbs = new Map();
        const read = phrase(words);
        const withActions = phrase(typed);
        const [first, ...others] = words.map((word) => findWord(index, word).hits).sort((a, b) => a.size - b.size);
        for (const [at, one] of first) {
            let sum = one;
            for (const other of others) sum = other.has(at) ? sum + other.get(at) : NaN;
            if (!sum) continue;
            const entry = entries[at];
            // One letter starts thousands of names of items and lines: it finds the pages and cheats it starts.
            if (
                (only && !only(entry)) ||
                (oneLetter && (entry.target.fill || isLine(entry) || entry.kind === "Setting") && !isWhole(at))
            )
                continue;
            const own = index.own[at];
            if (entry.target.fill && isOnlyVerb(verbs, entry.target.cheat, own, words)) continue;
            let { tier, given } = tierOf(own, read);
            // A short start of a word that is only in what is said about it.
            if (tier === TIERS.MENTION && words.some((word) => word.length < 3)) continue;
            if (isOther) tier = Math.max(tier, TIERS.OTHER);
            let bonus = nameBonus(own, read);
            // What players call it comes before a page's own words ("money").
            if (own.asked.some((text) => standsAll(text, read))) bonus += 25;
            let helped = 0;
            if (actions.length) {
                // Its whole name, what to do included ("unlock portals"), beats the thing alone ("Portals").
                const withAll = actions.every((hits) => hits.has(at)) ? tierOf(own, withActions) : null;
                if (withAll && withAll.tier <= tier + 2) ({ tier, given } = withAll);
                else if (tier < TIERS.PLACE) tier = Math.min(tier + 2, TIERS.PLACE);
                bonus = Math.max(bonus, nameBonus(own, withActions) * 1.4);
                for (const hits of actions) helped += 12 * (hits.get(at) ?? 0);
            }
            if (isWhole(at)) [tier, bonus] = [TIERS.EXACT, 200];
            const isNamed = tier < TIERS.MENTION;
            // Codes: Raw settings by their description, Account Options by their slot.
            if (entry.kind === "Option" || entry.target.view === "RAW") tier = Math.max(tier, TIERS.RAW);
            else if (entry.target.fill) {
                // "copper ore" isn't all of "Drop Copper Ore".
                if (tier === TIERS.EXACT && !standsAll(own.names[1], read) && !actions.length) tier = TIERS.STARTS;
                // That is the one people mean, not "Stop Copper Ore dropping".
                if (REPEATS.test(entry.command)) tier = Math.max(tier, TIERS.PLACE);
            }
            // Slots named for it, then slots that mention it, each in slot order.
            const adds = entry.kind === "Option" ? (isNamed ? 30 : 0) : bonus + helped + rankOf(entry);
            const score = (100 * sum) / words.length + adds;
            const before = out.get(at);
            if (!before || tier < before.tier || (tier === before.tier && score > before.score))
                out.set(at, { at, entry, tier, score, given });
        }
    }
    return out;
};

const isTab = ({ entry: { target } }) => Boolean(target.tab && !target.part);
// Of two found as well a page comes before a tab on another page (Automation's Overview, Menagerie's).
const byTier = (a, b) =>
    a.tier - b.tier || b.score - a.score || (a.entry.group ?? 0) - (b.entry.group ?? 0) || isTab(a) - isTab(b);

/** An entry as it is shown: a line found by what it gives goes by that, its own name ends its path. */
const shown = ({ entry, given, tier, score }) => ({
    ...entry,
    name: given ? entry.gives : (entry.name ?? entry.label),
    where: given ? pathOf(entry) : entry.where,
    mentions: tier === TIERS.MENTION,
    score,
});

/**
 * Search the menu: every entry that has all the typed words, best first, `most` at most, each as it is shown (`name`,
 * `where`), and whether it only `mentions` them in its description. Nothing found is an empty list, never the nearest
 * unrelated rows. `only` keeps the entries it says yes to; what counts as a typo is still judged by the whole menu's
 * words.
 */
export const searchMenu = (entries, query, only = null, most = MAX_RESULTS) => {
    const all = wordsOf(query);
    if (!all.length) return [];
    const index = indexOf(entries);
    const telling = all.filter((word) => !FILLER.has(word));
    const typed = telling.length ? telling : all;
    const things = typed.filter((word) => !ACTIONS.has(word));
    const thing = things.filter((word) => !TROUBLE.has(word));
    const named = thing.length ? thing : things;
    const needed = named.length ? named : typed;
    const asked = { needed, typed: named.length ? typed.filter((word) => !TROUBLE.has(word)) : typed, all };

    const found = [...findAll(index, entries, asked, only).values()];
    const real = found.filter(({ tier }) => tier < TIERS.MENTION);
    // Typos come under everything that was found as typed.
    if (real.length < ENOUGH) {
        const seen = new Set(real.map(({ entry }) => entry));
        for (const words of corrected(index, needed, !found.length))
            for (const hit of findAll(index, entries, { needed: words, typed: words, all: words }, only).values())
                if (hit.tier < TIERS.MENTION && !seen.has(hit.entry)) {
                    seen.add(hit.entry);
                    real.push({ ...hit, tier: hit.tier + TIERS.TYPO });
                }
    }
    const hits =
        real.length < ENOUGH && !real.some(({ tier }) => tier >= TIERS.TYPO)
            ? [...real, ...found.filter((hit) => !real.includes(hit))]
            : real;

    // A page isn't listed for its other words when what stands on it is.
    const places = new Set();
    for (const { entry, tier } of hits) if (tier % TIERS.TYPO < TIERS.OTHER) places.add(entry.where);
    const isListed = (path) => [...places].some((where) => where === path || where?.startsWith(`${path} › `));
    const hasOne = ({ at }) =>
        needed.some((word) => index.own[at].names.some(({ words }) => words.some((other) => same(word, other))));
    const isDouble = (hit) =>
        !hit.entry.kind &&
        !isPart(hit.entry) &&
        [TIERS.OTHER, TIERS.MENTION].includes(hit.tier % TIERS.TYPO) &&
        !hasOne(hit) &&
        isListed(pathOf(hit.entry));

    // "killroy" finds its page, not a list of everything on it: the rest of that comes last. So do the third and later
    // of the lines with one name ("Drop Rate %"), after the other names.
    const parts = new Map();
    const names = new Map();
    const values = new Map();
    const count = (map, key) => (map.set(key, (map.get(key) ?? 0) + 1), map.get(key));
    // Of thousands of items only the best can show: the others are never put in order.
    const isValue = ({ entry }) => Boolean(entry.target.fill);
    const ranked = [
        ...hits.filter((hit) => !isValue(hit) && !isDouble(hit)).sort(byTier),
        ...hits
            .filter(isValue)
            .sort(byTier)
            .slice(0, MAX_VALUES * most),
    ]
        .map((hit) => {
            const { entry, tier, given } = hit;
            const step = tier % TIERS.TYPO;
            const late = (to) => ({ ...hit, tier: tier - step + to, score: hit.score - 200 });
            if (entry.target.fill) {
                const isAsked = needed.some((word) => same(word, entry.target.cheat));
                return !isAsked && step < TIERS.PLACE && count(values, entry.target.cheat) > MAX_VALUES
                    ? late(TIERS.PLACE)
                    : hit;
            }
            if (entry.kind && entry.kind !== "Setting") return hit;
            const onPage = (isPart(entry) || entry.kind === "Setting") && step >= TIERS.PLACED && step <= TIERS.PLACE;
            if (onPage && count(parts, entry.target.page ?? entry.target.cheat) > MAX_PARTS) return late(TIERS.PLACE);
            // Pages and tabs of one name ("Upgrades") are each the thing itself, lines and settings are many.
            if (!entry.kind && !isPart(entry)) return hit;
            const name = (given ? entry.gives : (entry.name ?? entry.label)).toLowerCase();
            if (step >= TIERS.INSIDE || count(names, name) <= MAX_SAME) return hit;
            return late(step === TIERS.EXACT ? TIERS.STARTS : TIERS.INSIDE);
        })
        .sort(byTier);
    return withOptions(index, entries, ranked, { query, only, most }).map(shown);
};

/** `ranked` with the best few slots of Account Options in the room pages and cheats leave, then a line for the rest. */
const withOptions = (index, entries, ranked, { query, only, most }) => {
    const isSlot = ({ entry }) => entry.kind === "Option";
    // A slot whose row on Account Options has the typed text: the page shows it for the same search.
    const text = pageWords(query);
    const onPage = (at) => entries[at].text.includes(text) && (!only || only(entries[at]));
    const others = ranked.filter((hit) => !isSlot(hit));
    const slots = ranked.filter(isSlot);
    const seen = new Set(slots.map(({ at }) => at));
    const total = index.options.filter(onPage);
    if (others.filter(({ tier }) => tier !== TIERS.MENTION).length < ENOUGH)
        for (const at of total)
            if (!seen.has(at)) slots.push({ at, entry: entries[at], tier: TIERS.MENTION, score: 0 });
    if (!slots.length) return others.slice(0, most);
    const some = slots.slice(0, Math.min(MAX_OPTIONS, Math.max(MAX_RESULTS - 1 - others.length, 1)));
    const rest = total.length - some.filter(({ at }) => onPage(at)).length;
    if (rest > 0)
        some.push({
            entry: {
                kind: "Option",
                more: rest,
                label: `${rest} more in Account Options`,
                where: some[0].entry.where.split(" › ").slice(0, 1).join(" › "),
                command: "",
                target: { view: "ACCOUNT_OPTIONS", query: query.trim() },
            },
            tier: some[some.length - 1].tier,
            score: 0,
        });
    return [...others.slice(0, most - some.length), ...some].sort((a, b) => a.tier - b.tier);
};

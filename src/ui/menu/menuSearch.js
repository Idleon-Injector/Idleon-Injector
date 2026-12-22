/**
 * What the menu's search finds, and in what order. Pure functions only, so Node tests can import it.
 *
 * Every word of a search has to be found in an entry: in its name, in the words it is also known by (its page's
 * keywords and menu/playerWords.js), in where it is or in its description. A typed word finds the words that start with
 * it, its plural, its short form's meaning ("dr") and, when nothing in the menu is called that, words one or two typos
 * away. Words that only say what to do ("unlock", "max", "how") help an entry that has them, and never hide one that
 * doesn't.
 *
 * scripts/menu-search-finds.test.mjs measures it on what players really looked for.
 */

import { BESIDE_OTHERS, PLAYER_WORDS, SHORT_FORMS, SPELLINGS } from "./playerWords.js";

const MAX_RESULTS = 8;
// Account Options' slots shown at most, then one line for the rest, so 700 slots never push pages and cheats out.
const MAX_OPTIONS = 3;
// What stands on one page, before everything else that was found.
const MAX_PARTS = 2;
// Entries taken apart in one go: well under a frame on a slow PC.
const SLICE = 60;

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

/**
 * An entry's key in PLAYER_WORDS: a place by its path as the results show it ("World 1 › Pets"), a cheat by its command.
 */
export const entryKey = (entry) => {
    if (entry.kind === "Setting") return entry.target.setting ?? "";
    if (entry.kind) return entry.command;
    return entry.where && entry.target.page !== null ? `${entry.where} › ${entry.label}` : entry.label;
};

const singular = (word) => (word.length > 3 ? word.replace(/s+$/, "") : word);
const samePlural = (a, b) => (a.endsWith("s") || b.endsWith("s")) && singular(a) === singular(b);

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
            const same = typed[i - 1] === word[j - 1];
            let cost = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (same ? 0 : 1));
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
// A name typed out in full comes first, whatever its rank.
const WHOLE = 200;

// Commands that list the same items again; "drop" is the one people mean.
const REPEATS = /^(nomore|multiplestacks|gga|ggk|eggk|bags|chests|search|list) /;
const isAutomation = (entry) => entry.target.world === "automation" && Boolean(entry.target.page);
/** What comes first of two entries that match as well. */
const rankOf = (entry) => {
    if (entry.kind === "Option") return 0;
    if (entry.kind === "Setting") return 2;
    if (entry.kind && REPEATS.test(entry.command)) return -45;
    if (entry.kind && entry.command.startsWith("automation ")) return -5;
    // "exp" is more of it, not a reset of a broken one.
    if (entry.kind && entry.command.startsWith("wipe ")) return 8;
    if (entry.kind) return entry.target.fill ? 0 : 18;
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
    const names = [];
    // Thousands of items share their texts: each is taken apart once.
    const read = new Map();
    const wordsIn = (text) => {
        if (!read.has(text)) read.set(text, wordsOf(text));
        return read.get(text);
    };
    const alsoOf = (entry) => [...(entry.words ?? []), ...(PLAYER_WORDS[entryKey(entry)] ?? [])];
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
        // One of the thousands of values a command takes ("drop · Copper Ore"): found by its names alone.
        const isValue = Boolean(entry.target.fill);
        const itemLike = isValue || (Boolean(entry.kind) && (entry.kind === "Option" || rankOf(entry) <= 0));
        const nameTexts = [entry.label, entry.name].filter(Boolean);
        if (isAutomation(entry)) nameTexts.push(`${entry.label} automation`);
        if (entry.kind && entry.command) nameTexts.push(entry.command);
        // A command without its group too: "portals" is "unlock portals".
        const also = entry.command ? [...alsoOf(entry), entry.command.replace(/^\S+ /, "")] : alsoOf(entry);
        const own = [];
        for (const [texts, weight] of [
            [nameTexts, NAME],
            [also, ALSO],
        ])
            for (const text of texts) {
                const words = wordsIn(text);
                own.push({ text, words, weight, joined: words.join(" "), glued: words.join("") });
                for (const word of words) {
                    put(word, weight);
                    if (!itemLike) known.add(word);
                }
                // "equipmenthats7" finds EquipmentHats7.
                for (const code of text.split(/[^A-Za-z0-9]+/))
                    if (/[a-z][A-Z]/.test(code)) put(code.toLowerCase(), weight);
                // "deathnote" finds "Death Note".
                if (!isValue && words.length > 1 && words.length < 4) put(words.join(""), weight * 0.97);
            }
        // "power statue" is Power on the Statues page.
        if (entry.target.bonus !== undefined) {
            const words = wordsIn(`${entry.label} ${entry.where.split(" › ").pop()}`);
            own.push({ text: entry.label, words, weight: NAME, joined: words.join(" "), glued: words.join("") });
        }
        names.push(own);
        if (isValue) continue;
        if (entry.kind && entry.kind !== "Option")
            for (const word of [entry.command, ...(entry.words ?? [])]
                .join(" ")
                .toLowerCase()
                .split(/[^a-z0-9]+/))
                if (word) glued.add(word);
        for (const word of wordsIn(entry.note ?? entry.where ?? "")) put(word, PLACE);
        for (const word of wordsIn(entry.description ?? "")) put(word, ABOUT);
        if (entry.target.tab || entry.target.part)
            for (const word of pageWordsOf.get(entry.target.page) ?? []) put(word, PLACE);
    }
    const options = entries.flatMap((entry, at) => (entry.kind === "Option" ? [at] : []));
    return { found, glued, known, names, options, vocabulary: [...found.keys()] };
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
 * Every entry one typed word finds, with how well (0 to 1). A word nothing in the menu goes by is taken for a typo of one
 * something does; `loose` takes it for one either way.
 */
const findWord = (index, typed, loose = false, meanings = SHORT.get(typed) ?? []) => {
    const hits = new Map();
    const take = (word, quality, least = 0) => {
        const list = index.found.get(word);
        for (let i = 0; i < list.length; i += 2) {
            const score = quality * list[i + 1];
            if (list[i + 1] > least && score > (hits.get(list[i]) ?? 0)) hits.set(list[i], score);
        }
    };
    let isWord = meanings.length > 0;
    for (const word of index.vocabulary) {
        const quality = closeness(typed, word, index.glued.has(word));
        if (!quality) continue;
        take(word, quality);
        if (index.known.has(word)) isWord = true;
    }
    for (const meaning of meanings) {
        const [first, ...others] = wordsOf(meaning).map((word) => findWord(index, word, false, []));
        for (const [at, score] of first) {
            const least = Math.min(score, ...others.map((other) => other.get(at) ?? 0));
            if (least * 0.98 > (hits.get(at) ?? 0)) hits.set(at, least * 0.98);
        }
    }
    if ((isWord && !loose) || typed.length < 4 || /\d/.test(typed)) return hits;
    for (const word of index.vocabulary) {
        if (word[0] !== typed[0] || word.length < 4) continue;
        // Two typos only in a longer word, and only for what the menu itself names: 10,000 items are close to anything.
        const most = typed.length > 5 && index.known.has(word) ? 2 : 1;
        const wrong = typos(typed, word, most);
        if (wrong <= most) take(word, 0.75 - 0.15 * wrong, PLACE);
    }
    return hits;
};

/** What the typed words add when they are (the start of) one of the entry's names, or all of it. */
const nameBonus = (own, typed) => {
    const text = typed.join(" ");
    const glued = typed.join("");
    let best = 0;
    for (const { words, weight, joined, glued: name } of own) {
        if (!words.length) continue;
        let bonus = 0;
        if (joined === text || name === glued) bonus = 60;
        else if (joined.startsWith(`${text} `)) bonus = 42;
        else if (words.length === typed.length && words.every((word) => typed.some((t) => closeness(t, word) > 0.9)))
            bonus = 50;
        else if (joined.startsWith(text)) bonus = 22;
        else {
            const covered = words.filter((word) => typed.some((t) => closeness(t, word) > 0.6)).length;
            bonus = 20 * (covered / words.length);
        }
        best = Math.max(best, bonus * weight * (weight === NAME ? 1 : 0.9));
    }
    return best;
};

/** The word the player knows it by, when its name doesn't have what was typed: `matches "Kangaroo"`. */
const matchedWord = (entry, own, typed) => {
    const hits = (words) => typed.filter((t) => words.some((word) => closeness(t, word) > 0.6)).length;
    const inName = Math.max(...own.map(({ words, weight }) => (weight === NAME ? hits(words) : 0)));
    if (inName === typed.length) return null;
    const best = own.filter(({ weight }) => weight !== NAME).sort((a, b) => hits(b.words) - hits(a.words))[0];
    if (best && hits(best.words) > inName) return best.text;
    if (inName) return null;
    return (entry.description ?? "").split(/[^A-Za-z0-9']+/).find((word) => word && hits(wordsOf(word))) ?? null;
};

/**
 * Search the menu: every entry that has all the typed words, best first, `most` at most, each with its `score` and
 * the word it `matched` by when that isn't in its name. A page, tab or cheat of that name comes first, then the ones
 * known by it, then the ones it only describes. Nothing found is an empty list, never the nearest unrelated rows.
 * `only` keeps the entries it says yes to; what counts as a typo is still judged by the whole menu's words.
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
    const meant = needed.length > 1 ? needed.map((word) => BESIDE.get(word) ?? word) : needed;
    const extra = named.length ? typed.filter((word) => ACTIONS.has(word)) : [];

    const scores = new Map();
    const find = (loose) => {
        const [first, ...others] = needed.map((word, i) =>
            findWord(index, word, loose, meant[i] === word ? undefined : [meant[i]])
        );
        for (const [at, score] of first) {
            let sum = score;
            for (const other of others) sum = other.has(at) ? sum + other.get(at) : NaN;
            if (sum) scores.set(at, sum / needed.length);
        }
    };
    find(false);
    // "cape vein": both are words of the menu, but nothing has the two.
    if (!scores.size) find(true);
    const extras = extra.map((word) => findWord(index, word));
    // "auto loot" finds "autoloot".
    if (typed.length > 1 && index.found.has(typed.join(""))) {
        const list = index.found.get(typed.join(""));
        for (let i = 0; i < list.length; i += 2)
            scores.set(list[i], Math.max(scores.get(list[i]) ?? 0, list[i + 1] * 0.97));
    }

    // A slot whose row on Account Options has the typed text: the page shows it for the same search.
    const text = pageWords(query);
    const onOptionsPage = (entry) => entry.text.includes(text);
    let optionCount = 0;
    for (const at of index.options) {
        if (!onOptionsPage(entries[at])) continue;
        optionCount++;
        if (!scores.has(at)) scores.set(at, 0.3);
    }

    const hits = [];
    const oneLetter = needed.join("").length < 2;
    for (const [at, score] of scores) {
        const entry = entries[at];
        if (only && !only(entry)) continue;
        // One letter starts thousands of names of items and lines: it finds the pages and cheats it starts.
        if (oneLetter && (entry.target.fill || entry.target.bonus !== undefined)) continue;
        const own = index.names[at];
        // Slots named for it, then slots that mention it, each in slot order.
        if (entry.kind === "Option") {
            hits.push({ at, entry, score: 100 * score + (nameBonus(own, needed) > 10 ? 30 : 0) });
            continue;
        }
        let bonus = Math.max(nameBonus(own, needed), nameBonus(own, meant));
        let helped = 0;
        if (extras.length) {
            // Its whole name, what to do included ("unlock eventshop"), beats the thing alone ("Event Shop").
            bonus = Math.max(bonus, nameBonus(own, typed) * 1.4);
            for (const extraHits of extras) helped += 12 * (extraHits.get(at) ?? 0);
        }
        // "bags on": the small word is part of the name.
        if (all.length > typed.length && own.some(({ joined, weight }) => weight === NAME && joined === all.join(" ")))
            bonus = WHOLE;
        hits.push({ at, entry, score: 100 * score + bonus + helped + rankOf(entry) });
    }
    // Of two with the same score a page comes before a tab on another page (Automation's Overview, Menagerie's).
    const isTab = ({ entry: { target } }) => Boolean(target?.tab && !target.part);
    const byRank = (a, b) => b.score - a.score || (a.entry.group ?? 0) - (b.entry.group ?? 0) || isTab(a) - isTab(b);
    hits.sort(byRank);
    // "killroy" finds its page, not a list of everything on it: the rest of that comes last, when there is room.
    const parts = new Map();
    const crowd = [];
    const ranked = hits.filter((hit) => {
        const { target, kind } = hit.entry;
        if (!target.part || kind) return true;
        parts.set(target.page, (parts.get(target.page) ?? 0) + 1);
        return parts.get(target.page) <= MAX_PARTS || void crowd.push({ ...hit, score: hit.score - 2 * WHOLE });
    });
    if (most > MAX_RESULTS) ranked.push(...crowd);
    const result = ({ at, entry, score }) => ({
        ...entry,
        matched: entry.kind === "Option" ? null : matchedWord(entry, index.names[at], needed),
        score,
    });
    // Slots only take the room pages and cheats leave, or one row when they leave none.
    const others = ranked.filter(({ entry }) => entry.kind !== "Option");
    const best = ranked.slice(0, MAX_RESULTS).filter(({ entry }) => entry.kind === "Option").length;
    const options = ranked
        .filter(({ entry }) => entry.kind === "Option")
        .slice(0, Math.min(MAX_OPTIONS, Math.max(best, MAX_RESULTS - 1 - others.length, 1)));
    if (!options.length) return ranked.slice(0, most).map(result);
    // The best few slots, then "12 more in Account Options", which opens the page searched for the same words.
    const rest = optionCount - options.filter(({ entry }) => onOptionsPage(entry)).length;
    if (rest)
        options.push({
            score: options[options.length - 1].score,
            entry: {
                kind: "Option",
                more: rest,
                group: Infinity,
                label: `${rest} more in Account Options`,
                where: "Option · Account Options",
                command: "",
                description: "",
                target: { view: "ACCOUNT_OPTIONS", query: query.trim() },
            },
        });
    return [...others.slice(0, most - options.length), ...options].sort(byRank).map(result);
};

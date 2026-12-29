/**
 * A page of things with a number or an on and off: upgrades, trades, trophies, unlocks. Each is the game's picture in a
 * grid, by group, with its level under its name (PressPage.js); a pressed one shows on the right what it gives, its
 * fields and its switches (PressParts.js). With none pressed the same place changes a whole group: the number typed for
 * all, Max all, or all of them on. What a page has besides (a currency, tries left) are small tiles over the groups,
 * which no tool for all touches.
 *
 * The page only says what there is. `read` gives the groups with the values the game holds, on every load:
 *
 *     UpgradesPage({
 *         title: "Zenith Market",
 *         description: "Zenith Market upgrade levels.",
 *         word: (n) => (n === 1 ? "upgrade" : "upgrades"),
 *         read: async () => [{ id: "upgrades", label: "Upgrades", things: [
 *             { id: "0", name: "Statue Finding", picture: "statue:0", words, fields: [{ path: "Spelunk[45][0]", value: 3, max: 50 }] },
 *         ] }],
 *     })
 */
import van from "../../../../vendor/van-1.6.0.js";
import { isSearching, shownBySearch } from "../../../../menu/pageSearch.js";
import { gga, readGgaMany } from "../../../../services/api.js";
import { captureGesture } from "../../../../services/changeLog.js";
import { countWord, tellPath } from "../../../../services/changeWords.js";
import { art, artReady, loadArt, NOTHING } from "../../../../services/gamePictures.js";
import { formattedStep, noCommas } from "../../../../utils/numberFormat.js";
import { useAccountLoad } from "../accountLoadPolicy.js";
import {
    bonusText,
    buildNodes,
    getOrCreateState,
    isOverLimit,
    joinClasses,
    largeFormatter,
    largeParser,
    oneAtATime,
    resolveNumberInput,
    resolveValue,
    runBulkSet,
    sentencesOf,
    toInt,
    toNodes,
    useWriteStatus,
    writeManyVerified,
    writeVerified,
} from "../accountShared.js";
import { EditableNumberRow } from "../EditableNumberRow.js";
import { AllToTool } from "../BulkActionBar.js";
import { loadParts, TabbedList, ToolsTray } from "../tabShared.js";
import { EmptyState } from "../../../EmptyState.js";
import { ActionButton } from "./ActionButton.js";
import {
    ACCOUNT,
    failedFlip,
    notSaved,
    onOther,
    pictureIn,
    PressAll,
    PressChoices,
    PressGrid,
    PressHead,
    PressSide,
    PressSwitch,
    PressTile,
    tileSwitch,
    usePress,
} from "./PressPage.js";
import {
    BigPicture,
    fullText,
    PressField,
    PressFrame,
    PressLevel,
    PressAllLine,
    PressList,
    PressRest,
    PressSteps,
    SetAllLevels,
    useFailures,
    useTiles,
} from "./PressParts.js";

const { div, h2, h3, img, input, label: labelTag, span } = van.tags;

// A board's square, twice the game's 30 px: as big as the page shows it where there is room.
const SQUARE = [60, 60];

/** A number under a picture: in full below 100,000, shortened above it (3.48T), as on Cards. */
export const amountText = (n) => {
    if (n < 0) return `-${amountText(-n)}`;
    return n < 1e5 ? (Math.round(100 * n) / 100).toLocaleString("en-US") : largeFormatter(n);
};
/** A tile's quiet lines where one number doesn't say it. */
export const noteLines = (...lines) => span({ class: "press-note" }, ...lines.map((line) => span(line)));
// A field without a max shows its number in full, up to one too long to read, and − and + move it by one.
const FULL_BELOW = 1e15;

// The number in a game text the menu can't work out ("Total Bonus:+$%", "You have ^ Depths"): that sentence goes.
const LIVE = /[$^~&#]/;
const LIVE_ALL = /[$^~&#]/g;

/**
 * What an upgrade gives, from the game's own text: `now(level)` the sentence with its number at that level, `short` the
 * same without one (for a search), `also(level)` what else the text says, `more` that without numbers. Every `{` in the
 * text is the bonus and every `}` the multiplier it makes, as the game puts them in; `gives(level)` works the bonus out
 * as the game does, and null says its number isn't known: then no sentence has one.
 */
export const upgradeWords = (raw, gives = () => null) => {
    const all = String(raw ?? "")
        .split("@")
        .flatMap(sentencesOf)
        .filter((sentence) => /[a-z]/i.test(sentence));
    const known = all.filter((sentence) => !LIVE.test(sentence));
    // Where that is all it says, it stands without the number.
    const says = known.length
        ? known
        : all.map((sentence) => sentence.replace(/[$^~&#]x/g, "}x").replace(LIVE_ALL, "{"));
    const main = says.find((sentence) => /[{}]/.test(sentence)) ?? says[0] ?? "";
    const others = says.filter((sentence) => sentence !== main);
    const plain = (n) => (n < 1e6 ? n.toLocaleString("en-US", { maximumFractionDigits: 2 }) : largeFormatter(n));
    const fill = (sentence, level) => {
        const bonus = known.length ? gives(level) : null;
        if (bonus === null || !/[{}]/.test(sentence)) return null;
        return sentence.replace(/[{]/g, plain(bonus)).replace(/[}]/g, plain(1 + bonus / 100));
    };
    const also = (level) =>
        others
            .map((sentence) => fill(sentence, level) ?? (/[{}]/.test(sentence) ? bonusText(sentence) : sentence))
            .join(" ");
    const short = bonusText(main);
    return {
        short,
        also,
        more: others.map((sentence) => (/[{}]/.test(sentence) ? bonusText(sentence) : sentence)).join(" "),
        now: (level) => {
            // "Also, 2x EXP": the sentence it follows stands under it, or nowhere.
            const said = fill(main, level)?.replace(/^Also,?\s+/i, "");
            return said ? said.charAt(0).toUpperCase() + said.slice(1).replace(/\.$/, "") : short;
        },
    };
};

/**
 * The switches of things that open one after another as a number goes up: the 12th territory once 12 are unlocked, a bonus
 * at the arena's round 35. `on(need)` is a thing's `on`: turned on, the number goes up to `need`; turned off, to one
 * under it. `flip` goes into their group's `flip`. The number is a field without a key of the thing `id`. Each save starts
 * from what the game holds by then: turning on only raises it, turning off only lowers it.
 */
export const openedBy = ({ held, hold }, { id, path, label = "Unlocked", off = "Locked", needOf }) => {
    const now = () => held(id, path);
    const save = async (from) => {
        const holds = toInt(await gga(path), { min: 0 });
        const next = from(holds);
        if (next !== holds) await writeVerified(path, next);
        hold(id, path, next);
    };
    const upTo = (need) => save((holds) => Math.max(holds, need));
    const under = (need) => save((holds) => Math.min(holds, need - 1));
    const lowest = (things) => Math.min(...things.map(needOf));
    return {
        on: (need) => ({
            label,
            off,
            is: () => now() >= need,
            note: () => (now() >= need ? "The ones after it go with it." : "The ones before it come with it."),
            takesMore: true,
            write: (on) => (on ? upTo(need) : under(need)),
        }),
        flip: {
            write: (things, on) =>
                (on ? upTo(Math.max(...things.map(needOf))) : under(lowest(things))).then(() => things),
            // Off takes every later one along, also the ones a search doesn't show: the question counts them.
            also: (all, things) => all.filter((thing) => needOf(thing) >= lowest(things)),
        },
    };
};

/** The groups' pictures: how much room one has in its tile, in px; `large` for a page of a few things. */
const BOXES = { tile: [80, 76], large: [128, 112], small: [52, 50], dropped: [60, 52] };
/** What a picture needs of the grid's width before its line holds that many (a group's own `columns`). */
const OWN_COLUMN = 92;
/** Of a group of more than these (every item of the game), what is made with the page, and how many follow at a time. */
const MANY = 200;
const FIRST = 80;
const SLICE = 40;
/** The pick that changes every group of a tab. */
const ALL = "all";
/** A group's picture on the right, where the group to change is picked: as many stand on one line, up to five. */
const choiceBox = (n) => (n < 3 ? [96, 66] : n === 3 ? [84, 66] : n === 4 ? [66, 66] : n < 9 ? [56, 66] : [50, 66]);

/**
 * @param {object} opts
 * @param {string} opts.title
 * @param {string} opts.description
 * @param {string} [opts.page] the page's id, when its tabs are places the menu's search opens (definePage's `tabs`)
 * @param {string} [opts.what] what a pressed one is, for assistive technology ("Trade")
 * @param {{ id: string, label: string, all?: string, part?: object }[]} [opts.tabs] a group's `tab` names the one it
 *   stands on. `all` ("All"): the first pick with nothing pressed, which changes every group of that tab. `part`: a tab
 *   that is a page of its own (the farm's field): { content, load(), busy?(), rest?({ press, activeId, hidden }) }; `rest`
 *   makes its PressRest, what changes all of it on the right
 * @param {{ val: string }} [opts.activeId] the open tab, for a page with a `part` that needs it
 * @param {string} [opts.rootClass] a class of the page's own
 * @param {(n: number) => string} opts.word what the things are ("upgrades"), where a group doesn't say its own
 * @param {(ctx: { held: (id: string, key?: string) => *, hold: (id: string, key: string, value: *) => void,
 *   flip: (ids: string[], on: boolean) => Promise, picked: () => string|null, inTurn, reload, failureOf }) =>
 *   Promise<Group[]>} opts.read
 *   `held(id, key)`: what a thing's field (or its switch, "on") holds now, for a line that follows it; `hold` says what it
 *   holds after another thing's save moved it; `flip(ids, on)`: turns some of one group's things on or off, for a switch of
 *   the page's own; `picked()`: the field that is changed for all now, for a line that says that one; `inTurn(task)` runs
 *   what a page's own nodes save, in turn with the rest; `reload()` reads the page again; `failureOf(id, name)` is the state
 *   for why it failed, which the tile says too
 * @param {() => *} [opts.total] what the game makes of it all, beside the title
 * @param {string} [opts.opens] the thing that is open from the start, on a page with nothing to change at once
 * @param {(things: Thing[]) => Promise<Array<[string, string]>>} [opts.gives] what things give now where only the game can work it out:
 *   [thing id, text]; asked again after every save, and it stands in place of `words`
 * @param {string} [opts.empty] what the page says when the game has none
 * @param {{ pick?: string, wrap?: boolean }} [opts.tabbed] TabbedList's own: `pick` for tabs that are a row of pictures
 *   (each with its `art`), `wrap` for more tabs than a phone's line holds
 * @param {object} [opts.automation] the page's automation, linked beside the title (PressFrame's own)
 *
 * A Group is { id, tab?, label?, short?, note?(): string, word?(n), small?, large?, board?, words?, fits?, wraps?, columns?,
 * picture?, things, sets?, reset?, flip? }:
 *   `tab`: the tab it stands on, or a list of them for what several share (the Compass's dust, over each path);
 *   `small`: what the page has besides, over the groups (no tool for all touches it, unless it says so itself in `sets`:
 *     it is then the last pick, called `short`);
 *   `board`: its things are squares of a board that many to a line, each at its `place` ([column, row], from 1) with only
 *     its level on it: the game's own square of that level (`picture`), with what lies on it (`over`), or the number
 *     where the game hands none over; their names stand on the right;
 *   `missing`: the words of a switch over the grid that leaves only the things that are off ("Missing only");
 *   `words`: its things have no pictures in the game: tiles of their names, with a level or their note under those that have one;
 *     `picture` stands for them on the right;
 *   `fits`: other words under its names that stand whole on one line ("Cloud Discover");
 *   `box`: its pictures' room in a tile ([width, height]), for ones that lie flat;
 *   `wraps`: in narrow tiles its notes have two lines, for the ones that don't fit on one ("Lv 14 · Organic");
 *   `short`: its name where it is picked ("Day" of "Day Market");
 *   `picture`: also the group's own sign where it is picked (a colour's essence), in place of its first thing's;
 *   `columns`: how many the game shows to a line, the widest first ([10, 5]);
 *   `job`: groups with the same { id, label } are changed together (what each cave holds), by the first one's `sets`;
 *   `sets`: which fields a tool for all changes, [{ field: key, label, word?, picture? }]; the first field when not given, []
 *     for none, "*" for every field of a thing (`word` says what those are). One for a field with `steps` gives all the same
 *     step (AllToTool), asking first where it lowers one; `after()` runs once they are saved, and until it worked
 *     (`behind()`) a step they all have can be pressed again. `to`: [{ label: "Refill all", value }, { label: "Empty all",
 *     verb: "Empty", value }]: two buttons in a number's place, the second asks first;
 *   `tools`: { node(ask, { bulk, unread }), where?() } in the place of all of these, for what only this page changes at
 *     once, and `where` its line under the count;
 *   `reset`: { label: "Reset all", verb: "Reset", to: "to 0" }, a second button that takes its numbers to 0, asking first;
 *   `flip`: { on: "Unlock all", did: "unlocked", label?, picture?, disabled?(), write?(things, on) } for things with
 *     `on`: turns all of them on. `write` resolves to the ones that took. `off`: { label: "Lock all", verb: "Lock" }: a second button turns
 *     them off again, asking first (`write(things, false)`); `also(all, things)`: the ones that go off with `things`.
 * The page keeps its tiles while a read brings the same things (`key` in `load`), and what a thing works out by itself
 * (`note`, `mark`, `lines` that are functions, `write`, `disabled`) stays the first read's: it asks a state for what can
 * change, never what `read` had in hand.
 * A Thing is { id, name, full?, picture: "kind:name", instead?, looks?, trim?, moving?, words?, lines?, note?, mark?,
 * bare?, search?, fields?, on?, switches?, more?, sideClass?, remove? };
 * one the game never gives a level (its max is 0) comes without fields.
 *   `instead`: the picture of one whose own the game may not have;
 *   `picture`: a function for one that changes with what the page holds, `looks` then every one it can be;
 *   `moving()`: a picture that moves while its tile is pointed at (MobPicture), in the still one's place in the grid;
 *   `trim`: its picture lies small in an empty frame, which is left away (a number: the biggest step it's drawn at);
 *   `search`: more words the top bar finds it by, a function where they follow what it holds;
 *   `words`: upgradeWords; `lines`: other lines under the name (text, or functions of it);
 *   `note(value, max)`: the tile's quiet line in place of its level; `mark()`: a word after the level ("×2");
 *   `on`: { label: "Unlocked", off: "Locked", path, value: boolean, held?: [off, on], note?, disabled?, write?(on) }; `is()`
 *     in `value`'s place where a number or a list says it (the 12th territory is open once 12 are): `write` moves that;
 *     `takesMore`: a flip changes more than the same one back puts right, so its picture has no circle (PressTile's `flip`);
 *   `switches`: more switches, as PressSwitch takes them (without `thing`);
 *   `more()`: what only this page has, as nodes under its fields; `sideClass`: a class for what shows of it when pressed;
 *   `remove`: { label: "Remove", question, yes, write() } for one that can be taken away: a button that asks in its place.
 *     `write` runs in turn with the page's saves and throws an Error with the reason where it can't; the page reads the
 *     game again after it either way.
 * A Field is { key?, label?, about?, under?, path, value, min?, max?, limit?, running?, says?, locked?, steps?, write?(next) }:
 * the ones `under` a word stand two to a line with that word over them, at the end; `says(value)` is what its box shows
 * where the bare number means nothing (-1, "Empty"). `min` 0 when
 * not given, `locked` the number that says it's locked: a tool for all leaves those out and gives none that number, `max` null for none, `limit` the most the save can take where the game has no max (it only refuses more), `about` a
 * line over it for what it gives, `running` for an amount in the millions (− and + move it by what its tile shows), `missing`
 * what it counts as while the game has no place for it yet (a crop never held: 0), so Undo can put it back, `steps`
 * ([{ value, label }]) for a pick out of a few in a number's place, `write` saves it when it takes more than its path (it
 * runs in turn with the page's other saves, and resolves to the value). A `max` or `min` that depends on what the page holds
 * is a function. `spends`: the key of the thing's number the game raises this one from by itself (a level from its EXP).
 * `still`: what the game must still hold for it to save ([{ path, value }], the item in a slot).
 */
export const UpgradesPage = ({
    title,
    description,
    page = null,
    what = "Upgrade",
    tabs = null,
    word: pageWord,
    read,
    gives = null,
    total = null,
    opens = null,
    empty = "Nothing found",
    tabbed = {},
    automation = null,
    rootClass = "",
    activeId = null,
}) => {
    const inTurn = oneAtATime();
    const parts = new Map((tabs ?? []).filter((tab) => tab.part).map((tab) => [tab.id, tab.part]));
    const partsBusy = () => [...parts.values()].some((part) => part.busy?.());
    const { loading, error, run, reload, pending } = useAccountLoad({
        label: title,
        busy: () => inTurn.busy() || partsBusy(),
    });
    const bulk = useWriteStatus();
    const groups = van.state([]);
    const things = () => groups.val.flatMap((group) => group.things);
    const byId = new Map(); // id -> { thing, group }

    // ---- What the game holds, by thing and field. ----
    const values = new Map();
    const maxes = new Map();
    const flips = new Map(); // id (and an own switch's label) -> why its last flip failed
    const keyOf = (thing, field) => `${thing.id}|${field.key ?? field.path}`;
    const valueOf = (thing, field = thing.fields[0]) => getOrCreateState(values, keyOf(thing, field), 0);
    const maxOf = (thing, field = thing.fields[0]) => getOrCreateState(maxes, keyOf(thing, field), null);
    // A max that depends on another field can have none for now, which it may say as Infinity.
    const maxNow = (thing, field = thing.fields[0]) => {
        const max = typeof field.max === "function" ? field.max() : maxOf(thing, field).val;
        return Number.isFinite(max) ? max : null;
    };
    const minOf = ({ min = 0 }) => (typeof min === "function" ? min() : min);
    const failureOf = (thing, field) => failures.of(thing.id, field.key ?? field.path);
    // One that follows a number has nothing of its own to set: its write moved that number.
    const onOf = (thing) =>
        thing.on?.is
            ? {
                  get val() {
                      return thing.on.is();
                  },
                  set val(_) {},
              }
            : getOrCreateState(values, `${thing.id}|on`, false);
    const flipOf = (thing, own = null) => getOrCreateState(flips, own ? `${thing.id}|${own.label}` : thing.id, null);
    const failedOn = (thing) =>
        [
            thing.on ? failedFlip(flipOf(thing), onOf(thing).val) : "",
            ...(thing.switches ?? []).map((own) => failedFlip(flipOf(thing, own), own.checked())),
        ].find(Boolean) ?? "";
    const has = (thing) => Boolean(thing.fields?.length);

    const live = van.state(new Map());
    let asked = 0;
    // The newest read wins, whichever answers last; without an answer a thing's own words stand.
    const readGives = async () => {
        if (!gives) return;
        const mine = ++asked;
        const said = await gives(things()).catch(() => []);
        if (mine === asked) live.val = new Map(said);
    };

    // ---- Pictures: asked by kind, as the tiles come near the screen. ----
    const wantPictures = (names) => {
        const kinds = new Map();
        for (const name of names.filter(Boolean)) {
            const at = name.indexOf(":");
            const kind = name.slice(0, at);
            kinds.set(kind, [...(kinds.get(kind) ?? []), name.slice(at + 1)]);
        }
        return Promise.all([...kinds].map(([kind, each]) => loadArt(kind, each)));
    };
    const moving = []; // the pictures that move, which show their stills once those are in
    const wantTiles = (names) => wantPictures(names).then(() => moving.forEach((picture) => picture.retry()));
    const press = usePress({ want: wantTiles, whose: ACCOUNT });
    const failures = useFailures(press);
    const remake = useTiles(press);
    const pictureOf = ({ picture, instead }) =>
        typeof picture === "function" ? picture() : instead && art.get(picture) === null ? instead : picture;
    /** On the right: a thing without one there has its group's. */
    const standsFor = (thing) => pictureOf(thing) ?? byId.get(thing.id)?.group.picture ?? "";
    // Whether the game hands its pictures over; without them (no game yet) names and numbers stand alone.
    const pictures = van.state(false);

    // ---- The grid ----
    // As many of a group's own to a line as there is room for; on a phone as many as fit.
    const columnsOf = (group) => {
        if (!group.columns) return null;
        const room = press.room.val.width - 14;
        return group.columns.find((n) => room / n >= OWN_COLUMN) ?? Math.max(3, Math.floor(room / 84));
    };
    const boxOf = (group) => {
        if (group.small) return group.things.some(({ trim }) => trim) ? BOXES.dropped : BOXES.small;
        const [width, height] = group.box ?? BOXES[group.large ? "large" : "tile"];
        // As many to a line as the grid gives, so a picture never touches the next one.
        const room = press.room.val.width - 14;
        const tile = Math.floor(
            group.large
                ? Math.max(76, Math.min(width, room / (columnsOf(group) ?? 3) - 6))
                : Math.max(76, room / (columnsOf(group) ?? 8)) - 6
        );
        if (tile >= width) return [width, height];
        // The big ones stay as tall: a jellyfish is narrow and long.
        return [tile, group.large ? height : Math.round((height * tile) / width)];
    };
    // The room the longest word of the names needs in a narrow tile (0.8125rem), so no name breaks inside a word: one for
    // all groups laid out alike on a tab, so their columns stand under one another.
    const kindOf = (group) => [group.tab, group.small, group.large, group.board, group.columns].map(String).join("|");
    const wordOf = (group) =>
        Math.ceil(
            4 +
                Math.max(
                    ...groups.val
                        .filter((other) => kindOf(other) === kindOf(group))
                        .flatMap((other) => [
                            ...other.things.flatMap(({ name }) => name.split(/[\s-]/)),
                            ...(other.fits ?? []),
                        ])
                        .map((w) =>
                            [...w].reduce(
                                (sum, c) => sum + (/[mw]/i.test(c) ? 11.4 : /[filrtj'.,]/.test(c) ? 4.6 : 7.5),
                                0
                            )
                        )
                )
        );
    // One bigger than its room comes down to it, whole; the others take the biggest whole step (pictureIn's own).
    const fitOf = (key, [width, height]) => {
        const pic = art.get(key);
        const fit = pic ? Math.min(width / pic.width, height / pic.height) : 1;
        return fit < 1 ? fit : null;
    };
    const wholeIn = (key, box, trim = false) => pictureIn(key, box, trim ? null : fitOf(key, box), trim);
    const square = (thing) => {
        const [now, max] = [valueOf(thing).val, maxNow(thing)];
        void artReady.val;
        const drawn = [pictureOf(thing), thing.over].filter((key) => key && art.get(key));
        if (drawn[0] === pictureOf(thing) && drawn.length)
            return span(
                { class: "press-square is-drawn" },
                ...drawn.map((key) => img({ alt: "", src: pictureIn(key, SQUARE, 2) })),
                span({ class: "sr-only" }, `Level ${now}`)
            );
        return span({ class: "press-square", style: `--fill: ${max ? Math.min(100, (100 * now) / max) : 0}%` }, now);
    };
    const level = (thing) => {
        const now = valueOf(thing).val;
        const max = maxNow(thing);
        if (thing.note) return thing.note(now, max);
        const { steps } = thing.fields[0];
        if (steps) return steps.find(({ value }) => value === now)?.label ?? now;
        const is = (thing.fields[0].label ?? "Level") === "Level";
        const mark = thing.mark?.() ? ` ${thing.mark()}` : "";
        if (max === null) return `${is ? "Lv " : ""}${amountText(now)}${mark}`;
        // At its max the level steps back; one that can still go up reads first.
        return span(
            { class: now >= max ? "press-level" : "press-level is-short" },
            span(now.toLocaleString("en-US")),
            ` / ${max.toLocaleString("en-US")}${mark}`
        );
    };
    // On is clear and off is dim, which only a screen reader needs in words, or a page without pictures.
    const state = (thing) =>
        thing.on ? span({ class: "press-state" }, onOf(thing).val ? thing.on.label : thing.on.off) : "";
    // A thing's own line may be that word already.
    const noteOf = (thing) => {
        const said = thing.note?.(onOf(thing).val);
        if (said && [thing.on?.label, thing.on?.off].includes(said)) return said;
        return said ? span(said, " ", state(thing)) : state(thing);
    };
    // Something there: a number over 0, or any step but the first.
    const isUp = (thing, now = valueOf(thing).val) => {
        const { steps } = thing.fields[0];
        return steps ? now !== steps[0].value : now;
    };
    const tileOf = (group, thing) => {
        const alive = thing.moving?.();
        if (alive) moving.push(alive);
        const node = PressTile({
            press,
            id: thing.id,
            name: thing.name,
            small: Boolean(group.small && !group.words),
            note: () => {
                if (group.board) return square(thing);
                if (!has(thing)) return noteOf(thing);
                return thing.on ? span(level(thing), " ", state(thing)) : level(thing);
            },
            picture: typeof thing.picture === "function" ? "" : thing.picture,
            drawn: alive?.box,
            art: () => {
                const own = pictureOf(thing);
                return own ? wholeIn(own, boxOf(group), thing.trim) : NOTHING;
            },
            search: () =>
                [thing.full, thing.words?.short, thing.words?.more, resolveValue(thing.search)]
                    .filter(Boolean)
                    .join(" "),
            failed: () => failures.on(thing.id) || notSaved(failedOn(thing)),
            hidden: group.missing ? () => isIn(group, thing) : null,
            bare: () =>
                thing.bare
                    ? thing.bare(has(thing) ? valueOf(thing).val : onOf(thing).val)
                    : thing.on
                      ? !onOf(thing).val
                      : !group.small && !(has(thing) && isUp(thing)),
            // A level is changed on the right: only what is nothing but on or off has the circle.
            ...(thing.on && !has(thing) && !thing.on.takesMore && tileSwitch(switchOf(thing))),
        });
        if (alive) {
            node.addEventListener("mouseenter", alive.play);
            node.addEventListener("mouseleave", alive.stop);
            // Pressed it stands still, as it does on the right.
            node.addEventListener("click", alive.stop);
        }
        if (thing.place) [node.style.gridColumn, node.style.gridRow] = thing.place;
        return node;
    };
    const tileNode = (thing) => press.tiles.get(thing.id)?.node;
    const setsOf = (group) => {
        if (group.sets) return group.sets;
        if (group.small) return [];
        const first = group.things.find(has)?.fields[0];
        return first ? [{ field: first.key ?? null, label: first.label ?? "Level" }] : [];
    };

    // "Missing only": the ones that were on when it was asked for step back, for the tools too, and again after a change
    // for all or a read. One turned on since stays where it is, so nothing moves and the keyboard keeps its place.
    const missingOnly = new Map(); // a group's id -> null, or the ids that were on
    const missingOf = (group) => getOrCreateState(missingOnly, group.id, null);
    const onNow = (group) => new Set(group.things.filter((thing) => onOf(thing).rawVal).map(({ id }) => id));
    const isIn = (group, thing) => Boolean(group.missing && missingOf(group).val?.has(thing.id));

    // ---- What is changed at once: a group's numbers or its switches, one pick each. ----
    const jobsOf = (group) => {
        const label = group.short ?? group.label ?? "";
        const sets = setsOf(group);
        const several = sets.length + (group.flip ? 1 : 0) > 1;
        const of = { group, things: group.things };
        if (group.job) {
            const all = groups.val.filter((other) => other.job?.id === group.job.id);
            if (all[0] !== group) return [];
            const { id, label } = group.job;
            const things = all.flatMap((each) => each.things);
            const own = group.flip || group.tools ? [] : sets;
            return (own.length ? own : [undefined]).map((set, i) => ({
                id: i ? `${id}|${set.field}` : id,
                group,
                things,
                label: own.length > 1 || !label ? set.label : label,
                ...(set && { set }),
            }));
        }
        return [
            ...sets.map((set) => ({
                ...of,
                id: `${group.id}|${set.field ?? ""}`,
                set,
                label: several ? set.label : label,
            })),
            ...(group.flip
                ? [{ ...of, id: `${group.id}|on`, label: several ? (group.flip.label ?? group.flip.on) : label }]
                : []),
        ];
    };
    const jobIdOf = (group) =>
        jobsOf(group.job ? groups.val.find((other) => other.job?.id === group.job.id) : group)[0]?.id;
    const activeTab = activeId ?? van.state(tabs?.[0].id ?? "");
    const tabsOf = (group) => (tabs ? [group.tab ?? tabs[0].id].flat() : [""]);
    const inTab = (group) => tabsOf(group).includes(activeTab.val);
    // What the page has besides comes last: the picked one from the start is the page's own.
    const jobs = () => {
        const here = groups.val.filter(inTab).sort((a, b) => Boolean(a.small) - Boolean(b.small));
        const own = here.flatMap(jobsOf);
        const label = tabs?.find((tab) => tab.id === activeTab.val)?.all;
        if (!label || own.length < 2) return own;
        const all = here.filter((group) => jobsOf(group).length);
        return [{ ...own[0], id: ALL, label, things: all.flatMap((group) => group.things) }, ...own];
    };
    const picked = new Map(); // tab -> the picked job's id
    const pickedNow = () => getOrCreateState(picked, activeTab.val, null);
    // The things a job is for: with the top bar's search, only what it shows.
    // Locked ones aren't in it either: one is unlocked where it is pressed.
    const isLockedFor = ({ set }, thing) =>
        Boolean(set) &&
        has(thing) &&
        fieldsOf(thing, set).every((field) => field.locked !== undefined && valueOf(thing, field).val === field.locked);
    const shownOf = (job) =>
        job.things.filter(
            (thing) => !isIn(job.group, thing) && !isLockedFor(job, thing) && shownBySearch(tileNode(thing))
        );
    const job = () => {
        const all = jobs();
        const own = all.find(({ id }) => id === pickedNow().val) ?? all[0] ?? null;
        // A search that shows nothing of the picked group changes the first one it does show.
        if (!own || !isSearching() || shownOf(own).length) return own;
        return all.find((other) => shownOf(other).length) ?? own;
    };
    // Which tiles there are matters to the search only: hundreds come a few at a time.
    const now = () => (isSearching() && press.made.val, job() ? shownOf(job()) : []);
    const word = (n) => (job()?.group.word ?? pageWord)(n);
    const fieldsOf = (thing, { field: key }) =>
        key === "*"
            ? thing.fields
            : key === null
              ? thing.fields.slice(0, 1)
              : thing.fields.filter((f) => f.key === key);
    // Whole numbers where the game counts whole, and no more than the save can take.
    const refuseOf = (field) => (value) =>
        !field.running && !Number.isSafeInteger(value)
            ? "whole numbers only"
            : value > (field.limit ?? Infinity)
              ? `max ${field.limit}`
              : null;
    const linesNow = () => {
        const { set } = job() ?? {};
        if (!set) return [];
        return now()
            .filter(has)
            .flatMap((thing) =>
                fieldsOf(thing, set).map((field) => ({
                    thing,
                    field,
                    row: tileNode(thing),
                    valueState: valueOf(thing, field),
                    max: maxNow(thing, field),
                    min: field.locked === undefined ? minOf(field) : field.locked + 1,
                    refuse: refuseOf(field),
                    path: field.write ? null : field.path,
                    write: field.write,
                }))
            );
    };

    // Groups of hundreds: { group, grid, things } with tiles still to make. A closed tab's come once it is opened, or
    // searched.
    let later = [];
    let isGrowing = false;
    const grow = async () => {
        if (isGrowing) return;
        isGrowing = true;
        for (;;) {
            await new Promise((resolve) => setTimeout(resolve, 0));
            const part = later.find(({ group }) => inTab(group)) ?? (isSearching() ? later[0] : null);
            if (!part) break;
            part.grid.append(...part.things.splice(0, SLICE).map((thing) => tileOf(part.group, thing)));
            if (!part.things.length) later = later.filter((other) => other !== part);
        }
        isGrowing = false;
    };
    van.derive(() => (activeTab.val, isSearching(), void grow()));
    const missingSwitch = (group) =>
        labelTag(
            { class: "toggle-switch press-missing" },
            input({
                type: "checkbox",
                checked: () => missingOf(group).val !== null,
                onchange: (e) => (missingOf(group).val = e.target.checked ? onNow(group) : null),
            }),
            span({ class: "slider" }),
            span({ class: "label" }, group.missing)
        );

    const partOf = (group) => {
        const isMany = group.things.length > MANY;
        const jobHere = group.small ? null : jobIdOf(group);
        const all = jobHere ? PressAll(press) : null;
        all?.addEventListener("click", () => (pickedNow().val = jobHere));
        const grid = PressGrid(
            {
                className: joinClasses(
                    group.small && "press-stats",
                    group.large && "press-grid--large",
                    group.columns && "press-grid--own",
                    group.board && "press-grid--board",
                    group.words && "press-grid--words",
                    group.words && group.things.some((thing) => has(thing) || thing.note) && "has-levels",
                    isMany && "press-grid--many",
                    group.wraps && "press-grid--wraps"
                ),
                style: () => {
                    if (group.board)
                        return `--columns: ${group.board}; --rows: ${Math.max(...group.things.map((thing) => thing.place[1]))}`;
                    const [width, height] = boxOf(group);
                    const own = columnsOf(group);
                    return `--art-w: ${width}; --art-h: ${height}; --word: ${wordOf(group)}px${own ? `; --columns: ${own}` : ""}`;
                },
            },
            ...group.things.slice(0, isMany ? FIRST : MANY).map((thing) => tileOf(group, thing))
        );
        if (isMany) later.push({ group, grid, things: group.things.slice(FIRST) });
        if (!group.label && !all) return grid;
        return div(
            { class: "account-section press-part" },
            div(
                { class: joinClasses("account-section__header", !group.label && !group.missing && "is-unnamed") },
                group.label ? h2({ class: "account-section__title" }, group.label) : null,
                group.note ? span({ class: "account-section__note" }, group.note) : null,
                group.missing ? missingSwitch(group) : null,
                all
            ),
            grid,
            group.missing
                ? div({ hidden: () => !group.things.every((thing) => isIn(group, thing)) }, () =>
                      EmptyState({ title: "Nothing missing" })
                  )
                : null
        );
    };

    // A page of its own that can't be read says so in its tab, without what changes all of it; the other tabs work on.
    const unreadParts = new Map([...parts.keys()].map((id) => [id, van.state(null)]));
    const ownPage = ({ id, label, part }) => {
        const failed = unreadParts.get(id);
        van.derive(() => (part.content.hidden = failed.val !== null));
        const line = part.rest && div({ hidden: () => failed.val !== null }, PressAllLine(press));
        return div(line, part.content, () =>
            failed.val === null
                ? span({ hidden: true })
                : EmptyState({ failed: true, title: `Couldn't read ${label}`, subtitle: failed.val })
        );
    };
    const readPart = async (id) => {
        const failed = unreadParts.get(id);
        try {
            await parts.get(id).load();
            failed.val = null;
        } catch (caught) {
            console.error(`[account-load] ${title}, ${id} load failed:`, caught);
            failed.val = String(caught?.message ?? caught);
        }
    };

    const bodies = new Map((tabs ?? [{ id: "" }]).map((tab) => [tab.id, tab.part ? ownPage(tab) : div()]));
    // What several tabs share stands on the open one.
    let shared = [];
    onOther(
        () => activeTab.val,
        () => shared.forEach(({ on, node }) => on.includes(activeTab.val) && bodies.get(activeTab.val).prepend(node))
    );
    const isEmpty = () => !loading.val && !error.val && !things().length;
    const list = tabs
        ? TabbedList({
              name: title,
              page,
              activeId: activeTab,
              onTab: press.close,
              ...tabbed,
              tabs: tabs.map((tab) => ({ ...tab, content: bodies.get(tab.id) })),
          })
        : PressList({
              body: div(bodies.get(""), () => (isEmpty() ? EmptyState({ title: empty }) : span({ hidden: true }))),
          });

    // ---- A pressed one ----
    // A level that goes down goes up again by itself as long as its EXP is enough: that EXP is saved along as the game has
    // it, so Undo puts back what the game spent. `write` gets those writes by the level's path, and starts at once with none.
    const withSpent = async (steps, write) => {
        const lowered = steps.filter(({ thing, field, value }) => field.spends && value < valueOf(thing, field).val);
        if (!lowered.length) return write(new Map());
        const inGesture = captureGesture();
        const paths = lowered.map(({ thing, field }) => thing.fields.find(({ key }) => key === field.spends).path);
        const reads = await readGgaMany(paths);
        const spent = new Map(
            lowered.flatMap(({ field }, i) => {
                const { ok, value } = reads[i];
                return ok && typeof value === "number"
                    ? [[field.path, { path: paths[i], value, says: { beside: true } }]]
                    : [];
            })
        );
        return inGesture(() => write(spent));
    };
    // In turn with the page's other saves: the game ends on the last one, and a tool for all starts from what this one left.
    const save = async (thing, field, next) => {
        const saved = await inTurn(async () => {
            const write = async (spent) => {
                if (spent.size) {
                    await writeManyVerified([{ path: field.path, value: next }, ...spent.values()]);
                    return next;
                }
                if (field.missing === undefined)
                    return writeVerified(field.path, next, { still: field.still }).catch((error) => {
                        throw error.changedSince ? new Error("It changed in the game. Refresh.") : error;
                    });
                await writeManyVerified([{ path: field.path, value: next, missing: field.missing }]);
                return next;
            };
            const value = await (field.write ? field.write(next) : withSpent([{ thing, field, value: next }], write));
            if (!value?.cancelled) valueOf(thing, field).val = value;
            return value;
        });
        void readGives();
        return saved;
    };
    const headOf = (thing) => ({
        art: BigPicture(press, () => standsFor(thing), null, Boolean(thing.trim)),
        name: thing.full ?? thing.name,
        lines: [
            ...(thing.words || gives
                ? [() => live.val.get(thing.id) ?? thing.words?.now(has(thing) ? valueOf(thing).val : 0) ?? ""]
                : []),
            ...(thing.words?.more ? [() => thing.words.also(has(thing) ? valueOf(thing).val : 0)] : []),
            ...(thing.lines ?? []),
        ],
    });
    const stepsRow = (thing, field) =>
        PressSteps({
            thing: thing.full ?? thing.name,
            label: field.label,
            steps: field.steps,
            valueState: valueOf(thing, field),
            failure: failureOf(thing, field),
            disabled: () => Boolean(error.val),
            save: (value) => save(thing, field, value),
            read: () => gga(field.path),
        });
    const numberRow = (thing, field, alone) => {
        if (field.steps) return stepsRow(thing, field);
        const label = field.label ?? "Level";
        const own = {
            valueState: valueOf(thing, field),
            write: (next) => save(thing, field, next),
            failure: failureOf(thing, field),
        };
        const named = thing.full ?? thing.name;
        let row;
        // By the field, not by whether it has a max right now.
        if ((field.max ?? null) !== null) {
            const level = {
                ...own,
                max: () => maxNow(thing, field),
                min: () => minOf(field),
                integerMode: field.running ? null : "round", // as one without a max
                maxAction: true,
            };
            row = alone
                ? PressLevel({ ...level, ...headOf(thing), word: label })
                : PressField({ ...level, thing: named, label });
        } else {
            const parse = (raw, strict) =>
                resolveNumberInput(noCommas(raw), {
                    formatted: true,
                    float: field.running,
                    min: minOf(field),
                    strict,
                });
            row = EditableNumberRow({
                ...own,
                more: false,
                rowClass: alone ? "press-values" : `press-values press-field ${field.about ? "has-about" : ""}`,
                renderInfo: () =>
                    alone
                        ? PressHead(headOf(thing))
                        : [
                              field.about ? span({ class: "press-field__about" }, field.about) : null,
                              span({ class: "press-field__word" }, label),
                          ],
                renderExtraActions: alone
                    ? () => span({ class: "press-values__label", "aria-hidden": "true" }, label)
                    : null,
                normalize: (raw) => {
                    const next = parse(raw, true);
                    if (isOverLimit(next, field.limit, valueOf(thing, field).val))
                        throw new Error(`max ${field.limit}`);
                    return next;
                },
                inputMode: field.running ? "float" : "int",
                inputProps: {
                    "aria-label": `${named} ${label.toLowerCase()}`,
                    formatter: field.says ?? fullText,
                    parser: (text) => largeParser(noCommas(text)),
                },
                adjustInput: (raw, delta, current) => {
                    const from = parse(raw, false) ?? current;
                    const by = field.running ? formattedStep(from) : from < FULL_BELOW ? 1 : from / 100;
                    // One that stands above the limit already stays there.
                    const most = Math.max(field.limit ?? Infinity, from);
                    return Math.min(most, Math.max(minOf(field), from + delta * by));
                },
            });
        }
        row.setAttribute("data-change-label", alone ? named : `${named} · ${label}`);
        return row;
    };
    const writeOn = async (thing, on) => {
        const { path, held = [0, 1], write } = thing.on;
        await inTurn(() => (write ? write(on) : writeVerified(path, held[Number(on)])));
        onOf(thing).val = on;
        void readGives();
    };
    /** A thing's switch, for its picture's circle and its line on the right. */
    const switchOf = (thing) => ({
        thing: thing.full ?? thing.name,
        disabled: () => Boolean(error.val),
        shut: () => Boolean(thing.on.disabled?.(onOf(thing).val)),
        checked: () => onOf(thing).val,
        failed: flipOf(thing),
        onFlip: (on) => useWriteStatus().run(() => writeOn(thing, on)),
    });
    const onSwitch = (thing) => {
        const { shut, ...own } = switchOf(thing);
        return PressSwitch({
            ...own,
            label: thing.on.label,
            note: thing.on.note,
            disabled: () => own.disabled() || shut(),
        });
    };
    const removeOf = ({ remove }) => {
        const write = useWriteStatus();
        const task = () =>
            inTurn(async () => {
                try {
                    await remove.write();
                } finally {
                    // Part of it may have landed: the page shows what the game holds.
                    await load();
                }
            });
        const tray = ToolsTray({
            activeId: van.state(""),
            busy: () => loading.val,
            tools: (_, ask) => {
                const button = ActionButton({
                    label: remove.label,
                    status: write.status,
                    variant: "danger",
                    // Not while a reload only waits: one asked for meanwhile takes its turn before it.
                    disabled: () => loading.val || Boolean(error.val),
                    onClick: (e) => {
                        e.preventDefault();
                        ask({
                            question: remove.question,
                            confirmLabel: remove.yes,
                            from: button,
                            onConfirm: () => write.run(task),
                        });
                    },
                });
                return button;
            },
        });
        // A question goes with the thing it is about.
        onOther(() => press.open.val, tray.drop);
        return div({ class: "press-remove" }, tray.node);
    };
    const detail = (id) => {
        const { thing } = byId.get(id);
        const fields = thing.fields ?? [];
        const switches = thing.switches ?? [];
        const more = toNodes(thing.more?.());
        if (fields.length === 1 && !fields[0].steps && !thing.on && !switches.length && !more.length && !thing.remove)
            return numberRow(thing, fields[0], true);
        return div(
            { class: `press-lines ${thing.sideClass ?? ""}` },
            PressHead(headOf(thing)),
            thing.on ? onSwitch(thing) : null,
            ...fields.filter(({ under }) => !under).map((field) => numberRow(thing, field, false)),
            ...switches.map((own) =>
                PressSwitch({ thing: thing.full ?? thing.name, failed: flipOf(thing, own), ...own })
            ),
            ...more,
            ...[...new Set(fields.map(({ under }) => under))]
                .filter(Boolean)
                .map((under) =>
                    div(
                        { class: "press-kinds" },
                        h3({ class: "press-kinds__title" }, under),
                        ...fields
                            .filter((field) => field.under === under)
                            .map((field) => numberRow(thing, field, false))
                    )
                ),
            thing.remove ? removeOf(thing) : null
        );
    };

    // ---- Nothing pressed: the picked group, or what the top bar's search shows of it. ----
    const unread = () => loading.val || pending.val || Boolean(error.val);
    // One that stopped part-way: the page shows what the game holds of it, read once a switch flipped meanwhile landed.
    const saidIt = (result) => {
        if (!result?.ok && !result?.cancelled) {
            rest.drop();
            reload();
        }
        return result;
    };
    const saidAll = (result, lines) => {
        if (result?.ok) for (const { thing, field } of lines) failureOf(thing, field).val = "";
        saidIt(result);
        void readGives();
    };
    // In turn with the levels' own saves, so it starts from what they left. Lines that take more than their path save one
    // after another; the others in one write. `planned()` is asked once its turn comes.
    const writeInTurn = (planned) => inTurn(() => writeLines(planned()));
    const writeLines = async (plan) => {
        const steps = plan.map(({ line: { thing, field }, value }) => ({ thing, field, value }));
        await withSpent(steps, (spent) =>
            runBulkSet({
                entries: plan.filter(({ line }) => line.path),
                getTargetValue: ({ value }) => value,
                getValueState: ({ line }) => line.valueState,
                // `missing`: what a value the game has no place for yet counts as, so Undo knows what to put back.
                getWrites: ({ entry: { line }, currentValue, targetValue }) =>
                    Number(currentValue) === targetValue
                        ? []
                        : [{ path: line.path, value: targetValue, missing: line.field.missing }, spent.get(line.path)],
            })
        );
        let failed = null;
        for (const { line, value } of plan.filter(({ line }) => !line.path)) {
            const before = line.valueState.val;
            if (before === value) continue;
            try {
                await line.write(value);
                // A row saved meanwhile keeps what it saved.
                if (line.valueState.val === before) line.valueState.val = value;
            } catch (caught) {
                failed ??= caught;
            }
        }
        if (failed) throw failed;
    };
    const capped = () => linesNow().filter(({ max }) => max !== null);
    const short = () => capped().filter(({ max, valueState }) => valueState.val !== max);
    // Max all only raises (and brings a level above its max down to it), so it runs on one press. Not while the page is
    // read again: a max another upgrade moved shows only after that read.
    const maxAll = () => {
        // The picked group may be another once it is saved.
        const lines = capped();
        const task = async () => {
            if (unread()) return { cancelled: true };
            // A save it waited for can have moved a max.
            await writeInTurn(() => lines.map((line) => ({ line, value: maxNow(line.thing, line.field) ?? line.max })));
        };
        return bulk.run(task).then((result) => saidAll(result, lines));
    };

    /** The switches a press would turn on, or off. */
    const canFlip = (on) => (thing) => thing.on && onOf(thing).val !== on && !thing.on.disabled?.(!on);
    const flipping = (on = true) => {
        const { set, group, things } = job() ?? {};
        if (set) return [];
        const also = !on && group?.flip?.also;
        return (also ? also(things, now().filter(canFlip(on))) : now()).filter(canFlip(on));
    };
    // `group` is the one of this press, also when another one is picked while it waits for its turn.
    const flipAll = (on = true, mine = now(), group = job().group) => {
        const which = () => mine.filter(canFlip(on));
        const task = async () => {
            if (unread() || !which().length) return { cancelled: true };
            const result = await flipNow(on, which, group);
            if (missingOf(group).rawVal) missingOf(group).val = onNow(group);
            return result;
        };
        return bulk.run(task).then(saidIt);
    };
    // In turn with the switches: one flipped just before has landed by then, and counts too.
    const flipNow = (on, which, group) =>
        inTurn(async () => {
            const all = which();
            if (error.val || !all.length) return { cancelled: true };
            if (group.flip.write) {
                const took = (await group.flip.write(all, on)) ?? all;
                for (const thing of took) onOf(thing).val = on;
            } else {
                await runBulkSet({
                    entries: all,
                    getTargetValue: () => on,
                    getValueState: onOf,
                    getWrites: ({ entry }) => ({ path: entry.on.path, value: (entry.on.held ?? [0, 1])[Number(on)] }),
                    shouldWrite: () => true,
                }).catch(async (caught) => {
                    // runBulkSet shows what the game holds as it holds it; a switch shows on or off.
                    const holds = await readGgaMany(all.map((thing) => thing.on.path)).catch(() => []);
                    all.forEach((thing, i) => {
                        onOf(thing).val = holds[i]?.ok
                            ? holds[i].value === (thing.on.held ?? [0, 1])[1]
                            : Boolean(onOf(thing).val);
                    });
                    throw caught;
                });
            }
            for (const thing of all) flipOf(thing).val = null;
            void readGives();
        });
    // A page's own switch for some of them (`read`'s `flip`): like a thing's own, it saves while the page is read again.
    const flipThese = (ids, on) => {
        const own = ids.map((id) => byId.get(id));
        const mine = own.map(({ thing }) => thing);
        return useWriteStatus()
            .run(() => flipNow(on, () => mine.filter(canFlip(on)), own[0].group))
            .then(saidIt);
    };

    // Typing one number for all is for things without a max; the others have Max all.
    const numbersNow = () => linesNow().filter(({ field }) => !field.steps);
    const typed = () => !job()?.set?.to && numbersNow().some(({ max }) => max === null);

    // The second button, which takes away: the picked group's numbers to 0, or its switches off. It asks first.
    const lowerOf = () => {
        const { group, set } = job() ?? {};
        return (set ? (set.to?.[1] ?? (!stepsOf(set) && group.reset)) : group?.flip?.off) || null;
    };
    const raiseOf = () => job()?.set?.to?.[0] ?? null;
    const awayFrom = (value) => linesNow().filter(({ valueState }) => valueState.val !== value);
    // To 0, or to the least it can be.
    const zeroOf = ({ min }) => Math.max(0, min);
    const lowering = () => {
        const { set } = job() ?? {};
        if (!set) return flipping(false);
        return set.to ? awayFrom(set.to[1].value) : numbersNow().filter((line) => line.valueState.val > zeroOf(line));
    };
    const lowerAll = (entries, value = null) => {
        if (!entries[0]?.thing) return flipAll(false, entries);
        const task = async () => {
            if (unread()) return { cancelled: true };
            await writeInTurn(() => entries.map((line) => ({ line, value: value ?? zeroOf(line) })));
        };
        return bulk.run(task).then((result) => saidAll(result, entries));
    };
    const LowerAll = (ask) => {
        const button = ActionButton({
            label: () => lowerOf()?.label ?? "",
            status: bulk.status,
            variant: "danger",
            // Beside Set all, under Max all; with no number for all, beside what gives.
            className: () => (typed() ? "is-under" : "is-lowering"),
            disabled: () => unread() || !lowering().length,
            buttonProps: { hidden: () => !lowerOf() },
            onClick: (e) => {
                e.preventDefault();
                const { verb, to = "", value } = lowerOf();
                // The ones the question counts are the ones changed, also when more come meanwhile.
                const entries = lowering();
                const n = entries.length;
                ask({
                    question: `${[verb, n.toLocaleString("en-US"), (job().set?.word ?? word)(n), to].filter(Boolean).join(" ")}?`,
                    confirmLabel: n === 1 ? `${verb} it` : `${verb} them`,
                    from: button,
                    onConfirm: () => lowerAll(entries, value),
                });
            },
        });
        return button;
    };

    // A pick all of them get: one tool for each such set, on the page from the start of its group.
    const stepsOf = (set, of = job()) =>
        set.field === "*" ? null : (of?.things.filter(has).flatMap((thing) => fieldsOf(thing, set))[0]?.steps ?? null);
    let askRest = null;
    const stepsHost = div({ class: "press-steps-all", hidden: () => !job()?.set || !stepsOf(job().set) });
    const StepsForAll = ({ id, set, ...of }) =>
        div(
            { hidden: () => job()?.id !== id },
            AllToTool({
                ask: (question) => askRest(question),
                bulk,
                steps: stepsOf(set, of),
                ordered: true,
                lines: () => (job()?.id === id ? linesNow() : []),
                pickedOf: ({ valueState }) => valueState.val,
                word: (n) => (set.word ?? word)(n),
                disabled: unread,
                behind: () => Boolean(set.behind?.()),
                run: (task) => {
                    const lines = linesNow();
                    return bulk.run(task).then((result) => saidAll(result, lines));
                },
                // All of them, also one that still saves another step.
                write: async (_, value) => {
                    const lines = linesNow();
                    try {
                        await writeInTurn(() =>
                            lines.map((line) => ({ line: { ...line, path: line.field.path }, value }))
                        );
                    } finally {
                        await set.after?.();
                    }
                },
            })
        );
    // What only this page changes at once (the units on every outpost), in the place of the tools above.
    const toolsHost = div({ class: "press-steps-all is-tools", hidden: () => !job()?.group.tools });
    const jobPicker = () => {
        const all = jobs();
        if (all.length < 2) return span({ hidden: true });
        // A pick has a picture only where the game has one of the very thing (a colour's essence), and then all have: one
        // of its things in its place would say something else. Without, they are words, as the menu's other tabs are.
        // Two picks with one picture say nothing apart either. "All" beside them shows one of all it changes.
        const signs = all.map(({ id, group, set, things: own }) => {
            if (id === ALL) return standsFor(own[0]);
            const alone = all.filter((other) => other.id !== ALL && other.group === group).length === 1;
            return (set ?? group.flip)?.picture ?? (alone ? group.picture : null);
        });
        const own = signs.filter((_, i) => all[i].id !== ALL);
        const words = !signs.every(Boolean) || new Set(own).size < own.length;
        const box = choiceBox(all.length);
        const many = all.length === 3 ? "is-three" : all.length > 3 && "is-many";
        return PressChoices({
            name: "Change all of",
            className: joinClasses("press-jobs", words ? "is-words" : many, !words && all.length > 8 && "is-crowd"),
            options: all.map(({ id, label }, i) => ({
                id,
                art: words ? null : img({ alt: "", src: () => wholeIn(signs[i], box) }),
                label,
            })),
            picked: () => job()?.id,
            onPick: (id) => (pickedNow().val = id),
            disabled: (id) => isSearching() && !shownOf(all.find((each) => each.id === id)).length,
        });
    };
    // A line kept while another pick has words on it, so the picks stay where they are.
    const noWords = () => (jobs().length > 1 ? "\u00a0" : "");
    const count = () => {
        const { group, set } = job() ?? {};
        if (!group) return "";
        if (group.tools) return group.tools.where?.() ?? "";
        if (!set) {
            // With "Missing only" the count stays the group's own: of what it shows it would always be 0.
            const of = group.missing && missingOf(group).val ? job().things : now();
            return `${amountText(of.filter((thing) => onOf(thing).val).length)} ${group.flip.did}`;
        }
        const lines = capped();
        return lines.length
            ? `${lines.filter(({ max, valueState }) => valueState.val >= max).length} at max`
            : noWords();
    };
    // A board's squares look alike: its group's picture stands for them all.
    const looksOf = (thing) => {
        const { group } = byId.get(thing.id) ?? {};
        return (group?.board && group.picture) || standsFor(thing);
    };
    const rest = PressRest({
        press,
        // With a number for all: the ones that hold that one (not AFK Bones, a switch among the bones).
        things: () => {
            const set = job()?.set;
            return set ? now().filter((thing) => has(thing) && fieldsOf(thing, set).length) : now();
        },
        word,
        artOf: (thing, box) => wholeIn(looksOf(thing), box, Boolean(thing.trim)),
        // Names that share one picture show it once.
        stack: () => {
            const looks = new Map();
            for (const thing of now()) {
                if (!looks.has(looksOf(thing))) looks.set(looksOf(thing), thing);
                if (looks.size === 3) break;
            }
            return [...looks.values()];
        },
        where: count,
        activeId: activeTab,
        busy: () => bulk.status.val === "loading",
        className: "press-pair",
        hidden: () => !jobs().length,
        tools: (ask) => {
            askRest = ask;
            const amount = SetAllLevels({
                press,
                ask,
                bulk,
                lines: numbersNow,
                word: (n) => (job()?.set?.word ?? word)(n),
                // "Lower 214 crops to 1?": an amount is no level.
                isLevel: () => /level/i.test(job()?.set?.label ?? "Level"),
                disabled: () => unread() || !numbersNow().length,
                write: (plan) => writeInTurn(() => plan),
                onDone: saidAll,
            });
            van.derive(() => (amount.hidden = !typed()));
            return [
                div({ class: "press-jobs__row" }, jobPicker),
                span(
                    { class: "press-values__label", "aria-hidden": "true", hidden: () => !typed() },
                    () => job()?.set?.label ?? ""
                ),
                amount,
                ActionButton({
                    label: "Max all",
                    status: bulk.status,
                    className: () => (typed() ? "is-beside" : ""),
                    disabled: () => unread() || !short().length,
                    buttonProps: { hidden: () => !capped().length },
                    onClick: (e) => {
                        e.preventDefault();
                        return maxAll();
                    },
                }),
                ActionButton({
                    label: () => raiseOf()?.label ?? job()?.group.flip?.on ?? "",
                    status: bulk.status,
                    disabled: () =>
                        unread() ||
                        !(raiseOf() ? awayFrom(raiseOf().value) : flipping(true)).length ||
                        Boolean(!raiseOf() && job()?.group.flip?.disabled?.()),
                    buttonProps: { hidden: () => (job()?.set ? !raiseOf() : !job()?.group.flip) },
                    onClick: (e) => {
                        e.preventDefault();
                        return raiseOf() ? lowerAll(awayFrom(raiseOf().value), raiseOf().value) : flipAll(true);
                    },
                }),
                LowerAll(ask),
                stepsHost,
                toolsHost,
            ];
        },
    });
    // A question is about the group it was asked for.
    onOther(() => job()?.id, rest.drop);
    const partRests = [...parts]
        .filter(([, part]) => part.rest)
        .map(([id, part]) =>
            part.rest({
                press,
                activeId: activeTab,
                hidden: () => activeTab.val !== id || unreadParts.get(id).val !== null,
            })
        );
    const side = PressSide({
        press,
        list,
        name: what,
        rest: partRests.length ? div(rest, ...partRests) : rest,
        detail,
        on: () => (parts.has(activeTab.val) ? Boolean(parts.get(activeTab.val).rest) : things().length > 0),
    });

    // ---- Reading ----
    const held = (id, key = "") => getOrCreateState(values, `${id}|${key}`, 0).val;
    // Why the thing's own save failed goes too: its row drops what was typed for what the other save brought.
    const hold = (id, key, value) => {
        failures.of(id, key).val = "";
        getOrCreateState(values, `${id}|${key}`, 0).val = value;
    };
    // A page with nothing to change at once has a thing open on the right, unless the player closed it.
    const openOwn = () => {
        const own = byId.get(opens);
        if (own && inTab(own.group) && press.open.rawVal === null && !press.sheet.rawVal) press.open.val = opens;
    };
    onOther(() => activeTab.val, openOwn);
    let isFirst = true;
    const load = () => {
        // What a question asked about (a max, a level to lower) may be another after the read.
        for (const each of [rest, ...partRests]) each.drop();
        const own = [...parts.keys()].map((id) => [id, { load: () => readPart(id) }]);
        return run(() => loadParts(new Map([...own, ["", { load: readAll }]])));
    };
    // What says a thing is the same one as before a read, so its tile and what is typed on the right stay.
    const sameOf = (thing) =>
        JSON.stringify([
            thing.id,
            thing.name,
            thing.looks ?? thing.picture,
            thing.words?.short,
            thing.lines?.filter((line) => typeof line === "string"),
            [thing.words?.now(1), thing.words?.also(1)],
            thing.fields?.map((field) => [
                field.path,
                field.label,
                (field.max ?? null) === null,
                field.limit,
                field.steps?.map(({ value, label }) => [value, label]),
            ]),
            thing.on && [thing.on.path, thing.on.held],
            thing.switches?.map(({ label }) => label),
        ]);
    const readAll = async () => {
        const picked = () => job()?.set?.field ?? null;
        const found = (
            await read({ held, hold, flip: flipThese, picked, inTurn, reload: load, failureOf: failures.of })
        ).filter((group) => group.things.length);
        // Every number first: a max and a picture may follow another field's.
        const fields = found.flatMap((group) =>
            group.things.flatMap((thing) => (thing.fields ?? []).map((field) => ({ thing, field })))
        );
        for (const { thing, field } of fields) valueOf(thing, field).val = field.value;
        // What History calls a value saved here, by itself or with all the others. A list that holds what several of
        // them have (the slab, the capes) is none's own: the press says which, and all at once how many it holds.
        const uses = new Map();
        for (const { thing, field } of fields) uses.set(field.path, (uses.get(field.path) ?? new Set()).add(thing));
        for (const thing of found.flatMap((group) => group.things))
            if (thing.on?.path) uses.set(thing.on.path, (uses.get(thing.on.path) ?? new Set()).add(thing));
        const isShared = (path) => uses.get(path).size > 1;
        for (const { things } of found)
            for (const { name, full = name, picture, fields: own = [], on } of things) {
                const about = { name: full, ...(typeof picture === "string" && { picture }) };
                for (const { path, label, steps } of own)
                    if (path && !isShared(path))
                        tellPath(path, {
                            ...about,
                            ...(own.length > 1 && label && { name: `${full} · ${label}` }),
                            ...(steps && { words: steps.map((step) => [step.value, step.label]) }),
                        });
                const [off, held] = on?.held ?? [0, 1];
                if (on?.path && isShared(on.path))
                    tellPath(on.path, { word: (list) => countWord(list, (on.label ?? "On").toLowerCase()) });
                else if (on?.path)
                    tellPath(on.path, {
                        ...about,
                        words: [
                            [off, on.off ?? "Off"],
                            [held, on.label ?? "On"],
                        ],
                    });
            }
        for (const { thing, field } of fields)
            if (typeof field.max !== "function") maxOf(thing, field).val = field.max ?? null;
        // The first ones are asked before the grid shows, so no tile gains its picture's room later and moves.
        const looks = found.flatMap((group) => group.things.flatMap((thing) => thing.looks ?? []));
        const names = found.flatMap((group) => [
            ...(group.picture ? [group.picture] : []),
            ...group.things.map(pictureOf),
        ]);
        // Each group's sign and first ones stand on the right as well, however far down its tiles are, and its picks' own.
        // The page waits for the open tab's only.
        const firstOf = (group) => [
            group.picture,
            ...group.things.slice(0, 3).map(pictureOf),
            ...group.things.map((thing) => thing.instead).filter(Boolean),
            ...[group.flip, ...(group.sets ?? [])].flatMap((pick) => pick?.picture ?? []),
        ];
        const here = found.filter((group) => !tabs || tabsOf(group).includes(activeTab.rawVal));
        await wantPictures([...new Set([...names.slice(0, 40), ...here.flatMap(firstOf)])]);
        void wantPictures([...new Set([...found.flatMap(firstOf), ...looks])]);
        // One the page draws itself (a colour of the palette) says nothing about the game's.
        pictures.val = names.some((name) => art.get(name) && !art.get(name).drawn);
        void press.again();
        for (const thing of found.flatMap((group) => group.things))
            if (thing.on && !thing.on.is) onOf(thing).val = thing.on.value;
        for (const group of found) if (missingOf(group).rawVal) missingOf(group).val = onNow(group);
        // The tiles stay while the page's things are the same ones.
        const each = new Map(found.flatMap((group) => group.things.map((thing) => [thing.id, sameOf(thing)])));
        const key = found.map(({ id, label, things: all }) => [id, label, all.map((thing) => each.get(thing.id))]);
        // Another one may come under the id of one that is gone (a captain's slot): it starts clean.
        for (const id of byId.keys())
            if (!each.has(id)) (failures.saved(id), (getOrCreateState(flips, id, null).val = null));
        const make = () => {
            byId.clear();
            moving.length = 0;
            for (const group of found) for (const thing of group.things) byId.set(thing.id, { thing, group });
            groups.val = found;
            later = [];
            for (const [tab, body] of bodies) if (!parts.has(tab)) body.replaceChildren();
            shared = [];
            buildNodes(() => found.map(partOf)).forEach((node, i) => {
                const on = tabsOf(found[i]);
                if (on.length > 1) shared.push({ on, node });
                bodies.get(on.includes(activeTab.rawVal) ? activeTab.rawVal : on[0]).append(node);
            });
            void grow();
            stepsHost.replaceChildren(
                ...buildNodes(() =>
                    found
                        .flatMap(jobsOf)
                        .filter((of) => of.set && stepsOf(of.set, of))
                        .map(StepsForAll)
                )
            );
            toolsHost.replaceChildren(
                ...buildNodes(() =>
                    found
                        .map(({ tools }) => tools)
                        .filter((tools, i, all) => tools && all.indexOf(tools) === i)
                        .map((tools) => tools.node((question) => askRest(question), { bulk, unread }))
                )
            );
            if (isFirst) openOwn();
            isFirst = false;
        };
        remake({ key, side, ids: [...each.keys()], make, each });
        void readGives();
    };
    load();
    // Only the player's own Refresh takes back what failed: a refused undo reads the page too, and its reason stays.
    const refresh = () => {
        failures.clear();
        for (const flip of flips.values()) flip.val = null;
        for (const each of [rest, ...partRests]) each.clear();
        return load();
    };

    return PressFrame({
        title,
        description,
        automation,
        total,
        reads: title,
        load: refresh,
        rootClass: joinClasses("tab-container scroll-container press-page", rootClass),
        busy: () => bulk.status.val === "loading" || inTurn.busy() || partsBusy(),
        state: { loading, error },
        pictures,
        className: "upgrades-page",
        list,
        side,
    });
};

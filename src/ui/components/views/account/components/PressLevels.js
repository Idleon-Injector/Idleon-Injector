/**
 * A press page of things that each have one level (atoms, salt lick upgrades, buildings): the tiles in as many columns as
 * their place takes (`FewGrid`), the pressed one's level on the right, and with none pressed Max all and Reset all. Both
 * act on the ones the top bar's search shows, and are planned from the game instead of the fields.
 *
 *     const levels = usePressLevels({ one: "Atom", word, path: ({ index }) => `Atoms[${index}]`, fresh, across: [6, 5, 3], state: { loading, error }, reload: () => load() });
 *     load reads the game, then: await levels.show([{ things }])
 *     return levels.page({ title, description, reads: "the atom collider" })
 *
 * A thing: `{ index, name, picture: "atom:0", level, max, lines, search }`, `picture` a function where it follows the
 * level (an egg's rarity; then the page loads them itself). One whose level has no max (`max: null`) has
 * Set all in Max all's place (`setAll`), and a thing with more than its level brings its own right side (`detail`).
 */
import van from "../../../../vendor/van-1.6.0.js";
import { tellPath } from "../../../../services/changeWords.js";
import { art, artReady, loadArt } from "../../../../services/gamePictures.js";
import { tabRequest } from "../../../../menu/pageRegistry.js";
import { isSearching, shownBySearch } from "../../../../menu/pageSearch.js";
import { buildNodes, createIndexedStateGetter, joinClasses, runBulkSet, useWriteStatus } from "../accountShared.js";
import { saveFailureReason } from "../autoSave.js";
import { AccountRow } from "./AccountRow.js";
import { ActionButton } from "./ActionButton.js";
import { ACCOUNT, pictureIn, PressGrid, PressSide, PressTile, usePress } from "./PressPage.js";
import {
    BigPicture,
    PressAllLine,
    PressFrame,
    PressLevel,
    PressList,
    PressPart,
    PressRest,
    SetAllLevels,
    useFailures,
    useTiles,
} from "./PressParts.js";

const { div, p, span } = van.tags;

const pictureNow = ({ picture }) => (typeof picture === "function" ? picture() : picture);

/** The narrowest a tile gets before the next smaller number of columns: "Supercharger" fits in it. */
const TILE_FROM = 108;
/** On the smallest phones the last number of columns goes down to two before "Summereading" would break. */
const TILE_LEAST = 96;
/**
 * How a page of few things lays its tiles out: `across` are the numbers of columns it looks good in, the widest first
 * (all of a line's, or lines that end even). The picture's box follows from what a tile gets; `whole`: [width, height] of
 * pictures too wide for it, drawn smaller where the tile is narrower instead of cut. Their names may be sentences.
 */
export const roomOf = (press, across, from = TILE_FROM, whole = null) => {
    const { width } = press.room.val;
    const last = across[across.length - 1];
    const cols =
        across.find((n) => !width || (width - 12) / n >= from) ??
        ((width - 12) / last >= TILE_LEAST ? last : Math.min(last, 2));
    const tile = width ? (width - 12) / cols : TILE_FROM;
    const box = tile >= 200 ? 120 : tile >= 150 ? 96 : tile >= 100 ? 72 : 64;
    if (!whole) return { cols, roomy: tile >= 150, box: [box, box], step: null };
    const step = [1, 0.75].find((size) => whole[0] * size <= tile - 8) ?? 0.5;
    return { cols, roomy: tile >= 150, box: whole.map((size) => Math.round(size * step)), step };
};
/** The grid for it. */
export const FewGrid = ({ press, across, from, whole, className = "" }, ...tiles) => {
    const room = van.derive(() => JSON.stringify(roomOf(press, across, from, whole)));
    const now = () => JSON.parse(room.val);
    return PressGrid(
        {
            className: joinClasses("press-few", whole && "press-few--whole", className),
            "data-roomy": () => String(now().roomy),
            style: () => {
                const { cols, box } = now();
                return `--cols: ${cols}; --art-w: ${box[0]}; --art-h: ${box[1]}`;
            },
        },
        ...tiles
    );
};

/** What a tile says of a level: at its max it steps back, one that can still go up reads first. */
export const LevelNote = (level, max) =>
    max === null
        ? span({ class: "press-level is-short" }, span(level.toLocaleString("en-US")))
        : span(
              { class: level >= max ? "press-level" : "press-level is-short" },
              span(level.toLocaleString("en-US")),
              ` / ${max.toLocaleString("en-US")}`
          );

/**
 * A button of a pressed thing on a line of its own (its word, a line under it, the button at the end: PressSwitch's
 * places), as Traps' Finish. Why it failed stands over that line, and on the tile when `failure` is one of the page's
 * failures, until it works.
 */
export const PressRun = ({ thing, label, note, button, failure, run, disabled = () => false }) => {
    const { status, run: runWrite } = useWriteStatus();
    const row = AccountRow({
        rowClass: "press-switch",
        info: [
            span({ class: "press-switch__word" }, label),
            div(
                { class: "press-switch__line" },
                p(
                    {
                        class: () => joinClasses("press-switch__note", failure.val && "is-failed"),
                        "data-note": () => (failure.val ? note() : ""),
                    },
                    span({ role: "status" }, () => failure.val || note())
                )
            ),
        ],
        controls: ActionButton({
            label: button,
            status,
            disabled,
            onClick: async (e) => {
                e.preventDefault();
                const { ok, error } = await runWrite(run);
                if (ok) failure.val = "";
                else if (error) failure.val = saveFailureReason(error);
            },
        }),
    });
    row.setAttribute("data-change-label", `${thing} · ${label}`);
    return row;
};

// The list of a page of one part at a time: every part stays in it, so each keeps its saves and the search finds it.
const PartList = ({ line, body }) => {
    body.className = "tabbed-list__body";
    return div({ class: "tabbed-list has-tools" }, div({ class: "tabbed-list__head" }, line), body);
};

/** Loads pictures of any kinds ("atom:0", "item:Refinery1"). */
export const loadPictures = (keys) => {
    const kinds = new Map();
    for (const key of keys.filter(Boolean)) {
        const at = key.indexOf(":");
        const kind = key.slice(0, at);
        kinds.set(kind, [...(kinds.get(kind) ?? []), key.slice(at + 1)]);
    }
    return Promise.all([...kinds].map(([kind, names]) => loadArt(kind, names)));
};

/**
 * @param {object} opts
 * @param {string} opts.one of them, for assistive technology ("Atom")
 * @param {(n: number) => string} opts.word ("atoms")
 * @param {(thing: *) => string} opts.path where the game keeps its level
 * @param {() => Promise<*>} [opts.fresh] what the game holds now, by index: Max all and Reset all are planned from it
 * @param {(things: Array, targetOf: Function) => Promise} [opts.save] in their place where a level is more than one write
 * @param {number[]} opts.across
 * @param {number} [opts.from] the narrowest a tile gets, for longer words than most (TILE_FROM)
 * @param {(side: number) => number} [opts.scale] how many times the game's size a tile's picture is in a box that big, for
 *   ones with much air around them; the biggest whole step that fits when not given
 * @param {{ loading: *, error: * }} opts.state
 * @param {() => Promise} opts.reload the page's load, after a bulk that failed
 * @param {boolean} [opts.reset] whether there is a Reset all
 * @param {{ word: *, write?: Function, pick?: Node, of?: Function }} [opts.setAll] for things without a max: the word
 *   before its field ("Level"), how one saves where its `path` won't do, and where the things are of two kinds, the pick
 *   of which it sets and `of(thing)`, whether a thing is one of them;
 *   `isLevel: false` and `sets(n)`, what its question counts, where the number is no level ("Lower 3 charges to 1?")
 * @param {(thing: *, level: number) => *} [opts.note] what a tile says under its name, instead of "12 / 100"
 * @param {(thing: *, level: number) => boolean} [opts.bare] whether its tile stands back
 * @param {(thing: *) => boolean} [opts.hidden] whether its tile waits unseen (PressTile's)
 * @param {(thing: *, level: number) => string[]} [opts.linesAt] what the pressed one gives at its level, for its `lines`
 * @param {(thing: *) => Node} [opts.detail] the pressed thing, instead of its level alone; null for one that is only that
 * @param {(ask: Function, press: object) => Array} [opts.tools] the page's own in Max all's and Reset all's place (PressRest's)
 * @param {(thing: *) => boolean} [opts.acts] the things they act on, where there are others too (setAll's `of`)
 * @param {string | (() => string)} [opts.fieldWord] with `tools`: the word before their field
 * @param {() => string} [opts.where] the quiet line over "All 8 traps" instead of "3 at max"
 * @param {object} [opts.row] more for the pressed level's row (ClampedLevelRow's), or a function of the thing
 * @param {{ page: string, picked: { val: string } }} [opts.part] for a page of one part at a time (a character's traps, a
 *   class's talents), picked by the page's row of pictures: `picked` holds the shown part's `id`
 * @param {(things: Array) => string} [opts.whose] whose the things shown now are (usePress' own): the shown part's, or the
 *   whole account's
 * @param {(parts: Node, line: Node) => HTMLElement} [opts.listOf] the page's `.tabbed-list` where it has tabs
 */
export const usePressLevels = ({
    one,
    word,
    path,
    fresh,
    save = null,
    across,
    from,
    scale = null,
    state,
    reload,
    reset = true,
    setAll = null,
    note = (thing, level) => LevelNote(level, thing.max),
    bare = (_, level) => level === 0,
    hidden = null,
    linesAt = null,
    detail = null,
    tools = null,
    fieldWord = null,
    where = null,
    acts: actsOn = setAll?.of ?? null,
    row = {},
    part = null,
    whose = part ? () => part.picked.val : ACCOUNT,
    listOf = (body, line) => (part ? PartList : PressList)({ line, body }),
    on = () => true,
    bulk = useWriteStatus(),
}) => {
    const levels = createIndexedStateGetter();
    // Each thing's index says whose it is, so a save that ends after another character was picked still finds its own.
    const failures = useFailures({ whose: ACCOUNT });
    const things = van.state([]);
    const pictures = van.state(true);
    const press = usePress({ whose: () => whose(things.val) });
    const tiles = useTiles(press);
    const levelOf = ({ index }) => levels(index).val;
    const full = (thing) => thing.max !== null && levelOf(thing) >= thing.max;

    const TileOf = (thing, cols = across, whole = null) =>
        PressTile({
            press,
            id: String(thing.index),
            name: thing.name,
            note: () => note(thing, levelOf(thing)),
            art: () => {
                const { box, step } = roomOf(press, cols, from, whole);
                return pictureIn(pictureNow(thing), box, step ?? scale?.(box[0]) ?? null);
            },
            search: thing.search ?? (thing.lines ?? []).join(" "),
            failed: () => failures.on(thing.index),
            bare: () => bare(thing, levelOf(thing)),
            hidden: hidden && (() => hidden(thing)),
        });
    const body = div();
    // Which part each thing is in, where the page shows one at a time.
    const partOf = new Map();
    const inPart = ({ index }) => !part || partOf.get(index) === part.picked.val;
    const found = (thing) => shownBySearch(press.tiles.get(String(thing.index))?.node);
    const shown = () => things.val.filter((thing) => inPart(thing) && found(thing) && !hidden?.(thing));
    if (part) {
        // What the search of the menu or of the page asks for opens its part, once: a later read leaves the picked one.
        let answered = null;
        van.derive(() => {
            const asked = tabRequest.val;
            if (asked === answered || asked?.page !== part.page) return;
            if (!things.val.some(({ index }) => partOf.get(index) === asked.tab)) return;
            answered = asked;
            part.picked.val = asked.tab;
        });
        // Another part has other things: the pressed one goes with its own.
        van.derive(() => {
            void part.picked.val;
            if (press.open.rawVal !== null) press.close();
        });
    }
    // What the tools act on: with two kinds of things, the picked one.
    const acts = () => (actsOn ? shown().filter(actsOn) : shown());
    // After a read that failed, the levels shown may be old: the tools wait for one that works.
    const unread = () => state.loading.val || Boolean(state.error.val);

    const planned = async (entries, targetOf) => {
        // What each showed before the read: one saved while it runs keeps its save.
        const before = entries.map(({ index }) => levels(index).val);
        const held = await fresh();
        await runBulkSet({
            entries,
            getTargetValue: targetOf,
            getValueState: ({ index }) => levels(index),
            getPath: path,
            shouldWrite: ({ entry, index, targetValue, valueState }) => {
                if (valueState.val !== before[index]) return false;
                if (Number(held[entry.index] ?? 0) !== targetValue) return true;
                valueState.val = targetValue;
                return false;
            },
        });
    };
    const setLevels = async (entries, targetOf) => {
        const result = await bulk.run(() =>
            (save ?? planned)(entries, targetOf).finally(() => {
                for (const thing of entries)
                    if (levels(thing.index).val === targetOf(thing)) failures.of(thing.index).val = "";
            })
        );
        // Some of it may have landed: the page shows what the game holds.
        if (!result.ok && !result.cancelled) await reload();
    };

    // Max all only raises (and brings one above its max down to it), so it runs on one press; Reset asks first.
    const allTools = (ask) => {
        if (setAll)
            return [
                setAll.pick ?? null,
                SetAllLevels({
                    press,
                    ask,
                    word: setAll.sets ?? word,
                    isLevel: () => setAll.isLevel ?? true,
                    bulk,
                    disabled: () => unread() || !acts().length,
                    lines: () =>
                        acts().map((thing) => ({
                            index: thing.index,
                            valueState: levels(thing.index),
                            max: thing.max,
                            path: path?.(thing) ?? null,
                            write: setAll.write && ((value) => setAll.write(thing, value)),
                        })),
                    onDone: (result, all) => {
                        if (result?.ok) for (const { index } of all) failures.of(index).val = "";
                    },
                }),
            ];
        const resetAll = ActionButton({
            label: "Reset all",
            status: bulk.status,
            variant: "danger",
            disabled: () => unread() || !shown().length,
            onClick: (e) => {
                e.preventDefault();
                const entries = shown();
                const n = entries.length;
                ask({
                    question: `Reset ${n} ${word(n)} to 0?`,
                    confirmLabel: n === 1 ? "Reset it" : "Reset them",
                    from: resetAll,
                    onConfirm: () => setLevels(entries, () => 0),
                });
            },
        });
        return [
            ActionButton({
                label: "Max all",
                status: bulk.status,
                disabled: () => unread() || !shown().length,
                onClick: (e) => {
                    e.preventDefault();
                    return setLevels(shown(), ({ max }) => max);
                },
            }),
            reset ? resetAll : null,
        ];
    };
    const rest = PressRest({
        press,
        things: acts,
        word,
        picture: pictureNow,
        where: () => {
            if (!things.val.length) return "";
            if (where) return where();
            return acts().some(({ max }) => max !== null) ? `${acts().filter(full).length} at max` : "";
        },
        tools: tools ? (ask) => tools(ask, press) : allTools,
        // A question is about the part it was asked on.
        ...(part && { activeId: part.picked }),
        fieldWord: fieldWord ?? setAll?.word,
        className: reset && !setAll && !tools ? "press-pair" : "",
    });
    // The page's words at the level it has now: a line follows a save.
    const linesFor = (thing) =>
        linesAt ? thing.lines.map((_, i) => () => linesAt(thing, levelOf(thing))[i] ?? "") : thing.lines;
    // Without a picture (none in the game, or not here yet) no room is kept for it.
    const bareOf = (own) => () => {
        void artReady.val;
        return own.some((thing) => art.get(pictureNow(thing))) ? "" : "no-pictures";
    };
    const detailOf = (id) => {
        const thing = things.val.find(({ index }) => String(index) === id);
        return div({ class: bareOf([thing]) }, detail?.(thing) ?? LevelDetail(thing));
    };
    const LevelDetail = (thing) =>
        PressLevel({
            valueState: levels(thing.index),
            writePath: path?.(thing),
            max: thing.max,
            failure: failures.of(thing.index),
            art: BigPicture(press, thing.picture),
            name: thing.name,
            lines: linesFor(thing),
            ...(typeof row === "function" ? row(thing) : row),
        });
    const list = listOf(body, PressAllLine(press));
    const side = PressSide({ press, list, name: one, rest, detail: detailOf, on: () => on() && things.val.length > 0 });

    const PartOf = ({ id, title, things: own, across: cols = across, whole, empty = "", note: partNote = null }) => {
        const grid = own.length
            ? div(
                  { class: bareOf(own) },
                  FewGrid({ press, across: cols, from, whole }, ...own.map((thing) => TileOf(thing, cols, whole)))
              )
            : null;
        if (part)
            return div(
                {
                    class: () =>
                        joinClasses("account-page-pane", part.picked.val !== id && "account-page-pane--hidden"),
                    "data-tab": id,
                    role: "group",
                    "aria-label": title,
                },
                grid ?? p({ class: "press-none" }, empty)
            );
        if (!title) return grid;
        return PressPart(
            { title, note: partNote ?? (setAll ? null : () => `${own.filter(full).length} of ${own.length} at max`) },
            grid
        );
    };

    /** The things now, in parts (`{ title, things }`, no title for the only one). */
    const show = async (parts) => {
        const all = parts.flatMap((part) => part.things);
        // Asked before the grid shows, so no tile gains its picture's room later and moves.
        await loadPictures(all.map(pictureNow));
        pictures.val = all.some((thing) => art.get(pictureNow(thing)));
        for (const { index, level } of all) levels(index).val = level;
        // What History calls a level saved here.
        for (const thing of all) {
            const at = path?.(thing);
            if (at) tellPath(at, { name: thing.name, picture: pictureNow(thing) });
        }
        for (const { id, things: own } of parts) for (const { index } of own) partOf.set(index, id);
        const made = tiles({
            key: parts.map(({ id, title, things }) => [id, title, things.map(({ level: _, ...own }) => own)]),
            side,
            ids: all.map(({ index }) => String(index)),
            make: () => body.replaceChildren(...buildNodes(() => parts.map(PartOf))),
        });
        if (made) things.val = all;
    };

    return {
        press,
        bulk,
        levels,
        failures,
        things,
        linesFor,
        /** `setLevels(things, (thing) => level)`: many at once, planned from the game (Max all's). */
        setLevels,
        /** The ones the top bar's search shows (in the picked part). */
        shown,
        /** What a part's picture says while the page is searched: how many match there. */
        matching: (id) =>
            isSearching()
                ? `${things.val.filter((it) => partOf.get(it.index) === id && found(it)).length} matching`
                : "",
        pictures,
        list,
        side,
        show,
        /** The page around it. `reads`: "the atom collider". */
        page: (opts) =>
            PressFrame({
                // Only the player's own Refresh takes back what failed: a refused undo reads the page too.
                load: () => {
                    failures.clear();
                    return reload();
                },
                busy: () => bulk.status.val === "loading",
                state,
                pictures,
                list,
                side,
                ...opts,
            }),
    };
};

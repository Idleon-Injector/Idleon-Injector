/**
 * What the pages of levels and switches put on a press page (PressPage.js), each the one way every page does it: the page
 * around it (PressFrame), a list without tabs (PressList), a grid whose pictures all have one box (BoxGrid), a pressed
 * thing that is one level (PressLevel), one number of several (PressField, PressAmount), a pick (PressPick, PressSteps), and with nothing pressed everything at once
 * (PressRest, SetAllLevels). `useFailures` keeps why each save failed until something else saved it or the player reads
 * again; `useTiles` makes the tiles again only when the page's things are others.
 */
import van from "../../../../vendor/van-1.6.0.js";
import { NOTHING } from "../../../../services/gamePictures.js";
import { noCommas } from "../../../../utils/numberFormat.js";
import { isSearching } from "../../../../menu/pageSearch.js";
import {
    getOrCreateState,
    joinClasses,
    oneAtATime,
    largeFormatter,
    largeParser,
    resolveNumberInput,
    useWriteStatus,
} from "../accountShared.js";
import { isMaybeSaved, saveFailureReason } from "../autoSave.js";
import { SetAllTool, trayLabel } from "../BulkActionBar.js";
import { ClampedLevelRow } from "../ClampedLevelRow.js";
import { EditableNumberRow } from "../EditableNumberRow.js";
import { StepPicker } from "./StepPicker.js";
import { ToolsTray } from "../tabShared.js";
import { RefreshButton } from "./AccountPageChrome.js";
import { PersistentAccountListPage } from "./PersistentAccountListPage.js";
import {
    bigBox,
    notSaved,
    onOther,
    ownerOf,
    pictureIn,
    PressAll,
    PressChoices,
    PressGrid,
    PressHead,
    stackBox,
} from "./PressPage.js";

const { div, h2, img, p, span } = van.tags;

// Each part that keeps something about the things asks whose they are, so no page forgets to say it.
const needWhose = (press) => {
    if (typeof press?.whose === "function") return;
    throw new Error(
        "Say whose things the page shows: usePress({ whose: () => the character's name }), or whose: ACCOUNT"
    );
};

/**
 * Why each save failed, by the thing's id and, where it has several, the field's name: `of(id, field)` is the row's
 * `failure`, `on(id)` what its tile says (PressTile's `failed`). Each is its character's own (`press`' `whose`).
 * `clear()` belongs to the player's own Refresh.
 */
export const useFailures = (press) => {
    needWhose(press);
    const start = (id) => `${ownerOf(press)}|${id}|`;
    const all = new Map();
    const made = van.state(0);
    return {
        of: (id, field = "") => {
            const key = `${start(id)}${field}`;
            if (!all.has(key)) {
                getOrCreateState(all, key, "");
                made.val++;
            }
            return all.get(key);
        },
        on: (id) => {
            void made.val;
            const reasons = [...all].filter(([key]) => key.startsWith(start(id))).map(([, { val }]) => val);
            return notSaved(reasons.find((reason) => reason && !isMaybeSaved(reason)) ?? reasons.find(Boolean) ?? "");
        },
        /** Another way saved the thing, or it is gone: none of its reasons holds any more. */
        saved: (id) => {
            for (const [key, failure] of all) if (key.startsWith(start(id))) failure.val = "";
        },
        clear: () => {
            for (const failure of all.values()) failure.val = "";
        },
    };
};

/**
 * Makes the page's tiles again only when its things are others (`key` says which they are), so a save, its Undo and why
 * it failed stay with a thing across a read. `side` is the page's PressSide, `ids` the things there are now. The keys
 * stay on the picture they were on. With `each` (id -> what says it is the same one), what the player is doing on the
 * right with a thing that didn't change stays too, when another one goes.
 */
export const useTiles = (press) => {
    needWhose(press);
    let made = "";
    let had = new Map();
    return ({ key, side, ids, make, each = null }) => {
        const now = JSON.stringify(key);
        if (now === made) return false;
        made = now;
        const before = [...press.tiles];
        // On a tile's circle they are on the tile it stands by.
        const on = document.activeElement;
        const its = on?.classList?.contains("press-tile__switch") ? on.previousSibling : on;
        const [at] = before.find(([, { node }]) => node === its) ?? [];
        if (press.open.rawVal !== null && !ids.includes(press.open.rawVal)) press.close();
        if (each) {
            side.forget([...had.keys()].filter((id) => each.get(id) !== had.get(id)));
            press.tiles.clear();
            had = each;
        } else side.forget();
        make();
        // The tiles a page makes once (Arcade's balls over its upgrades) weren't made again and stay known.
        for (const [id, tile] of before)
            if (tile.node.isConnected && ids.includes(id) && !press.tiles.has(id)) press.tiles.set(id, tile);
        if (at !== undefined) press.tiles.get(at)?.node.focus({ preventScroll: true });
        return true;
    };
};

/**
 * A grid of tiles whose pictures stand in the middle of one box of `[width, height]` px each (the same as `pictureIn`'s).
 * Eight to a line, or `per`, and fewer where the boxes would touch or a tile would get narrower than `atLeast` px; `small` keeps room beside each for its words
 * (PressTile's `small`; `atLeast` then says how narrow its tile may get). In a narrow window `longWords` writes all its names a step smaller, so the longest word stays
 * whole, and `wraps` gives every note two lines, for the ones that don't fit on one.
 */
export const BoxGrid = (
    { box, per = 8, small = false, atLeast = null, longWords = false, wraps = false, className = "" },
    ...tiles
) =>
    PressGrid(
        {
            className: joinClasses(
                "press-grid--box",
                longWords && "press-grid--long",
                wraps && "press-grid--wraps",
                className
            ),
            style: () => {
                const [width, height] = boxOf(box);
                const cell = small ? (atLeast ?? width + 112) : Math.max(atLeast ?? 76, width + 4);
                return `--art-w: ${width}; --art-h: ${height}; --press-per: ${per}; --press-cell: ${cell}px`;
            },
        },
        ...tiles
    );
const boxOf = (box) => (typeof box === "function" ? box() : box);

/**
 * The pressed thing's picture, as big as its place allows; `scale` for one that looks better at its own step, `trim` as
 * in pictureIn.
 */
export const BigPicture = (press, key, scale = null, trim = false) =>
    img({
        alt: "",
        src: () => {
            const now = typeof key === "function" ? key() : key;
            return now ? pictureIn(now, bigBox(press), scale, trim) : NOTHING;
        },
    });

/** An empty or a closed place where the pressed thing's picture would be: `icon` says which (Icons.Lock). */
export const PressBlank = (icon) => span({ class: "press-blank" }, span(icon()));

/** A pressed thing that is one level: its head, then the level with its word before it (`row`: ClampedLevelRow's own). */
export const PressLevel = ({ art, name, lines = [], warning = "", word = "Level", extra = () => [], ...row }) =>
    ClampedLevelRow({
        ...row,
        more: false,
        rowClass: "press-values",
        renderInfo: () => PressHead({ art, name, lines, warning }),
        renderExtraActions: (tools) => [
            ...[extra(tools)].flat(),
            span({ class: "press-values__label", "aria-hidden": "true" }, word),
        ],
        inputProps: { "aria-label": `${name} ${word.toLowerCase()}`, ...row.inputProps },
    });

/** One number of a thing that has several (`press-lines`): its word, the field, Max where it has one, its save's line. */
export const PressField = ({ thing, label, ...row }) => {
    const node = ClampedLevelRow({
        ...row,
        more: false,
        rowClass: "press-values press-field",
        renderInfo: () => span({ class: "press-field__word" }, label),
        inputProps: { "aria-label": `${thing} ${label.toLowerCase()}`, ...row.inputProps },
    });
    node.setAttribute("data-change-label", `${thing} · ${label}`);
    return node;
};

const FULL_BELOW = 1e15;
/** A big count in full up to a length one can read, then short (3.48Qa); from a million on without what follows the point. */
export const fullText = (raw) =>
    Number(raw) < FULL_BELOW
        ? Number(raw).toLocaleString("en-US", { maximumFractionDigits: Number(raw) < 1e6 ? 3 : 0 })
        : largeFormatter(raw);
/** One number of several that can be huge (a deposit, coins): typed with commas or as "1.2M", shown in full. */
export const PressAmount = ({ thing, label, max = Infinity, float = false, ...row }) => {
    const read = (raw, strict) => resolveNumberInput(noCommas(raw), { formatted: true, float, min: 0, max, strict });
    const node = EditableNumberRow({
        normalize: (raw) => read(raw, true),
        cap: Number.isFinite(max) ? max : null,
        ...row,
        more: false,
        rowClass: "press-values press-field",
        renderInfo: () => span({ class: "press-field__word" }, label),
        inputMode: float ? "float" : "int",
        inputProps: {
            formatter: fullText,
            parser: (text) => largeParser(noCommas(text)),
            "aria-label": `${thing} ${label.toLowerCase()}`,
        },
        adjustInput: (raw, delta, current) => {
            const from = read(raw, false) ?? current;
            return Math.max(0, Math.min(max, from + delta * (from < FULL_BELOW ? 1 : from / 100)));
        },
    });
    node.setAttribute("data-change-label", `${thing} · ${label}`);
    return node;
};

/**
 * A pick out of pictures that belongs to a pressed thing (a statue's tier): PressChoices, and under it a line for why the
 * last pick failed, whose room is always kept. A pick shows at once; one while another saves waits for its turn. `box` is
 * the pictures' size, `save(id)` writes the pick; `failure` as in useFailures, or what gives an option's own where each is
 * a save by itself (PressFaces), with `said` for the line.
 */
export const PressPick = ({
    thing,
    label,
    box,
    failure,
    save,
    picked,
    said = () => failure.val,
    className = "",
    ...choices
}) => {
    const { run } = useWriteStatus();
    const inTurn = oneAtATime();
    const newest = van.state(null);
    const pick = async (id) => {
        const alone = typeof failure === "function";
        const own = alone ? failure(id) : failure;
        const mine = { id };
        own.val = "";
        newest.val = mine;
        const { ok, cancelled, error } = await run(() => inTurn(() => save(id)));
        // Nothing left to change (a second press, or the game did it meanwhile) is no failure.
        const reason = ok || cancelled ? "" : saveFailureReason(error);
        if (alone) own.val = reason;
        // One picked meanwhile says how it went by itself.
        if (newest.rawVal !== mine) return;
        newest.val = null;
        own.val = reason;
    };
    return div(
        {
            class: joinClasses("press-pick", className),
            style: `--art-w: ${box[0]}; --art-h: ${box[1]}`,
            "data-change-label": `${thing} · ${label}`,
        },
        PressChoices({
            ...choices,
            ...(picked && { picked: () => (newest.val ? newest.val.id : picked()) }),
            name: `${thing} ${label.toLowerCase()}`,
            onPick: pick,
        }),
        p({ class: "press-pick__said", role: "status" }, said)
    );
};

/**
 * A pick out of a few words that belongs to a pressed thing (a colour's Black Stars, a captain's bonus): its word and the
 * steps on one line, and under it a line for why the last pick failed, whose room is always kept. A pick saves as it is
 * made and shows at once; one that failed shows what the game holds again (`read`).
 */
export const PressSteps = ({ thing, label, steps, valueState, failure, save, read, disabled = null }) => {
    const { run } = useWriteStatus();
    const picked = van.state(valueState.val);
    van.derive(() => (picked.val = valueState.val));
    const pick = async (value) => {
        failure.val = "";
        picked.val = value;
        const { ok, error } = await run(() => save(value));
        // One picked meanwhile says how it went by itself.
        if (picked.val !== value) return;
        if (ok) valueState.val = value;
        else {
            valueState.val = await read().catch(() => valueState.val);
            if (picked.val === value) picked.val = valueState.val;
            failure.val = saveFailureReason(error);
        }
    };
    return div(
        { class: "press-steps", "data-change-label": `${thing} · ${label}` },
        span({ class: "press-field__word" }, label),
        StepPicker({
            name: `${thing} ${label.toLowerCase()}`,
            steps,
            picked: () => picked.val,
            onPick: pick,
            ...(disabled && { disabled }),
        }),
        p({ class: "press-pick__said", role: "status" }, () => failure.val)
    );
};

/**
 * Set all on a press page: a level, "Same for all" in the empty field, and Enter in it is its button. `press` says whose
 * levels they are; the rest is SetAllTool's.
 */
export const SetAllLevels = ({ press, ask, ...opts }) => {
    needWhose(press);
    let byEnter = false;
    const control = SetAllTool({
        placeholder: "Same for all",
        isLevel: () => true,
        askedFor: () => ownerOf(press),
        ...opts,
        // The keys go from the field to the answer, and back to the button: a question moves them from its button only.
        ask: (question) => {
            if (byEnter) question.from.focus({ preventScroll: true });
            ask(question);
        },
    });
    control.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" || e.target.tagName !== "INPUT") return;
        e.preventDefault();
        // A held Enter asks once: its question's answer needs a new press.
        if (e.repeat) return;
        byEnter = true;
        control.querySelector(".account-btn").click();
        byEnter = false;
    });
    return control;
};

/**
 * Nothing pressed: three of the things behind one another, how many there are, and what changes all of them at once.
 *
 * @param {object} opts
 * @param {ReturnType<typeof import("./PressPage.js").usePress>} opts.press
 * @param {() => Array} opts.things the ones it acts on now (the open tab's, or the ones the top bar's search shows)
 * @param {(n: number) => string} opts.word what they are ("combat stamps"), or `label`, what the name says instead
 * @param {(thing: *) => string} opts.picture a thing's picture ("item:StampA1"), or `artOf(thing, box)` its URL
 * @param {Node[]} [opts.drawn] what stands there instead, where the pictures draw themselves (a sigil in its tier's colour)
 * @param {() => Array} [opts.stack] the ones whose pictures stand there, the first in front, when not the first three
 * @param {() => string} [opts.where] a quiet line over the name ("12 at max")
 * @param {(ask: Function) => Array} opts.tools
 * @param {string} [opts.fieldWord] the word before Set all's field
 * @param {{ val: string }} [opts.activeId] the page's open tab: a question asked on one goes once another opens
 * @param {() => boolean} [opts.busy]
 * @param {string} [opts.className] `press-pair` for two buttons beside each other
 * @returns {HTMLElement & { drop: () => void, clear: () => void }}
 */
export const PressRest = ({
    press,
    things,
    word,
    picture = null,
    artOf = (thing, box) => pictureIn(picture(thing), box),
    stack = things,
    drawn = null,
    label = () => trayLabel(things().length, word),
    where = () => "",
    tools,
    fieldWord = "",
    activeId = van.state(""),
    busy = null,
    className = "",
    hidden = () => false,
}) => {
    needWhose(press);
    const tray = ToolsTray({
        activeId,
        busy,
        toolsLabel: label,
        tools: (_, ask) => [
            fieldWord ? span({ class: "press-values__label", "aria-hidden": "true" }, fieldWord) : null,
            ...tools(ask),
            span({ class: "press-values__line", "data-undo-line": "" }),
        ],
    });
    const node = div(
        { class: joinClasses("press-values press-values--all", className), hidden },
        div(
            { class: "press-head__art press-stack", "aria-hidden": "true" },
            ...(drawn ??
                [2, 1, 0].map((i) =>
                    img({
                        alt: "",
                        hidden: () => !stack()[i],
                        src: () => (stack()[i] ? artOf(stack()[i], stackBox(press)) : NOTHING),
                    })
                ))
        ),
        div({ class: "press-values__where", hidden: () => Boolean(tray.asking.val) || !where() }, where),
        tray.node
    );
    // A question is about what stands there: another tab's, another character's or a pressed thing in its place ends it.
    van.derive(() => press.open.val !== null && tray.drop());
    onOther(() => activeId.val, tray.drop);
    onOther(() => ownerOf(press), tray.drop);
    node.drop = tray.drop;
    node.clear = tray.clear; // the player's own Refresh takes back why a tool stopped
    return node;
};

/** The line over the tiles that opens everything at once, where the right side is a sheet. */
export const PressAllLine = (press) => div({ class: "press-line", hidden: () => !press.sheet.val }, PressAll(press));

/** A page's list without tabs. `line`: its PressAllLine. */
export const PressList = ({ line = null, body }) =>
    div(
        { class: () => joinClasses("tabbed-list no-tabs has-tools", isSearching() && "is-searching") },
        div({ class: "tabbed-list__head" }, line),
        div({ class: "tabbed-list__body" }, body)
    );

/** A part of the list with its name over it. */
export const PressPart = ({ title, note = null, hidden = () => false }, grid) =>
    div(
        { class: "account-section press-part", hidden },
        div(
            { class: "account-section__header" },
            h2({ class: "account-section__title" }, title),
            note ? span({ class: "account-section__note" }, note) : null
        ),
        grid
    );

/**
 * The page around it: its title and Refresh, the pictures' row over it (`toolbar`), the list and the right side. `reads`
 * names what it reads ("the forge"); `pictures` is false while the game hands none over: names stand alone then.
 */
export const PressFrame = ({ reads, load, busy = () => false, state, pictures, className = "", list, side, ...page }) =>
    PersistentAccountListPage({
        rootClass: "tab-container scroll-container press-page",
        actions: RefreshButton({ onRefresh: load, disabled: () => state.loading.val || busy() }),
        state,
        loadingText: `Reading ${reads}`,
        errorTitle: `Couldn't read ${reads}`,
        initialWrapperClass: "account-list",
        ...page,
        body: div(
            {
                class: () =>
                    joinClasses(
                        "account-list account-list--tabbed press-boxed",
                        className,
                        !pictures.val && "no-pictures"
                    ),
            },
            list,
            side
        ),
    });

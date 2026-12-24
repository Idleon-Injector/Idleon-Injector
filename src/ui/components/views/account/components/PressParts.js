/**
 * What the pages of levels and switches put on a press page (PressPage.js), each the one way every page does it: the page
 * around it (PressFrame), a list without tabs (PressList), a grid whose pictures all have one box (BoxGrid), a pressed
 * thing that is one level (PressLevel), one number of several (PressField), and with nothing pressed everything at once
 * (PressRest, SetAllLevels). `useFailures` keeps why each save failed until something else saved it or the player reads
 * again; `useTiles` makes the tiles again only when the page's things are others.
 */
import van from "../../../../vendor/van-1.6.0.js";
import { NOTHING } from "../../../../services/gamePictures.js";
import { isSearching } from "../../../../menu/pageSearch.js";
import { getOrCreateState, joinClasses } from "../accountShared.js";
import { isMaybeSaved } from "../autoSave.js";
import { SetAllTool, trayLabel } from "../BulkActionBar.js";
import { ClampedLevelRow } from "../ClampedLevelRow.js";
import { ToolsTray } from "../tabShared.js";
import { RefreshButton } from "./AccountPageChrome.js";
import { PersistentAccountListPage } from "./PersistentAccountListPage.js";
import { bigBox, notSaved, pictureIn, PressAll, PressGrid, PressHead, stackBox } from "./PressPage.js";

const { div, h2, img, span } = van.tags;

/**
 * Why each save failed, by the thing's id and, where it has several, the field's name: `of(id, field)` is the row's
 * `failure`, `on(id)` what its tile says (PressTile's `failed`). `clear()` belongs to the player's own Refresh.
 */
export const useFailures = () => {
    const all = new Map();
    const made = van.state(0);
    return {
        of: (id, field = "") => {
            const key = `${id}|${field}`;
            if (!all.has(key)) {
                getOrCreateState(all, key, "");
                made.val++;
            }
            return all.get(key);
        },
        on: (id) => {
            void made.val;
            const reasons = [...all].filter(([key]) => key.startsWith(`${id}|`)).map(([, { val }]) => val);
            return notSaved(reasons.find((reason) => reason && !isMaybeSaved(reason)) ?? reasons.find(Boolean) ?? "");
        },
        clear: () => {
            for (const failure of all.values()) failure.val = "";
        },
    };
};

/**
 * Makes the page's tiles again only when its things are others (`key` says which they are), so a save, its Undo and why
 * it failed stay with a thing across a read. `side` is the page's PressSide, `ids` the things there are now.
 */
export const useTiles = (press) => {
    let made = "";
    return ({ key, side, ids, make }) => {
        const now = JSON.stringify(key);
        if (now === made) return false;
        made = now;
        side.forget();
        if (press.open.rawVal !== null && !ids.includes(press.open.rawVal)) press.close();
        make();
        return true;
    };
};

/** A grid of tiles whose pictures stand in the middle of one box of `[width, height]` px each (the same as `pictureIn`'s). */
export const BoxGrid = ({ box, className = "" }, ...tiles) =>
    PressGrid({ className, style: () => `--art-w: ${boxOf(box)[0]}; --art-h: ${boxOf(box)[1]}` }, ...tiles);
const boxOf = (box) => (typeof box === "function" ? box() : box);

/** The pressed thing's picture, as big as its place allows; `scale` for one that looks better at its own step. */
export const BigPicture = (press, key, scale = null) =>
    img({
        alt: "",
        src: () => {
            const now = typeof key === "function" ? key() : key;
            return now ? pictureIn(now, bigBox(press), scale) : NOTHING;
        },
    });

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

/** Set all on a press page: "Same for all" in the empty field, and Enter in it is its button. */
export const SetAllLevels = (opts) => {
    const control = SetAllTool({ placeholder: "Same for all", ...opts });
    control.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" || e.target.tagName !== "INPUT") return;
        e.preventDefault();
        // A held Enter asks once: its question's answer needs a new press.
        if (!e.repeat) control.querySelector(".account-btn").click();
    });
    return control;
};

/**
 * Nothing pressed: three of the things behind one another, how many there are, and what changes all of them at once.
 *
 * @param {object} opts
 * @param {ReturnType<typeof import("./PressPage.js").usePress>} opts.press
 * @param {() => Array} opts.things the ones it acts on now (the open tab's, or the ones the top bar's search shows)
 * @param {(n: number) => string} opts.word what they are ("combat stamps")
 * @param {(thing: *) => string} opts.picture a thing's picture ("item:StampA1"), or `artOf(thing, box)` its URL
 * @param {() => Array} [opts.stack] the ones whose pictures stand there, the first in front, when not the first three
 * @param {() => string} [opts.where] a quiet line over the name ("12 at max")
 * @param {(ask: Function) => Array} opts.tools
 * @param {string} [opts.fieldWord] the word before Set all's field
 * @param {{ val: string }} [opts.activeId] the page's open tab: a question asked on one goes with it
 * @param {() => boolean} [opts.busy]
 * @param {string} [opts.className] `press-pair` for two buttons beside each other
 * @returns {HTMLElement & { drop: () => void }}
 */
export const PressRest = ({
    press,
    things,
    word,
    picture = null,
    artOf = (thing, box) => pictureIn(picture(thing), box),
    stack = things,
    where = () => "",
    tools,
    fieldWord = "",
    activeId = van.state(""),
    busy = null,
    className = "",
    hidden = () => false,
}) => {
    const tray = ToolsTray({
        activeId,
        busy,
        toolsLabel: () => trayLabel(things().length, word),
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
            ...[2, 1, 0].map((i) =>
                img({
                    alt: "",
                    hidden: () => !stack()[i],
                    src: () => (stack()[i] ? artOf(stack()[i], stackBox(press)) : NOTHING),
                })
            )
        ),
        div({ class: "press-values__where", hidden: () => Boolean(tray.asking.val) || !where() }, where),
        tray.node
    );
    node.drop = tray.drop;
    return node;
};

/** The line over the tiles that opens everything at once, where the right side is a sheet. */
export const PressAllLine = (press, label) =>
    div({ class: "press-line", hidden: () => !press.sheet.val }, PressAll(press, label));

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

/**
 * A pick out of pictures that is always there: which region, character or world a page shows (Lumi picked it from
 * pictures, 2026-12-23). One press each, no list that opens; the picked one is bright with its name in lavender, and
 * nothing moves when another is picked. Few stand left at their own width; more than the page is wide slide sideways, by
 * touch, wheel, arrow or keyboard, with the picked one brought into sight.
 *
 *     PictureRow({
 *         name: "World",
 *         options: () => WORLDS.map(({ id, label }) => ({ id, label, art: PagePicture({ ... }) })),
 *         picked: () => world.val,
 *         onPick: (id) => (world.val = id),
 *     })
 */
import van from "../../../../vendor/van-1.6.0.js";
import { Icons } from "../../../../assets/icons.js";
import { joinClasses } from "../accountShared.js";
import { moveByKeys } from "./PressPage.js";
import { slidingRow } from "./slidingRow.js";

const { button, div, span, wbr } = van.tags;

/** The size the pictures are drawn at, for GamePicture: the room each has, and how big it looks in it. */
export const ROW_PICTURE = { box: 56, size: 48, most: 56 };

/**
 * @param {object} opts
 * @param {string} opts.name what is picked, for assistive technology ("Character")
 * @param {() => { id: string, label: string, note?: *, say?: string | (() => string), art?: Node }[]} opts.options in the
 *   game's order. `note`: a quiet line under the name (a class, a count), text or a function of it; `say`: the whole of it
 *   in words, where the note alone is only a number; `art`: its picture (a GamePicture with ROW_PICTURE, a PagePicture).
 *   It makes the row again, so what changes often belongs in `note`
 * @param {() => string} opts.picked
 * @param {(id: string) => *} opts.onPick never called with the one that is picked, nor while `busy`
 * @param {boolean} [opts.again] whether a press on the picked one counts too
 * @param {() => boolean} [opts.busy] while the page reads or saves: the last one pressed meanwhile is picked right after,
 *   so a number still being saved belongs to the one it was typed for
 * @param {() => boolean} [opts.stay] asked then: whether to forget that press, because the save failed and says so here
 * @param {() => string} [opts.info] a line about the picked one, in room that is always kept
 * @param {string} [opts.id]
 * @param {string} [opts.className]
 * @returns {HTMLElement}
 */
export const PictureRow = ({
    name,
    options,
    picked,
    onPick,
    again = false,
    busy = () => false,
    stay = () => false,
    info = null,
    id = "",
    className = "",
}) => {
    const next = van.state(null);
    const press = (to) => {
        if (busy()) {
            next.val = to;
            return undefined;
        }
        next.val = null;
        return picked() === to && !again ? undefined : onPick(to);
    };
    van.derive(() => {
        if (busy() || next.val === null) return;
        const to = next.rawVal;
        next.val = null;
        queueMicrotask(() => stay() || press(to));
    });

    // Tab reaches the picked one, the arrow keys the others.
    const Item = ({ id: to, label, note = null, say = null, art = null }, ids) =>
        button(
            {
                type: "button",
                "data-id": to,
                class: () =>
                    joinClasses("picture-row__item", picked() === to && "is-picked", next.val === to && "is-next"),
                "aria-pressed": () => String(picked() === to),
                ...(say && { "aria-label": say }),
                tabindex: () => ((ids.includes(picked()) ? picked() : ids[0]) === to ? "0" : "-1"),
                onclick: () => press(to),
            },
            art && span({ class: "picture-row__art", "aria-hidden": "true" }, art),
            // A long character name breaks at its underscores first.
            span(
                { class: "picture-row__name" },
                span(...label.split("_").flatMap((part, i) => (i ? ["_", wbr(), part] : [part])))
            ),
            note === null ? null : span({ class: "picture-row__note" }, note)
        );
    let line = div();
    let reveal = () => {};
    // The notes stand on one line under the longest name.
    const levelNames = (row) => {
        const names = [...row.querySelectorAll(".picture-row__name > span")];
        row.style.setProperty("--name-room", `${Math.max(0, ...names.map((each) => each.offsetHeight))}px`);
    };
    const makeLine = () => {
        const all = options();
        const ids = all.map((option) => option.id);
        const items = all.map((option) => Item(option, ids));
        line = div({ class: "picture-row__line", onkeydown: (e) => moveByKeys(e, items) }, ...items);
        reveal = slidingRow(line, () => line.querySelector(".is-picked"), { still: true });
        const row = line;
        new ResizeObserver(() => levelNames(row)).observe(row);
        return line;
    };
    van.derive(() => {
        void picked();
        requestAnimationFrame(() => reveal(true));
    });
    const More = (way) =>
        button(
            {
                type: "button",
                class: `picture-row__more is-${way > 0 ? "end" : "start"}`,
                "aria-label": way > 0 ? "Show the next ones" : "Show the ones before",
                tabindex: "-1",
                onclick: () => {
                    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
                    line.scrollBy({ left: way * line.clientWidth * 0.75, behavior: calm ? "auto" : "smooth" });
                },
            },
            Icons.Chevron({ dir: way > 0 ? "right" : "left" })
        );
    const node = div(
        { class: joinClasses("picture-row", className), role: "group", "aria-label": name, ...(id && { id }) },
        makeLine,
        More(-1),
        More(1),
        info && div({ class: "picture-row__info" }, info)
    );
    // The wheel slides it while there is more that way; past its end the page scrolls as ever.
    node.addEventListener(
        "wheel",
        (e) => {
            if (e.ctrlKey || e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
            const left = line.scrollLeft;
            line.scrollLeft += e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY;
            if (line.scrollLeft !== left) e.preventDefault();
        },
        { passive: false }
    );
    return node;
};

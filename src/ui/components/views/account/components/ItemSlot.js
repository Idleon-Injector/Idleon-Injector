import van from "../../../../vendor/van-1.6.0.js";
import { Icons } from "../../../../assets/icons.js";
import { art, artReady, loadArt } from "../../../../services/gamePictures.js";
import { joinClasses } from "../accountShared.js";
import { GamePicture } from "./GamePicture.js";

const { button, span } = van.tags;

// A slot stands on its own, so its picture shows as soon as it's in, whatever the rest of the page's do.
const SHOWN = { val: true };

/** An item's own picture in its box, with nothing kept for it when the game hands none over. */
export const ItemPicture = (item, { box, size, most = box }, kind = "item") =>
    GamePicture({ kind, name: item, shown: SHOWN, box, size, most });

// The pictures an item list asks for while it draws, fetched together once it's drawn.
let wanted = new Set();
/** An item's picture in a list of items to pick from, asked for by itself: only the items the list shows ask for theirs. */
export const ListPicture = (item) => {
    wanted.add(item);
    if (wanted.size === 1)
        queueMicrotask(() => {
            void loadArt("item", [...wanted]);
            wanted = new Set();
        });
    return ItemPicture(item, { box: 28, size: 24 });
};

/**
 * `node`'s width with the scrollbars it lies in counted: a layout chosen by it can't bring or take the scrollbar that
 * changes it, and flip for ever.
 */
export const widthOf = (node) => {
    let width = node.clientWidth;
    for (let at = node; at; at = at.parentElement) {
        const bar = at.offsetWidth - at.clientWidth;
        if (bar > 0 && /auto|scroll/.test(getComputedStyle(at).overflowY)) width += bar;
    }
    return width;
};

/** The box that scrolls `node`: its list's own, or the page's on a small window; null when nothing scrolls. */
export const scrollerOf = (node) => {
    for (let at = node.parentElement; at; at = at.parentElement)
        if (at.scrollHeight > at.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(at).overflowY)) return at;
    return null;
};

/**
 * One of the game's item slots as a button: the item's picture with its amount over the corner, as the game draws it.
 * Without a picture (the game has none, or none runs) its name stands there, so a slot never looks empty. An empty
 * slot shows a + under the pointer, a closed one a padlock. The page asks for the pictures (loadArt). In a box
 * with `bare-slots` they stand on the page itself, with a dot where one is empty.
 *
 * @param {object} opts
 * @param {() => string} opts.item the item's ID, "" for none
 * @param {string} [opts.kind] the pictures' kind, for a slot that holds something else ("chip", "sushi"); `item` is its name there
 * @param {() => string} opts.name what the player calls it
 * @param {() => string} [opts.amount] the words over the corner, "" for none
 * @param {() => { box: number, size: number, most?: number }} opts.picture how big it's drawn (GamePicture)
 * @param {() => ("open"|"locked"|"closed")} [opts.state] "locked": the player's own lock, a small padlock on the corner;
 *   "closed": not the player's yet
 * @param {() => boolean} [opts.selected] its card is open, or it is the pressed one
 * @param {() => boolean} [opts.failed] a change of it failed: the page says why where it opens
 * @param {object} [opts.props] the button's own: aria-label, onclick, ...
 */
export const ItemSlot = ({
    item,
    kind = "item",
    name,
    amount = () => "",
    picture,
    state = () => "open",
    selected = () => false,
    failed = () => false,
    props = {},
}) => {
    const nameless = () => (artReady.val, !item() || art.get(`${kind}:${item()}`) !== null);
    return button(
        {
            type: "button",
            ...props,
            class: () =>
                joinClasses(
                    "item-slot",
                    item() && "is-filled",
                    selected() && "is-open",
                    failed() && "is-failed",
                    state() !== "open" && `is-${state()}`
                ),
        },
        () => {
            if (item()) return ItemPicture(item(), picture(), kind);
            const glyph = { open: Icons.Plus, closed: Icons.Lock }[state()];
            return span({ class: "item-slot__glyph", "aria-hidden": "true" }, glyph ? glyph() : null);
        },
        span({ class: "item-slot__name", "aria-hidden": "true", hidden: nameless }, () => (item() ? name() : "")),
        span({ class: "item-slot__lock", "aria-hidden": "true", hidden: () => state() !== "locked" }, Icons.Lock()),
        span({ class: "item-slot__amount", hidden: () => !item() || !amount() }, amount)
    );
};

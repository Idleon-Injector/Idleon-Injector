/**
 * What you press shows on the right: a page of things as pictures in a grid (`PressTile`), and beside it the pressed
 * one: its picture, its name, what it gives, its choices as pictures (`PressChoices`), its fields, and the page's cheats
 * under it. With nothing pressed the same place changes everything shown at once. Pressing another thing switches to
 * it; the same one, the cross or Escape closes it. Nothing on the page moves: the right side has its own room, and where
 * a window has none (a phone, a narrow window) it is a sheet over the page's foot, closed with the cross, by swiping it
 * down or by going back. A thing with more than one number or switch has them under each other (`press-lines`, PressSwitch).
 *
 *     const press = usePress({ want: (names) => loadArt("card", names), whose: ACCOUNT });
 *     grid.append(PressTile({ press, id: "slimeG", name: "Slime", note: () => amount.val, picture: "A4", art: () => url }));
 *     body: div({ class: "account-list" }, list, PressSide({ press, list, name: "Card", rest, detail: (id) => node }))
 *
 * The page's root carries the class `press-page` (styles/press-page.css). `list` is the page's `.tabbed-list`.
 */
import van from "../../../../vendor/van-1.6.0.js";
import { Icons } from "../../../../assets/icons.js";
import { art, artReady, NOTHING } from "../../../../services/gamePictures.js";
import { tellThings } from "../../../../services/changeWords.js";
import { paintFrame, readCanvas } from "../../../../utils/index.js";
import { searchHits } from "../../../../menu/pageSearch.js";
import { isFramed, isSmall } from "../../../windowSize.js";
import { buildNodes, joinClasses, resolveValue } from "../accountShared.js";
import { ANSWER_AFTER, ignoreHeldKey, isMaybeSaved, isMaybeUndone } from "../autoSave.js";
import { AccountRow } from "./AccountRow.js";
import { announce } from "../../../inPlace.js";
import { StateSwitch, useFlips } from "./StateSwitch.js";

const { aside, button, div, h2, img, p, span, wbr } = van.tags;

/** How big the right side draws, from what the window gives it: the pressed thing and its choices, in steps of the game's pixels. */
const SIZES = { tile: 2, big: 5, choice: 2 };
/** The right side needs this much page beside the sidebar; under it, it is a sheet. */
const SIDE_FROM = 760;
/** Under this window height (px) the right side draws smaller, so its fields stay over the edge. */
const SHORT_UNDER = 640;
/** The pictures painted in one go: one takes up to 16 ms, and a step longer than 50 ms can be felt. */
const AT_ONCE = 2;
/** The pressed things whose right side is kept, the last ones pressed: all of a page's would add up to thousands of nodes. */
const KEPT = 12;
/** The cheats stand no lower than this part of the right side, or at its end where a page's things need more over them. */
const LOWEST = 0.62;
/** px under the cheats (.press-side's own padding). */
const FOOT = 24;
/** The most things measured ahead for how tall the right side gets, and how many a frame (about 1 ms each). */
const MEASURED = 96;
const MEASURED_AT_ONCE = 12;

// The pictures asked for while `pictureOf` runs.
let asked = null;
/** Which of the game's pictures ("kind:name") `art` draws, "" for none: of several over one another the item. */
const pictureOf = (art) => {
    asked = [];
    art();
    const keys = asked;
    asked = null;
    return keys.find((key) => key.startsWith("item:")) ?? keys[0] ?? "";
};

const painted = new Map();
/**
 * A picture as an image URL at `width` x `height` px, crisp at any screen scale (paintFrame); `source` gives the canvas
 * to draw, asked only the first time: a readCanvas, so nothing on the graphics card is read.
 */
export const paintAt = (key, width, height, source) => {
    const ratio = window.devicePixelRatio || 1;
    const name = `${key}|${width}x${height}|${ratio}`;
    if (painted.has(name)) return painted.get(name);
    const from = source();
    const out = readCanvas(Math.round(width * ratio), Math.round(height * ratio), "out");
    paintFrame(out, from, 0, from.width, from.height);
    const url = out.toDataURL("image/png");
    painted.set(name, url);
    return url;
};

/** One of the game's pictures ("kind:name") as it is, as paintAt's URL; NOTHING while it's on its way or without one. */
export const pictureAt = (key, width, height) => {
    asked?.push(key);
    const pic = art.get(key);
    if (!pic) return (void artReady.val, NOTHING);
    return paintAt(key, width, height, () => {
        const own = readCanvas(pic.width, pic.height, "source");
        own.getContext("2d").drawImage(pic.image, pic.x, 0, pic.width, pic.height, 0, 0, pic.width, pic.height);
        return own;
    });
};

// The game's pictures in whole steps of its pixels, and one and a half where two don't fit.
const SCALES = [5, 4, 3, 2, 1.5, 1];
/** The biggest step at which a picture of `[w, h]` fits the room; where none does, as much smaller as shows it whole. */
export const stepFor = ([w, h], width, height) =>
    SCALES.find((scale) => w * scale <= width && h * scale <= height) ?? Math.min(width / w, height / h);

// Where a picture's drawing lies in its frame: something dropped lies small at the bottom of an empty one.
const drawn = new WeakMap(); // the picture -> { x, y, width, height }
const drawnIn = (pic) => {
    if (drawn.has(pic)) return drawn.get(pic);
    const { width, height } = pic;
    const pen = readCanvas(width, height, "look").getContext("2d");
    pen.drawImage(pic.image, pic.x, 0, width, height, 0, 0, width, height);
    const { data } = pen.getImageData(0, 0, width, height);
    const seen = [...Array(width * height).keys()].filter((i) => data[4 * i + 3] > 0);
    const [xs, ys] = [seen.map((i) => i % width), seen.map((i) => Math.floor(i / width))];
    const [x, y] = [Math.min(...xs), Math.min(...ys)];
    const place = seen.length
        ? { x, y, width: Math.max(...xs) - x + 1, height: Math.max(...ys) - y + 1 }
        : { x: 0, y: 0, width, height };
    drawn.set(pic, place);
    return place;
};

/**
 * A picture in the middle of a box of `[width, height]` px, `scale` times the game's size (as big as the box allows when
 * not given), as an image URL: for a page whose pictures are of many sizes, so nothing under them moves. `trim` leaves
 * its frame's empty edge away; a number is the biggest step it is drawn at, so pictures of one page look alike. A frame
 * bigger than the box loses its empty edge first, so its drawing gets no smaller than it has to.
 */
export const pictureIn = (key, [width, height], scale = null, trim = false) => {
    asked?.push(key);
    const pic = art.get(key);
    if (!pic) return (void artReady.val, NOTHING);
    const tight = !trim && scale === null && (pic.width > width || pic.height > height);
    const most = tight ? 1 : Number(trim) > 1 ? trim : 5;
    trim ||= tight;
    const own = trim ? drawnIn(pic) : { x: 0, y: 0, width: pic.width, height: pic.height };
    const step = scale ?? Math.min(most, stepFor([own.width, own.height], width, height));
    return paintAt(`${key}|${step}${trim ? "|trim" : ""}`, width, height, () => {
        const box = readCanvas(Math.round(width / step), Math.round(height / step), "source");
        const left = Math.floor((box.width - own.width) / 2);
        const top = Math.floor((box.height - own.height) / 2);
        box.getContext("2d").drawImage(
            pic.image,
            pic.x + own.x,
            own.y,
            own.width,
            own.height,
            left,
            top,
            own.width,
            own.height
        );
        return box;
    });
};

/**
 * Several of the game's pictures over one another as one, the way the game draws them (a vial's item in its bottle):
 * `layers` are [key, left, top] on `size` px of the game, the lowest first; then as pictureIn. One that hasn't come is
 * left out; without the first there is no picture.
 */
export const layersIn = (layers, size, [width, height], scale = null) => {
    asked?.push(...layers.map(([key]) => key));
    const come = layers.filter(([key]) => art.get(key));
    if (come.length < layers.length) void artReady.val;
    if (come[0] !== layers[0]) return NOTHING;
    const step = scale ?? stepFor(size, width, height);
    return paintAt(`${come.join("+")}|${step}`, width, height, () => {
        const box = readCanvas(Math.round(width / step), Math.round(height / step), "source");
        const pen = box.getContext("2d");
        const [x, y] = [Math.floor((box.width - size[0]) / 2), Math.floor((box.height - size[1]) / 2)];
        for (const [key, left, top] of come) {
            const pic = art.get(key);
            pen.drawImage(pic.image, pic.x, 0, pic.width, pic.height, x + left, y + top, pic.width, pic.height);
        }
        return box;
    });
};

const boxFor = (big) => (big >= 5 ? [170, 190] : big === 4 ? [130, 190] : big === 3 ? [112, 150] : [92, 104]);
const stackFor = (big) => [big >= 5 ? 128 : big >= 3 ? 88 : 72, boxFor(big)[1]];
/** The right side's box for such a picture, and the narrower one where three stand behind one another (`press-boxed`). */
export const bigBox = (press) => boxFor(press.sizes.val.big);
export const stackBox = (press) => stackFor(press.sizes.val.big);

// What the keys move between: a page's pictures, or the game's own slots (ItemSlot.js).
const PRESSED = ".press-tile, .item-slot, .cogs-slot";
// The right sides that show now, by list: a page whose tabs are of two kinds has one for each (Construction).
const standing = new WeakMap();
const visible = (node) => node.getClientRects().length > 0;

/**
 * Arrow keys move through pictures laid out in lines: Left and Right one, Up and Down to the nearest one in the next
 * line, Home and End to the ends, past what can't be pressed now. They only move; Enter or Space presses.
 */
export const moveByKeys = (e, items) => {
    if (e.altKey || e.ctrlKey || e.metaKey || !/^(Arrow(Left|Right|Up|Down)|Home|End)$/.test(e.key)) return;
    const shown = items.filter((item) => visible(item) && !item.disabled);
    const at = shown.indexOf(e.target);
    if (at < 0) return;
    e.preventDefault();
    let to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: shown.length - 1 }[e.key];
    if (to === undefined) {
        const down = e.key === "ArrowDown";
        const from = shown[at].getBoundingClientRect();
        const boxes = shown.map((item) => item.getBoundingClientRect());
        const past = boxes.filter((box) => (down ? box.top >= from.bottom - 1 : box.bottom <= from.top + 1));
        // The next line starts at its first box; bigger ones beside it start higher or end lower (the printer's prints).
        const tops = past.map((box) => box.top);
        const line = past[tops.indexOf(down ? Math.min(...tops) : Math.max(...tops))];
        const isOnLine = (box) => past.includes(box) && (down ? box.top < line.bottom : box.bottom > line.top);
        let nearest = Infinity;
        boxes.forEach((box, i) => {
            const off = Math.abs(box.left + box.width / 2 - from.left - from.width / 2);
            if (!isOnLine(box) || off >= nearest) return;
            nearest = off;
            to = i;
        });
    }
    shown[Math.max(0, Math.min(shown.length - 1, to ?? at))].focus();
};

/**
 * A page's pressed thing. `want(names)` asks the game for the pictures of the tiles that come near the screen
 * (PressTile's `picture`) and resolves once they are in or can't come, so a page of hundreds asks for and paints only
 * what is looked at. `sideWidth(width, gap)`: how wide the right side is beside the list, for a page whose pictures need
 * more than the usual (Bundles' banners).
 *
 * `whose()` says whose things the page shows now: the picked character's name, or ACCOUNT for the whole account's.
 * PressParts.js asks for it. Once it is another's, what was typed, asked or said about the last one goes: a half-typed
 * number is dropped, an open question too, a failed save is said with its own character only, and what a pressed thing
 * shows is made again.
 */
export const ACCOUNT = () => "account";
export const usePress = ({ want = () => {}, sideWidth = null, whose = null } = {}) => {
    /** The pressed thing's id, null for none. */
    const open = van.state(null);
    /** The sheet for everything at once, opened by its own button (PressAll): beside the page it always shows. */
    const all = van.state(false);
    /** Whether the right side is a sheet now. */
    const sheet = van.state(false);
    const sizes = van.state(SIZES);
    /** The list's room in px, for a page that sizes its tiles to fit. */
    const room = van.state({ width: 0, height: 0 });
    /** Whether the page has one thing only: beside the page (`alone`) it is open from the start, without its tile. */
    const single = van.state(false);
    /** While on, a press on a tile turns its thing on or off (PressTile's `flip`) and opens nothing. */
    const choosing = van.state(false);
    /** Once a circle was pressed, until the pointer or the keys leave the list. */
    const flipping = van.state(false);
    /** Whether eight to a line leaves a tile too narrow for a long name in its full size. */
    const narrow = van.state(false);
    const tiles = new Map(); // id -> { node, picture, near, inView }
    /** Goes up as tiles are made. */
    const made = van.state(0);
    const byNode = new WeakMap();
    let observer = null;

    // Asked first, then painted a few at a time with a pause after each: all of a screen's at once hold the page up.
    // One lot after another, without the ones scrolled past meanwhile: a drag through 1983 items asks for the few it ends
    // on, not for every picture on the way.
    const waiting = new Set();
    let lots = Promise.resolve();
    const bringNear = (lot) => {
        lot.forEach((tile) => waiting.add(tile));
        lots = lots.then(() => bring(lot)).catch((error) => console.error("[pictures]", error));
    };
    const bring = async (lot) => {
        const came = lot.filter((tile) => tile.inView);
        for (const tile of lot) if (!tile.inView) waiting.delete(tile);
        const names = came.map((tile) => tile.picture).filter(Boolean);
        if (names.length) await want(names);
        while (came.length) {
            for (const tile of came.splice(0, AT_ONCE)) {
                tile.near.val = tile.inView;
                waiting.delete(tile);
            }
            await new Promise((resolve) => setTimeout(resolve, 0));
        }
    };

    const close = () => {
        open.val = null;
        all.val = false;
    };
    return {
        open,
        all,
        sheet,
        sizes,
        sideWidth,
        single,
        choosing,
        flipping,
        /** While tiles are flipped one after another: what would come or go over them and move them away waits. */
        still: () => choosing.val || flipping.val,
        /** Ends the choosing by the player's own press or key. */
        doneChoosing: () => (choosing.val = false),
        alone: () => single.val && !sheet.val,
        room,
        narrow,
        tiles,
        made,
        whose,
        close,
        /** What scrolls the list, once it's on screen. */
        scroller: null,
        /** Press a thing: it opens, or closes when it was open. */
        toggle: (id) => {
            if (choosing.rawVal) return;
            all.val = false;
            open.val = open.rawVal === id ? null : id;
        },
        watch: (node, tile) => {
            byNode.set(node, tile);
            made.val++;
            observer?.observe(node);
        },
        /** Ask again for the pictures near the screen that didn't come. */
        again: () =>
            want([...tiles.values()].filter((tile) => tile.near.rawVal && tile.picture).map((tile) => tile.picture)),
        /** Look for the tiles near `scroller`'s part on screen. */
        lookIn: (scroller) => {
            observer?.disconnect();
            // One that stands over the list (the uses over the Stamps' tabs) is always on screen.
            const isNear = ({ target, isIntersecting }) => isIntersecting || !scroller.contains(target);
            observer = new IntersectionObserver(
                (entries) => {
                    for (const entry of entries) {
                        const tile = byNode.get(entry.target);
                        tile.inView = isNear(entry);
                        if (!tile.inView) tile.near.val = false;
                    }
                    const came = entries.filter(isNear).map(({ target }) => byNode.get(target));
                    bringNear(came.filter((tile) => !waiting.has(tile) && !tile.near.rawVal));
                },
                { root: scroller, rootMargin: "500px 0px" }
            );
            for (const { node } of tiles.values()) observer.observe(node);
        },
    };
};

/** Whose things the page shows now (usePress' `whose`), null while nobody is in play. */
export const ownerOf = (press) => {
    try {
        return press.whose();
    } catch {
        return null;
    }
};
/** Runs `then` each time `what()` is another than before. */
export const onOther = (what, then) => {
    let was = what();
    van.derive(() => {
        const now = what();
        if (now === was) return;
        was = now;
        then();
    });
};

// The game's longest words get the place they may break (a soft hyphen); a % and a numeral ("Accuracy II") stay with their word.
const LONG_WORDS =
    /\b(Intellecto(?=stampo)|Wasabai(?=samarama)|Prowes(?=essary)|Dread(?=naught)|Globo(?=hopper)|Grand(?=frogger)|Snaken(?=hotep)|Woahter(?=melon))[a-z]+/g;
const breakable = (name) =>
    name
        .replace(LONG_WORDS, (word, start) => `${start}\u00ad${word.slice(start.length)}`)
        .replace(/ (?=%|[IVX]{1,4}$)/g, "\u00a0");

/**
 * One thing in the grid: its picture, its name and a quiet line under it. `art` gives the picture's URL and is asked once
 * the tile is near the screen. `search` adds words the top bar's search finds it by, a function where they change.
 *
 * @param {object} opts
 * @param {ReturnType<typeof usePress>} opts.press
 * @param {string} opts.id
 * @param {string | (() => string)} opts.name a function for one whose name changes (what is in a slot)
 * @param {*} [opts.note]
 * @param {string} [opts.picture] its picture's name, for `want`
 * @param {() => string} opts.art
 * @param {Node} [opts.drawn] in `art`'s place where a picture draws itself (MonsterPicture: a pet that moves)
 * @param {() => string} [opts.failed] what is wrong with it in two or three words (notSaved), "" for nothing: said in
 *   the note's place, so a save that failed after another thing was pressed isn't lost. The page takes it back once the
 *   tools for everything saved it, or on the player's own Refresh (not on every read: an undo reads too)
 * @param {() => boolean} [opts.bare] whether there is nothing on it (no attire): its picture stands back
 * @param {boolean} [opts.small] a small one for a thing that is mostly a number (what a clicker has, a level): its picture
 *   with the name and the number beside it
 * @param {string} [opts.warning] what is risky about changing it: a small mark at rest, the words once it is pressed
 * @param {() => boolean} [opts.hidden] while the game doesn't show it either (a dream cloud not reached yet)
 * @param {() => void} [opts.onPress] for a tile that is a switch itself, off while it is `bare` (a farm's plot, in or out): a
 *   press does this and opens nothing
 * @param {() => void} [opts.flip] turns it on or off: for a thing with one plain on and off that a second press takes
 *   back, never for one with levels or whose switch leaves something else behind. A circle in the picture's corner does
 *   it, there while the tile is pointed at or has the keys (PressSide's); while the player chooses (usePress'
 *   `choosing`) it stands on every tile, and a press anywhere on one flips it. One without it only stands there meanwhile
 * @param {() => boolean} [opts.on] what the circle says, where the picture's being clear isn't it (tileSwitch)
 * @param {() => boolean} [opts.mixed] a group with some but not all of its members ticked
 * @param {() => boolean} [opts.shut] whether it can't be flipped as it is now (no empty slot left): no circle then
 */
export const PressTile = ({
    press,
    id,
    name,
    note = null,
    picture = "",
    art = () => NOTHING,
    drawn = null,
    search = "",
    failed = () => "",
    bare = () => false,
    small = false,
    warning = "",
    hidden = null,
    onPress = null,
    flip = null,
    on = () => !bare(),
    mixed = null,
    shut = () => false,
}) => {
    const canChoose = Boolean(onPress || flip);
    const near = van.state(false);
    const called = () => (typeof name === "function" ? name() : name);
    const checked = () => (mixed?.() ? "mixed" : String(on()));
    const flipHere = () => {
        press.flipping.val = true;
        return flip();
    };
    // Away from the screen it keeps the picture it had, and paints what changed meanwhile when it comes near again: one
    // press on All to changes hundreds.
    let last = NOTHING;
    // Tiles are made after a read, and again when the page's things are others: what the old ones follow ends with them.
    const [node] = buildNodes(() =>
        button(
            {
                type: "button",
                ...(hidden && { hidden }),
                class: () =>
                    joinClasses(
                        "press-tile",
                        small && "press-tile--small",
                        press.open.val === id && "is-open",
                        failed() && "is-failed",
                        bare() && "is-bare"
                    ),
                "aria-pressed": () =>
                    onPress || (flip && press.choosing.val) ? checked() : String(press.open.val === id),
                "aria-disabled": () => String(!canChoose && press.choosing.val),
                "data-search": () => `${called()} ${resolveValue(search)}`,
                tabindex: "-1",
                ...(canChoose && { onkeydown: (e) => (onPress || press.choosing.rawVal) && ignoreHeldKey(e) }),
                onclick: (e) => {
                    if (onPress) return onPress();
                    if (press.choosing.rawVal) return flip?.();
                    if (e.target?.closest?.(".press-tile__tick")) return flipHere();
                    press.toggle(id);
                    // From the keyboard (a click no pointer made) the keys go on in what it opened.
                    if (e.detail === 0 && press.open.rawVal === id) press.enter?.();
                },
            },
            span(
                { class: "press-tile__art", "aria-hidden": "true" },
                drawn ?? img({ alt: "", src: () => (near.val ? (last = art()) : last) })
            ),
            canChoose
                ? span(
                      { class: () => joinClasses("press-tile__tick", shut() ? "is-shut" : on() && "is-on") },
                      Icons.Check()
                  )
                : null,
            span(
                { class: "press-tile__name" },
                () => breakable(called()),
                warning
                    ? span({ class: "press-tile__warning" }, Icons.Warning(), span({ class: "sr-only" }, warning))
                    : null
            ),
            note === null ? null : span({ class: "press-tile__note" }, () => failed() || note())
        )
    );
    // What History calls it. One that draws itself is a mob, or says what it is ("sigil:3").
    const keyed = (own) => (own.includes(":") ? own : `mob:${own}`);
    const about = () => ({ name: called(), picture: drawn && picture ? keyed(picture) : pictureOf(art) });
    const tile = { node, picture, near, about, circle: flip && { called, checked, mixed, shut, flip: flipHere } };
    press.tiles.set(id, tile);
    press.watch(node, tile);
    // The menu's search opens what it found.
    if (!onPress) node.addEventListener("searchfound", () => press.open.rawVal === id || press.toggle(id));
    return node;
};

/**
 * PressTile's `flip`, `on` and `shut` for a thing whose switch stands on the right: the same `checked`, `failed`,
 * `disabled` and `onFlip` as its PressSwitch there, so either one saves, waits and fails as the other does. `disabled`
 * is for a moment (the page reads the game): a press does nothing then, and the circle stays where it is.
 */
export const tileSwitch = ({ thing, checked, failed, disabled = () => false, shut = () => false, onFlip }) => {
    const { isOn, pending, ask } = useFlips({ checked, failed, onFlip });
    const on = () => pending.val ?? isOn();
    return {
        on,
        shut: () => pending.val === null && shut(),
        flip: async () => {
            if (disabled() || !(await ask(!on()))) return;
            const reason = failedFlip(failed, isOn());
            if (reason) announce(`${thing}: not saved, ${reason}`);
        },
    };
};

/**
 * The circle of the tile that has the keys, as a switch of its own (a button holds no other): Tab goes from the tile to
 * it, Enter and Space flip it, the arrows take it to the next tile. It lies over the circle the tile draws, which the
 * pointer presses. `standBy(tile)` puts it there.
 */
const useCircle = () => {
    let its = null; // the tile it stands by
    let node = null;
    const onArrow = (e) => {
        if (e.altKey || e.ctrlKey || e.metaKey || !/^(Arrow|Home$|End$)/.test(e.key)) return;
        e.preventDefault();
        its.node.focus();
        its.node.dispatchEvent(new KeyboardEvent("keydown", { key: e.key, bubbles: true, cancelable: true }));
        // A tile without a circle keeps the keys itself.
        if (its?.node === document.activeElement) node.focus({ preventScroll: true });
    };
    const circleOf = ({ node: tile, circle }) =>
        button({
            type: "button",
            role: circle.mixed ? "checkbox" : "switch",
            class: "press-tile__switch",
            "aria-label": circle.called,
            "aria-checked": circle.checked,
            hidden: circle.shut,
            onkeydown: (e) => {
                ignoreHeldKey(e);
                onArrow(e);
            },
            onfocus: () => tile.setAttribute("data-on-circle", ""),
            onblur: () => tile.removeAttribute("data-on-circle"),
            onclick: circle.flip,
        });
    return {
        standBy: (tile) => {
            if (tile === its && node.isConnected) return;
            node?.remove();
            its = tile?.circle ? tile : null;
            if (!its) return;
            [node] = buildNodes(() => circleOf(tile));
            // ponytail: placed once, so a window resized while the keys are on it leaves its ring behind until they move.
            const drawn = tile.node.querySelector(".press-tile__tick");
            node.style.left = `${tile.node.offsetLeft + drawn.offsetLeft + drawn.offsetWidth / 2}px`;
            node.style.top = `${tile.node.offsetTop + drawn.offsetTop + drawn.offsetHeight / 2}px`;
            tile.node.parentNode.insertBefore(node, tile.node.nextSibling);
        },
    };
};

/** The tiles' grid: arrow keys move in it, Tab reaches one of them. */
export const PressGrid = ({ className = "", ...props } = {}, ...tiles) =>
    div({ ...props, class: joinClasses("press-grid", className) }, ...tiles);

/**
 * What the right side starts with: the thing's picture, its name (a function where it changes: what is in a slot), and
 * lines under it (`lines`: text, or functions of it).
 * `warning` says first, in amber, what is risky about changing it.
 */
export const PressHead = ({ art, name, lines = [], warning = "" }) =>
    div(
        { class: "press-head" },
        div({ class: "press-head__art", "aria-hidden": "true" }, art),
        div(
            { class: "press-head__words" },
            // A long character name breaks at its underscores.
            h2(
                { class: "press-head__name account-row__name" },
                ...(typeof name === "function"
                    ? [() => breakable(name())]
                    : breakable(name)
                          .split("_")
                          .flatMap((part, i) => (i ? ["_", wbr(), part] : [part])))
            ),
            warning ? p({ class: "press-head__line is-warning" }, warning) : null,
            ...lines.map((line, i) =>
                p(
                    {
                        class: `press-head__line${i ? " is-quiet" : ""}`,
                        ...(typeof line === "function" && { hidden: () => !line() }),
                    },
                    line
                )
            )
        )
    );

/**
 * A pick out of pictures (a card's tier, an outfit): each its picture with its name under it, the picked one bright.
 * Arrow keys move, Enter picks. A pick undoes itself, as a step picker's does (changeLog's undoesItself); one that
 * changes many things at once has the class `is-for-all` and gets an Undo all. Made again after a read (outside
 * `detail`), it goes through `buildNodes`.
 *
 * @param {object} opts
 * @param {string} opts.name what is picked, for assistive technology
 * @param {{ id: *, art: Node | null, label: string | (() => string), note?: string, say?: string }[]} opts.options `say`: the
 *   label in full where it is short ("Tier 1"); `art` null for a pick of words
 * @param {() => *} opts.picked
 * @param {(id: *) => boolean} [opts.on] in `picked`'s place where each choice is on or off by itself (a loadout's parts):
 *   every press counts then, and one that is on has the class `is-on`
 * @param {(id: *, button: HTMLElement) => *} opts.onPick
 * @param {boolean} [opts.again] whether a press on the picked one counts too (a pick that failed is tried again)
 * @param {(id: *) => boolean} [opts.disabled]
 * @param {number[]} [opts.box] the pictures' `[width, height]` px, where no part around them says it
 */
export const PressChoices = ({
    name,
    box = null,
    options,
    picked,
    on = null,
    onPick,
    again = Boolean(on),
    disabled = () => false,
    className = "",
}) => {
    const isOn = on ?? ((id) => picked() === id);
    const buttons = options.map(({ id, art, label, note, say }) =>
        button(
            {
                type: "button",
                "data-id": id,
                class: () => joinClasses("press-choice", isOn(id) && (on ? "is-on" : "is-picked")),
                "aria-pressed": () => String(isOn(id)),
                ...(say && { "aria-label": say }),
                disabled: () => disabled(id),
                onclick: (e) => {
                    if (again || !isOn(id)) onPick(id, e.currentTarget);
                },
            },
            art ? span({ class: "press-choice__art", "aria-hidden": "true" }, art) : null,
            span({ class: "press-choice__name" }, label),
            note ? span({ class: "press-choice__note" }, note) : null
        )
    );
    return div(
        {
            class: joinClasses("press-choices", className),
            style: box ? `--art-w: ${box[0]}; --art-h: ${box[1]}` : null,
            role: "group",
            "aria-label": name,
            ...(on && { "data-each": "" }), // each on or off by itself
            onkeydown: (e) => moveByKeys(e, buttons),
        },
        ...buttons
    );
};

/**
 * One switch of a pressed thing on a line of its own (`press-lines`): its word, a line under it for what it means, and
 * the switch at the end. Why a flip failed stands over that line, which keeps its room, so nothing under it moves.
 *
 * @param {object} opts
 * @param {string} opts.label
 * @param {string} opts.thing whose switch it is, for History and assistive technology ("Mining")
 * @param {() => string} [opts.note] what it means or why it can't be changed now
 * @param {Node} [opts.action] a button at the end of that line, for what the switch waits for ("Turn on"): its room is
 *   kept while it is hidden. The keys come to the switch first
 * @param {() => boolean} opts.checked as `StateSwitch` takes it, and `onFlip`, `disabled`
 * @param {object} [opts.failed] the switch's last failed save (a van.state(null)), when its tile says it too
 */
export const PressSwitch = ({
    label,
    thing,
    note = () => "",
    action = null,
    checked,
    failed = van.state(null),
    ...own
}) => {
    const reason = () => failedFlip(failed, checked());
    const row = AccountRow({
        rowClass: joinClasses("press-switch", action && "has-action"),
        info: [
            span({ class: "press-switch__word" }, label),
            div(
                { class: "press-switch__line" },
                p(
                    {
                        class: () => joinClasses("press-switch__note", reason() && "is-failed"),
                        "data-note": () => (reason() ? note() : ""),
                    },
                    span(() => reason() || note())
                )
            ),
        ],
        controls: StateSwitch({
            ...own,
            checked,
            failed,
            words: ["", ""],
            name: `${thing}: ${label}`,
            ownStatus: true,
        }),
    });
    row.setAttribute("data-change-label", `${thing} · ${label}`);
    if (action) row.append(action);
    return row;
};
/** What a picture or a line says of a save or undo that failed: `words`, unless nobody knows. "" for no reason. */
export const notSaved = (reason, words = "Not saved") => {
    // It did save, and only what comes after it didn't: the right side says what.
    if (!reason || /^saved\b/i.test(reason)) return "";
    if (isMaybeUndone(reason)) return "May be undone";
    if (isMaybeSaved(reason)) return "May have saved";
    return /^some changes/i.test(reason) ? "Check it" : words;
};
/** Why the last flip of a switch failed, "" once the game holds something else (StateSwitch's `failed`). */
export const failedFlip = ({ val: record }, on) =>
    record && !record.gone && record.on === Boolean(on) ? record.reason : "";

/**
 * Opens the right side for everything at once where it is a sheet; beside the page that always shows. The same words on
 * every page: how many there are is said in the sheet's own title.
 */
export const PressAll = (press, label = "Change all", shown = () => true) =>
    button(
        {
            type: "button",
            class: "account-btn btn-quiet btn-sm press-all",
            hidden: () => !press.sheet.val || !shown(),
            onclick: () => {
                press.open.val = null;
                press.all.val = true;
                press.enter?.();
            },
        },
        label
    );

/*
 * Going back closes the sheet: it is a step of its own in the browser's history while it is open. One sheet at a time
 * for the whole menu, as only one page shows.
 */
let backs = null; // what the sheet's step closes
let leaving = false;
const stepIn = (close) => {
    backs = close;
    if (!leaving) history.pushState({ sheet: true }, "");
};
const stepOut = () => {
    if (!backs) return;
    backs = null;
    leaving = true;
    history.back();
};
let listens = false;
const listenForBack = () => {
    if (listens) return;
    listens = true;
    window.addEventListener("popstate", () => {
        // The step closing the sheet took back itself; one opened again meanwhile gets a new step.
        if (leaving) {
            leaving = false;
            if (backs) history.pushState({ sheet: true }, "");
            return;
        }
        const close = backs;
        backs = null;
        close?.();
    });
};

/**
 * The right side itself. What a thing shows (`detail(id)`) is made when it is pressed, and the last ones (KEPT) stay, so
 * their saves, their Undo and why a save failed are still there when they are pressed again. An older one is made anew;
 * its change is in History.
 *
 * @param {object} opts
 * @param {ReturnType<typeof usePress>} opts.press
 * @param {HTMLElement} opts.list the page's `.tabbed-list`
 * @param {string} opts.name what it shows, for assistive technology ("Card")
 * @param {Node} opts.rest what changes everything shown at once
 * @param {(id: string) => Node} opts.detail
 * @param {() => boolean} [opts.on] whether the page has a right side now (a page's other tab hasn't)
 * @returns {HTMLElement & { forget: (ids?: string[]) => void }} `forget()` drops the kept details, once the page's things
 *   are others, with what was typed in them; the keys go on in the pressed thing's new ones. With `ids` only theirs (a
 *   page whose parts are read apart)
 */
export const PressSide = ({ press, list, name, rest, detail, on = () => true }) => {
    const made = new Map(); // id -> node
    const dropped = van.state(0);
    // Whether the room over the cheats is measured: until then they wait, so they come up where they stay.
    const roomKept = van.state(false);
    const stage = div(
        { class: "press-side__stage" },
        div({ class: "press-side__one", hidden: () => press.open.val !== null }, rest)
    );
    const shows = () => on() && (!press.sheet.val || press.open.val !== null || press.all.val);
    const cross = button(
        {
            type: "button",
            class: "press-side__close",
            "aria-label": "Close",
            hidden: () => press.alone() || (press.open.val === null && !press.sheet.val),
            onclick: () => leave(true),
        },
        Icons.Close()
    );
    const cheats = div({ class: "press-side__cheats", "data-cheats-slot": "" });
    const side = aside(
        {
            class: () => joinClasses("press-side", press.sheet.val && "is-sheet", !roomKept.val && "is-measuring"),
            "aria-label": name,
            hidden: () => !shows(),
            // The key that opened it is still down: focus is on its first button by then, which only a new press runs.
            onkeydown: ignoreHeldKey,
        },
        cross,
        stage,
        cheats
    );
    const aboutOf = (id) => (press.tiles.get(id) ?? press.tiles.get(String(id)))?.about?.() ?? null;
    tellThings(side, { open: () => aboutOf(press.open.rawVal), of: aboutOf });
    tellThings(list, { open: () => null, of: aboutOf });
    // A sheet comes up under the pointer: the second press of a double one is none on what lies there now.
    let cameUp = -ANSWER_AFTER;
    van.derive(() => {
        if (press.sheet.val && shows()) cameUp = performance.now();
    });
    side.addEventListener(
        "click",
        (e) => {
            if (!e.isTrusted || !press.sheet.rawVal || e.timeStamp - cameUp >= ANSWER_AFTER) return;
            if (cross.contains(e.target)) return;
            e.preventDefault();
            e.stopPropagation();
        },
        true
    );
    const dropDetails = (ids = [...made.keys()]) => {
        const typing = ids.includes(press.open.rawVal) && made.get(press.open.rawVal)?.contains(document.activeElement);
        for (const id of ids) {
            made.get(id)?.remove();
            made.delete(id);
        }
        dropped.val++;
        if (typing) press.enter();
    };
    side.forget = (ids) => {
        dropDetails(ids);
        for (const id of ids ?? [...press.tiles.keys()]) press.tiles.delete(id);
    };
    if (press.whose)
        onOther(
            () => ownerOf(press),
            () => dropDetails()
        );

    // Closed from inside it, focus goes back to the thing it was about.
    const leave = (back) => {
        // Each tab has its own "Change all": the one on screen.
        const from = press.tiles.get(press.open.rawVal)?.node ?? [...list.querySelectorAll(".press-all")].find(visible);
        press.close();
        if (back && from) from.focus({ preventScroll: true });
    };
    press.leave = () => leave(true);
    press.enter = () =>
        requestAnimationFrame(() =>
            [...stage.querySelectorAll("button, input")]
                .filter((node) => visible(node) && !node.disabled && node.tabIndex >= 0)
                .sort((a, b) => b.matches(".is-picked") - a.matches(".is-picked"))[0]
                ?.focus({ preventScroll: true })
        );

    // VanJS lets go of nodes that left the page only a second after what they follow gains a follower, and a card's own
    // amount gains none: followed once more, by a detail nobody sees, it drops both.
    // ponytail: builds one detail more per drop (about a millisecond); a `follows(id)` from the page if one gets heavy.
    const unfollow = (id) => setTimeout(() => press.tiles.has(id) && buildNodes(() => detail(id)), 0);
    van.derive(() => {
        const id = press.open.val;
        void dropped.val;
        if (id === null) return;
        let node = made.get(id);
        if (!node) {
            [node] = buildNodes(() =>
                div({ class: "press-side__one", hidden: () => press.open.val !== id }, detail(id))
            );
            stage.append(node);
        }
        // Pressed last stands last.
        made.delete(id);
        made.set(id, node);
        for (const [old, was] of made) {
            // The open one stands last and stays, however many before it say why they failed.
            if (made.size <= KEPT || old === id) break;
            // One that still saves says how that went, and one that failed why.
            if (was.querySelector(".is-saving, .is-save-failed, .state-switch.is-failed")) continue;
            was.remove();
            made.delete(old);
            unfollow(old);
        }
    });

    // ---- Where it stands, and how big it draws: from the page's own width, as the sidebar may be folded. ----
    const page = () => side.closest(".tab-container");
    const scrollerOf = () => {
        let node = list.querySelector(".tabbed-list__body");
        while (node && node !== document.body && !/auto|scroll/.test(getComputedStyle(node).overflowY))
            node = node.parentElement;
        return node;
    };
    let scroller = null;
    let measured = "";
    let headRoom = 0; // px, the tallest words over the fields among those measured (keepRoom)
    let need = 0; // px, the tallest of those measured
    let shown = 0; // px, the tallest it showed
    let cheatsTall = 0; // px, from the stage's end to the cheats' end
    const measure = () => {
        const box = page();
        if (!box?.clientWidth) {
            // Another page opened: a sheet doesn't wait over it, and nothing is chosen any more.
            press.choosing.val = false;
            if (press.sheet.rawVal) press.close();
            return;
        }
        const width = box.clientWidth;
        const tall = window.innerHeight;
        // One thing alone has no tiles that need the room, and a small window's folded sidebar always leaves it: while it
        // still folds the page is narrower, which is no reason for a sheet.
        const folded = isSmall.rawVal && Boolean(document.querySelector(".sidebar-collapsed"));
        const sheet = !isFramed() || (width < SIDE_FROM && !folded && !press.single.rawVal);
        const small = isSmall.rawVal && !sheet;
        const gap = Math.round(Math.max(28, Math.min(50, width * 0.032)));
        const wide = press.sideWidth?.(width, gap) ?? Math.max(300, Math.min(418, width * 0.264));
        const own = Math.round(sheet ? Math.min(width, 520) : wide);
        // The Steam game's first window is 572 px high: big pictures there leave a field under the edge.
        const short = tall < SHORT_UNDER && (sheet || small);
        const big =
            press.single.rawVal && !sheet
                ? 5
                : short
                  ? 2
                  : sheet
                    ? 3
                    : own >= 400 && tall >= 880
                      ? 5
                      : tall >= 740
                        ? 4
                        : 3;
        const sizes = { tile: 2, big, choice: own >= 356 && !short ? 2 : 1.5 };
        const at = JSON.stringify([sheet, small, press.single.rawVal, own, sizes]);
        if (at !== measured) {
            measured = at;
            box.style.setProperty("--press-side", `${own}px`);
            box.style.setProperty("--press-gap", `${gap}px`);
            box.style.setProperty("--press-big", String(sizes.big));
            box.style.setProperty("--press-choice", String(sizes.choice));
            box.style.setProperty("--press-box-w", String(boxFor(big)[0]));
            box.style.setProperty("--press-box-h", String(boxFor(big)[1]));
            box.style.setProperty("--press-stack-w", String(stackFor(big)[0]));
            box.style.setProperty("--press-stack-step", big >= 5 ? "30px" : big >= 3 ? "22px" : "14px");
            const roomy = own >= 400 && !sheet;
            box.style.setProperty("--press-name", roomy ? "1.625rem" : small ? "1.1875rem" : "1.375rem");
            box.style.setProperty("--press-head-gap", roomy ? "24px" : small ? "14px" : "18px");
            box.toggleAttribute("data-press-sheet", sheet);
            box.toggleAttribute("data-press-short", short);
            box.toggleAttribute("data-press-alone", press.single.rawVal && !sheet);
            // Which numbers take the room of their − and + (press-page.css).
            box.dataset.pressTight = own < 290 ? "all" : own < 370 ? "long" : "";
            stage.style.minHeight = "";
            headRoom = need = shown = cheatsTall = 0;
            stage.classList.remove("has-head-room");
            press.sheet.val = sheet;
            press.sizes.val = sizes;
            keepRoom();
        }
        // A small window's description runs over the right side too: that starts under it.
        const words = small && box.querySelector(".account-tab-header__desc");
        const under = words ? words.getBoundingClientRect().bottom - box.getBoundingClientRect().top - 12 : 0;
        box.style.setProperty("--side-from", `${Math.max(24, Math.round(under))}px`);
        // A sheet leaves the sidebar in reach.
        if (sheet) box.style.setProperty("--press-left", `${Math.round(box.getBoundingClientRect().left)}px`);
        const now = scrollerOf();
        if (now && now !== scroller) press.lookIn((press.scroller = scroller = now));
        const body = list.querySelector(".tabbed-list__body");
        // Where the page scrolls as one the list is as tall as its tiles: the room they fit is the window's.
        const room = { width: body.clientWidth, height: (now ?? body).clientHeight };
        if (room.width !== press.room.rawVal.width || room.height !== press.room.rawVal.height) press.room.val = room;
        // Narrow tiles take a smaller name, on up to three lines.
        press.narrow.val = (room.width - 42) / 8 < 122;
        list.toggleAttribute("data-narrow-tiles", press.narrow.rawVal);
    };
    const sized = new ResizeObserver(measure);
    van.derive(() => {
        void press.single.val;
        requestAnimationFrame(measure);
    });
    const start = () => {
        const box = page();
        if (!box) return void requestAnimationFrame(start);
        sized.observe(box);
        sized.observe(list);
        measure();
    };
    requestAnimationFrame(start);

    // The cheats under it, and a sheet's top, keep their place: the stage stays as tall as the tallest it showed. One that
    // would push the cheats out of sight scrolls in the room there is: LOWEST of the side's height, or, on a page whose
    // things need more, all the cheats leave free. That is settled from the things measured, before the cheats come up,
    // never by the one pressed, or the cheats would move under it.
    const lowest = () => {
        // In a small window all of the pressed thing shows, and the side scrolls to its cheats.
        if (press.sheet.rawVal || isSmall.rawVal) return Infinity;
        const part = Math.round(side.clientHeight * LOWEST);
        return need > part ? Math.min(need, Math.max(part, side.clientHeight - cheatsTall - FOOT)) : part;
    };
    // Whole pixels up: half a one over what is kept would move the cheats by it.
    const tallestIn = (box) =>
        Math.max(0, ...[...box.children].map((node) => Math.ceil(node.getBoundingClientRect().height)));
    const grow = () => {
        const height = tallestIn(stage);
        if (cheats.offsetHeight)
            cheatsTall = Math.max(
                cheatsTall,
                cheats.getBoundingClientRect().bottom - stage.getBoundingClientRect().bottom
            );
        shown = Math.max(shown, height);
        const most = lowest();
        const tall = Math.min(Math.max(need, shown), most);
        stage.style.minHeight = tall > 0 ? `${tall}px` : "";
        const scrolls = height > most && cheats.childElementCount > 0;
        stage.classList.toggle("is-long", scrolls);
        stage.style.maxHeight = scrolls ? `${most}px` : "";
    };
    let wasTall = 0;
    const grew = new ResizeObserver(() => {
        grow();
        // A page whose tiles were there before its read shows only now: until then there was nothing to measure.
        if (side.clientHeight && !wasTall) keepRoom();
        wasTall = side.clientHeight;
    });
    // And as tall as the page's things will need, from the start: built unseen, of each of its grids in turn the first one,
    // the last one and those with the most words.
    // ponytail: on a page of more than MEASURED things a taller one with few words still moves the cheats, once.
    const usual = () => {
        const grids = new Map();
        for (const [id, { node }] of press.tiles) {
            const grid = node.parentElement;
            if (node.isConnected)
                grids.set(grid, [...(grids.get(grid) ?? []), { id, words: node.getAttribute("data-search") ?? "" }]);
        }
        const lists = [...grids.values()].map((own) => [
            own[0],
            own[own.length - 1],
            ...[...own].sort((a, b) => b.words.length - a.words.length),
        ]);
        const picks = new Set();
        for (let i = 0; picks.size < MEASURED && lists.some((own) => i < own.length); i++)
            for (const own of lists) if (own[i]) picks.add(own[i].id);
        return [...picks].slice(0, MEASURED);
    };
    const measureThings = (ids) => {
        const [trial] = buildNodes(() =>
            div(
                { class: "press-side__trial", "aria-hidden": "true" },
                ...ids.map((id) => div({ class: "press-side__one" }, detail(id)))
            )
        );
        stage.append(trial);
        // First the words over the fields: with the same room for all, the fields stand in one place.
        headRoom = Math.max(headRoom, ...[...trial.querySelectorAll(".press-head")].map((node) => node.offsetHeight));
        stage.style.setProperty("--head-room", `${headRoom}px`);
        stage.classList.toggle("has-head-room", headRoom > 0);
        need = Math.max(need, tallestIn(trial));
        trial.remove();
        need = Math.max(need, tallestIn(stage));
        grow();
    };
    let asked = 0;
    const keepRoom = () => {
        const mine = ++asked;
        requestAnimationFrame(() => {
            if (mine !== asked) return;
            const alone = press.alone();
            const ids = visible(side) && !press.sheet.rawVal && !alone ? usual() : [];
            if (!ids.length && !press.sheet.rawVal && !alone) return;
            const next = () => {
                if (mine !== asked) return;
                if (ids.length) measureThings(ids.splice(0, MEASURED_AT_ONCE));
                // Once they need all the room there is, no other can need more of it.
                if (ids.length && need < side.clientHeight - cheatsTall - FOOT) requestAnimationFrame(next);
                else roomKept.val = true;
            };
            next();
        });
    };
    van.derive(() => {
        void press.made.val;
        void on(); // hidden on another tab it has no size to measure
        keepRoom();
    });
    // A page whose things never come doesn't keep its cheats.
    setTimeout(() => (roomKept.val = true), 4000);
    [stage, side, cheats].forEach((node) => grew.observe(node));

    // ---- Tab reaches one tile: the open one, or the one the keys were on last. ----
    // The tiles as they stand on the page: one part's, made again, are the last in press.tiles.
    const inOrder = () => {
        const own = new Set([...press.tiles.values()].map(({ node }) => node));
        return [...list.querySelectorAll(PRESSED)].filter((node) => own.has(node));
    };
    const settle = () => {
        const nodes = inOrder();
        const now = nodes.find((node) => node.tabIndex === 0 && visible(node));
        if (!now) nodes.find(visible)?.setAttribute("tabindex", "0");
    };
    const reach = (node) => {
        for (const other of press.tiles.values()) if (other.node.tabIndex === 0) other.node.tabIndex = -1;
        node.tabIndex = 0;
    };
    const circle = useCircle();
    list.addEventListener("focusin", (e) => {
        const tile = e.target.closest?.(PRESSED);
        if (!tile) return;
        reach(tile);
        circle.standBy([...press.tiles.values()].find(({ node }) => node === tile));
    });
    list.addEventListener("pointerleave", () => (press.flipping.val = false));
    list.addEventListener("focusout", (e) => {
        if (e.relatedTarget && !list.contains(e.relatedTarget)) press.flipping.val = false;
    });
    // A finger points at nothing: after a tap no circle stays behind (press-page.css).
    list.addEventListener("pointerover", (e) => list.toggleAttribute("data-pointed", e.pointerType !== "touch"));
    list.addEventListener("keydown", (e) => {
        if (e.target.closest?.(PRESSED)) moveByKeys(e, inOrder());
    });
    van.derive(() => {
        void searchHits.val;
        void press.room.val;
        void press.made.val;
        requestAnimationFrame(settle);
    });
    // And as Tab is pressed, before it moves: what shows may have changed since (another of the page's tabs).
    document.addEventListener("keydown", (e) => e.key === "Tab" && settle(), true);

    // ---- Escape closes it, or ends the choosing, unless it only took back what was typed. ----
    let typed = null;
    document.addEventListener("keydown", (e) => (typed = e.key === "Escape" ? e.target.value : null), true);
    document.addEventListener("keydown", (e) => {
        const opened = press.open.rawVal !== null || press.all.rawVal;
        const choosing = press.choosing.rawVal && !opened;
        if (e.key !== "Escape" || e.defaultPrevented || !visible(choosing ? list : side)) return;
        if (!choosing && (press.alone() || !opened)) return;
        if (!side.contains(e.target) && !list.contains(e.target) && e.target !== document.body) return;
        if (typed !== undefined && e.target.value !== typed) return;
        e.preventDefault();
        if (!choosing) return leave(true);
        press.doneChoosing();
        // One key after mouse clicks: the tile pressed last gets no ring for it.
        if (!e.target.closest("[data-keyboard]")) e.target.blur();
    });

    // ---- The sheet: back closes it, a swipe down too, and the pressed thing stays in sight over it. ----
    listenForBack();
    let stepped = false;
    van.derive(() => {
        const opened = press.sheet.val && shows();
        const sides = standing.get(list) ?? new Set();
        standing.set(list, sides);
        if (on()) sides.add(side);
        else sides.delete(side);
        list.toggleAttribute("data-alone", !sides.size);
        if (opened === stepped) return;
        stepped = opened;
        list.toggleAttribute("data-under-sheet", opened);
        if (opened) stepIn(press.close);
        else stepOut();
    });
    van.derive(() => {
        const tile = press.tiles.get(press.open.val)?.node;
        const isSheet = press.sheet.val;
        if (!tile) return;
        requestAnimationFrame(() => {
            side.scrollTop = 0; // where the last one was scrolled to, or the cheats, is its own
            if (!isSheet) return;
            if (!visible(side) || !scroller) return;
            list.style.setProperty("--press-sheet", `${side.offsetHeight}px`);
            const under = tile.getBoundingClientRect().bottom + 12 - (window.innerHeight - side.offsetHeight);
            if (under > 0) scroller.scrollTop += under;
        });
    });
    let from = null;
    side.addEventListener(
        "touchstart",
        (e) => {
            from = null;
            if (
                !press.sheet.rawVal ||
                e.touches.length > 1 ||
                side.scrollTop > 0 ||
                e.target.closest("input, .pick-in-place__list")
            )
                return;
            from = { x: e.touches[0].clientX, y: e.touches[0].clientY, since: e.timeStamp, by: 0 };
        },
        { passive: true }
    );
    side.addEventListener(
        "touchmove",
        (e) => {
            if (!from) return;
            const by = e.touches[0].clientY - from.y;
            // Up, or more sideways than down: the sheet's own scroll.
            if (!from.by && (by < 6 || Math.abs(e.touches[0].clientX - from.x) > by)) {
                if (Math.abs(by) > 6) from = null;
                return;
            }
            if (e.cancelable) e.preventDefault();
            from.by = Math.max(0, by);
            side.style.transform = `translateY(${from.by}px)`;
            side.style.transition = "none";
        },
        { passive: false }
    );
    const letGo = (e) => {
        if (!from?.by) return;
        const quick = from.by / Math.max(1, e.timeStamp - from.since) > 0.5;
        side.style.transition = "";
        side.style.transform = "";
        if (e.type === "touchend" && (from.by > 90 || (quick && from.by > 24))) leave(false);
        from = null;
    };
    side.addEventListener("touchend", letGo);
    side.addEventListener("touchcancel", letGo);
    return side;
};

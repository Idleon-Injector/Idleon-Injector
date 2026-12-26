import { ANSWER_AFTER } from "../../../inPlace.js";

/** Less room under its opener than this (px), and the list takes the whole side instead. */
const LEAST = 330;
/** Between the opener and the list (px). */
const GAP = 8;
/** The scrolling is over once nothing moved for this long (ms). */
const STILL = 110;
/** Over the first row of a list without headings (px). */
const AIR = 8;

// Whose list is open in a side now: pressing another thing can open that one's before this one hears it went.
const holders = new WeakMap();

/**
 * A pick's list (PickInPlace) in a page's right side (PressPage.js): from under its opener to the side's end, as high as
 * there is room. It lies over the cheats and over what the page shows under the opener, so none of that moves, and all
 * of it is back once the list closes. With little room under the opener (a sheet, a low window) it takes the whole side.
 * A list without a search is only as high as its options.
 *
 * Its rows stop under the heading they belong to, and none stands cut in half: the one that doesn't fit whole waits for
 * the next scroll. It opens where the picked one is.
 *
 * @param {object} opts
 * @param {() => HTMLElement} opts.opener its button
 * @param {HTMLElement} opts.panel
 * @param {HTMLElement} opts.list what scrolls in it
 * @param {{ rawVal: boolean }} opts.open
 * @param {() => void} opts.close
 * @param {boolean} opts.startOpen it stays open while another thing is pressed
 * @param {{ rawVal: string }} opts.query
 */
export const inSide = ({ opener, panel, list, open, close, startOpen, query }) => {
    const sideNow = () => panel.closest(".press-side");
    const shows = () => panel.isConnected && panel.offsetParent !== null;
    const rows = () => [...list.querySelectorAll(".pick-in-place__option")];
    const headingRoom = () => list.querySelector(".pick-in-place__group")?.offsetHeight ?? AIR;
    let side = null;
    let arrived = false; // at the picked one, once per opening

    const release = () => {
        arrived = false;
        if (side && holders.get(side) === panel) {
            side.classList.remove("is-picking", "is-covered", "is-tall");
            holders.delete(side);
        }
        if (side) sized.unobserve(side);
        side = null;
    };

    /** Hides the rows that don't fit whole, once nothing moves. */
    const settle = () => {
        if (!shows()) return;
        const room = headingRoom();
        const from = list.scrollTop + room;
        const to = list.scrollTop + list.clientHeight;
        const cuts = rows().map((row) => {
            const [top, bottom] = [row.offsetTop, row.offsetTop + row.offsetHeight];
            return [row, (top < to && bottom > to + 1) || (bottom > list.scrollTop + 1 && top < from - 1)];
        });
        // A heading with none of its rows in sight says nothing yet.
        for (const heading of list.querySelectorAll(".pick-in-place__group")) {
            const next = heading.nextElementSibling;
            cuts.push([heading, next && next.offsetTop > from && next.offsetTop + next.offsetHeight > to + 1]);
        }
        for (const [node, isCut] of cuts) node.toggleAttribute("data-cut", Boolean(isCut));
    };
    let still = 0;
    list.addEventListener(
        "scroll",
        () => {
            for (const node of list.querySelectorAll("[data-cut]")) node.removeAttribute("data-cut");
            clearTimeout(still);
            still = setTimeout(settle, STILL);
        },
        { passive: true }
    );

    /** Scrolls so that a row stands right under the heading and `row` is whole; `above` px of the list stay over it. */
    const show = (row, above = 0) => {
        const room = headingRoom();
        const [top, bottom] = [row.offsetTop, row.offsetTop + row.offsetHeight];
        const first = rows().find(
            ({ offsetTop }) => offsetTop >= top - above || offsetTop - room + list.clientHeight >= bottom + above
        );
        list.scrollTop = (first ?? row).offsetTop - room;
    };
    const goTo = (node) => {
        node.focus({ preventScroll: true });
        if (!list.contains(node)) list.scrollTop = 0;
        else if (node.offsetTop < list.scrollTop + headingRoom()) list.scrollTop = node.offsetTop - headingRoom();
        else if (node.offsetTop + node.offsetHeight > list.scrollTop + list.clientHeight) show(node);
        settle();
    };

    /** Room after the last row, so a row stands right under the heading at the list's end too. */
    const evenEnd = () => {
        const options = list.firstElementChild;
        if (!options) return;
        options.style.paddingBottom = "";
        const last = list.scrollHeight - list.clientHeight;
        if (last <= 0) return;
        const first = rows().find((row) => row.offsetTop - headingRoom() >= last);
        const more = first ? first.offsetTop - headingRoom() - last : 0;
        options.style.paddingBottom = `${(parseFloat(getComputedStyle(options).paddingBottom) || 0) + more}px`;
    };

    const place = () => {
        if (!open.rawVal || !shows()) {
            const was = Boolean(side);
            release();
            // Another thing was pressed: this one's list isn't open when its own is pressed again.
            if (was && open.rawVal && !startOpen) close();
            return;
        }
        side = sideNow();
        if (!side) return;
        holders.set(side, panel);
        sized.observe(side);
        side.classList.add("is-picking");
        side.classList.remove("is-covered");
        const at = list.scrollTop;
        panel.style.cssText = "";
        const searches = Boolean(panel.querySelector(".pick-in-place__search"));
        // A sheet grows for a long list, as high as a sheet may get.
        side.classList.toggle("is-tall", searches || panel.offsetHeight > side.clientHeight);
        const end = side.clientHeight - (parseFloat(getComputedStyle(side).paddingBottom) || 0);
        // Under its button; one that steps aside for its list has no height, and the list stands where the page put it.
        const { height, bottom } = opener().getBoundingClientRect();
        const under = height ? bottom : panel.getBoundingClientRect().top;
        const from = under - side.getBoundingClientRect().top + GAP;
        const covers = end - from < (searches ? LEAST : panel.offsetHeight);
        side.classList.toggle("is-covered", covers);
        const isSheet = getComputedStyle(side).position === "fixed";
        panel.style.top = `${side.scrollTop + (covers ? 0 : from)}px`;
        if (covers) panel.style.height = `${isSheet ? side.clientHeight : end}px`;
        else if (searches) panel.style.height = `${end - from}px`;
        evenEnd();
        list.style.scrollPaddingTop = `${headingRoom()}px`;
        list.scrollTop = at;
        if (!arrived && rows().length) {
            arrived = true;
            list.scrollTop = 0; // it still stands where it was left
            const now = list.querySelector(".is-picked");
            if (now && now.offsetTop + now.offsetHeight > list.clientHeight) show(now, list.clientHeight / 3);
        }
        settle();
    };
    // It opens, it closes, its thing goes from the side, the window changes.
    const sized = new ResizeObserver(place);
    sized.observe(panel);

    let searched = "";
    new MutationObserver(() => {
        if (!open.rawVal) return;
        if (searched !== query.rawVal) list.scrollTop = 0;
        searched = query.rawVal;
        place();
    }).observe(list, { childList: true });

    /** The list goes at this press: the second one of a double press does nothing on what comes back under it. */
    const letGo = (e) => {
        const under = e.isTrusted && sideNow();
        if (!under) return;
        const keep = (next) => {
            if (next.timeStamp - e.timeStamp >= ANSWER_AFTER) return;
            next.preventDefault();
            next.stopPropagation();
        };
        under.addEventListener("click", keep, true);
        setTimeout(() => under.removeEventListener("click", keep, true), ANSWER_AFTER);
    };
    return { release, goTo, letGo };
};

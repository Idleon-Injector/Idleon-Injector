import van from "../../../vendor/van-1.6.0.js";

// The closed tabs' rows are made for so long at a time; in the pauses the page draws, scrolls and answers a press.
const WORK_MS = 12;
const PAUSE_MS = 16;

/**
 * For a page that reads every tab at once and has many rows in the closed ones: the open tab's rows are made at once, so
 * the page shows with them, and the closed tabs' right after, a piece at a time (the search finds and counts the rows of
 * every tab, so each gets them). A tab opened before its turn gets its rows as it opens.
 *
 *     const showIn = openTabFirst(activeId); // also the TabbedList's and tabPictures'
 *     const show = showIn("depot", list.show); // each piece of a tab its own
 *     // in the page's load:
 *     show(rows);
 *
 * Once a piece's rows stand, `show` runs at once, so a reload changes every tab's values together.
 *
 * @param {{ val: string }} activeId the page's open tab
 */
export const openTabFirst = (activeId) => {
    const waiting = new Map(); // piece -> the rows it is to show, the newest read's
    let timer = null;
    const make = (piece) => {
        const rows = waiting.get(piece);
        waiting.delete(piece);
        piece.made = true;
        piece.show(rows);
    };
    const next = () => {
        timer = null;
        const until = performance.now() + WORK_MS;
        while (waiting.size && performance.now() < until) {
            // Set first, so a piece that fails doesn't keep the others from their turn.
            timer ??= setTimeout(next, PAUSE_MS);
            make(waiting.keys().next().value);
        }
    };
    van.derive(() => {
        const open = activeId.val;
        for (const piece of [...waiting.keys()]) if (piece.id === open) make(piece);
    });
    return (id, show) => {
        const piece = { id, show, made: false };
        return (rows) => {
            waiting.set(piece, rows);
            if (piece.made || activeId.rawVal === id) return make(piece);
            timer ??= setTimeout(next, PAUSE_MS);
        };
    };
};

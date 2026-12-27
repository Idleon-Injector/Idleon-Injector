/** The window's sizes that more than one part of the menu goes by. The styles say the same widths. */

import van from "../vendor/van-1.6.0.js";

// The scripts that read the pages (page-parts.mjs) have no window.
const follow = (query) => {
    const now = globalThis.window?.matchMedia?.(query);
    const state = van.state(Boolean(now?.matches));
    now?.addEventListener("change", (e) => (state.val = e.matches));
    return state;
};

/** A phone: the sidebar is always the icon rail. */
export const isNarrow = follow("(max-width: 760px)");
/** A small window, such as the Steam game's first one (960 px): the sidebar folds by itself, the page stands closer. */
export const isSmall = follow("(max-width: 1023px)");

/** Whether the page stands still with its list in the window's height (PageFrame.js); under it all is as on a phone. */
export const isFramed = () => window.matchMedia("(min-width: 900px)").matches;

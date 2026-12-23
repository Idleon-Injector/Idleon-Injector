/**
 * What the player last used from the menu or its search, newest first: the search lists it before a word is typed.
 * Kept in this browser only, as the search entries themselves, so a page's line shows before the lines are read again.
 */

const KEY = "searchLast";
/** More than the search shows: a cheat that is gone, or the page that is open, is left out there. */
const KEPT = 10;

export const lastUsed = () => {
    try {
        const kept = JSON.parse(localStorage.getItem(KEY));
        return Array.isArray(kept) ? kept.filter((entry) => typeof entry?.label === "string" && entry.target) : [];
    } catch {
        return [];
    }
};

export const remember = ({ kind, label, where, note, command, target }) => {
    const id = JSON.stringify(target);
    const rest = lastUsed().filter((entry) => JSON.stringify(entry.target) !== id);
    try {
        localStorage.setItem(
            KEY,
            JSON.stringify([{ kind, label, where, note, command, target }, ...rest].slice(0, KEPT))
        );
    } catch {
        // A full or blocked storage: the search goes on without it.
    }
};

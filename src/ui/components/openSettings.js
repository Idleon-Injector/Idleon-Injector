/**
 * A cheat's settings floating at its row, so nothing in the list moves: on Home (HomeLists.js) and in the Cheats area
 * (views/Cheats.js).
 */
import van from "../vendor/van-1.6.0.js";
import { scrollerOf } from "./views/account/components/ItemSlot.js";

/**
 * Places what floats over a list at its button (home.css): it ends with the button's column where the page ends beside it,
 * and stands over it where what scrolls the list (in a small window it ends before the window does) or the window ends
 * under it and there is room above. Without that room it is scrolled into view.
 */
export const fit = (panel) => {
    panel.classList.remove("is-above", "is-end");
    const page = panel.closest(".home-lists, .tabbed-list__body").getBoundingClientRect();
    const { right, bottom, height } = panel.getBoundingClientRect();
    if (right > page.right) panel.classList.add("is-end");
    const scroller = scrollerOf(panel)?.getBoundingClientRect();
    if (bottom <= Math.min(window.innerHeight, scroller?.bottom ?? Infinity)) return;
    if (panel.parentElement.getBoundingClientRect().top - Math.max(0, page.top, scroller?.top ?? 0) > height)
        panel.classList.add("is-above");
    else panel.scrollIntoView({ block: "nearest" });
};

const SAVING = ".save-state--loading, .state-switch.is-saving";
const NOT_SAVED = ".save-state--error, .state-switch.is-failed";
/** Whether all in a cheat's settings is saved, once no save runs in them; the page says so 30 ms after a press at the latest. */
const allSaved = async (settings) => {
    do await new Promise((resolve) => setTimeout(resolve, 30));
    while (settings.querySelector(SAVING));
    return !settings.querySelector(NOT_SAVED);
};

/**
 * The cheat whose settings are open, for the lists of a page: they float at its row (`rowOf`) until a press or the keyboard goes
 * elsewhere and what was typed in them is saved. A value that's refused or a save that fails keeps them open, saying
 * why, until the next press.
 */
export const useOpenSettings = (rowOf) => {
    const openId = van.state(null);
    const row = () => rowOf(openId.rawVal);
    const settings = () => row()?.querySelector(".row-detail");
    van.derive(() => {
        if (openId.val) requestAnimationFrame(() => settings() && fit(settings()));
    });
    // How the save that the last press or key left behind ends (`allSaved`); null when there is none.
    let left = null;
    let asks = 0;
    /** `typed`: a field in them was just left. */
    const leave = (typed = false) => (left = typed || settings()?.querySelector(SAVING) ? allSaved(settings()) : null);
    const close = async (next = null) => {
        const ask = ++asks;
        if ((!left || (await left)) && ask === asks) openId.val = next;
    };
    document.addEventListener(
        "pointerdown",
        ({ target }) => {
            if (!settings() || settings().contains(target)) return;
            const typed = settings().contains(document.activeElement);
            if (typed) document.activeElement.blur(); // it saves as it's left; not every browser says so of one taken out
            leave(typed);
            if (!row().contains(target)) void close();
        },
        true
    );
    document.addEventListener("focusin", ({ target, relatedTarget }) => {
        if (!settings() || row().contains(target)) return;
        if (relatedTarget && settings().contains(relatedTarget)) leave(true);
        void close();
    });
    return {
        // As the rows' `openId`: their names open and close by the same rule.
        get val() {
            return openId.val;
        },
        set val(next) {
            void close(next);
        },
        /** Opens a cheat's settings whatever the ones left behind say: the menu's search leads there. */
        open(next) {
            left = null;
            asks++;
            openId.val = next;
        },
        /**
         * A key on those lists; Escape closes them at once, as it takes back what was typed, or after a save that still
         * runs in them.
         */
        onkeydown: (e) => {
            leave();
            if (e.key !== "Escape" || !settings()) return;
            e.preventDefault();
            e.stopPropagation();
            row().querySelector(".row-opener").focus({ preventScroll: true });
            void close();
        },
    };
};

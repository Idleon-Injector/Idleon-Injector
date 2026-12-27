import van from "../vendor/van-1.6.0.js";
import store from "../state/store.js";
import { VIEWS } from "../state/constants.js";
import { loadPages } from "../menu/pageRegistry.js";

// Components
import { Sidebar } from "./Sidebar.js";
import { MenuSearch } from "./MenuSearch.js";
import { SystemBar } from "./MenuLevels.js";
import { PageBar, pageRoom } from "./PageFrame.js";
import { TooltipContainer, withTooltip } from "./Tooltip.js";
import { UpdateModal } from "./UpdateModal.js";
import { Home } from "./views/Home.js";
import { Pages } from "./views/Pages.js";
import { Cheats } from "./views/Cheats.js";
import { Config } from "./views/Config.js";
import { RawSettings } from "./views/RawSettings.js";
import { AccountOptions } from "./views/AccountOptions.js";
import { DevTools } from "./views/DevTools.js";
import { Search } from "./views/Search.js";
import { History } from "./views/History.js";
import { SaveCopies } from "./views/SaveCopies.js";
import { ConfigHistory } from "./views/ConfigHistory.js";
import { Support } from "./views/Support.js";
import { followCheats, switchedOutside } from "./views/account/automation.js";
import { readStartup } from "../menu/autostart.js";
import { currentPlace, reloadPlace, startChangeLog } from "../services/changeLog.js";
import { watchPictures } from "../services/gamePictures.js";
import { mountAnnouncer } from "./inPlace.js";
import { setClosedInGame } from "../state/onScreen.js";
import { revealFound } from "../utils/index.js";
import { Icons } from "../assets/icons.js";

const { div, main, button, span } = van.tags;

/**
 * In the game the menu is the overlay's frame (src/cheats/ui/overlay.js; `in-overlay`, set in index.html), and its
 * Close sits at the end of the search's row, so it never covers the menu. The frame can't reach the game page, so Close
 * asks it to slide the menu away. Narrow, only the cross shows, with its word as a hover label.
 */
const CloseMenu = () =>
    withTooltip(
        button(
            {
                type: "button",
                class: "btn-quiet menu-close",
                onclick: () => {
                    setClosedInGame(true);
                    window.parent.postMessage("idleon-injector:close", "*");
                },
            },
            Icons.Close(),
            span({ class: "menu-close__word" }, "Close")
        ),
        "Close",
        "bottom",
        () => window.matchMedia("(max-width: 1199px)").matches
    );

const viewFactories = {
    [VIEWS.HOME.id]: Home,
    [VIEWS.PAGES.id]: Pages,
    [VIEWS.CHEATS.id]: Cheats,
    [VIEWS.CONFIG.id]: Config,
    [VIEWS.RAW.id]: RawSettings,
    [VIEWS.ACCOUNT_OPTIONS.id]: AccountOptions,
    [VIEWS.DEVTOOLS.id]: DevTools,
    [VIEWS.SEARCH.id]: Search,
    [VIEWS.HISTORY.id]: History,
    [VIEWS.SAVE_COPIES.id]: SaveCopies,
    [VIEWS.CONFIG_HISTORY.id]: ConfigHistory,
    [VIEWS.SUPPORT.id]: Support,
};

export const App = () => {
    startChangeLog(store.app, document);
    // The screen-reader live region is there, empty, before its first message (#266).
    mountAnnouncer();
    store.initHeartbeat();
    store.loadAppInfo();
    store.checkForUpdate();
    // The menu search finds cheats too, so the Cheats page's list loads at start instead of on its first visit.
    store.loadCheats();
    // Pages that fail to load show in the sidebar's status line (#77).
    loadPages();

    watchPictures();

    // Field focus rings for the keyboard only (Lumi, 2026-11-22: nothing stays outlined after a click). A text field
    // matches :focus-visible on a click too, so Tab marks keyboard use and any mouse or touch press clears it.
    const root = document.documentElement;
    document.addEventListener("keydown", (e) => e.key === "Tab" && root.setAttribute("data-keyboard", ""), true);
    document.addEventListener("pointerdown", () => root.removeAttribute("data-keyboard"), true);

    // Global Keyboard Shortcuts
    document.addEventListener("keydown", (e) => {
        if (e.ctrlKey && (e.key === "k" || e.key === "K")) {
            e.preventDefault();
            document.querySelector(".menu-search-input")?.focus();
            return;
        }

        const isInputFocused = ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName);

        if (isInputFocused) return;

        if (e.key === "1") store.app.activeTab = VIEWS.CHEATS.id;
        if (e.key === "3") store.app.activeTab = VIEWS.CONFIG.id;
        if (e.key === "4") store.app.activeTab = VIEWS.SEARCH.id;
        if (e.key === "5") store.app.activeTab = VIEWS.DEVTOOLS.id;

        if (e.key === "/") {
            e.preventDefault();
            const searchInput =
                document.querySelector(".tab-pane.active .global-search-input") ||
                document.querySelector(".menu-search-input");
            searchInput?.focus();
        }
    });

    van.derive(store.saveMenuPlace);
    followCheats(store.isCheatOn);

    // In the game: the menu has started, so the game page puts away its stand-in Close (overlay.js). It says so again
    // when the game page asks, after each load of the frame (#337).
    const inOverlay = document.documentElement.classList.contains("in-overlay");
    const sayReady = () => window.parent.postMessage("idleon-injector:ready", "*");
    if (inOverlay) sayReady();
    if (inOverlay) {
        let unseen = null; // started closed, by a pin, and not opened since
        window.addEventListener("message", ({ source, data }) => {
            if (source !== window.parent) return;
            if (data === "idleon-injector:ping") sayReady();
            if (data === "idleon-injector:closed") {
                setClosedInGame(true);
                unseen ??= true;
            }
            // A pin switched an automation: the rest of what its own switch does. The bar says it when that fails.
            const [, state, automation] = String(data).match(/^idleon-injector:switched:(on|off):(.+)$/) ?? [];
            if (automation)
                switchedOutside(automation, state === "on")
                    .catch(({ message }) =>
                        window.parent.postMessage(`idleon-injector:switch-failed:${automation}:${message}`, "*")
                    )
                    .then(readStartup);
            // A pin in the game's bar that needs a value: Home's Pinned has its row, with the field.
            const [, pin] = String(data).match(/^idleon-injector:cheat:(.+)$/) ?? [];
            if (!pin) return;
            store.openMenu({ view: "HOME" });
            // Its field or Run by name: the row's Autostart comes first in the page and would take the cursor.
            const controls = `#home-tab [data-cheat="${CSS.escape(pin)}"] .account-row__controls`;
            revealFound(() => document.querySelector(`${controls} input, ${controls} button`), true, 120);
        });
        // The game page focuses the menu each time it opens it: pages that read the game by themselves go on (onScreen.js).
        window.addEventListener("focus", () => {
            setClosedInGame(false);
            // Its page was read at the pin's press, maybe at character select with nobody in play.
            if (unseen) reloadPlace.val = currentPlace();
            unseen = false;
        });
        // The bar's tray of pins hangs over the menu: a press here or Escape puts it away, and only this page hears them.
        const sayPressed = () => window.parent.postMessage("idleon-injector:pressed", "*");
        window.addEventListener("pointerdown", sayPressed, true);
        window.addEventListener("keydown", (e) => e.key === "Escape" && sayPressed(), true);
    }

    const viewInstances = {};
    const search = MenuSearch();
    const listLine = SystemBar();
    // The page steps back while the search's answers hang over it.
    const tabContent = div({ id: "tab-content", class: () => (search.open.val ? "is-behind" : "") });

    van.derive(() => {
        const activeId = store.app.activeTab;
        if (!viewInstances[activeId] && viewFactories[activeId]) {
            viewInstances[activeId] = viewFactories[activeId]();
            van.add(tabContent, viewInstances[activeId]);
        }
        for (const [id, node] of Object.entries(viewInstances)) node.classList.toggle("active", id === activeId);
    });

    return div(
        { class: "app-layout" },
        Sidebar(),
        main(
            { class: "viewport" },
            pageRoom,
            // An area's views are its list in the sidebar, so the page area has no tab row.
            div({ class: "menu-top" }, PageBar(search, inOverlay ? CloseMenu() : null, listLine), listLine),
            tabContent
        ),
        UpdateModal(),
        TooltipContainer()
    );
};

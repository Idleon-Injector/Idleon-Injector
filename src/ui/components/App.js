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
import { AccountOptions } from "./views/AccountOptions.js";
import { DevTools } from "./views/DevTools.js";
import { Search } from "./views/Search.js";
import { History } from "./views/History.js";
import { SaveCopies } from "./views/SaveCopies.js";
import { ConfigHistory } from "./views/ConfigHistory.js";
import { Support } from "./views/Support.js";
import { startChangeLog } from "../services/changeLog.js";
import { mountAnnouncer } from "./inPlace.js";
import { setClosedInGame } from "../state/onScreen.js";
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
        () => window.matchMedia("(max-width: 760px)").matches
    );

const viewFactories = {
    [VIEWS.HOME.id]: Home,
    [VIEWS.PAGES.id]: Pages,
    [VIEWS.CHEATS.id]: Cheats,
    [VIEWS.CONFIG.id]: Config,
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

    // In the game: the menu has started, so the game page puts away its stand-in Close (overlay.js). It says so again
    // when the game page asks, after each load of the frame (#337).
    const inOverlay = document.documentElement.classList.contains("in-overlay");
    const sayReady = () => window.parent.postMessage("idleon-injector:ready", "*");
    if (inOverlay) sayReady();
    if (inOverlay)
        window.addEventListener(
            "message",
            (e) => e.source === window.parent && e.data === "idleon-injector:ping" && sayReady()
        );
    // The game page focuses the menu each time it opens it: pages that read the game by themselves go on (onScreen.js).
    if (inOverlay) window.addEventListener("focus", () => setClosedInGame(false));

    const viewInstances = {};
    const search = MenuSearch();
    // The page steps back while the search's answers hang over it.
    const tabContent = div({ id: "tab-content", class: () => (search.open.val ? "is-behind" : "") });

    van.derive(() => {
        const activeId = store.app.activeTab;
        const isCheatsTab = activeId === VIEWS.CHEATS.id;

        if (!isCheatsTab && store.app.configDrawerOpen) {
            store.closeConfigDrawer();
        }

        const isDrawerVisible = isCheatsTab && store.app.configDrawerOpen;
        const visibleViewIds = new Set([activeId]);
        if (isDrawerVisible) visibleViewIds.add(VIEWS.CONFIG.id);

        visibleViewIds.forEach((viewId) => {
            if (!viewInstances[viewId] && viewFactories[viewId]) {
                const instance = viewFactories[viewId]();
                viewInstances[viewId] = instance;
                van.add(tabContent, instance);
            }
        });

        Object.entries(viewInstances).forEach(([id, domNode]) => {
            const isConfigDrawerNode = id === VIEWS.CONFIG.id && isDrawerVisible;
            const isActiveNode = visibleViewIds.has(id);

            domNode.classList.toggle("active", isActiveNode);
            domNode.classList.toggle("drawer-open", isConfigDrawerNode);

            domNode.classList.toggle("drawer-host-open", id === VIEWS.CHEATS.id && isDrawerVisible);
        });
    });

    return div(
        { class: "app-layout" },
        Sidebar(),
        main(
            { class: "viewport" },
            pageRoom,
            // An area's views are its list in the sidebar, so the page area has no tab row.
            div({ class: "menu-top" }, PageBar(search, inOverlay ? CloseMenu() : null), SystemBar()),
            tabContent
        ),
        UpdateModal(),
        TooltipContainer()
    );
};

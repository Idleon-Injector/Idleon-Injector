/**
 * Centralized view/tab configuration.
 * Provides a single source of truth for tab IDs, labels, and icons.
 */

// Lazy import to avoid circular dependencies: components import this file,
// so we can't import components here directly. Instead, App.js will handle the mapping.
export const VIEWS = {
    HOME: {
        id: "home-tab",
        label: "HOME",
        sidebarLabel: "HOME",
    },
    PAGES: {
        id: "pages-tab",
        label: "PAGES",
        sidebarLabel: "PAGES",
    },
    CHEATS: {
        id: "cheats-tab",
        label: "CHEATS",
        sidebarLabel: "CHEATS",
    },
    ACCOUNT_OPTIONS: {
        id: "account-options-tab",
        label: "ACCOUNT OPTIONS",
        sidebarLabel: "ACCOUNT OPTIONS",
    },
    CONFIG: {
        id: "config-tab",
        label: "SETTINGS",
        sidebarLabel: "SETTINGS",
    },
    RAW: {
        id: "raw-settings-tab",
        label: "RAW SETTINGS",
        sidebarLabel: "RAW SETTINGS",
    },
    SEARCH: {
        id: "search-tab",
        label: "GGA SEARCH",
        sidebarLabel: "SEARCH",
    },
    DEVTOOLS: {
        id: "devtools-tab",
        label: "CHROMEDEBUG",
        sidebarLabel: "CHROMEDEBUG",
    },
    HISTORY: {
        id: "history-tab",
        label: "HISTORY",
        sidebarLabel: "HISTORY",
    },
    SAVE_COPIES: {
        id: "save-copies-tab",
        label: "SAVE COPIES",
        sidebarLabel: "SAVE COPIES",
    },
    CONFIG_HISTORY: {
        id: "config-history-tab",
        label: "CONFIG HISTORY",
        sidebarLabel: "CONFIG HISTORY",
    },
    SUPPORT: {
        id: "support-tab",
        label: "SUPPORT",
        sidebarLabel: "SUPPORT",
    },
};

export const IS_ELECTRON = /electron/i.test(navigator.userAgent);
/**
 * The Cheats area's groups, in order (#23); each cheat row names its group as its `category`. Dangerous comes last and
 * stands apart. Cheats that belong to a system page are on that page instead (menu/pageCheats.js).
 */
export const CATEGORY_ORDER = [
    "Combat",
    "Multipliers",
    "Items & drops",
    "Costs & limits",
    "Unlocks",
    "Minigames",
    "Display",
    "Tools",
    "Dangerous",
];

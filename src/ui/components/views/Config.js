/**
 * Settings: every cheat's settings and the injector's own, in the Cheats page's pieces. The settings are grouped as the
 * menu groups its pages (General, World 1 to 7, Automation), then Startup and Injector, as the tabs of one list
 * (`TabbedList`); inside a tab, a system's settings sit under its name, as their descriptions name it ("Owl",
 * "Mainframe"). Each row is a `SettingRow`: its plain name, its key small under it, and its value, saved on its own
 * to config.custom.js and the running game. The top bar searches every tab ("This page | Everywhere").
 *
 * The same view is the Config drawer beside the Cheats page. A cheat's "Settings in Config" (or a setting found by the
 * menu's search) opens it on that cheat's settings only, until "Show all".
 */
import van from "../../vendor/van-1.6.0.js";
import store from "../../state/store.js";
import { VIEWS } from "../../state/constants.js";
import { fetchConfig, inConfigTurn } from "../../services/api.js";
import { configDescriptions } from "../../config/configDescriptions.js";
import { Icons } from "../../assets/icons.js";
import { Loader } from "../Loader.js";
import { EmptyState } from "../EmptyState.js";
import { settingLabel } from "../SystemCheats.js";
import { SettingRow } from "../config/SettingRow.js";
import { StartupCheats } from "../config/StartupCheats.js";
import { TabbedList, toolsPerTab } from "./account/tabShared.js";
import { AccountTabHeader } from "./account/components/AccountTabHeader.js";
import { AccountSection } from "./account/components/AccountSection.js";
import { balanceFrame } from "./Pages.js";

const { button, div, p, span } = van.tags;

const WORLDS = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ id: `w${n}`, label: `World ${n}` }));
export const TABS = [
    { id: "general", label: "General" },
    ...WORLDS,
    { id: "automation", label: "Automation" },
    { id: "startup", label: "Startup" },
    { id: "injector", label: "Injector" },
];
export const tabOf = (top) => (TABS.some((tab) => tab.id === top) ? top : "general");
// General's groups whose descriptions don't name them.
const GROUP_NAMES = { wide: "Account-wide", godlike: "Godlike", unlock: "Unlocks" };
const capital = (word) => word.charAt(0).toUpperCase() + word.slice(1);

const isMap = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
/**
 * Every setting's path under `node` (["w1", "owl", "FeatherGen"]), in the config's order. A map a page fills (its
 * default is {}, like the Wardrobe's golden food per character) belongs to that page and is left out.
 */
const leaves = (node, defaults, path = []) =>
    Object.entries(node ?? {}).flatMap(([key, value]) => {
        if (!isMap(value)) return [[...path, key]];
        const fallback = defaults?.[key];
        if (isMap(fallback) && !Object.keys(fallback).length) return [];
        return leaves(value, fallback, [...path, key]);
    });

/** The heading a cheat setting sits under: the system its description names ("Owl: ..."), or its group's name. */
export const headingOf = (path, description) => {
    const named = description.match(/^([A-Za-z][^:]{0,29}):\s/)?.[1];
    if (named) return named;
    if (GROUP_NAMES[path[0]]) return GROUP_NAMES[path[0]];
    return path.length > 2 ? capital(path[1]) : "";
};

/**
 * A tab's rows under their headings, in the order they first come; a heading that repeats the tab's name is left out.
 * Each group is `{ node, entries }`.
 */
const sections = (tabLabel, entries) => {
    const groups = new Map();
    for (const entry of entries) {
        const title = entry.heading === tabLabel ? "" : entry.heading;
        if (!groups.has(title)) groups.set(title, []);
        groups.get(title).push(entry);
    }
    return [...groups].map(([title, inGroup]) => {
        const rows = inGroup.map((entry) => entry.row);
        const node = title ? AccountSection({ title, rootClass: "settings-section", body: rows }) : div(...rows);
        return { node, entries: inGroup };
    });
};

/** An injector setting's plain name: its description up to its first stop ("Log verbosity level"). */
export const injectorLabel = (key, description) => capital(description.split(/:\s|\.\s|\s\(/)[0].trim() || key);

export const Config = () => {
    const config = van.state(store.app.config);
    const readFailed = van.state("");
    if (!store.app.config) store.loadConfig();
    van.derive(() => {
        if (!config.rawVal && store.app.config) config.val = store.app.config;
    });
    // Read again each time the page or the drawer shows: another page, or the game, may have changed a setting.
    van.derive(() => {
        if (store.app.activeTab !== VIEWS.CONFIG.id && !store.app.configDrawerOpen) return;
        inConfigTurn(fetchConfig).then(
            (read) => {
                config.val = read;
                readFailed.val = "";
            },
            // Before the first read the page says it in place of the list (store.loadConfig's error).
            (error) => (readFailed.val = config.rawVal ? error.message : "")
        );
    });

    const activeId = van.state(TABS[0].id);
    const forced = () => store.app.configForcedPath;

    const buildList = () => {
        const first = config.rawVal;
        const byTab = new Map(TABS.map((tab) => [tab.id, []]));
        for (const path of leaves(first.cheatConfig, first.defaultConfig?.cheatConfig)) {
            const key = `cheatConfig.${path.join(".")}`;
            const description = configDescriptions[key] ?? "";
            byTab.get(tabOf(path[0])).push({
                key,
                heading: headingOf(path, description),
                row: SettingRow({
                    part: "cheatConfig",
                    path,
                    label: settingLabel(key, description) || path[path.length - 1],
                    // The label is cut short; a warning in the description stays ("too high may break cloud saves").
                    warning: description.match(/\(Warning: ([^)]+)\)/)?.[1].replace(/^./, (c) => c.toUpperCase()) ?? "",
                    config,
                }),
            });
        }
        // Pins are set on Home and on cheat rows; their raw list isn't a setting (Lumi, 2026-12-01).
        const injectorPaths = leaves(first.injectorConfig, first.defaultConfig?.injectorConfig).filter(
            (path) => path.join(".") !== "pinnedCheats"
        );
        const injector = injectorPaths.map((path) => {
            const key = `injectorConfig.${path.join(".")}`;
            return SettingRow({
                part: "injectorConfig",
                path,
                label: injectorLabel(path[path.length - 1], configDescriptions[key] ?? ""),
                config,
            });
        });
        const startup = StartupCheats(config);

        const groups = new Map(TABS.map((tab) => [tab.id, sections(tab.label, byTab.get(tab.id))]));
        const content = {
            ...Object.fromEntries(
                TABS.map((tab) => [
                    tab.id,
                    div({ class: "settings-rows" }, ...groups.get(tab.id).map((group) => group.node)),
                ])
            ),
            startup: startup.content,
            injector: div(
                { class: "settings-rows" },
                // Read once, at start: the warning holds only that.
                p({ class: "account-row__warning settings-warning" }, "Restart the injector to use these."),
                ...injector
            ),
        };
        const list = TabbedList({
            name: "Settings",
            wrap: true,
            activeId,
            tabs: TABS.map((tab) => ({ id: tab.id, label: tab.label, content: content[tab.id] })),
            tools: toolsPerTab({ startup: startup.tools }),
            toolsOn: (id) => id === "startup",
            toolsLabel: (id) => (id.val === "startup" ? startup.label() : ""),
        });

        // A cheat's settings only, while one is asked for: its tab opens, and every other row and heading steps aside.
        van.derive(() => {
            const path = forced();
            const prefix = path?.length ? `cheatConfig.${path.join(".")}` : null;
            if (prefix) activeId.val = tabOf(path[0]);
            const shows = (key) => !prefix || key === prefix || key.startsWith(`${prefix}.`);
            for (const group of [...groups.values()].flat()) {
                for (const { row, key } of group.entries) row.hidden = !shows(key);
                group.node.hidden = !group.entries.some(({ key }) => shows(key));
            }
        });
        return list;
    };

    // Built once, when the config is first read: each row then follows the config as it is read again, so nothing
    // the player is typing is dropped.
    const ready = van.derive(() => Boolean(config.val));
    let built = null;
    const list = div({ class: "settings-list" }, () => {
        if (ready.val) return (built ??= buildList());
        if (store.app.configError)
            return EmptyState({ failed: true, title: "Couldn't read the settings", subtitle: store.app.configError });
        return div({ class: "account-loader" }, Loader({ text: "Reading the settings" }));
    });

    const close = () => {
        store.closeConfigDrawer();
        store.clearForcedConfigPath();
    };

    const root = div(
        { id: "config-tab", class: "tab-pane", "data-page": "settings" },
        div(
            { class: "settings-view" },
            div(
                { class: "account-page-top" },
                AccountTabHeader({
                    title: "Settings",
                    description:
                        "Cheat and injector settings. A change saves to your config file and the running game.",
                    actions: button(
                        {
                            type: "button",
                            class: "btn-quiet btn-icon settings-close",
                            hidden: () => !store.app.configDrawerOpen,
                            "aria-label": "Close settings",
                            onclick: close,
                        },
                        Icons.Close()
                    ),
                }),
                div(
                    {
                        class: "account-page-toolbar settings-toolbar",
                        hidden: () => !forced()?.length && !readFailed.val,
                    },
                    p({ class: "account-row__warning", hidden: () => !readFailed.val }, () =>
                        readFailed.val ? `Couldn't read the latest settings: ${readFailed.val}` : ""
                    ),
                    div(
                        { class: "settings-only", hidden: () => !forced()?.length },
                        span("Settings of"),
                        span({ class: "settings-only__command" }, () => forced()?.join(" ") ?? ""),
                        button(
                            { type: "button", class: "btn-quiet btn-sm", onclick: () => store.clearForcedConfigPath() },
                            "Show all"
                        )
                    )
                )
            ),
            list
        )
    );
    // Where it stands: as the Cheats page does, beside nothing.
    balanceFrame(root);
    return root;
};

/**
 * Menu model: page declarations, the menu tree and search. Pure functions only, so Node tests can import it.
 *
 * Pages live in src/ui/pages/<world folder>/<system folder>/<page>.js and `export default definePage({...})`.
 * The server lists that folder (GET /api/pages); the menu imports every module and builds itself from them.
 */

import { cheatWordsOf } from "./cheatWords.js";
import { OLD_NAMES, isPageCheat, pageOfCheat, pageRowOf } from "./pageCheats.js";
import { VALUE_COMMANDS, isLeftover, saysOf, valueCommandOf, valueOf, valuesOf } from "./valueCommands.js";
import { cheatName } from "./cheatNames.js";
import { PAGE_PARTS } from "./pageParts.js";
import { pageWords } from "./menuSearch.js";
import { configDescriptions } from "../config/configDescriptions.js";
import { strengthRow } from "../config/strengthWords.js";
import { BAR_NAMES, INJECTOR_NAMES, placeOfSetting } from "./settingPlaces.js";

export { ENOUGH, primeSearch, searchMenu } from "./menuSearch.js";

/**
 * The worlds and their systems in game order, with IdleonToolbox names. A page's `system` must be one of these.
 * ponytail: a new game system is a core edit here; pages themselves only add files.
 */
export const WORLDS = [
    {
        id: "account",
        code: "ACC",
        label: "Account",
        name: "General",
        folder: "account",
        systems: [
            "Player",
            "Map",
            "Upgrade Vault",
            "Cards",
            "Bundles",
            "Storage",
            "Task Board",
            // IdleonToolbox's Clickers group: Orion, Poppy and Bubba as its tabs.
            "Clickers",
            "Event Shop",
            "Ballot & Meritocracy",
            "Daily Gifts",
            "Quests",
        ],
    },
    {
        id: 1,
        code: "W1",
        label: "World 1",
        name: "Blunder Hills",
        folder: "world-1",
        systems: [
            "Stamps",
            "Resource Fund",
            "Anvil",
            "Forge",
            "Statues",
            "Star Signs",
            "Pets",
            "Bribes",
            "Ore Munchers",
        ],
        // Systems one person in town keeps, under one name in the list: they stand under it as a system's pages do.
        groups: { "Stamps & Bribes": ["Stamps", "Bribes", "Resource Fund"] },
    },
    {
        id: 2,
        code: "W2",
        label: "World 2",
        name: "Yum-Yum Desert",
        folder: "world-2",
        systems: ["Alchemy", "Arcade Shop", "Post Office", "Killroy", "Islands", "Weekly Bosses"],
    },
    {
        id: 3,
        code: "W3",
        label: "World 3",
        name: "Frostbite Tundra",
        folder: "world-3",
        systems: [
            "Construction",
            "3D Printer",
            "Refinery",
            "Salt Lick",
            "Atom Collider",
            "Hat Rack",
            "Armor Smithy",
            "Worship",
            "Prayers",
            "Death Note",
            "Library",
            "Equinox",
            "Traps",
        ],
    },
    {
        id: 4,
        code: "W4",
        label: "World 4",
        name: "Hyperion Nebula",
        folder: "world-4",
        systems: ["Cooking", "Breeding", "Laboratory", "Rift", "Tome", "Cape Vine"],
    },
    {
        id: 5,
        code: "W5",
        label: "World 5",
        name: "Smolderin' Plateau",
        folder: "world-5",
        systems: ["Sailing", "Divinity", "Gaming", "Hole", "Slab", "Greenstack"],
    },
    {
        id: 6,
        code: "W6",
        label: "World 6",
        name: "Spirited Valley",
        folder: "world-6",
        systems: ["Farming", "Sneaking", "Summoning", "Beanstalk", "Emperor"],
    },
    {
        id: 7,
        code: "W7",
        label: "World 7",
        name: "Shimmerfin Deep",
        folder: "world-7",
        systems: [
            "Spelunking",
            "Research",
            "Menagerie",
            "Jelly Operator",
            "Gallery",
            "Legend Talents",
            "Coral Reef",
            "Zenith Market",
            "Clam Work",
            "Advice Fish",
            "Minehead",
            "Glimbo",
            "The Button",
            "Sushi Station",
        ],
    },
    {
        id: "classes",
        code: "CLS",
        label: "Classes",
        name: "Masterclasses",
        folder: "classes",
        systems: ["Grimoire", "Compass", "Tesseract", "Royal Armory"],
    },
    // Every automation page, for players who only want automation: they never cross a cheat page (#249). It sits apart
    // in the sidebar (`apart`), and like a world, picking it opens its list: Overview first, then the systems by world,
    // then the account ones.
    {
        id: "automation",
        code: "AUT",
        label: "Automation",
        name: "Does what you'd do by hand, with your own resources.",
        folder: "automation",
        apart: true,
        systems: [
            "Overview",
            "Pets",
            "Resource Fund",
            "Alchemy",
            "Construction",
            "Refinery",
            "Critter Traps",
            "Cooking",
            "Gaming",
            "Fountain",
            "Farming",
            "Sneaking",
            "Summoning",
            "Jelly Operator",
            "Sushi Station",
            "Advice Fish",
            "Clickers",
            "Masterclasses",
            "Outposts",
            "Talents",
            "Shops",
            "Gem shop",
            "Upgrade Vault",
            "Daily Gifts",
        ],
    },
];

/**
 * Page ids from before a page moved (the automation pages into the Automation section, #249), so a remembered place and a
 * History entry still find their page.
 */
export const MOVED_PAGES = {
    "account.storage-items": "account.storage-tabs",
    "account.storage": "account.storage-tabs",
    "account.automation.overview": "automation.overview",
    "account.automation.shops": "automation.shops",
    "w2.bubbles.automation": "automation.alchemy",
    "w3.construction.automation": "automation.construction",
    "w4.cooking.automation": "automation.cooking",
    "w6.sneaking.automation": "automation.sneaking",
    "w6.summoning.automation": "automation.summoning",
    "account.clickers.automation": "automation.clickers",
    "classes.grimoire.automation": "automation.masterclasses",
    // The Grimoire's page became the Masterclasses page's first tab.
    "automation.grimoire": "automation.masterclasses",
    // The Sushi Station's four pages became one, like the game's own screen.
    "w7.sushistation.general": "w7.sushistation",
    "w7.sushistation.station": "w7.sushistation",
    "w7.sushistation.shop": "w7.sushistation",
    "w7.sushistation.tools": "w7.sushistation",
};

/** The tab of the new page each old one became, where it became one. */
export const MOVED_TABS = {
    "account.storage-items": "chest",
    "account.storage": "bags",
    "w7.sushistation.general": "collection",
    "w7.sushistation.station": "station",
    "w7.sushistation.shop": "upgrades",
    "w7.sushistation.tools": "collection",
};

/** The areas next to the worlds. `view` names a key of VIEWS; `words` are the names search also knows. */
export const AREAS = [
    { id: "cheats", code: "CHT", label: "Cheats", view: "CHEATS", words: ["Commands"] },
    { id: "settings", code: "SET", label: "Settings", view: "CONFIG", words: ["Config", "Steam"] },
    {
        id: "advanced",
        code: "ADV",
        label: "Advanced",
        tabs: [
            { label: "Raw settings", view: "RAW", words: ["Config file", "Code", "Formula", "Settings as code"] },
            { label: "Account Options", view: "ACCOUNT_OPTIONS", words: ["Raw save values", "OptionsListAccount"] },
            { label: "Value search", view: "SEARCH", words: ["Search", "GGA search", "Scanner"] },
            { label: "DevTools", view: "DEVTOOLS", words: ["ChromeDebug"] },
        ],
    },
    {
        id: "history",
        code: "HIS",
        label: "History",
        // Picked in the sidebar it opens its first page right away, as there is one a player wants first.
        opens: true,
        // The names from before 3.1 (Changes, Save copies, Config history) still find their page.
        tabs: [
            { label: "Game", view: "HISTORY", words: ["Changes", "Undo", "Change log", "Undo all", "Game history"] },
            {
                label: "Backups",
                view: "SAVE_COPIES",
                words: ["Save copies", "Backup", "Restore", "Cloud save", "Rollback", "Go back"],
            },
            {
                label: "Settings",
                view: "CONFIG_HISTORY",
                words: [
                    "Config history",
                    "Config copies",
                    "Settings history",
                    "Undo settings",
                    "Restore settings",
                    "Config backup",
                ],
            },
        ],
    },
    {
        id: "support",
        code: "SUP",
        label: "Support",
        view: "SUPPORT",
        words: ["Help", "Help report", "lumbot", "Bug", "Broken", "Keyboard shortcuts", "Keys"],
    },
];

export const slugify = (name) =>
    name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");

export const findWorld = (id) => WORLDS.find((world) => world.id === id) || null;

const idPrefix = (world) => (typeof world.id === "number" ? `w${world.id}.` : `${world.id}.`);

/** The world a page's id names. */
export const worldOfPage = (id) => WORLDS.find((world) => id.startsWith(idPrefix(world)))?.id ?? null;

/** The folder (under src/ui/pages/) a page must live in. */
export const pageFolder = (page) => `${findWorld(page.world).folder}/${slugify(page.system)}`;

/**
 * Declare a menu page. Throws on a declaration the menu can't place.
 * @param {object} page
 * @param {string} page.id - dotted feature id, e.g. "w7.button" ("w<N>." / "account." / "classes." prefix)
 * @param {number|string} page.world - 1-7, "account" or "classes"
 * @param {string} page.system - the IdleonToolbox system name, one of WORLDS[].systems
 * @param {string} [page.tab] - tab name, required when a system has several pages
 * @param {string} page.description - one plain sentence for players
 * @param {string[]} [page.keywords] - extra search words, including the injector's old names
 * @param {{id: string, label: string, keywords?: string[], inCards?: string[]}[]} [page.tabs] - the page's own tabs (Gaming's Garden,
 *   Imports, ...): search finds each by its name and words and opens the page on it. `inCards`: the keywords that stand only in a
 *   card the player opens there, which the search can't light on the page (scripts/page-parts.mjs)
 * @param {() => Array|Promise<Array>} [page.lines] - the page's own lines as [name, bonus, tab] (a stamp, a vial), read
 *   from the game: search finds each and opens the page on it (pageLines.js)
 * @param {boolean} [page.linesChange] - they are the character's in play or grow as the player unlocks more, so they are
 *   read again each time the search opens
 * @param {Function} page.component - VanJS component that renders the page
 */
export const definePage = (page) => {
    const where = `Page "${page && page.id}"`;
    const world = findWorld(page.world);
    if (!world) throw new Error(`${where}: unknown world "${page.world}"`);
    if (typeof page.id !== "string" || !page.id.startsWith(idPrefix(world)) || page.id === idPrefix(world))
        throw new Error(`${where}: id must start with "${idPrefix(world)}"`);
    if (!world.systems.includes(page.system))
        throw new Error(`${where}: "${page.system}" is not a ${world.label} system`);
    if (typeof page.description !== "string" || !page.description.trim())
        throw new Error(`${where}: description is required`);
    if (typeof page.component !== "function") throw new Error(`${where}: component must be a function`);
    if (page.lines !== undefined && typeof page.lines !== "function")
        throw new Error(`${where}: lines must be a function`);
    if (page.tab !== undefined && (typeof page.tab !== "string" || !page.tab.trim()))
        throw new Error(`${where}: tab must be a non-empty string`);
    if (
        page.keywords !== undefined &&
        !(Array.isArray(page.keywords) && page.keywords.every((k) => typeof k === "string"))
    )
        throw new Error(`${where}: keywords must be a list of words`);
    if (
        page.tabs !== undefined &&
        !(
            Array.isArray(page.tabs) &&
            page.tabs.every(
                (tab) =>
                    typeof tab?.id === "string" &&
                    typeof tab.label === "string" &&
                    tab.label.trim() &&
                    (tab.keywords === undefined ||
                        (Array.isArray(tab.keywords) && tab.keywords.every((k) => typeof k === "string")))
            )
        )
    )
        throw new Error(`${where}: tabs must be a list of { id, label, keywords }`);
    const component = () => {
        buildingSystem = page.system;
        try {
            return page.component();
        } finally {
            buildingSystem = null;
        }
    };
    return Object.freeze({ keywords: [], ...page, component });
};

/**
 * The system of the page whose component is being built, else null. A page's title shows its system's drawing, like
 * its entry in the sidebar, so a system's other pages (Breeding's Mobs, Alchemy's Bubbles) don't go by their own name.
 */
export let buildingSystem = null;

/** A page's title: its tab name when its system has several pages, else the system name. */
// Page id -> what runs each time that page is shown again (see whenShown).
const shownListeners = new Map();

/**
 * Run `fn` each time the page `id` is shown again: after another page or view was shown, its pane is kept, so a page
 * that shows what something else can change (the automation overview) reads again here. Its first showing is its
 * mount. The menu calls pageShown.
 */
export const whenShown = (id, fn) => {
    if (!shownListeners.has(id)) shownListeners.set(id, new Set());
    shownListeners.get(id).add(fn);
};

/** The menu shows page `id` now. */
export const pageShown = (id) => shownListeners.get(id)?.forEach((fn) => fn());

// Page id -> what runs each time the menu leaves that page (see whenLeft).
const leftListeners = new Map();

/**
 * Run `fn` each time the menu leaves the page `id` for another page or view. Its pane is kept, hidden, so a page that
 * shows something outside its pane (an editor on the page's body) puts it away here. The menu calls pageLeft.
 */
export const whenLeft = (id, fn) => {
    if (!leftListeners.has(id)) leftListeners.set(id, new Set());
    leftListeners.get(id).add(fn);
};

/** The menu no longer shows page `id`. */
export const pageLeft = (id) => leftListeners.get(id)?.forEach((fn) => fn());

export const pageTitle = (page, system) => (system.pages.length > 1 && page.tab ? page.tab : page.system);

/** Where a page is, the way every search answer says it: "World 1 › Pets", "World 7 › Coral Reef › Coral Kid". */
export const placeOfPage = (world, system, page) => {
    const several = system.pages.filter((other) => other.system === page.system).length > 1;
    return [world.label, page.system, several ? page.tab : ""].filter(Boolean).join(" › ");
};

/**
 * Turn page declarations into the menu: every world in order, each with only the systems that have pages,
 * in game order. Pages inside a system keep the order they were given (the server lists files sorted by path).
 */
export const buildMenuTree = (pages) => {
    const ids = new Set();
    for (const page of pages) {
        if (ids.has(page.id)) throw new Error(`Two pages use the id "${page.id}"`);
        ids.add(page.id);
    }
    return WORLDS.map((world) => {
        const pagesOf = (name) => pages.filter((page) => page.world === world.id && page.system === name);
        const groups = Object.entries(world.groups ?? {});
        return {
            ...world,
            systems: world.systems
                .flatMap((name) => {
                    const [group, names] = groups.find(([, list]) => list.includes(name)) ?? [];
                    if (!group) return { name, pages: pagesOf(name) };
                    return names[0] === name ? { name: group, group, pages: names.flatMap(pagesOf) } : [];
                })
                .filter((system) => system.pages.length > 0),
        };
    });
};

// A group in the list ("Stamps & Bribes") only orders the menu: search knows the systems in it by their own names.
const searchSystems = (world) =>
    world.systems.flatMap((system) =>
        system.group ? system.pages.map((page) => ({ name: page.system, pages: [page] })) : system
    );

/** Everything search can reach, as flat entries. */
export const searchEntries = (tree) => {
    const out = [];
    for (const world of tree) {
        const target = { world: world.id, page: null };
        out.push({ label: world.label, where: "", words: [world.code, world.name], target });
        for (const system of searchSystems(world)) {
            const first = { world: world.id, page: system.pages[0].id };
            // Several pages: the words they all go by are the system's ("Sushi").
            const [{ keywords }, ...rest] = system.pages;
            const systemWords = keywords.filter((word) => rest.every((page) => page.keywords.includes(word)));
            const description = system.pages.length === 1 ? system.pages[0].description : "";
            out.push({ label: system.name, where: world.label, words: systemWords, description, target: first });
            // A page's own tabs: each found by its name and words, and opened on.
            for (const page of system.pages)
                for (const tab of page.tabs ?? [])
                    out.push({
                        label: tab.label,
                        where: placeOfPage(world, system, page),
                        words: tab.keywords ?? [],
                        target: { world: world.id, page: page.id, tab: tab.id },
                    });
            if (system.pages.length < 2) continue;
            for (const page of system.pages) {
                out.push({
                    label: pageTitle(page, system),
                    where: `${world.label} › ${system.name}`,
                    words: page.keywords,
                    description: page.description,
                    target: { world: world.id, page: page.id },
                });
            }
        }
    }
    for (const area of AREAS) {
        for (const tab of area.tabs || [area]) {
            out.push({
                label: tab.label,
                where: area.tabs ? area.label : "",
                words: tab.words,
                target: { view: tab.view },
            });
        }
    }
    // Home is the sidebar's first line, not in a list.
    out.push({
        label: "Home",
        where: "",
        words: ["My cheats", "Pinned", "Autostart", "Startup cheats", "Running cheats"],
        target: { view: "HOME" },
    });
    return out;
};

/**
 * What stands on the pages (menu/pageParts.js): headings, fields, switches and buttons, each opening its page on it
 * (`part`, store.openMenu). A page's own tabs and keywords are searched with the page.
 */
const partEntries = (tree) =>
    tree.flatMap((world) =>
        searchSystems(world).flatMap((system) =>
            system.pages.flatMap((page) =>
                (PAGE_PARTS[page.id] ?? []).map(([label, about]) => ({
                    label,
                    where: placeOfPage(world, system, page),
                    description: about,
                    target: { world: world.id, page: page.id, part: label },
                }))
            )
        )
    );

/** An injector setting's name: the Settings page's, or for one only in Raw settings its description up to its first stop. */
export const injectorLabel = (key, description) => {
    if (INJECTOR_NAMES[key]) return INJECTOR_NAMES[key];
    const words = description.split(/:\s|\.\s|\s\(/)[0].trim() || key;
    return words.charAt(0).toUpperCase() + words.slice(1);
};

/** What stands on the Settings page: the injector's own settings. */
const settingsPageEntries = () => {
    const out = [];
    for (const [key, description] of Object.entries(configDescriptions)) {
        if (!placeOfSetting(key)?.settings) continue;
        const name = key.split(".").pop();
        out.push({
            kind: "Setting",
            label: key.startsWith("injectorConfig.")
                ? injectorLabel(name, description)
                : (BAR_NAMES[name] ?? settingLabel(key, description)),
            words: [name],
            where: "Settings",
            command: "",
            description,
            target: { view: "CONFIG", page: "settings", cheat: "", setting: key },
        });
    }
    return out;
};

/** Everything search can reach that isn't a cheat or an account option: places, what stands on them, own settings. */
export const menuEntries = (tree) => [...searchEntries(tree), ...partEntries(tree), ...settingsPageEntries()];

/**
 * A setting's name: the plain words of its row at the cheat (strengthWords.js), or its description cut down,
 * "Breeding: Egg incubation speed. (lower is better)" -> "Egg incubation speed".
 */
export const settingLabel = (key, description) => {
    const name = strengthRow(key)?.name;
    if (name) return name;
    const words = description
        .replace(/^[^:]{1,30}:\s*/, "")
        .split(/\.\s|\s\(|!/)[0]
        .replace(/\.$/, "")
        .trim();
    return words.charAt(0).toUpperCase() + words.slice(1);
};

// The groups whose settings' descriptions don't name them.
const GROUP_NAMES = { wide: "Account-wide", godlike: "Godlike", unlock: "Unlocks" };
/** The system a cheat setting is about, as its description names it ("Owl: ..."), or its group's name; "" for neither. */
export const headingOf = (path, description) => {
    const named = description.match(/^([A-Za-z][^:]{0,29}):\s/)?.[1];
    if (named) return named;
    if (GROUP_NAMES[path[0]]) return GROUP_NAMES[path[0]];
    return path.length > 2 ? path[1].charAt(0).toUpperCase() + path[1].slice(1) : "";
};

/** A cheat category as a place name: "w1" -> "W1", "godlike" -> "Godlike". */
const categoryName = (category) =>
    /^w\d$/.test(category) ? category.toUpperCase() : category.charAt(0).toUpperCase() + category.slice(1);

/**
 * Search entries for the Cheats page's list (GET /api/cheats: the game's autocomplete suggestions,
 * { value, message, category, needsParam?, dangerous? }) and every cheat setting (`descriptions` is
 * configDescriptions, "cheatConfig.<path>": text).
 *
 * - A Cheat is a command that runs as it is ("godlike reach", "w1 stampcost"): picking it shows its row.
 * - A Command needs or takes words the player types (needsParam), or is a suggestion for a command the list
 *   hides ("drop Timecandy1": no bare "drop" row). An item-style one is labelled by its name ("drop · 24 Hr Time Candy").
 * - One a page runs itself (Storage's "bags on") has no row: its target is that page.
 * - A Setting opens where it is set (settingPlaces.js): at its cheat, which ends its place ("World 7 › Menagerie ›
 *   Menagerie boosts"), else in Raw settings. It goes by its name there ("Growth per mutation"), and is also found by its
 *   key. The Settings page's own stay out (settingsPageEntries), and so do those a page keeps on itself: the page and
 *   what stands on it are found already, and their descriptions are no names.
 *
 * `name` is what the menu calls it ("Never lose HP"), `where` the place it is at, as every entry has it.
 */
export const cheatSearchEntries = (cheats, descriptions, tree = null) => {
    const values = new Set(cheats.map((cheat) => cheat.value));
    // A system's own cheat is found on its page, in its cheats panel (#23): the tab it shows on, else the first page.
    const pageOf = (value) => {
        const row = pageRowOf(value);
        const [worldId, systemName] = row?.key.split(":") ?? [];
        const world = tree?.find((w) => String(w.id) === worldId);
        const system = world?.systems.find((sys) => sys.pages.some((p) => p.system === systemName));
        if (!system) return null;
        const own = system.pages.filter((p) => p.system === systemName);
        const page = own.find((p) => p.tab === row.tab);
        // One of no tab stands on all the system's pages: "World 5 › Hole", not its first page's name.
        const place =
            page || own.length < 2 ? placeOfPage(world, system, page ?? own[0]) : `${world.label} › ${systemName}`;
        return { world, page: page ?? own[0], place };
    };
    // The page that runs `value` itself.
    const pageRun = (value) => {
        if (!isPageCheat(value)) return null;
        for (const world of tree ?? [])
            for (const system of world.systems) {
                const page = system.pages.find((p) => [p.system, p.tab].includes(pageOfCheat(value)));
                if (page) return { world, page, place: placeOfPage(world, system, page) };
            }
        return null;
    };
    // Equal matches list by command, in the game's order: "candy" gives every candy to drop, then to nomore.
    const groups = new Map();
    for (const cheat of cheats)
        if (!groups.has(cheat.value.split(" ")[0])) groups.set(cheat.value.split(" ")[0], groups.size);
    // A value's name as its field suggests it (a shared name carries its code), read once per command.
    const shownNames = new Map();
    const shownName = (command, code) => {
        if (!shownNames.has(command))
            shownNames.set(command, new Map(valuesOf(command, cheats).map((value) => [value.code, value.name])));
        return shownNames.get(command).get(code);
    };
    // A command whose row the list hides ("lvl", "drop": only its values are in it) is found by its row on the Cheats page.
    const hiddenRows = Object.keys(VALUE_COMMANDS)
        .filter((command) => !values.has(command))
        .map((value) => ({ value, one: cheats.find((cheat) => cheat.value.startsWith(`${value} `)) }))
        .filter(({ one }) => one)
        .map(({ value, one }) => ({ value, message: VALUE_COMMANDS[value].label, category: one.category }));
    const entryOf = (cheat) => {
        const value = cheat.value;
        const base = value.split(" ")[0];
        const onPage = pageOf(value);
        const where = onPage?.place ?? `Cheats › ${categoryName(cheat.category || "general")}`;
        const message = cheat.message || "";
        // Its line on its row is searched as well, never shown.
        const line = cheatWordsOf(value)?.line ?? "";
        const about = [message, line].filter(Boolean).join(" ");
        // A suggestion for a command the list only has suggestions of ("drop Copper"); an on/off cheat is its own row,
        // its group's switch or not (#23 took those away).
        const hiddenBase = value.includes(" ") && !values.has(base) && !cheat.toggle;
        // A value of a command that takes one from a list ("spawn rift2", "Rift Slug"), or the command itself: its one
        // row (in the Cheats area or a page's panel), with the value put in its field (#23).
        const valueCommand = VALUE_COMMANDS[value] ? value : valueCommandOf(value);
        if (valueCommand) {
            const { code } = valueOf(valueCommand, cheat);
            const fill = value === valueCommand ? "" : shownName(valueCommand, code);
            return {
                kind: "Cheat",
                group: groups.get(base),
                label: fill || valueCommand,
                name: fill ? saysOf(valueCommand, code, fill) : VALUE_COMMANDS[valueCommand].label,
                where,
                command: value,
                description: fill ? "" : about,
                target: onPage
                    ? { world: onPage.world.id, page: onPage.page.id, cheat: valueCommand, fill }
                    : { view: "CHEATS", cheat: valueCommand, fill },
            };
        }
        const words = Object.keys(OLD_NAMES).filter((old) => OLD_NAMES[old] === value);
        if (onPage && !cheat.needsParam && !hiddenBase) {
            return {
                kind: "Cheat",
                group: groups.get(base),
                label: value,
                where,
                command: value,
                description: about,
                words,
                target: { world: onPage.world.id, page: onPage.page.id, cheat: value },
            };
        }
        // A cheat a page runs itself (an automation, Storage's bags) has no row anywhere: its page is the place.
        const runBy = onPage ?? pageRun(value);
        const target = runBy
            ? { world: runBy.world.id, page: runBy.page.id, ...(onPage && { cheat: pageRowOf(value).cheat }) }
            : { view: "CHEATS", cheat: value };
        if (!cheat.needsParam && !hiddenBase && !runBy) {
            return {
                kind: "Cheat",
                group: groups.get(base),
                label: value,
                where,
                command: value,
                description: about,
                words,
                target,
            };
        }
        const named = hiddenBase && message !== "";
        return {
            kind: "Command",
            group: groups.get(base),
            named,
            label: named ? `${base} · ${message}` : value,
            where: runBy?.place ?? where,
            command: value,
            // A named command already has its message in the label. Its panel line still belongs in search.
            description: named ? line : about,
            target,
        };
    };
    const rowName = (command, cheat) =>
        pageRowOf(command)?.cheat === command ? pageRowOf(command).label : cheatName(cheat ?? { value: command }).label;
    const out = [...cheats.filter((cheat) => !isLeftover(cheat)), ...hiddenRows].map((cheat) => {
        const entry = entryOf(cheat);
        return { name: rowName(cheat.value, cheat), ...entry };
    });
    const byValue = new Map(cheats.map((cheat) => [cheat.value, cheat]));
    const settings = [];
    const lineOf = ({ label, where }) => `${label} ${where}`;
    for (const [key, description] of Object.entries(descriptions)) {
        const at = placeOfSetting(key);
        if (!at || at.settings || at.page) continue;
        const path = key.split(".").slice(1);
        const isInjector = key.startsWith("injectorConfig.");
        // A code-like description ("Map of ..., { 0: ... }", "...; t => t") is named up to its code.
        const label = isInjector
            ? injectorLabel(path[0], description)
            : settingLabel(key, description)
                  .split(/,\s*\{|;/)[0]
                  .trim() || path[path.length - 1];
        const onCheat = at.cheat && pageOf(at.cheat);
        const place = onCheat?.place ?? `Cheats › ${categoryName(byValue.get(at.cheat)?.category || "general")}`;
        const target = onCheat
            ? { world: onCheat.world.id, page: onCheat.page.id }
            : { view: at.cheat ? "CHEATS" : "RAW" };
        const subject = description.match(/^([^:]{1,30}):\s/)?.[1] ?? "";
        const ofCheat = at.cheat && `${place} › ${rowName(at.cheat, byValue.get(at.cheat))}`;
        const { title = "" } = strengthRow(key) ?? {};
        // The heading it stands under is a thing of its own there ("Fountain" of the Hole's).
        const isThing = subject && title.includes(subject) && !`${label} ${ofCheat}`.includes(title);
        settings.push({
            kind: "Setting",
            group: groups.get(path[0]),
            label,
            words: [path[path.length - 1], subject, at.cheat].filter(Boolean),
            where: ofCheat || "Advanced › Raw settings",
            title,
            isThing,
            command: "",
            description,
            target: { ...target, cheat: at.cheat ?? "", setting: key },
        });
    }
    // Of a cheat's settings with one name each ends with its heading too.
    const times = new Map();
    for (const setting of settings) times.set(lineOf(setting), (times.get(lineOf(setting)) ?? 0) + 1);
    for (const { title, isThing, ...setting } of settings) {
        const more = isThing || (title && times.get(lineOf(setting)) > 1);
        out.push(more ? { ...setting, where: `${setting.where} › ${title}` } : setting);
    }
    return out;
};

/** An Account Options slot's quiet note: what it does, an unchecked guess said as one, an unnamed slot as not mapped. */
export const optionNote = (schema) =>
    schema ? (schema.AI ? `Unchecked AI guess. ${schema.description ?? ""}` : schema.description) : "Not mapped yet.";

/**
 * Search entries for Account Options' slots, from the slot list the page names them by (optionsAccountSchema.json,
 * index: { name, description, warning?, AI? }); the game isn't read. Each opens the page searched for its slot alone.
 * `text` is the slot's row as the page's own search reads it, so a hit here is a row the page shows for the same words.
 */
export const optionSearchEntries = (schema) =>
    Object.entries(schema ?? {}).map(([index, slot]) => {
        const label = `#${index} ${slot.name}`;
        const note = optionNote(slot) ?? "";
        return {
            kind: "Option",
            group: Number(index),
            label,
            name: slot.name,
            where: `Advanced › Account Options › #${index}`,
            command: "",
            description: note,
            text: pageWords([label, note, slot.warning ?? ""].join(" ")),
            target: { view: "ACCOUNT_OPTIONS", query: label, slot: Number(index) },
        };
    });

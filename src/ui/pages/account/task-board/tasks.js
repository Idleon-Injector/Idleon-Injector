/**
 * Account - Task Board
 *
 * The game's three screens as tabs (Tasks, Achievements, Merit Shop), for the world picked on the line under the title,
 * like a character on other pages. Tasks: gga.Tasks[0][world] progress and Tasks[1][world] stages done, each up to its
 * stage count (cList.TaskDescriptions). Achievements: gga.AchieveReg, progress or -1 once complete (cList.RegAchieves,
 * in AchieveOrderingz's order), as the game's own pictures (PressPage): a pressed one says what it asks for and gives,
 * and is changed on the right. Merit Shop: gga.Tasks[2] purchases, each up to its max (cList.TaskShopDesc).
 */
import van from "../../../vendor/van-1.6.0.js";
import { WORLDS as MENU_WORLDS, definePage } from "../../../menu/menuModel.js";
import { tabRequest } from "../../../menu/pageRegistry.js";
import { gga, readCList } from "../../../services/api.js";
import { art, artReady, loadArt, NOTHING } from "../../../services/gamePictures.js";
import { toIndexedArray } from "../../../utils/index.js";
import { isSearching, shownBySearch } from "../../../menu/pageSearch.js";
import { PagePicture } from "../../../components/PagePicture.js";
import { EmptyState } from "../../../components/EmptyState.js";
import { ClampedLevelRow } from "../../../components/views/account/ClampedLevelRow.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import {
    bonusText,
    cleanName,
    cleanNameEffect,
    createStaticRowReconciler,
    getOrCreateState,
    joinClasses,
    largeFormatter,
    runBulkSet,
    sentencesOf,
    toInt,
    useWriteStatus,
    writeVerified,
} from "../../../components/views/account/accountShared.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { RowTitles } from "../../../components/views/account/components/AccountRow.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { tabPictures } from "../../../components/views/account/components/GamePicture.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import { PictureRow, ROW_PICTURE } from "../../../components/views/account/components/PictureRow.js";
import {
    paintAt,
    PressAll,
    PressGrid,
    PressHead,
    PressSide,
    PressTile,
    pictureAt,
    usePress,
} from "../../../components/views/account/components/PressPage.js";
import { TabbedList, ToolsTray, toolsPerTab } from "../../../components/views/account/tabShared.js";

const { canvas, div, img, span } = van.tags;

const WORLDS = MENU_WORLDS.filter((world) => typeof world.id === "number").map((world, index) => ({
    id: String(index),
    label: world.label,
    note: world.name,
}));
/** Who keeps each world's task board, in its town and beside the game's own board: the board and all in one picture. */
const KEEPERS = "Grasslands_Gary Desert_Davey Iceland_Irwin Nebula_Neddy Lava_Larry Spirit_Sungmin Wavey_Wayne".split(
    " "
);

const TABS = [
    { id: "tasks", label: "Tasks" },
    { id: "achievements", label: "Achievements" },
    { id: "merit-shop", label: "Merit Shop" },
];
const TASK_LIMIT_PER_WORLD = 8;
const ACHIEVEMENTS_PER_WORLD = 70;
const COMPLETE = -1;
// A number up to 99,999 in full, a bigger one short (392T), as on Cards.
const count = (n) => (Number(n) < 1e5 ? Math.floor(Number(n)).toLocaleString("en-US") : largeFormatter(n));

const buildTaskEntries = (worldIndex, rawProgress, rawCompletions, rawDescriptions) => {
    const progress = toIndexedArray(rawProgress ?? []);
    const completions = toIndexedArray(rawCompletions ?? []);

    return toIndexedArray(rawDescriptions ?? [])
        .slice(0, TASK_LIMIT_PER_WORLD)
        .map((rawDefinition, index) => {
            const definition = toIndexedArray(rawDefinition ?? []);
            const rawName = String(definition[0] ?? "").trim();
            const stageTargets = definition
                .slice(5)
                .filter((target) => target !== null && target !== undefined && String(target).trim() !== "");
            return {
                index,
                rawName: rawName || `Task ${index + 1}`,
                name: cleanNameEffect(rawName, `Task ${index + 1}`),
                path: `Tasks[1][${worldIndex}][${index}]`,
                completed: toInt(completions[index], { min: 0 }),
                maxStages: stageTargets.length,
                progress: progress[index],
                stageTargets,
                asks: String(definition[1] ?? ""),
                // What each stage names in the text's second place ("Defeat 50 Slimes").
                names: String(definition[2] ?? "").split("|"),
            };
        });
};
/** What a task's next stage asks for, its first sentence with the stage's number and name in it. */
const taskAsks = ({ asks, names }, stage, target) =>
    (sentencesOf(asks.replace("{", count(target)).replace("}", names[stage] ?? ""))[0] ?? "").replace(/\.$/, "");

/** A world's achievements in the game's order, by their place in the game's list. */
const resolveAchievementIndexes = (worldIndex, rawOrdering, rawAchievements) => {
    const achievements = toIndexedArray(rawAchievements ?? []);
    const orderings = toIndexedArray(rawOrdering ?? []).map((order) => toIndexedArray(order ?? []));
    const first = worldIndex * ACHIEVEMENTS_PER_WORLD;
    // The game counts them from 0 in each world; its lists end with a 70 or two that stand for nothing. A world without
    // an order while others have one (World 7) has no achievements: the game's list only repeats another world's there.
    if (orderings.some((order) => order.length))
        return [...new Set((orderings[worldIndex] ?? []).map(Number))]
            .filter((place) => place >= 0 && place < ACHIEVEMENTS_PER_WORLD)
            .map((place) => first + place);
    return achievements.slice(first, first + ACHIEVEMENTS_PER_WORLD).map((_, place) => first + place);
};

/** What an achievement asks for, in the game's words without its signs. */
const achievementAsks = (definition) =>
    String(definition[2] ?? "")
        .replace("{", count(definition[1]))
        .replace(/^SECRET_ACHIEVEMENT_-*/, "Secret. ")
        .replace(/_/g, " ")
        .replace(/[^\x20-\x7e]/g, "")
        .replace(/\s*[#^]\s*$/, "")
        .replace(/\s+/g, " ")
        .trim();
/**
 * What it gives: the game splits its lines at "&", and "*" starts a thing of its own ("*STEAM_EXCLUSIVE_&*10_gems",
 * "{5%_Mining_EXP_Bonus_&for_all_characters").
 */
const achievementGives = (raw) => {
    const things = String(raw ?? "")
        .replace(/^\*/, "")
        .split("&*")
        .map((thing) =>
            thing
                .replace(/^\{/, "+")
                .replace(/[&{_]+/g, (signs) => (/[&_]/.test(signs) ? " " : ""))
                .replace(/\s+/g, " ")
                .trim()
                // "2 '1hr time candy'"
                .replace(/^(\d+) '(.+)'$/, "$1x $2")
                .replace(/^'(.+)'$/, "$1")
        )
        .filter(Boolean);
    if (!things.length) return "";
    return things[0] === "STEAM EXCLUSIVE"
        ? `Reward on Steam: ${things.slice(1).join(", ")}`
        : `Reward: ${things.join(", ")}`;
};

const buildAchievementEntries = (worldIndex, rawValues, rawAchievements, rawOrdering) => {
    const values = toIndexedArray(rawValues ?? []);
    const achievements = toIndexedArray(rawAchievements ?? []);

    return resolveAchievementIndexes(worldIndex, rawOrdering, rawAchievements)
        .map((globalIndex) => {
            const definition = toIndexedArray(achievements[globalIndex] ?? []);
            const rawName = String(definition[0] ?? "").trim();
            if (!rawName || rawName === "FILLERZZZ_ACH") return null;

            return {
                name: cleanName(rawName),
                path: `AchieveReg[${globalIndex}]`,
                value: toInt(values[globalIndex], { fallback: 0 }),
                needed: toInt(definition[1], { min: 1 }),
                asks: achievementAsks(definition),
                gives: achievementGives(definition[3]),
                // The game's file: a letter for the world, then its place in it (TaskAchA1), in the world's frame.
                picture: `Ach${"ABCDEFG"[worldIndex]}${globalIndex - worldIndex * ACHIEVEMENTS_PER_WORLD + 1}`,
                frame: FRAMES[worldIndex],
            };
        })
        .filter(Boolean);
};

/*
 * An achievement as the game's screen draws it: its picture (43 px) under its world's frame, whose own file has a shadow
 * below and right of it that a dark page doesn't need.
 */
const FRAMES = WORLDS.map((_, world) => `AchBorder${world + 1}`);
const FRAME_AT = 4;
const FRAMED = 54;
const ICON_AT = { x: 9, y: 10 };
const TILE = 1.5;
const NARROW_TILE = 68 / FRAMED;
/** How big one is on the right, from what the right side gives a small picture. */
const bigScale = (big) => Math.max(2, big - 2);
const achievementAt = ({ picture, frame }, scale) => {
    const [pic, border] = [art.get(`task:${picture}`), art.get(`task:${frame}`)];
    if (!pic || !border) return (void artReady.val, NOTHING);
    return paintAt(`achievement:${picture}`, FRAMED * scale, FRAMED * scale, () => {
        const own = canvas({ width: FRAMED, height: FRAMED });
        const pen = own.getContext("2d");
        const place = ({ image, x, width, height }, left, top) =>
            pen.drawImage(image, x, 0, width, height, left - FRAME_AT, top - FRAME_AT, width, height);
        place(pic, ICON_AT.x, ICON_AT.y);
        place(border, 0, 0);
        return own;
    });
};

// A merit's picture, named by the game's list: one of the Task Board's own (TaskSa1), or an item's.
const meritPicture = (file) =>
    file.startsWith("Task")
        ? { kind: "task", name: file.slice("Task".length) }
        : { kind: "item", name: file === "Blank" ? "" : file };

const getShopDefinitionsForWorld = (rawDefinitions, worldIndex) => {
    const definitionWorlds = toIndexedArray(rawDefinitions ?? []);
    const worldDefinitions = toIndexedArray(definitionWorlds[worldIndex] ?? []);
    const offset = definitionWorlds
        .slice(0, worldIndex)
        .reduce((total, rawWorldDefinitions) => total + toIndexedArray(rawWorldDefinitions ?? []).length, 0);

    return { worldDefinitions, offset };
};

const resolveShopLevel = (rawPurchases, worldIndex, localIndex, globalIndex) => {
    const purchases = toIndexedArray(rawPurchases ?? []);
    const worldPurchases = toIndexedArray(purchases[worldIndex] ?? []);

    if (worldPurchases.length) {
        return {
            path: `Tasks[2][${worldIndex}][${localIndex}]`,
            value: toInt(worldPurchases[localIndex], { min: 0 }),
        };
    }

    return {
        path: `Tasks[2][${globalIndex}]`,
        value: toInt(purchases[globalIndex], { min: 0 }),
    };
};

const buildMeritShopEntries = (worldIndex, rawPurchases, rawDefinitions) => {
    const { worldDefinitions, offset } = getShopDefinitionsForWorld(rawDefinitions, worldIndex);

    return worldDefinitions
        .map((rawDefinition, localIndex) => {
            const definition = toIndexedArray(rawDefinition ?? []);
            // "Descline2" and "_" stand for no second line; the rows the game doesn't sell yet have no text or no price.
            const text = [definition[0], definition[1]]
                .map((line) => String(line ?? "").trim())
                .filter((line) => line && line !== "_" && line !== "Descline2")
                .join("_");
            if (!text || text === "IDK_YET" || definition[6] === "cost") return null;

            const level = resolveShopLevel(rawPurchases, worldIndex, localIndex, offset + localIndex);
            const [says, ...more] = sentencesOf(text);
            return {
                says,
                more: more.join(" "),
                // Both sentences, for the menu's search.
                all: cleanNameEffect(text, `Merit ${localIndex + 1}`),
                name: bonusText(says) || cleanNameEffect(says, `Merit ${localIndex + 1}`),
                perPurchase: Number(definition[11]) || 0,
                // What each purchase brings in turn (the recipe for Amarok Shoes, then Pants).
                turns: String(definition[9] ?? "").split("|"),
                path: level.path,
                value: level.value,
                maxPurchases: toInt(definition[5], { min: 0 }),
                picture: meritPicture(String(definition[10] ?? "Blank")),
            };
        })
        .filter(Boolean);
};
/** What a merit gives with `bought` of it: the game's words with its number, or alone while there is none. */
const meritGives = ({ says, name, perPurchase, turns }, bought) => {
    if (says.includes("}")) {
        const next = turns[bought];
        return says.replace("}", next && next !== "SoldOut" ? next : "gear").replace(/\.$/, "");
    }
    return says.includes("{") && bought > 0 ? bonusText(says, count(bought * perPurchase)) : name;
};

// A task: its stages done, up to how many it has; under its name what the next stage asks for, and how far it is.
// The targets come from a state each read sets, so a kept row shows the game's targets after a Refresh.
const TaskRow = ({ entry, valueState, progressState, targetsState }) =>
    ClampedLevelRow({
        valueState,
        writePath: entry.path,
        max: entry.maxStages,
        renderInfo: () =>
            RowTitles({
                name: entry.name,
                note: () => {
                    const stage = toInt(valueState.val, { min: 0 });
                    const target = targetsState.val[stage];
                    if (target === undefined) return "All stages done";
                    const asks = taskAsks(entry, stage, target);
                    const far = `${count(progressState.val)} of ${count(target)}`;
                    return asks ? `${asks} · ${far}` : far;
                },
            }),
        maxAction: true,
    });

const MeritShopRow = ({ entry, valueState, picture }) => {
    const row = ClampedLevelRow({
        valueState,
        writePath: entry.path,
        max: entry.maxPurchases,
        integerMode: "round",
        renderInfo: () => [
            picture.of(entry.picture.name),
            RowTitles({
                name: () => meritGives(entry, toInt(valueState.val, { min: 0 })),
                note: entry.more || null,
            }),
        ],
        rowClass: picture.rowClass,
        inputProps: { "aria-label": `${entry.name} purchases` },
        maxAction: true,
    });
    // Found by the words without its number too, as the menu's search says it.
    row.setAttribute("data-search", entry.all);
    return row;
};

const TaskBoardTab = () => {
    const { loading, error, run } = useAccountLoad({ label: "Task Board" });
    const world = van.state("0");
    const bulk = useWriteStatus();
    const states = new Map();
    const progress = new Map();
    const targets = new Map();
    const activeId = van.state(TABS[0].id);
    const press = usePress({ want: (names) => loadArt("task", names) });
    const grid = PressGrid();
    // Each tab's things for the picked world: built again when another world is picked, kept across a refresh.
    const lists = new Map(
        TABS.map((tab) => {
            const node = tab.id === "achievements" ? grid : div({ class: "account-page-pane" });
            return [tab.id, { node, reconcile: createStaticRowReconciler(node), entries: [] }];
        })
    );
    const read = van.state(null);
    const picturesOf = tabPictures(activeId);
    const pictures = {
        task: picturesOf("merit-shop", { kind: "task" }),
        item: picturesOf("merit-shop", { kind: "item" }),
    };
    // Whether the game hands the achievements' pictures over; without them their names stand alone.
    const drawn = van.state(false);
    // The frames are asked before the achievements show, so none gains its picture's room later and moves; the pictures
    // themselves follow as they come near the screen.
    const loadPictures = (parts) =>
        Promise.all([
            loadArt("task", FRAMES).then(() => (drawn.val = FRAMES.some((name) => art.get(`task:${name}`)))),
            ...Object.entries(pictures).map(([kind, own]) =>
                own.load(
                    parts["merit-shop"]
                        .map(({ entry }) => entry.picture)
                        .filter((picture) => picture.kind === kind)
                        .map((picture) => picture.name)
                )
            ),
        ]);

    const stateOf = (item) => getOrCreateState(states, item.key);
    const WORDS = { tasks: "task", achievements: "achievement", "merit-shop": "merit upgrade" };
    const word = (tabId, n) => `${WORDS[tabId]}${n === 1 ? "" : "s"}`;
    const worldName = () => WORLDS[Number(world.val)].label;
    const isDone = (item) => Number(stateOf(item).val) === COMPLETE;

    // ---- Achievements ----
    // Why each one's last save failed, for its picture in the grid.
    const failures = new Map();
    const failureOf = (item) => getOrCreateState(failures, item.key, "");
    const achievementTile = ({ entry, ...item }) =>
        PressTile({
            press,
            id: item.key,
            name: entry.name,
            // How far it is, where it takes more than once; the rest is done (clear) or not (dim), which only a screen
            // reader needs in words.
            note: () => {
                if (isDone(item)) return span({ class: "sr-only" }, "Done");
                if (entry.needed === 1) return span({ class: "sr-only" }, "Not done");
                return `${count(stateOf(item).val)} / ${count(entry.needed)}`;
            },
            picture: entry.picture,
            art: () => achievementAt(entry, press.narrow.val ? NARROW_TILE : TILE),
            search: `${entry.asks} ${entry.gives}`,
            failed: () => (failureOf(item).val ? "Not saved" : ""),
            bare: () => !isDone(item),
        });

    // A pressed one: what it asks for and gives. One not done has its number, which completes it at the end (the game
    // keeps -1 for it then), or "Mark as done" where once is enough or the number is there already. A done one has only the way back; the game gives
    // nothing twice for it: its items hang on the Steam achievement's own list, the rest are things it switched on.
    const achievementDetail = (item) => {
        const { entry } = item;
        const value = stateOf(item);
        const once = entry.needed === 1;
        const numberless = () => once || isDone(item) || value.val >= entry.needed;
        let mark = null;
        const row = ClampedLevelRow({
            valueState: {
                get val() {
                    // The number needed means done: one that has it and isn't, hidden then, still saves.
                    return isDone(item) ? entry.needed : Math.min(value.val, entry.needed - 1);
                },
                set val(next) {
                    value.val = next >= entry.needed ? COMPLETE : next;
                },
            },
            write: async (next) => {
                const [was, done] = [isDone(item), next >= entry.needed];
                await writeVerified(entry.path, done ? COMPLETE : next);
                // The field or button the keys were on goes: they go on in what stands there then.
                if (!once && done !== was && row.contains(document.activeElement))
                    requestAnimationFrame(() =>
                        (done ? mark : row.querySelector("input"))?.focus({ preventScroll: true })
                    );
                return next;
            },
            max: entry.needed,
            maxAction: { value: entry.needed, hidden: numberless },
            more: false,
            failure: failureOf(item),
            rowClass: () => joinClasses("press-values", numberless() && "is-numberless"),
            renderInfo: () =>
                PressHead({
                    art: img({ alt: "", src: () => achievementAt(entry, bigScale(press.sizes.val.big)) }),
                    name: entry.name,
                    lines: [entry.asks, entry.gives].filter(Boolean),
                }),
            renderExtraActions: ({ applyValue }) => [
                span({ class: "press-values__label", "aria-hidden": "true" }, "Progress"),
                (mark = ActionButton({
                    label: () => (isDone(item) ? "Mark as not done" : "Mark as done"),
                    variant: "quiet",
                    className: "achievement-mark",
                    buttonProps: { hidden: () => !numberless() },
                    onClick: (e) => {
                        e.preventDefault();
                        void applyValue(isDone(item) ? 0 : entry.needed);
                    },
                })),
            ],
            inputProps: { "aria-label": `${entry.name} progress` },
        });
        return row;
    };

    const partsOf = (data) => {
        const w = Number(world.val);
        return {
            tasks: buildTaskEntries(w, data.progress[w], data.completions[w], data.taskDescriptions[w]).map(
                (entry) => ({ entry, key: entry.path, value: entry.completed, max: entry.maxStages, make: TaskRow })
            ),
            achievements: buildAchievementEntries(w, data.achieveReg, data.achievements, data.ordering).map(
                (entry) => ({ entry, key: entry.path, value: entry.value, max: null, make: achievementTile })
            ),
            "merit-shop": buildMeritShopEntries(w, data.purchases, data.shopDescriptions).map((entry) => ({
                entry,
                key: entry.path,
                value: entry.value,
                max: entry.maxPurchases,
                make: MeritShopRow,
            })),
        };
    };

    const show = () => {
        if (!read.val) return;
        const parts = partsOf(read.val);
        for (const tab of TABS) {
            const list = lists.get(tab.id);
            const items = parts[tab.id];
            for (const item of items) {
                stateOf(item).val = item.value;
                // A task's progress follows a refresh; its row is kept.
                getOrCreateState(progress, item.key).val = item.entry.progress ?? 0;
                getOrCreateState(targets, item.key).val = item.entry.stageTargets ?? [];
            }
            list.reconcile(
                JSON.stringify([
                    world.val,
                    items.map((item) => [item.key, item.entry.name, item.entry.asks, item.max]),
                ]),
                () => {
                    if (tab.id === "achievements") {
                        side.forget();
                        press.close();
                    }
                    list.entries = items.map((item) => ({
                        ...item,
                        row: item.make({
                            ...item,
                            picture: pictures[item.entry.picture?.kind],
                            valueState: stateOf(item),
                            progressState: getOrCreateState(progress, item.key),
                            targetsState: getOrCreateState(targets, item.key),
                        }),
                    }));
                    return list.entries.map(({ row }) => row);
                }
            );
        }
        shows.val++;
    };
    /** Goes up as a world's things are shown. */
    const shows = van.state(0);

    const load = () =>
        run(async () => {
            void loadArt("town", KEEPERS);
            const [
                progress,
                completions,
                purchases,
                achieveReg,
                taskDescriptions,
                shopDescriptions,
                achievements,
                ordering,
            ] = await Promise.all([
                gga("Tasks[0]"),
                gga("Tasks[1]"),
                gga("Tasks[2]"),
                gga("AchieveReg"),
                readCList("TaskDescriptions"),
                readCList("TaskShopDesc"),
                readCList("RegAchieves"),
                readCList("AchieveOrderingz"),
            ]);
            const data = {
                progress: toIndexedArray(progress ?? []),
                completions: toIndexedArray(completions ?? []),
                purchases,
                achieveReg,
                taskDescriptions: toIndexedArray(taskDescriptions ?? []),
                shopDescriptions,
                achievements,
                ordering,
            };
            await loadPictures(partsOf(data));
            void press.again();
            read.val = data;
            show();
        });

    const all = (tabId) => (shows.val, lists.get(tabId).entries);
    const shown = (tabId) => all(tabId).filter(({ row }) => shownBySearch(row));
    // Max all only raises (and brings a value above its max down to it); Complete all only completes: one press each.
    const fill = (tabId, label, target) =>
        ActionButton({
            label,
            status: bulk.status,
            disabled: () => loading.val || shown(tabId).every((item) => Number(stateOf(item).val) === target(item)),
            onClick: (e) => {
                e.preventDefault();
                return bulk.run(() => {
                    const items = shown(tabId);
                    return runBulkSet({
                        entries: items,
                        getTargetValue: target,
                        getValueState: stateOf,
                        getPath: (item) => item.key,
                    }).finally(() => {
                        // One that has its value now is saved, whatever its own last save said.
                        for (const item of items)
                            if (Number(stateOf(item).val) === target(item)) failureOf(item).val = "";
                    });
                });
            },
        });
    const maxFill = (tabId) => () => fill(tabId, "Max all", (item) => item.max);
    const maxAll = (tabId) => () => div({ class: "tabbed-list__tool-group" }, maxFill(tabId)());

    // ---- Achievements with none pressed: the world's at once, or the ones the top bar's search shows. ----
    const unfinished = () => shown("achievements").filter((item) => !isDone(item));
    const firstArt = (i) => {
        const item = shown("achievements")[i];
        return item ? achievementAt(item.entry, bigScale(press.sizes.val.big)) : NOTHING;
    };
    /**
     * The right side of a tab with nothing pressed: all of the world's things, how many are done, and one button.
     * Each tab has it, so the tabs, the worlds and the cheats stay where they are from one to the next.
     */
    const restOf = (tabId, { label, done, doneWord, tool, art = [] }) =>
        div(
            {
                class: () =>
                    joinClasses("press-values press-values--all", !(art.length && shown(tabId).length) && "is-plain"),
                hidden: () => activeId.val !== tabId,
            },
            div({ class: "press-head__art press-stack", "aria-hidden": "true" }, ...art),
            div({ class: "press-values__where" }, () => {
                const items = shown(tabId);
                return items.length
                    ? `${worldName()} · ${items.filter(done).length} of ${items.length} ${doneWord}`
                    : worldName();
            }),
            ToolsTray({
                activeId: van.state(""),
                busy: () => bulk.status.val === "loading",
                toolsLabel: label,
                tools: () => [tool(), span({ class: "press-values__line", "data-undo-line": "" })],
            }).node
        );
    const counted = (tabId, n) => {
        const what = word(tabId, n);
        if (isSearching()) return `${n} matching ${what}`;
        return n ? `All ${n} ${what}` : `No ${what}`;
    };
    const rest = div(
        { class: "task-board-rest" },
        restOf("achievements", {
            label: () => {
                const items = shown("achievements").length;
                const n = unfinished().length;
                if (!items) return counted("achievements", 0);
                if (!n) return `Every ${isSearching() ? "matching " : ""}achievement is done`;
                const what = `unfinished ${word("achievements", n)}`;
                return isSearching() ? `${n} matching ${what}` : `All ${n} ${what}`;
            },
            done: isDone,
            doneWord: "done",
            tool: () => fill("achievements", "Complete all", () => COMPLETE),
            art: [2, 1, 0].map((i) =>
                img({ alt: "", hidden: () => !shown("achievements")[i], src: () => firstArt(i) })
            ),
        }),
        ...["tasks", "merit-shop"].map((tabId) =>
            restOf(tabId, {
                label: () => counted(tabId, shown(tabId).length),
                done: (item) => Number(stateOf(item).val) >= item.max,
                doneWord: tabId === "tasks" ? "done" : "at max",
                tool: maxFill(tabId),
            })
        )
    );

    // The world: who keeps its board, always there under the title (PictureRow). As big as the game draws them, so all
    // have one scale; where the game doesn't hand one over, the world's portal.
    const keepers = WORLDS.map(({ label }, i) => {
        const key = `town:${KEEPERS[i]}`;
        const picture = van.derive(() => (void artReady.val, art.get(key)));
        return span({ class: "task-board-keeper" }, () => {
            const pic = picture.val;
            if (pic === null) return PagePicture(label, ROW_PICTURE.size);
            if (!pic) return span();
            const { width, height } = pic;
            return img({ alt: "", width, height, src: pictureAt(key, width, height) });
        });
    });
    const worldPicker = PictureRow({
        name: "World",
        className: "task-board-worlds",
        options: () => WORLDS.map(({ id, label, note }, i) => ({ id, label, note, art: keepers[i] })),
        picked: () => world.val,
        // The world's rows at once, then the game read again: a value saved since the last read shows what landed.
        onPick: (id) => {
            world.val = id;
            show();
            void load();
        },
        busy: () => loading.val,
    });
    // A task found by the menu's search: its world, with its tab, read again like a picked one once the page has read.
    // The rows are built outside the derive, which would follow what they read.
    van.derive(() => {
        const asked = tabRequest.val;
        if (asked?.page !== "account.taskboard" || !asked.pick) return;
        world.val = asked.pick;
        void Promise.resolve().then(() => {
            show();
            if (read.rawVal) void load();
        });
    });
    const contents = {
        achievements: div(
            { class: "press-part" },
            div(
                { class: "press-line", hidden: () => !press.sheet.val || !all("achievements").length },
                PressAll(press, () => {
                    const n = shown("achievements").length;
                    return `Change all ${n} ${word("achievements", n)}`;
                })
            ),
            grid,
            () =>
                read.val && !all("achievements").length
                    ? EmptyState({ title: `${worldName()} has no achievements yet` })
                    : span({ hidden: true })
        ),
    };
    const list = TabbedList({
        name: "Task Board",
        page: "account.taskboard",
        activeId,
        busy: () => bulk.status.val === "loading",
        onTab: press.close,
        tabs: TABS.map((tab) => ({ ...tab, content: contents[tab.id] ?? lists.get(tab.id).node })),
        // Over the rows only where there is no right side to hold them.
        toolsOn: (tabId) => tabId !== "achievements" && press.sheet.val,
        tools: toolsPerTab({ tasks: maxAll("tasks"), "merit-shop": maxAll("merit-shop") }),
        toolsLabel: (activeId) => {
            const n = shown(activeId.val).length;
            return `${counted(activeId.val, n)} in ${worldName()}`;
        },
    });
    const side = PressSide({
        press,
        list,
        name: "Achievement",
        rest,
        detail: (id) => achievementDetail(all("achievements").find((item) => item.key === id)),
        on: () =>
            press.sheet.val ? activeId.val === "achievements" && all("achievements").length > 0 : Boolean(read.val),
    });

    load();
    // Only the player's own Refresh takes back what failed: a refused undo reads the page too, and its reason stays.
    const refresh = () => {
        for (const failure of failures.values()) failure.val = "";
        return load();
    };

    return PersistentAccountListPage({
        rootClass: "tab-container scroll-container press-page task-board-page",
        title: "Task Board",
        description: "Each world's tasks, achievements and merit shop.",
        actions: RefreshButton({
            onRefresh: refresh,
            disabled: () => loading.val || bulk.status.val === "loading",
        }),
        toolbar: worldPicker,
        state: { loading, error },
        loadingText: "Reading the task board",
        errorTitle: "Couldn't read the task board",
        initialWrapperClass: "account-list",
        body: div(
            { class: () => `account-list account-list--tabbed task-board${drawn.val ? "" : " no-pictures"}` },
            list,
            side
        ),
    });
};

// Its lines, for the menu's search, each with the world it is shown in.
const lines = async () => {
    const [tasks, achievements, ordering, merits] = await Promise.all([
        readCList("TaskDescriptions"),
        readCList("RegAchieves"),
        readCList("AchieveOrderingz"),
        readCList("TaskShopDesc"),
    ]);
    const lines = (tab, world, entries) => entries.map(({ name }) => [name, "", tab, world]);
    return WORLDS.flatMap(({ id }, w) => [
        ...lines("tasks", id, buildTaskEntries(w, [], [], toIndexedArray(tasks ?? [])[w])),
        ...lines("achievements", id, buildAchievementEntries(w, [], achievements, ordering)),
        ...buildMeritShopEntries(w, [], merits).map(({ all }) => [all, "", "merit-shop", id]),
    ]);
};

export default definePage({
    id: "account.taskboard",
    world: "account",
    system: "Task Board",
    description: "Each world's tasks, achievements and merit shop purchases.",
    keywords: ["Tasks", "Achievements", "Merits", "Merit Shop"],
    tabs: TABS.map((tab) => ({ id: tab.id, label: tab.label })),
    lines,
    component: TaskBoardTab,
});

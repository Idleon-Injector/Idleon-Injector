/**
 * Account - Task Board
 *
 * The game's three screens as tabs (Tasks, Achievements, Merit Shop), for the world picked on the line under the title,
 * like a character on other pages, each as the game's own pictures (PressPage): a pressed one says what it asks for and
 * gives, and is changed on the right. Tasks: gga.Tasks[0][world] progress and Tasks[1][world] stages done, each with the
 * badge of its stage (cList.TaskDescriptions). Achievements: gga.AchieveReg, progress or -1 once complete
 * (cList.RegAchieves, in AchieveOrderingz's order). Merit Shop: gga.Tasks[2] purchases, each up to its max
 * (cList.TaskShopDesc).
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
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import { PictureRow, ROW_PICTURE } from "../../../components/views/account/components/PictureRow.js";
import {
    bigBox,
    paintAt,
    PressAll,
    PressGrid,
    PressHead,
    PressSide,
    PressTile,
    pictureAt,
    pictureIn,
    stackBox,
    usePress,
} from "../../../components/views/account/components/PressPage.js";
import { TabbedList, ToolsTray } from "../../../components/views/account/tabShared.js";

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
// The game's badges go from no stage to ten (TaskRank0.png to TaskRank10.png).
const STAGES = 10;
const BADGES = Array.from({ length: STAGES + 1 }, (_, stage) => `Rank${stage}`);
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
            const [asks, names] = [String(definition[1] ?? ""), String(definition[2] ?? "").split("|")];
            const stageTargets = definition
                .slice(5)
                .filter((target) => target !== null && target !== undefined && String(target).trim() !== "");
            return {
                index,
                rawName: rawName || `Task ${index + 1}`,
                name: cleanNameEffect(rawName, `Task ${index + 1}`),
                path: `Tasks[1][${worldIndex}][${index}]`,
                // As many as the game's list has: ten, but nine for World 1's Achievement Hunter, whose row lacks a field
                // before them. A save above that (free tasks went one on) is done, as far as this page goes.
                completed: Math.min(toInt(completions[index], { min: 0 }), stageTargets.length),
                maxStages: stageTargets.length,
                progress: progress[index],
                stageTargets,
                asks,
                // What each stage names in the text's second place ("Defeat 50 Slimes").
                names,
                // What the top bar's search finds it by: what it asks for, with everything its stages name.
                all: [
                    sentencesOf(asks.replace(/[{}]/g, " "))[0] ?? "",
                    ...(asks.includes("}") ? names.map((name) => cleanName(name)) : []),
                ].join(" "),
            };
        });
};
/** What the stage after `stage` asks for, or the last one once they are done: its first sentence, with number and name. */
const taskAsks = ({ asks, names, stageTargets }, stage) => {
    const at = Math.min(stage, stageTargets.length - 1);
    if (at < 0) return "";
    return sentencesOf(asks.replace("{", count(stageTargets[at])).replace("}", names[at] ?? ""))[0] ?? "";
};
/** How far it is. */
const taskStands = ({ stageTargets, maxStages, progress }, stage) => {
    if (stage >= maxStages) return `All ${maxStages} stages done`;
    return `${count(progress ?? 0)} of ${count(stageTargets[stage])}`;
};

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
const meritPicture = (file) => (file.startsWith("Task") ? `task:${file.slice("Task".length)}` : `item:${file}`);

/** The merits' names, as the game has only sentences for them: by their pictures. A new one shows its sentence. */
const MERITS = {
    "task:Sa1": "Inventory Bags",
    "task:Sa2": "Faster respawn",
    "task:Sb5": "Lowest level EXP",
    "task:Sbb1": "Goblet of Hemoglobin",
    "task:Sb4": "Boss Keys",
    "item:SmithingRecipes1": "Amarok recipes",
    "item:TalentBook1": "Star Talents",
    "task:Sb3": "Obol drops",
    "task:Sb2": "Faster respawn",
    "task:Sa3": "AFK gains",
    "task:Sb1": "Convert Better Darnit",
    "task:Sa4": "Boss gems",
    "item:SmithingRecipes2": "Efaunt recipes",
    "task:Sbb2": "Arcade balls",
    "task:Sc1": "Build & Food Slots",
    "task:Sc2": "Faster respawn",
    "task:Sc3": "Talent book level",
    "task:Sc5": "Telekinetic Storage",
    "task:Sc4": "Printer sample size",
    "item:SmithingRecipes3": "Chizoar recipes",
    "task:Sc6": "Refinery salt costs",
    "task:Sbd2": "Daily crystal mobs",
    "task:Sbd1": "Faster respawn",
    "task:Sbd4": "Egg capacity",
    "task:Sbd5": "Spice Spillage",
    "task:Sbd3": "Lab range",
    "item:SmithingRecipes4": "Troll recipes",
    "task:Sbd6": "No Bubble Left Behind",
    "item:TalentPoint4": "Talent points, tab 4",
    "task:Se1": "Faster respawn",
    "task:Se2": "Loot Pile space",
    "task:Se4": "Stat Overload",
    "task:Se3": "World 5 skill EXP",
    "item:SmithingRecipes5": "Kattle recipes",
    "task:Se5": "Atom upgrade costs",
    "item:TalentPoint5": "Talent points, tab 5",
    "task:Sz1": "Faster respawn",
    "task:Sz2": "Farming EXP & OG",
    "task:Sz3": "Jade gain",
    "task:Sz4": "Winner's Bonuses",
    "item:SmithingRecipes6": "Emperor recipes",
    "task:sy1": "Spelunking POW",
    "task:sy2": "Faster respawn",
    "task:sy3": "Max Stamina",
    "task:sy4": "Research PTS",
    "task:sy5": "Minehead currency",
    "item:SmithingRecipes7": "Nautilus recipes",
};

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
            const picture = meritPicture(String(definition[10] ?? "Blank"));
            const bonus = bonusText(says) || cleanNameEffect(says, `Merit ${localIndex + 1}`);
            return {
                says,
                more: more.join(" "),
                // Both sentences, for the menu's search.
                all: cleanNameEffect(text, `Merit ${localIndex + 1}`),
                name: MERITS[picture] ?? bonus,
                bonus,
                perPurchase: Number(definition[11]) || 0,
                // What each purchase brings in turn (the recipe for Amarok Shoes, then Pants).
                turns: String(definition[9] ?? "").split("|"),
                path: level.path,
                value: level.value,
                maxPurchases: toInt(definition[5], { min: 0 }),
                picture,
            };
        })
        .filter(Boolean);
};
/** What a merit gives with `bought` of it: the game's words with its number, or alone while there is none. */
const meritGives = ({ says, bonus, perPurchase, turns }, bought) => {
    if (says.includes("}")) {
        const next = turns[bought];
        return says.replace("}", next && next !== "SoldOut" ? next : "gear").replace(/\.$/, "");
    }
    return says.includes("{") && bought > 0 ? bonusText(says, count(bought * perPurchase)) : bonus;
};

/** A task's or merit's room in the grid (px), and where the window is small. */
const BOX = [96, 96];
const SMALL_BOX = [72, 72];
/** A badge is wide and flat: where the right side is narrow it leaves its words more room. */
const badgeBox = (press) => {
    const [width, height] = bigBox(press);
    return [width > 130 ? width : 96, height];
};

const TaskBoardTab = () => {
    const { loading, error, run } = useAccountLoad({ label: "Task Board" });
    const world = van.state("0");
    const bulk = useWriteStatus();
    const states = new Map();
    // What the last read says of each task or merit: a kept one follows it.
    const infos = new Map();
    const activeId = van.state(TABS[0].id);
    // A tile's picture is named with its kind ("task:AchA1", "item:SmithingRecipes1").
    const press = usePress({
        want: (keys) => {
            const byKind = {};
            for (const key of keys) {
                const [kind, name] = key.split(":");
                (byKind[kind] ??= []).push(name);
            }
            return Promise.all(Object.entries(byKind).map(([kind, names]) => loadArt(kind, names)));
        },
    });
    // Each tab's things for the picked world: built again when another world is picked, kept across a refresh.
    const lists = new Map(TABS.map(({ id }) => [id, { grid: PressGrid({ className: `is-${id}` }), entries: [] }]));
    const read = van.state(null);
    // Whether the game hands its pictures over; without them the names stand alone.
    const drawn = van.state(false);
    // The frames and the badges are asked before anything shows, so none gains its picture's room later and moves; the
    // other pictures follow as they come near the screen.
    const loadPictures = () =>
        loadArt("task", [...FRAMES, ...BADGES]).then(
            () => (drawn.val = [...FRAMES, ...BADGES].some((name) => art.get(`task:${name}`)))
        );

    const stateOf = (item) => getOrCreateState(states, item.key);
    const WORDS = { tasks: "task", achievements: "achievement", "merit-shop": "merit upgrade" };
    const word = (tabId, n) => `${WORDS[tabId]}${n === 1 ? "" : "s"}`;
    const worldName = () => WORLDS[Number(world.val)].label;
    const isDone = (item) => Number(stateOf(item).val) === COMPLETE;
    // Why each one's last save failed, for its picture in the grid.
    const failures = new Map();
    const failureOf = (item) => getOrCreateState(failures, item.key, "");

    // ---- Tasks and the Merit Shop: a number up to its max. ----
    const infoOf = (item) => getOrCreateState(infos, item.key).val;
    const countOf = (item) => toInt(stateOf(item).val, { min: 0 });
    // A task's badge is the one of its stage.
    const pictureOf = (item) =>
        item.tab === "tasks" ? `task:${BADGES[Math.min(STAGES, countOf(item))]}` : item.entry.picture;
    const countTile = (item) =>
        PressTile({
            press,
            id: item.key,
            name: item.entry.name,
            note: () => `${count(countOf(item))} / ${item.max}`,
            picture: item.entry.picture,
            art: () => pictureIn(pictureOf(item), press.sheet.val ? SMALL_BOX : BOX),
            search: item.entry.all,
            failed: () => (failureOf(item).val ? "Not saved" : ""),
            // A task without a stage has a badge of its own.
            bare: () => item.tab !== "tasks" && countOf(item) === 0,
        });
    const countDetail = (item) => {
        const { entry, tab } = item;
        return ClampedLevelRow({
            valueState: stateOf(item),
            writePath: item.key,
            max: item.max,
            integerMode: "round",
            maxAction: true,
            more: false,
            failure: failureOf(item),
            rowClass: joinClasses("press-values press-boxed", tab === "tasks" && "is-task"),
            renderInfo: () =>
                PressHead({
                    art: img({
                        alt: "",
                        src: () => pictureIn(pictureOf(item), (tab === "tasks" ? badgeBox : bigBox)(press)),
                    }),
                    name: entry.name,
                    lines:
                        tab === "tasks"
                            ? [
                                  () => taskAsks(infoOf(item), countOf(item)),
                                  () => taskStands(infoOf(item), countOf(item)),
                              ]
                            : [() => meritGives(infoOf(item), countOf(item)), ...(entry.more ? [entry.more] : [])],
                }),
            renderExtraActions: () =>
                span({ class: "press-values__label", "aria-hidden": "true" }, tab === "tasks" ? "Stage" : "Bought"),
            inputProps: { "aria-label": `${entry.name} ${tab === "tasks" ? "stage" : "purchases"}` },
        });
    };

    // ---- Achievements ----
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
            picture: `task:${entry.picture}`,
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
            rowClass: () => joinClasses("press-values is-framed", numberless() && "is-numberless"),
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
        const part = (tab, entries, own) => entries.map((entry) => ({ tab, entry, key: entry.path, ...own(entry) }));
        return {
            tasks: part(
                "tasks",
                buildTaskEntries(w, data.progress[w], data.completions[w], data.taskDescriptions[w]),
                (entry) => ({ value: entry.completed, max: entry.maxStages })
            ),
            achievements: part(
                "achievements",
                buildAchievementEntries(w, data.achieveReg, data.achievements, data.ordering),
                (entry) => ({ value: entry.value })
            ),
            "merit-shop": part(
                "merit-shop",
                buildMeritShopEntries(w, data.purchases, data.shopDescriptions),
                (entry) => ({ value: entry.value, max: entry.maxPurchases })
            ),
        };
    };

    let signature = "";
    const show = () => {
        if (!read.val) return;
        const parts = partsOf(read.val);
        for (const item of Object.values(parts).flat()) {
            stateOf(item).val = item.value;
            getOrCreateState(infos, item.key).val = item.entry;
        }
        const now = JSON.stringify(
            Object.values(parts).map((items) =>
                items.map(({ key, max, entry }) => [key, max, entry.name, entry.asks ?? entry.all])
            )
        );
        if (now !== signature) {
            signature = now;
            side.forget();
            press.close();
            for (const [tab, list] of lists) {
                list.entries = parts[tab].map((item) => ({
                    ...item,
                    row: tab === "achievements" ? achievementTile(item) : countTile(item),
                }));
                list.grid.replaceChildren(...list.entries.map(({ row }) => row));
            }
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
            await loadPictures();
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
    const maxAll = (tabId) => fill(tabId, "Max all", (item) => item.max);

    // ---- None pressed: the world's things at once, or the ones the top bar's search shows. ----
    const unfinished = () => shown("achievements").filter((item) => !isDone(item));
    const stackedArt = (tabId, i) => {
        const item = shown(tabId)[i];
        if (!item) return NOTHING;
        return tabId === "achievements"
            ? achievementAt(item.entry, bigScale(press.sizes.val.big))
            : pictureIn(pictureOf(item), stackBox(press));
    };
    /**
     * The right side of a tab with nothing pressed: all of the world's things, how many are done, and one button.
     * Each tab has it, so the tabs, the worlds and the cheats stay where they are from one to the next.
     */
    const restOf = (tabId, { label, done, doneWord, tool }) =>
        div(
            {
                class: () =>
                    joinClasses(
                        "press-values press-values--all",
                        tabId === "achievements" ? "is-framed" : "press-boxed",
                        !shown(tabId).length && "is-plain"
                    ),
                hidden: () => activeId.val !== tabId,
            },
            div(
                { class: "press-head__art press-stack", "aria-hidden": "true" },
                ...[2, 1, 0].map((i) =>
                    img({ alt: "", hidden: () => !shown(tabId)[i], src: () => stackedArt(tabId, i) })
                )
            ),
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
        }),
        ...["tasks", "merit-shop"].map((tabId) =>
            restOf(tabId, {
                label: () => counted(tabId, shown(tabId).length),
                done: (item) => Number(stateOf(item).val) >= item.max,
                doneWord: tabId === "tasks" ? "done" : "maxed",
                tool: () => maxAll(tabId),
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
    const contentOf = (tabId) =>
        div(
            { class: "press-part" },
            div(
                { class: "press-line", hidden: () => !press.sheet.val || !all(tabId).length },
                PressAll(press, () => {
                    const n = shown(tabId).length;
                    return `Change all ${n} ${word(tabId, n)}`;
                })
            ),
            lists.get(tabId).grid,
            () =>
                read.val && !all(tabId).length
                    ? EmptyState({ title: `${worldName()} has no ${word(tabId, 2)} yet` })
                    : span({ hidden: true })
        );
    const list = TabbedList({
        name: "Task Board",
        page: "account.taskboard",
        activeId,
        busy: () => bulk.status.val === "loading",
        onTab: press.close,
        tabs: TABS.map((tab) => ({ ...tab, content: contentOf(tab.id) })),
    });
    const side = PressSide({
        press,
        list,
        name: () => {
            const what = word(activeId.val, 1);
            return what[0].toUpperCase() + what.slice(1);
        },
        rest,
        detail: (id) => {
            const item = TABS.flatMap((tab) => all(tab.id)).find(({ key }) => key === id);
            return item.tab === "achievements" ? achievementDetail(item) : countDetail(item);
        },
        on: () => (press.sheet.val ? all(activeId.val).length > 0 : Boolean(read.val)),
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
        ...buildMeritShopEntries(w, [], merits).map(({ name, all }) => [name, all, "merit-shop", id]),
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

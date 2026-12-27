/**
 * Account - Player: Wardrobe (#101, ported from VoidKitten's #2)
 *
 * Loadouts as goals: the predefined ones for the class of the character in play, each a picture with how much it raises
 * the stat it is for, and the player's own under them. The pressed one shows on the right (PressPage): what gets better
 * and worse, Equip, and the parts it changes, each left out with a press (cheatConfig.wide.wardrobe.parts). See every
 * slot puts its slots where the goals were.
 *
 * Equip asks at its button (it replaces items), then saves the plan through writeManyVerified, so it is in the change
 * log and Undo puts it back; with it go the stat update (`wide wardrobestats`) and the size of the food stacks, which
 * the injector does once the gear landed, so they don't wait for this page. The plan is read again first; a game that changed since shows the new one instead. Make it perfect rebuilds the
 * gear in play the same way: its writes, the stat update, then the food stacks.
 *
 * The goals show at once; their gains come one short read each (`wardrobe gain`), with the game running on in between.
 *
 * Saved loadouts and the largest golden food stack per character are cheatConfig.wide.wardrobe, saved to
 * config.custom.js and the session from a fresh read, as the Pets page saves its pets.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { executeCheatAction, fetchConfig, readAnswer, readComputed, saveConfigPart } from "../../../services/api.js";
import { currentPlace, reloadPlace } from "../../../services/changeLog.js";
import { art, artReady, loadArt, NOTHING } from "../../../services/gamePictures.js";
import { announce, useSaid } from "../../../components/inPlace.js";
import { searchHits } from "../../../menu/pageSearch.js";
import { saveFailureReason } from "../../../components/views/account/autoSave.js";
import { formatNumber } from "../../../utils/numberFormat.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import {
    buildNodes,
    CHARACTER_CHANGED,
    getOrCreateState,
    joinClasses,
    useWriteStatus,
    writeManyVerified,
} from "../../../components/views/account/accountShared.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { ToolsTray } from "../../../components/views/account/tabShared.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import {
    paintAt,
    PressChoices,
    PressGrid,
    PressHead,
    PressSide,
    PressTile,
    usePress,
} from "../../../components/views/account/components/PressPage.js";
import { readCanvas } from "../../../utils/index.js";

const { b, button, div, h2, h3, img, input, p, span } = van.tags;

const STATS_CHEAT = "wide wardrobestats";
const MAX_SAVED = 100;
/** The game's pause between two gains, in ms. */
const PAUSE = 60;

/** Each predefined loadout's picture of the game, in the grid's order. One without a picture here gets its class's. */
const PICTURES = {
    "rare-drops": "vault:33",
    bossdps: "vault:22",
    "combat-damage": "vault:58",
    activeexp: "item:ExpBalloon3",
    afkexp: "vault:39",
    afkfightgmushdb: "mob:caveB",
    "combat-crystal": "card:A14",
    crystaldkrg: "card:B13",
    moneydkrg: "vault:2",
    candyclickingmonstermatsdb: "item:Timecandy5",
    dkrgfrogs: "mob:caveB",
    vmangmush: "mob:caveB",
    vmanportal: "town:green",
    "masterclass-arcane": "class:40",
    "masterclass-windwalker-dust": "compass:22",
    "masterclass-windwalker-fire": "item:EquipmentBowsTempest2",
    "masterclass-windwalker-wind": "item:EquipmentBowsTempest3",
    "masterclass-windwalker-grass": "item:EquipmentBowsTempest4",
    "masterclass-windwalker-ice": "item:EquipmentBowsTempest1",
    "skill-mining-eff": "item:EquipmentTools16",
    "skill-chopping-eff": "item:EquipmentToolsHatchet13",
    "skill-fishing-eff": "item:FishingRod13",
    "skill-catching-eff": "item:CatchingNet13",
    "skill-trapping-eff": "item:TrapBoxSet11",
    "skill-lab-eff": "class:53",
    "skill-spelunk-eff": "class:60",
    miningwarrior: "item:Copper",
    choppingmage: "item:OakTree",
    fishingwarrior: "item:Fish1",
    catchingranger: "item:Bug2",
    trappingefficiencybm: "item:Critter1",
    "skill-mining-exp": "class:42",
    "skill-chopping-exp": "class:44",
    "skill-fishing-exp": "class:45",
    "skill-catching-exp": "class:47",
    "skill-trapping-exp": "class:48",
    "skill-lab-exp": "class:53",
    "skill-spelunk-exp": "class:60",
    lab: "class:53",
    ladle: "item:Ladle",
    trappingxpvman: "class:4",
};
const ORDER = Object.keys(PICTURES);
/** The tiles that aren't loadouts: what the character wears now, made perfect or saved. */
const PERFECT = "own:perfect";
const SAVE = "own:save";
const WORN = [
    { key: PERFECT, label: "Make it perfect", note: "Best rolls", search: "Perfect equipped", picture: "vault:53" },
    { key: SAVE, label: "Save as a set", note: "Your own", search: "Add loadout", picture: "item:Quest93" },
];

/**
 * A loadout's parts in the game's order: the word on its picture, its heading among the slots, its pictures' kind, and
 * the picture of a part the loadout has nothing of.
 */
const PARTS = {
    gear: { label: "Gear", title: "Gear", kind: "item", face: "EquipmentHats123" },
    tools: { label: "Tools", title: "Tools", kind: "item", face: "EquipmentTools16" },
    food: { label: "Food", title: "Food", kind: "item", face: "FoodG12" },
    prayers: { label: "Prayers", title: "Prayers", kind: "prayer", face: "4" },
    chips: { label: "Chips", title: "Lab chips", kind: "chip", face: "21" },
    cards: { label: "Cards", title: "Cards", kind: "card", face: "H13" },
    obols: { label: "Obols", title: "Obols", kind: "item", face: "ObolEmp" },
};
const PART_IDS = Object.keys(PARTS);
const SLOTS = {
    gear: [
        "Helmet",
        "Weapon",
        "Shirt",
        "Pendant",
        "Pants",
        "Ring 1",
        "Shoes",
        "Ring 2",
        "Premium hat",
        "Keychain 1",
        "Trophy",
        "Keychain 2",
        "Cape",
        "Chat ring",
        "Nametag",
        "Outfit",
    ],
    tools: ["Pickaxe", "Hatchet", "Fishing rod", "Catching net", "Trap", "Worship skull", "DNA gun"],
};
/**
 * What History says of one of a run's writes: the slot, with what went in it; an item's stats and stack only go along
 * with it, and stand for themselves where the item stays.
 */
const saysWorn = (path, writes) => {
    const [, kind, group, slot] = /Equipment(Order|Map|Quantity)\[(\d)\]\[(\d+)\]/.exec(path) ?? [];
    if (!kind) return /ObolEquippedMap/.test(path) ? { beside: true } : undefined;
    const order = path.replace(/Equipment(Map|Quantity)/, "EquipmentOrder").replace(/\.h$/, "");
    if (kind !== "Order" && writes.some((write) => write.path === order)) return { beside: true };
    return { name: [SLOTS.gear, SLOTS.tools][group]?.[slot] ?? `Food slot ${Number(slot) + 1}` };
};
/** What an own loadout shows of its gear: the first of these its neighbours don't show yet (helmet, weapon, shirt, …). */
const FACES = [0, 1, 2, 15, 3, 4, 6, 5, 9, 13];
/** Items the loadout leaves as they are. */
const KEPT = /^(Keep|Keep current item|Locked - unchanged)$/;

const NOT_COMPARED = "Couldn't compare. Refresh to try again.";
const lower = (text) => text.charAt(0).toLowerCase() + text.slice(1);
const upper = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const listOf = (words) =>
    words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
const counted = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// How far a stat moves: +2.4%, +180%, x12.5 once it is ten times as much; its new value where it was nothing.
const change = ({ before, after, unit = "" }) => {
    if (!(before > 0)) return `${formatNumber(after)}${unit}`;
    const ratio = after / before;
    if (ratio >= 10) return `x${formatNumber(ratio >= 100 ? Math.round(ratio) : ratio)}`;
    const percent = (ratio - 1) * 100;
    const shown = Math.round(percent * (Math.abs(percent) >= 10 ? 1 : 10)) / (Math.abs(percent) >= 10 ? 1 : 10);
    return `${shown > 0 ? "+" : ""}${shown}%`.replace("-", "−");
};
const moved = (stat) =>
    Boolean(stat) &&
    Number.isFinite(stat.before) &&
    Number.isFinite(stat.after) &&
    (stat.before > 0 ? Math.abs(stat.after / stat.before - 1) >= 0.001 : stat.after !== stat.before);
const isUp = ({ before, after }) => after > before;
const size = ({ before, after }) => (before > 0 && after > 0 ? Math.abs(Math.log(after / before)) : Infinity);

/** The room a tile's picture has, on a wide page and on a phone's four to a line; a slot's; a part's. */
const TILE = { wide: 84, small: 72 };
const SLOT = { wide: 72, small: 64 };
const PART = 42;
/** The pressed one's picture: 150, 120 or 90 px, by the right side's room (PressSide's sizes). */
const HEAD_STEP = 30;

/**
 * A picture of the game in the middle of a square of `room` px, as big as fits in half steps of its own pixels, up to
 * `most` times: the goals' pictures come from all over the game, in every shape. `at`: how big the square is drawn.
 */
const squareOf = (key, room, most, at = room) => {
    const pic = art.get(key);
    if (!pic) return (void artReady.val, NOTHING);
    // Items and prayers come at twice their pixels.
    const own = pic.width >= 72 && pic.width === pic.height ? 2 : 1;
    const [width, height] = [pic.width / own, pic.height / own];
    const fits = Math.floor((room / Math.max(width, height)) * 2) / 2;
    const scale = Math.min(most, fits || room / Math.max(width, height));
    const side = Math.round(room / scale);
    return paintAt(`${key}|square${room}`, at, at, () => {
        const out = readCanvas(side, side, "source");
        const to = out.getContext("2d");
        to.imageSmoothingEnabled = false;
        const [x, y] = [Math.floor((side - width) / 2), Math.floor((side - height) / 2)];
        to.drawImage(pic.image, pic.x, 0, pic.width, pic.height, x, y, width, height);
        return out;
    });
};

const loadPictures = async (keys) => {
    const kinds = new Map();
    for (const key of keys) {
        const at = key.indexOf(":");
        const kind = key.slice(0, at);
        kinds.set(kind, [...(kinds.get(kind) ?? []), key.slice(at + 1)]);
    }
    await Promise.all([...kinds].map(([kind, names]) => loadArt(kind, names)));
};
/** The picture of each slot of a plan's section, "" for a slot without one. */
const picturesOf = ({ part, pictures = [] }) => pictures.map((name) => (name ? `${PARTS[part].kind}:${name}` : ""));
// A tool whose failure the page says itself, on the line at its button (`onError`): the tray doesn't keep it as that
// tool's failure too, which would cover what another tool says next.
const sayingItsOwn = (write) => ({
    ...write,
    run: (task, { onError } = {}) =>
        write.run(async () => {
            try {
                return await task();
            } catch (caught) {
                onError?.(caught);
                return { cancelled: true };
            }
        }),
});

const WardrobePage = () => {
    const { loading, error, run: runLoad } = useAccountLoad({ label: "Wardrobe" });
    const equipWrite = sayingItsOwn(useWriteStatus());
    const deleteWrite = sayingItsOwn(useWriteStatus());
    const saveWrite = sayingItsOwn(useWriteStatus());
    const perfectWrite = sayingItsOwn(useWriteStatus());
    const status = van.state(null);
    const saved = van.state([]);
    /** What the grid shows, in its order: the class's loadouts, then the player's own (`saved`: the loadout itself). */
    const goals = van.state([]);
    /** The parts Equip changes: one set to false is kept as worn. `flipped`: those whose save is still on its way. */
    const parts = van.state({});
    const flipped = van.state({});
    const flips = van.state(0);
    const name = van.state("");
    let goldenFood = {};
    /**
     * Goes up when what is worn, or what a loadout changes, may be different: every gain and plan read before it is of
     * the old one. They stay on screen until the new ones are in, but Equip waits for its own.
     */
    const round = van.state(1);
    const gains = new Map(); // id -> { round, changes, worn, label, before, after }
    const plans = new Map(); // id -> { round, plan, compare }, both null where the game couldn't work it out
    const gainOf = (id) => getOrCreateState(gains, id, null);
    const planOf = (id) => getOrCreateState(plans, id, null);
    /** Whether the pressed goal's slots stand where the goals were. */
    const every = van.state(false);
    /** Whether the game hands pictures over; without them (no game yet, images it won't share) names stand alone. */
    const pictures = van.state(false);
    /**
     * The goal an Equip failed on ({ id }), until the next one works or the player refreshes; `unsure` when nobody knows
     * whether it did.
     */
    const failedOn = van.state(null);
    /** What its picture says then. Seen worn, only its food can be left to do. */
    const failureOf = (goal) => {
        if (failedOn.val?.id !== goal.id) return "";
        if (gainOf(goal.id).val?.worn) return unfinishedFood.val ? "Food not set" : "";
        return failedOn.val.unsure ? "" : "Not equipped";
    };

    const want = async (keys) => {
        await loadPictures(keys);
        if (keys.some((key) => art.get(key))) pictures.val = true;
    };
    const press = usePress({ want });
    const who = () => status.val?.character ?? "";
    const goalOf = (id) => goals.val.find((goal) => goal.id === id) ?? null;
    const isPartOf = (goal, part) => goal.parts?.includes(part) ?? true;
    const changesPart = (part) => (flipped.val[part] ?? parts.val[part]) !== false;
    const changesSome = (goal) => PART_IDS.some((part) => isPartOf(goal, part) && changesPart(part));
    const partsNow = () => Object.fromEntries(PART_IDS.map((part) => [part, changesPart(part)]));
    const argsOf = (goal) => ({ loadout: goal.saved ?? goal.id, goldenFood, parts: partsNow(), character: who() });

    // What the last press did, or why it couldn't, on the line under the button, while the thing it was about is open.
    // That line isn't read out, and a press that failed or was refused ends cancelled, so those are read out here.
    const said = useSaid(6000);
    let saidOn = "";
    const say = (id, kind, text) => {
        saidOn = id;
        said.say(kind, text);
        if (kind !== "done") announce(text);
    };
    // The game refused another character than the one shown before it did anything: the page turns to that one by
    // itself, so there is nothing to refresh, unless that failed too.
    const sayFailed = async (id, caught, then) => {
        if (caught.message !== CHARACTER_CHANGED) {
            say(id, "failed", caught.message);
            return then?.();
        }
        // An Undo all still up is about an earlier change, not this one.
        doneOn.val = "";
        await load();
        // A set that isn't one of the new character's closed: said where nothing is pressed.
        const on = press.open.rawVal === null ? null : id;
        if (error.rawVal) say(on, "failed", caught.message);
        else say(on, "refused", `Now showing ${who()}. Nothing changed.`);
    };
    const saving = () =>
        [equipWrite, deleteWrite, saveWrite, perfectWrite].some(({ status: state }) => state.val === "loading");
    const busy = () => loading.val || flips.val > 0 || saving();

    // --- The config: saved loadouts and golden food ---

    const wardrobeOf = (config) => {
        const wardrobe = config?.cheatConfig?.wide?.wardrobe ?? {};
        const object = (value) => (value && typeof value === "object" && !Array.isArray(value) ? value : {});
        return {
            loadouts: Array.isArray(wardrobe.loadouts) ? wardrobe.loadouts : [],
            goldenfood: object(wardrobe.goldenfood),
            parts: object(wardrobe.parts),
        };
    };
    const readSaved = async (read = fetchConfig()) => {
        ({ loadouts: saved.val, goldenfood: goldenFood, parts: parts.val } = wardrobeOf(await read));
    };

    // `change(wardrobe)` gets the saved wardrobe settings as they are now and returns them changed; only they are sent.
    // ponytail: read-then-write; the menu's saves run one at a time, but another browser tab's save landing between this
    // read and this save is still lost (the server has no compare-and-set).
    const persist = async (change) => {
        try {
            const { result, config } = await saveConfigPart((now) => ({
                cheatConfig: { wide: { wardrobe: change(wardrobeOf(now)) } },
            }));
            // The game holds the whole config: the next read would take its old wardrobe back, and a save after it
            // would write that to the file.
            if (result.message.includes("kept its old settings")) throw new Error(result.message);
            await readSaved(config);
        } catch (caught) {
            await readSaved().catch(() => {});
            throw caught;
        }
    };

    // The largest golden food stack seen for a character, so a loadout's golden food keeps that size. A larger one
    // saved meanwhile (another tab, Raw settings) stays.
    const rememberGolden = async (character, quantity) => {
        if (quantity <= (Number(goldenFood[character]) || 0)) return;
        try {
            await persist((wardrobe) => ({
                ...wardrobe,
                goldenfood: {
                    ...wardrobe.goldenfood,
                    [character]: Math.max(Number(wardrobe.goldenfood[character]) || 0, quantity),
                },
            }));
        } catch (caught) {
            // Not saved: the page still plans with the stack it saw, and its next load tries saving it again.
            goldenFood = { ...goldenFood, [character]: Math.max(Number(goldenFood[character]) || 0, quantity) };
            throw caught;
        }
    };

    // --- The goals ---

    const byOrder = (a, z) => (ORDER.indexOf(a.id) + 1 || Infinity) - (ORDER.indexOf(z.id) + 1 || Infinity) || 0;
    /** A saved set the game can't wear any more (edited by hand, say): it stays on the page, so it can be deleted. */
    const isDamaged = (set) => ![set.classes, set.equipment, set.tools].every(Array.isArray);
    /** The status's loadouts and the player's own for this class, each with its picture. */
    const goalsOf = (now) => {
        // An entry without its id or name can't be shown or picked: it stays in the config as it is.
        const own = saved.val.filter(
            (set) =>
                typeof set?.id === "string" &&
                typeof set.name === "string" &&
                (!Array.isArray(set.classes) || set.classes.includes(now.baseClass)) &&
                (set.characterClass === undefined || set.characterClass === now.characterClass)
        );
        const faces = new Set();
        const listOr = (value) => (Array.isArray(value) ? value : []);
        const pictureOf = ({ equipment, tools }) => {
            const items = [...FACES.map((slot) => listOr(equipment)[slot]), ...listOr(tools)].filter(
                (id) => typeof id === "string" && id && !/^(Blank|Keep)$/.test(id)
            );
            const face = items.find((id) => !faces.has(id)) ?? items[0];
            faces.add(face);
            return face ? `item:${face}` : `class:${now.characterClass}`;
        };
        return [
            ...now.presets
                .map((preset) => ({ ...preset, picture: PICTURES[preset.id] ?? `class:${now.characterClass}` }))
                .sort(byOrder),
            ...own.map((loadout) => ({
                id: loadout.id,
                name: loadout.name,
                saved: loadout,
                picture: pictureOf(loadout),
            })),
        ];
    };

    // A predefined loadout: how much it raises the stat it is for. An own one is for no one stat: how much it changes.
    const gainNote = (goal) => {
        const gain = gainOf(goal.id).val;
        if (goal.saved && isDamaged(goal.saved)) return "Damaged";
        if (!gain) return " ";
        if (gain.worn) return span({ class: "wardrobe-worn" }, "Worn now");
        // The character's level or class is in the way of every part of it.
        if (gain.changes === 0) return changesSome(goal) ? "Not yet" : " ";
        if (goal.saved) return gain.changes ? counted(gain.changes, "change") : " ";
        if (!Number.isFinite(gain.before) || !Number.isFinite(gain.after)) return " ";
        if (!moved(gain)) return "Same as now";
        return size(gain) >= Math.log(1.1) && isUp(gain) ? b(change(gain)) : change(gain);
    };
    const tilePicture = (key) => () => {
        const at = press.sheet.val ? TILE.small : TILE.wide;
        return squareOf(key, TILE.wide, 2, at);
    };
    const goalTile = (goal) =>
        PressTile({
            press,
            id: goal.id,
            name: goal.name,
            search: `${goal.main ?? ""} ${goal.description ?? "yours"}`,
            picture: goal.picture,
            art: tilePicture(goal.picture),
            note: () => gainNote(goal),
            failed: () => failureOf(goal),
        });
    const wornTile = ({ key, label, note, search, picture }) =>
        PressTile({ press, id: key, name: label, search, picture, art: tilePicture(picture), note: () => note });
    const section = (title, note, ...body) =>
        div(
            { class: "account-section press-part" },
            div(
                { class: "account-section__header" },
                h2({ class: "account-section__title" }, title),
                note ? span({ class: "account-section__note" }, note) : null
            ),
            ...body
        );
    const goalsView = div({ class: "wardrobe-goals", hidden: () => every.val && !press.sheet.val });

    const grid = (list) => (list.length ? PressGrid({}, ...list.map(goalTile)) : null);

    // The player's own sets: made again as one is saved or deleted, the goals above them stay.
    const ownView = div();
    let ownFor = "";
    const showOwn = (next) => {
        const own = next.filter((goal) => goal.saved);
        const key = JSON.stringify(own);
        if (key === ownFor) return;
        for (const { id } of JSON.parse(ownFor || "[]")) press.tiles.delete(id);
        ownFor = key;
        ownView.replaceChildren(...(own.length ? buildNodes(() => section("Your sets", null, grid(own))) : []));
    };
    // The goals: made again only when they are others or another character is in play.
    let madeFor = "";
    const showGoals = (now) => {
        const next = goalsOf(now);
        const key = JSON.stringify([now.character, now.characterClass, now.presets]);
        status.val = now;
        goals.val = next;
        const ids = [...next.map(({ id }) => id), PERFECT, SAVE];
        if (!ids.includes(press.open.rawVal)) press.close();
        if (key === madeFor) return showOwn(next);
        madeFor = key;
        failedOn.val = null;
        gains.clear();
        plans.clear();
        // What the right side keeps is about the goals there were.
        side.forget();
        places.clear();
        ownFor = "";
        const skill = ({ group }) => group === "Skilling";
        const isOf = (ending) => (goal) => skill(goal) && goal.id.endsWith(ending);
        const fights = next.filter((goal) => !goal.saved && !skill(goal));
        const special = next.filter((goal) => skill(goal) && !/-(eff|exp)$/.test(goal.id));
        // Each skill's EXP stands under its efficiency; what is only for this class follows at the lines' ends.
        const efficiency = [...next.filter(isOf("-eff")), ...special.slice(0, 1)];
        const experience = [...next.filter(isOf("-exp")), ...special.slice(1)];
        goalsView.replaceChildren(
            ...buildNodes(() =>
                [
                    fights.length ? section("Fighting and drops", null, grid(fights)) : null,
                    efficiency.length + experience.length
                        ? section("Skills", null, grid(efficiency), grid(experience))
                        : null,
                    fights.length + efficiency.length + experience.length
                        ? null
                        : p({ class: "wardrobe-none" }, "No ready-made set fits this class yet."),
                    section(`What ${now.character} wears now`, null, PressGrid({}, ...WORN.map(wornTile))),
                ].filter(Boolean)
            ),
            ownView
        );
        showOwn(next);
    };

    // --- The game ---

    const readStatus = async () => {
        const value = await readComputed("wardrobe", "status", [{ goldenFood }]);
        if (!value || !Array.isArray(value.presets)) throw new Error("The game didn't send the Wardrobe");
        showGoals(value);
        return value;
    };
    const readPlan = async (goal) => {
        const plan = await readComputed("wardrobe", "preview", [argsOf(goal)]);
        // Another character came into play since: the page turns to it, and this plan is of no use.
        if (plan.character !== who()) throw new Error(CHARACTER_CHANGED);
        return plan;
    };

    /** A part's picture: the first thing the loadout puts there, also while that part is left out. */
    const faces = new Map();
    const faceOf = (goal, part) => {
        const own = planOf(goal.id).val?.plan?.sections.find((each) => each.part === part);
        const key = `${goal.id}|${part}`;
        const face = own && picturesOf(own).find(Boolean);
        if (face) faces.set(key, face);
        return faces.get(key) ?? `${PARTS[part].kind}:${PARTS[part].face}`;
    };
    // The pressed goal: its plan and what it does to every stat. An answer of an older round is dropped.
    const showPlan = async (goal, plan, mine) => {
        // One that is worn has nothing left to compare: it keeps what it was seen to bring.
        const compare = plan.changes
            ? await readComputed("wardrobe", "compare", [argsOf(goal)]).catch(() => null)
            : ((plan.worn && planOf(goal.id).rawVal?.compare) ?? null);
        await want([goal.picture, ...plan.sections.map((part) => picturesOf(part).find(Boolean)).filter(Boolean)]);
        if (mine !== round.rawVal) return;
        planOf(goal.id).val = { round: mine, plan, compare };
        if (plan.changes && !compare) announce(NOT_COMPARED);
        // The same number on its tile, without waiting for its turn.
        const main = plan.changes && compare?.stats.find(({ label }) => label === goal.main);
        if (!plan.changes || main || goal.saved)
            gainOf(goal.id).val = { ...main, round: mine, changes: plan.changes, worn: plan.worn };
    };
    const readGoal = async (goal, tells = true) => {
        const mine = round.rawVal;
        try {
            await showPlan(goal, await readPlan(goal), mine);
        } catch (caught) {
            if (mine !== round.rawVal) return;
            if (caught.message === CHARACTER_CHANGED) return void load();
            planOf(goal.id).val = { round: mine, plan: null, compare: null };
            if (tells) say(goal.id, "failed", caught.message);
        }
    };

    // The gains, one short read each, while the page is the one on screen and nothing saves: the game runs on in between.
    const place = currentPlace();
    const isHere = () => {
        const now = currentPlace();
        return now.view === place.view && now.page === place.page;
    };
    let reader = 0;
    const readGains = async () => {
        const own = ++reader;
        for (const goal of goals.rawVal) {
            if (gainOf(goal.id).rawVal?.round === round.rawVal) continue;
            const mine = round.rawVal;
            let gain;
            try {
                gain = await readComputed("wardrobe", "gain", [argsOf(goal)]);
            } catch (caught) {
                if (own === reader && caught.message === CHARACTER_CHANGED) return void load();
                gain = {};
            }
            if (own !== reader || mine !== round.rawVal) return;
            gainOf(goal.id).val = { ...gain, round: mine };
            await new Promise((resolve) => setTimeout(resolve, PAUSE));
            if (own !== reader) return;
        }
    };
    van.derive(() => {
        void round.val;
        void goals.val;
        reader++;
        // Started outside this derive: what a read is asked with isn't what it follows.
        if (isHere() && !busy()) void Promise.resolve().then(readGains);
    });

    /**
     * What is worn, or what a loadout changes, is different: the open goal is read again now, the gains in turn. A read
     * that fails says so, unless something else is said already (`tells`).
     */
    const readAgain = async (tells = true) => {
        round.val++;
        const goal = goalOf(press.open.rawVal);
        if (goal) await readGoal(goal, tells);
    };

    // An undo of a change made here (from Undo all or History) puts old gear back, and the injector works the stats out
    // again with it. useAccountLoad loads the page again after it. A stat update that failed, there or after a change,
    // runs again before the page reads anything.
    let undone = reloadPlace.rawVal;
    const load = () =>
        runLoad(async () => {
            // A load is newer than every plan and recheck before it: an Equip whose recheck read the game before this
            // load (a reload after an undo) doesn't write that plan, though the load hasn't read anything yet.
            round.val++;
            const target = reloadPlace.rawVal;
            if (target && target !== undone) {
                undone = target;
                if (!target.unsure && target.view === place.view && target.page === place.page) {
                    // "Equipped" isn't true any more.
                    said.clear();
                    statsOwed ||= !target.after?.ok;
                }
            }
            if (statsOwed)
                await updateStats().catch((caught) =>
                    say(press.open.rawVal, "failed", `The stats weren't worked out again: ${caught.message}`)
                );
            await askLost();
            await readSaved();
            const value = await readStatus();
            // Before any plan, so its food gets the stack Equip then sets (#415). Not saving it doesn't stop the page;
            // the next read tries again.
            await rememberGolden(value.character, value.foodLimits.golden).catch((caught) =>
                say(press.open.rawVal, "failed", `The golden food stack size wasn't saved: ${caught.message}`)
            );
            // The save read the saved loadouts again.
            showGoals(value);
            await readAgain();
        });

    /** The game's stats don't follow the gear yet: a stat update failed, or was never heard of. */
    let statsOwed = false;
    const updateStats = async () => {
        statsOwed = true;
        await executeCheatAction(STATS_CHEAT);
        statsOwed = false;
    };
    /**
     * Save a run. What belongs to it goes along with its writes, and the injector does it once they landed: the stats,
     * then the food stacks a read (`food`: its name and arguments) gives, then the stats once more (golden food's bonus
     * grows with its stack). So a lost connection doesn't stop it halfway. With no writes left, only the food is saved.
     * Every save names the character it was planned for: the game writes nothing if another one is in play by then.
     * Resolves to what the food read gave.
     */
    const saveRun = async (plain, food, character, what) => {
        const writes = plain.map((write) => ({ ...write, says: saysWorn(write.path, plain) }));
        const notFed = (why) => new Error(`${what} landed on ${character}, but its food stacks weren't set: ${why}`);
        if (writes.length) {
            const then = food ? { namespace: "wardrobe", ...food } : undefined;
            const { after } = await writeManyVerified(writes, { character, after: { cheat: STATS_CHEAT, then } });
            if (after?.ok === false) throw after.step === "then" ? notFed(after.error) : new Error(after.error);
            return after?.value;
        }
        await updateStats();
        if (!food) return undefined;
        try {
            const value = await readComputed("wardrobe", food.name, food.args);
            const { after } = await writeManyVerified(value.writes ?? value, {
                character,
                after: { cheat: STATS_CHEAT },
            });
            if (after?.ok === false) statsOwed = true;
            return value;
        } catch (caught) {
            throw caught.unsure ? caught : notFed(caught.message);
        }
    };
    // After a run failed, some of its writes may have landed (Undo puts them back): the stats and the page catch up,
    // and the failure stays what is said.
    const catchUp = async () => {
        await updateStats().catch(() => {});
        await askLost();
        await readStatus().catch(() => {});
        await readAgain(false);
    };

    // --- Equip ---

    /** The character and loadout of a run whose gear landed and whose food step hasn't finished yet. */
    const unfinishedFood = van.state("");
    const runOf = (character, id) => `${character}\n${id}`;
    /** An Equip whose answer got lost: its write, and `unfinishedFood` from before it. The next load asks how it went. */
    let lost = null;
    const askLost = async () => {
        const asked = lost;
        if (!asked) return;
        const answer = await readAnswer(asked.write).catch((caught) => caught);
        // Still no connection, or a newer Equip meanwhile.
        if (asked !== lost || (answer instanceof Error && !answer.status)) return;
        lost = null;
        if (answer.status === 404) unfinishedFood.val = asked.before;
        else if (answer.after?.ok && answer.results?.every(({ ok }) => ok)) unfinishedFood.val = "";
    };
    const equip = (goal) =>
        equipWrite.run(
            async () => {
                said.clear();
                const shown = planOf(goal.id).rawVal;
                if (!shown?.plan) return { cancelled: true };
                // Its question was open while a part was flipped: the plan asked about isn't the one the parts show.
                if (flips.val > 0) {
                    say(goal.id, "refused", "Still saving a part. Equip again.");
                    return { cancelled: true };
                }
                const mine = round.rawVal;
                const plan = await readComputed("wardrobe", "preview", [argsOf(goal)]);
                if (plan.character !== shown.plan.character) {
                    sayFailed(goal.id, new Error(CHARACTER_CHANGED));
                    return { cancelled: true };
                }
                // A read started during the recheck (a reload after an undo, say) is newer than it: the recheck may have
                // read the game before that change, though its plan matches the one shown.
                if (mine !== round.rawVal || plan.fingerprint !== shown.plan.fingerprint) {
                    if (mine === round.rawVal) void readAgain();
                    // The newer read failed: that is said, and there is no new plan.
                    if (!planOf(goal.id).rawVal.plan) return { cancelled: true };
                    say(goal.id, "refused", "The game changed. This is the new plan; equip again.");
                    return { cancelled: true };
                }
                const thisRun = runOf(plan.character, goal.id);
                // Set before the write: when its answer is lost, the gear may be on, and the food may still be to do.
                const before = unfinishedFood.rawVal;
                unfinishedFood.val = thisRun;
                lost = null;
                // Food kept as worn keeps its stacks too, and an own set brought its own.
                const food = plan.parts?.food !== false &&
                    !plan.ownFood && {
                        name: "food",
                        args: [{ goldenMaximum: plan.foodLimits.golden, character: plan.character }],
                    };
                const fed = await saveRun(plan.writes, food, plan.character, plan.name).catch((caught) => {
                    const none = caught.results?.every(({ ok }) => !ok);
                    if (none || caught.message === CHARACTER_CHANGED) unfinishedFood.val = before;
                    if (caught.unsure) lost = { write: caught.write, before };
                    throw caught;
                });
                if (fed) await rememberGolden(plan.character, fed.limits.golden);
                unfinishedFood.val = "";
                failedOn.val = null;
                await readStatus();
                await readAgain();
                say(goal.id, "done", `Equipped on ${plan.character}.`);
            },
            {
                onError: (caught) => {
                    sayFailed(goal.id, caught, () => {
                        failedOn.val = { id: goal.id, unsure: Boolean(caught.unsure) };
                        return catchUp();
                    });
                },
            }
        );

    // --- The parts ---

    // The failure of one of the presses still on their way: another one that works doesn't take it away.
    let flipFailed = false;
    const flipPart = async (goal, part) => {
        // A question still open is about the parts as they were.
        tray.drop();
        const next = !changesPart(part);
        flipped.val = { ...flipped.val, [part]: next };
        flips.val++;
        let failure = null;
        try {
            await persist((wardrobe) => ({ ...wardrobe, parts: { ...wardrobe.parts, [part]: next } }));
        } catch (caught) {
            failure = caught;
        }
        flipFailed ||= Boolean(failure);
        if (failure) say(goal.id, "failed", failure.message);
        else if (!flipFailed) said.clear();
        // Two flipped in a row: the last save's answer has both.
        if (!--flips.val) {
            flipped.val = {};
            flipFailed = false;
        }
        if (!flips.val) await readAgain();
    };

    // --- Saved loadouts ---

    const deleteSaved = (goal) =>
        deleteWrite.run(
            async () => {
                said.clear();
                await persist((wardrobe) => ({
                    ...wardrobe,
                    loadouts: wardrobe.loadouts.filter((entry) => entry?.id !== goal.id),
                }));
                press.close();
                await readStatus();
            },
            { onError: (caught) => say(goal.id, "failed", caught.message) }
        );

    // A save whose file save failed may still be in the session's list (another tab's list kept it): Save pressed again
    // with that name for the same character replaces that entry, by its id, so the file gets one copy. Two loadouts may
    // share a name, so only that attempt's entry is replaced.
    let unsaved = null;
    /** `ask`: the tray's question; `from`: what was pressed. A name one of these sets has already is asked about. */
    const saveCurrent = (ask, from) => {
        const label = name.val.trim();
        if (busy()) return;
        said.clear();
        if (!label) return say(SAVE, "refused", "Give the set a name first.");
        if (label.length > 80) return say(SAVE, "refused", "A name has 80 characters at most.");
        const retry = unsaved?.label === label && unsaved.character === who();
        // Two old sets may share a name: the one saved before the rolls were kept is the one to bring up to date.
        const named = goals.rawVal.filter((goal) => goal.saved && goal.name === label);
        const old = retry ? null : (named.find(({ saved: set }) => !set.rolls) ?? named[named.length - 1]);
        if (!old) return save(label, retry ? unsaved.id : null);
        const askIt = () =>
            ask({
                question: `Replaces your set ${label}.`,
                confirmLabel: "Replace it",
                from,
                lowers: () => [who(), name.rawVal.trim(), goalOf(old.id)?.id],
                again: () => saveCurrent(ask, from),
                onConfirm: () => save(label, old.id),
                other: { label: "Keep both", onConfirm: () => save(label, null) },
            });
        return askIt();
    };
    /** Saves what is worn as `label`, over the set `id` if one is given. */
    const save = (label, id) => {
        const typed = name.val;
        return saveWrite.run(
            async () => {
                const loadout = {
                    ...(await readComputed("wardrobe", "capture", [{ character: who() }])),
                    name: label,
                };
                if (id) loadout.id = id;
                const isUpdate = id && id !== unsaved?.id;
                // Counted again on the list just read: another tab may have saved meanwhile.
                const full = `${MAX_SAVED} sets saved. Delete one first.`;
                try {
                    await persist((wardrobe) => {
                        const loadouts = wardrobe.loadouts.some((entry) => entry?.id === loadout.id)
                            ? wardrobe.loadouts.map((entry) => (entry?.id === loadout.id ? loadout : entry))
                            : [...wardrobe.loadouts, loadout];
                        if (loadouts.length > MAX_SAVED) throw Object.assign(new Error(full), { full: true });
                        return { ...wardrobe, loadouts };
                    });
                    unsaved = null;
                } catch (caught) {
                    if (!caught.full) {
                        unsaved = { label, character: who(), id: loadout.id };
                        throw caught;
                    }
                    say(SAVE, "refused", full);
                    return { cancelled: true };
                }
                // A name typed while it saved is the next one; it stays.
                if (name.val === typed) name.val = "";
                await readStatus();
                say(SAVE, "done", isUpdate ? `${label} is up to date.` : "Saved under Your sets.");
            },
            { onError: (caught) => sayFailed(SAVE, caught) }
        );
    };

    // --- Make it perfect ---

    const makePerfect = () =>
        perfectWrite.run(
            async () => {
                said.clear();
                // The character the question named; another one in play is refused before anything is written.
                const character = who();
                const plan = await readComputed("wardrobe", "perfect", [{ character }]);
                const food = await saveRun(
                    plan.writes,
                    { name: "perfectFood", args: [{ character }] },
                    character,
                    "The new upgrades"
                );
                if (!plan.writes.length && !food.length) {
                    say(PERFECT, "refused", "Everything worn is perfect already.");
                    return { cancelled: true };
                }
                await readStatus();
                await readAgain();
                say(
                    PERFECT,
                    "done",
                    [
                        plan.writes.length && `Rebuilt ${counted(plan.writes.length, "item")} for ${plan.primaryStat}.`,
                        food.length && `${counted(food.length, "food stack")} raised.`,
                        plan.skipped.length && `${plan.skipped.length} skipped.`,
                    ]
                        .filter(Boolean)
                        .join(" ")
                );
            },
            {
                onError: (caught) => {
                    sayFailed(PERFECT, caught, catchUp);
                },
            }
        );

    // --- The buttons and their question: one tray, on the right side of whatever is pressed ---

    const openGoal = () => goalOf(press.open.val);
    const isOn = (goal) => {
        const now = planOf(goal.id).val;
        return Boolean(now?.plan?.worn) && unfinishedFood.val !== runOf(now.plan.character, goal.id);
    };
    const canEquip = () => {
        const goal = openGoal();
        const now = goal && planOf(goal.id).val;
        if (!now?.plan || now.round !== round.val || busy()) return false;
        return now.plan.writes.length > 0 || unfinishedFood.val === runOf(now.plan.character, goal.id);
    };
    /** Its plan is on its way: the button keeps its look for that moment, and a press waits for nothing. */
    const isReading = () => planOf(press.open.val).val?.round !== round.val;
    const replaced = (plan) => {
        if (Object.values(plan.parts ?? {}).every((is) => is !== false))
            return `Replaces what ${plan.character} wears now.`;
        const words = PART_IDS.filter((part) => plan.parts?.[part] !== false).map((part) => lower(PARTS[part].label));
        return `Replaces ${plan.character}'s ${listOf(words)}.`;
    };
    // The line under the buttons: what the last press did or why it couldn't, else why there is nothing to press.
    const line = () => {
        if (saving()) return "Saving…";
        const now = said.said.val;
        const open = press.open.val;
        if (now && saidOn === open) return now.kind === "failed" ? upper(saveFailureReason(now.text)) : now.text;
        const goal = openGoal();
        if (!goal) return "";
        if (!changesSome(goal)) return "Every part is left out.";
        const value = planOf(goal.id).val;
        if (!value?.plan) return "";
        if (value.plan.changes) return value.compare ? "" : NOT_COMPARED;
        return value.plan.worn ? "" : `Nothing of it can go on ${value.plan.character} yet.`;
    };
    // Each tool asks first: Equip replaces items, Delete takes a set away, Make it perfect replaces the upgrades worn.
    const asking = (ask, question, confirmLabel, about, onConfirm) => (e) => {
        e.preventDefault();
        const from = e.currentTarget;
        const askIt = () =>
            ask({
                question: question(),
                confirmLabel,
                from,
                lowers: about,
                again: askIt,
                onConfirm,
            });
        askIt();
    };
    const tray = ToolsTray({
        activeId: van.state(""),
        busy,
        toolsLabel: line,
        tools: (activeId, ask) => [
            ActionButton({
                label: () => (openGoal() && isOn(openGoal()) ? "Worn now" : `Equip on ${who()}`),
                variant: "main",
                status: equipWrite.status,
                disabled: () => !canEquip() && !isReading(),
                buttonProps: { hidden: () => !openGoal() },
                onClick: (e) => {
                    e.preventDefault();
                    if (!canEquip()) return undefined;
                    const goal = openGoal();
                    // Two saved loadouts can share a name: the question is about this one's plan.
                    const plan = () => planOf(goal.id).val?.plan;
                    // Only the food stacks are left to set: nothing is replaced.
                    if (!plan().writes.length) return equip(goal);
                    return asking(
                        ask,
                        () => replaced(plan()),
                        "Equip it",
                        () => [goal.id, plan()?.fingerprint],
                        () => equip(goal)
                    )(e);
                },
            }),
            ActionButton({
                label: "Delete",
                variant: "danger",
                status: deleteWrite.status,
                disabled: busy,
                buttonProps: { hidden: () => !openGoal()?.saved },
                onClick: (e) => {
                    const goal = openGoal();
                    return asking(
                        ask,
                        () => `Delete ${goal.name}?`,
                        "Delete it",
                        () => [goal.id],
                        () => deleteSaved(goal)
                    )(e);
                },
            }),
            ActionButton({
                label: () => `Perfect ${who()}'s gear`,
                variant: "main",
                status: perfectWrite.status,
                disabled: () => busy() || !status.val,
                buttonProps: { hidden: () => press.open.val !== PERFECT },
                onClick: asking(
                    ask,
                    () => `Replaces the upgrades ${who()}'s gear has now.`,
                    "Make it perfect",
                    () => [who()],
                    makePerfect
                ),
            }),
            input({
                class: "wardrobe-name",
                type: "text",
                maxlength: 80,
                placeholder: "Name of the set",
                "aria-label": "Name of the set",
                "data-name-field": "",
                hidden: () => press.open.val !== SAVE,
                value: name,
                oninput: (e) => (name.val = e.target.value),
                onkeydown: (e) => {
                    if (e.key === "Enter") void saveCurrent(ask, e.currentTarget);
                },
            }),
            ActionButton({
                label: "Save it",
                variant: "main",
                status: saveWrite.status,
                disabled: () => busy() || !status.val,
                buttonProps: { hidden: () => press.open.val !== SAVE },
                onClick: (e) => {
                    e.preventDefault();
                    return saveCurrent(ask, e.currentTarget);
                },
            }),
            span({ class: "wardrobe-undo", "data-undo-line": "" }),
        ],
    });
    /** What an Undo all beside the buttons is about: it hides while something else is pressed. */
    const doneOn = van.state("");
    van.derive(() => {
        if ([equipWrite, perfectWrite].some(({ status: state }) => state.val === "loading"))
            doneOn.val = press.open.rawVal;
    });
    const doing = div(
        {
            class: () =>
                joinClasses(
                    "wardrobe-do",
                    said.said.val?.kind === "failed" && saidOn === press.open.val && "is-failed",
                    doneOn.val !== press.open.val && "is-elsewhere",
                    // Undo can stand at the end of its line: the words keep clear of it.
                    said.said.val && saidOn === press.open.val && doneOn.val === press.open.val && "is-result"
                ),
            // What History calls it: the set, not only its button.
            "data-change-label": () => openGoal()?.name ?? "Worn gear",
        },
        tray.node
    );

    // --- The right side ---

    const headSize = () => press.sizes.val.big * HEAD_STEP;
    const HeadArt = (key) =>
        img({ alt: "", src: () => squareOf(typeof key === "function" ? key() : key, headSize(), 9) });
    /** Where the buttons stand on each pressed thing's side. */
    const places = new Map();
    const doingHere = (id) => {
        const here = div({ class: "wardrobe-doing" });
        // A side is also built unseen, to measure it or to drop the one before (PressSide): the buttons stay off that one.
        queueMicrotask(() => {
            if (!side.contains(here)) return;
            places.set(id, here);
            // Made while it is open: the side is new since the goals are others.
            if (id === press.open.rawVal && doing.parentNode !== here) here.append(doing);
        });
        return here;
    };

    // "+180% efficiency": the stat in one word where the goal's name has the rest.
    const leadOf = (goal) => {
        const value = planOf(goal.id).val;
        if (value?.plan?.worn) return `${value.plan.character} wears this now.`;
        const stat = gainOf(goal.id).val;
        if (goal.saved) return stat?.changes ? `Changes ${counted(stat.changes, "slot")}.` : "";
        if (!stat?.changes || !Number.isFinite(stat.after)) return "";
        const words = goal.name.toLowerCase() === goal.main.toLowerCase() ? goal.main.split(" ").pop() : goal.main;
        // EXP stays in capitals.
        const label = /^[A-Z]{2}/.test(words) ? words : lower(words);
        if (!moved(stat)) return `Same ${label} as now`;
        return span({ class: `wardrobe-lead ${isUp(stat) ? "is-up" : "is-down"}` }, b(change(stat)), ` ${label}`);
    };
    const moves = (title, className, stats) =>
        div(
            { class: `wardrobe-moves ${className}` },
            h3(title),
            ...(stats.length
                ? stats.map((stat) => div({ class: "wardrobe-move" }, span(stat.label), b(change(stat))))
                : [div({ class: "wardrobe-move" }, span("Nothing"))])
        );
    const movesOf = (goal) => {
        const value = planOf(goal.id).val;
        const stats = value?.compare?.stats;
        // Nothing to compare: no room is kept for it.
        if (!stats) return div({ class: "wardrobe-both", hidden: Boolean(value?.plan && !value.plan.changes) });
        const rest = stats.filter((stat) => moved(stat) && stat.label !== goal.main).sort((x, y) => size(y) - size(x));
        return div(
            { class: "wardrobe-both" },
            moves(goal.main ? "Also better" : "Gets better", "is-up", rest.filter(isUp).slice(0, 4)),
            moves("Gets worse", "is-down", rest.filter((stat) => !isUp(stat)).slice(0, 4))
        );
    };

    const partsOf = (goal) =>
        div(
            { class: "wardrobe-parts" },
            div(
                { class: "wardrobe-parts__head" },
                h3("What changes"),
                span(goal.parts ? "The rest stays on" : "Press one to leave it out")
            ),
            PressChoices({
                name: "What changes",
                className: "wardrobe-choices",
                options: PART_IDS.map((part) => ({
                    id: part,
                    label: () => (changesPart(part) || !isPartOf(goal, part) ? PARTS[part].label : "Left out"),
                    say: PARTS[part].label,
                    art: img({ alt: "", src: () => squareOf(faceOf(goal, part), PART, 9) }),
                })),
                on: (part) => isPartOf(goal, part) && changesPart(part),
                // Locked while Equip runs too: its plan already has the parts it changes.
                disabled: (part) => !isPartOf(goal, part) || loading.val || equipWrite.status.val === "loading",
                onPick: (part) => void flipPart(goal, part),
            })
        );
    const goalDetail = (goal) =>
        div(
            { class: "wardrobe-goal" },
            PressHead({
                art: HeadArt(goal.picture),
                name: goal.name,
                lines: [() => leadOf(goal), ...(goal.description ? [goal.description] : [])],
            }),
            () => movesOf(goal),
            doingHere(goal.id),
            partsOf(goal),
            div(
                { class: "wardrobe-more" },
                button(
                    {
                        type: "button",
                        class: "account-btn btn-quiet btn-sm",
                        "aria-pressed": () => String(every.val),
                        onclick: () => (every.val = !every.val),
                    },
                    () => (!every.val ? "See every slot" : press.sheet.val ? "Hide the slots" : "Back to all goals")
                )
            ),
            // A sheet lies over the page, so there the slots stand in the sheet itself.
            () => (press.sheet.val && press.open.val === goal.id ? slotsOf(goal) : div())
        );
    const wornDetail = (id, words) => {
        const { label, picture } = WORN.find(({ key }) => key === id);
        return div(
            { class: "wardrobe-goal" },
            PressHead({ art: HeadArt(picture), name: label, lines: [words] }),
            doingHere(id)
        );
    };
    const detail = (id) => {
        if (id === PERFECT) return wornDetail(id, "The same gear, with the best upgrades and rolls it can have.");
        if (id === SAVE) return wornDetail(id, () => `Everything ${who()} wears now, to put on again later.`);
        return goalDetail(goalOf(id));
    };

    // --- Every slot of the pressed goal ---

    // A screen full of pictures painted at once holds the page up: a few at a time.
    const paintInTurn = async (list) => {
        while (list.length) {
            for (const paint of list.splice(0, 3)) paint();
            await new Promise((resolve) => setTimeout(resolve, 0));
        }
    };
    const numbers = (stats) =>
        div(
            { class: "wardrobe-numbers" },
            ...stats.map((stat) =>
                div(
                    { class: "wardrobe-number" },
                    span({ class: "wardrobe-number__name" }, stat.label),
                    span(
                        { class: "wardrobe-number__values" },
                        `${formatNumber(stat.before)}${stat.unit ?? ""} → ${formatNumber(stat.after)}${stat.unit ?? ""}`
                    ),
                    b({ class: isUp(stat) ? "is-up" : "is-down" }, stat.before > 0 ? change(stat) : "")
                )
            )
        );
    const slotsOf = (goal) => {
        const value = planOf(goal.id).val;
        if (!every.val || !value?.plan) return div();
        const paints = [];
        const at = press.sheet.val ? SLOT.small : SLOT.wide;
        const slotTile = (key, item, note) => {
            const image = img({ alt: "", src: NOTHING });
            paints.push(() => (image.src = squareOf(key, SLOT.wide, 9, at)));
            return div(
                { class: "press-tile wardrobe-slot" },
                span({ class: "press-tile__art", "aria-hidden": "true" }, image),
                span({ class: "press-tile__name" }, item),
                span({ class: "press-tile__note" }, note)
            );
        };
        const partView = (own) => {
            const { title } = PARTS[own.part];
            if (own.kept) return section(title, "Left out", null);
            const names = own.labels ?? SLOTS[own.part] ?? [];
            const slots = own.items.map((item, i) => ({ item, name: names[i] ?? "", count: own.quantities?.[i] }));
            const keys = picturesOf(own);
            const stays = slots.filter(({ item }) => KEPT.test(item));
            const empty = slots.filter(({ item }) => item === "Empty");
            const note = [
                own.set && `Card set: ${own.set}`,
                own.part === "obols" && "In every unlocked slot",
                stays.length &&
                    (stays.every((slot) => slot.name)
                        ? `${listOf(stays.map((slot) => slot.name))} ${stays.length > 1 ? "stay" : "stays"} on`
                        : `${stays.length} ${stays.length > 1 ? "stay" : "stays"} on`),
                empty.length && `${empty.length} left empty`,
            ].filter(Boolean);
            const shown = slots.flatMap(({ item, name: slot, count }, i) =>
                item === "Empty" || KEPT.test(item)
                    ? []
                    : [slotTile(keys[i] ?? "", item, count ? `× ${formatNumber(count)}` : slot)]
            );
            return section(title, note.join(" · "), shown.length ? PressGrid({}, ...shown) : null);
        };
        const { plan, compare } = value;
        const stats = (compare?.stats ?? [])
            .filter(moved)
            .sort(
                (x, y) =>
                    (y.label === goal.main) - (x.label === goal.main) ||
                    isUp(y) - isUp(x) ||
                    (isUp(x) ? size(y) - size(x) : size(x) - size(y))
            );
        const hour = compare?.hour?.rows.filter(moved) ?? [];
        const view = div(
            { class: "wardrobe-every" },
            stats.length || !plan.worn
                ? section(
                      "Before and after",
                      plan.worn
                          ? "Worn now"
                          : `${counted(plan.changes, "slot")} ${plan.changes === 1 ? "changes" : "change"}`,
                      stats.length ? numbers(stats) : null
                  )
                : null,
            hour.length ? section("An hour of AFK", compare.hour.activity, numbers(hour)) : null,
            ...plan.sections.map(partView),
            plan.notes.length
                ? section("Not available", null, div({ class: "wardrobe-notes" }, ...plan.notes.map((note) => p(note))))
                : null
        );
        void want(plan.sections.flatMap(picturesOf).filter(Boolean)).then(() => paintInTurn(paints));
        return view;
    };

    // The buttons wait here while nothing is pressed.
    const parked = div({ class: "wardrobe-doing", hidden: true }, doing);
    const hasGoals = () => goals.val.length > 0;
    // Read before `saidOn`, which no line follows by itself.
    const saidHere = () => (said.said.val && saidOn === null ? said.said.val : null);
    const rest = div(
        { class: "wardrobe-goal wardrobe-rest" },
        div(
            { class: "press-head" },
            div(
                { class: "press-head__art", "aria-hidden": "true" },
                HeadArt(() => `class:${status.val?.characterClass ?? 0}`)
            ),
            div(
                { class: "press-head__words" },
                h2({ class: "press-head__name" }, () =>
                    hasGoals() ? `What should ${who()} be good at?` : `What ${who()} wears`
                ),
                p(
                    { class: () => `press-head__line is-quiet${saidHere()?.kind === "failed" ? " is-failed" : ""}` },
                    () =>
                        saidHere()
                            ? upper(saveFailureReason(said.said.val.text))
                            : hasGoals()
                              ? "Press a goal to see what gets better."
                              : "Make it perfect, or save it as a set."
                )
            )
        ),
        parked
    );
    const list = div(
        { class: "tabbed-list no-tabs has-tools" },
        div({ class: "tabbed-list__body" }, goalsView, () => {
            const goal = openGoal();
            return goal && every.val && !press.sheet.val ? slotsOf(goal) : div();
        })
    );
    const side = PressSide({ press, list, name: "Goal", rest, detail });

    // Another thing pressed: its plan is read, and the buttons stand on its side. A question is about the one before.
    let was = null;
    van.derive(() => {
        const id = press.open.val;
        const here = goals.val && places.get(id);
        tray.drop();
        if (id === null && every.rawVal) {
            every.val = false;
            // Its tile was hidden behind the slots as they closed, so it couldn't take the focus.
            const tile = press.tiles.get(was)?.node;
            requestAnimationFrame(() => {
                if (document.activeElement === document.body) tile?.focus({ preventScroll: true });
            });
        }
        // Put where it already is, it would lose the focus inside it.
        const spot = here ?? parked;
        if (doing.parentNode !== spot) spot.append(doing);
        const goal = goals.rawVal.find((each) => each.id === id);
        // A load reads the goal that is open as it ends; one pressed since then is read here.
        if (goal && (id !== was || !loading.rawVal) && planOf(id).rawVal?.round !== round.rawVal)
            void Promise.resolve().then(() => readGoal(goal));
        was = id;
        if (goal) void want(PART_IDS.map((part) => `${PARTS[part].kind}:${PARTS[part].face}`));
        if (id === null) void want([`class:${status.rawVal?.characterClass ?? 0}`]);
    });
    // The slots start at their top; the goals come back where they were.
    let goalsAt = null;
    van.derive(() => {
        const showsSlots = every.val && !press.sheet.val;
        const { scroller } = press;
        if (!scroller || showsSlots === (goalsAt !== null)) return;
        const to = showsSlots ? 0 : goalsAt;
        goalsAt = showsSlots ? scroller.scrollTop : null;
        requestAnimationFrame(() => (scroller.scrollTop = to));
    });
    // A search is for the goals.
    van.derive(() => searchHits.val && (every.val = false));

    load();

    return PersistentAccountListPage({
        rootClass: "tab-container scroll-container press-page",
        title: "Wardrobe",
        description: "Ready-made sets of gear, food, cards and more, each for one goal.",
        actions: RefreshButton({
            onRefresh: () => {
                failedOn.val = null;
                said.clear();
                return load();
            },
            disabled: busy,
        }),
        state: { loading, error },
        loadingText: "Reading the wardrobe",
        errorTitle: "Couldn't read the wardrobe",
        initialWrapperClass: "account-list",
        body: div(
            {
                class: () =>
                    joinClasses(
                        "account-list account-list--tabbed wardrobe-page",
                        !pictures.val && "no-pictures",
                        // PressSide's size for a right side under 356 px.
                        press.sizes.val.choice < 2 && "is-tight"
                    ),
            },
            list,
            side
        ),
    });
};

export default definePage({
    id: "account.wardrobe",
    world: "account",
    system: "Player",
    tab: "Wardrobe",
    description: "Ready-made sets of gear, food, cards and more, each for one goal.",
    keywords: ["Wardrobe", "Loadouts", "Perfect Equipped", "Equipment", "Gear"],
    component: WardrobePage,
});

/**
 * W3 — Construction: Buildings Tab
 *
 * Data sources:
 *   gga.TowerInfo[i]       — current level of building i
 *   gga.TowerInfo[i + 27]  — pending/target level of building i
 *   cList.TowerInfo[i][0]  — building name
 *   cList.TowerInfo[i][8]  — base max level
 *
 * Real max level is the base cap plus the game's Workbench helper
 * (read through the injected ActorEvents bridge, not reimplemented in the UI).
 *
 * When setting a building level, write both TowerInfo[i] and TowerInfo[i + 27].
 *
 * One list in the game's order, in its three kinds; Max all sits in the tray and acts on the buildings the top bar's search shows.
 */

/*
 * W3 - Construction: Cogs Tab
 *
 * Data sources:
 *   gga.FlagUnlock[0..119]          - unlock/charge state per slot:
 *                                      0 = locked, positive = charging toward unlock, <= -11 = unlocked
 *   cList.FlagReqs[0..95]     - raw charge cap for each main-board slot;
 *                                      game multiplies by x25 to get the displayed cap
 *   gga.FlagsPlaced[0..N]           - array of slot indices where flags are placed;
 *                                      -1 marks an empty/cleared entry
 *   gga.CogOrder[0..251]            - cog or player name per game slot:
 *                                      board [0-95], player shelf [96-107],
 *                                      cog shelf [108-227], tiny cogs [228-251]
 *   gga.CogMap[0..251].h            - stat fields per slot (a-k); each key is a named bonus
 *   cList.CogMatrices               - the spots each reach covers, as [columns, rows] away
 *
 * Side-rail UI slots (96-119) map to CogOrder[228-251] (tiny cog range): two rows under the board.
 * A board cog's kind, reach and stats are its name and stats: every change writes both together (saveCog).
 * FlagReq formula for main slots: 25 * cList.FlagReqs[index].
 * FlagReq formula for side slots:
 *   5e6 * (1 + min(9, 9*(b-96)) + max(0, 10*(b-97))) * 4^(b-96)
 *   Source: p._customBlock_WorkbenchStuff("FlagReq", b, e) - game line 12134
 *
 * When locking/unlocking a slot that has a flag, the corresponding FlagsPlaced
 * entry must also be cleared (set to -1) to prevent the flag-charge system from
 * overwriting the -11 sentinel and re-locking the slot.
 *
 * Locking is blocked whenever a cog or player occupies the slot (CogOrder != "Blank").
 *
 * Cogs move without this page: in the game, and by Automation > Construction > Cogs. So every write goes to the game with
 * what the page shows in that slot (writeToSlot), and the board is read again each time the page is shown.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage, whenLeft, whenShown } from "../../../menu/menuModel.js";
import { isSearching, shownBySearch } from "../../../menu/pageSearch.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { TabbedList } from "../../../components/views/account/tabShared.js";
import { EmptyState } from "../../../components/EmptyState.js";
import { ClampedLevelRow } from "../../../components/views/account/ClampedLevelRow.js";
import { AccountRow, RowTitles } from "../../../components/views/account/components/AccountRow.js";
import { AccountSection } from "../../../components/views/account/components/AccountSection.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { rowPictures } from "../../../components/views/account/components/GamePicture.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import {
    buildNodes,
    bonusText,
    cleanName,
    joinClasses,
    createStaticRowReconciler,
    largeFormatter,
    largeParser,
    oneAtATime,
    readLevelDefinitions,
    runBulkSet,
    toNum,
    useWriteStatus,
    writeManyVerified,
    writeVerified,
    linesOf,
} from "../../../components/views/account/accountShared.js";

import { gga, readCList, readComputed, readComputedMany } from "../../../services/api.js";
import { Icons } from "../../../assets/icons.js";
import { toIndexedArray } from "../../../utils/index.js";
import { formatNumber, parseNumber } from "../../../utils/numberFormat.js";
import { SaveState, saveStateClass, useAutoSave } from "../../../components/views/account/autoSave.js";
import { NumberInput, getNumberInputLiveRaw, setNumberInputValue } from "../../../components/NumberInput.js";
import { PickInPlace } from "../../../components/views/account/components/PickInPlace.js";
import { StepPicker } from "../../../components/views/account/components/StepPicker.js";

const { div, button, span, p } = van.tags;

const MAIN_COLS = 12;
const MAIN_ROWS = 8;
const MAIN_SLOT_COUNT = MAIN_COLS * MAIN_ROWS; // 96
const SIDE_SLOT_COUNT = 12;
const LEFT_SIDE_START = MAIN_SLOT_COUNT; // 96
const TOTAL_SLOT_COUNT = MAIN_SLOT_COUNT + SIDE_SLOT_COUNT * 2; // 120

const UNLOCKED_SENTINEL = -11;
// What a save says when its slot holds another cog than the one shown. The board is read again by itself.
const COGS_MOVED = "Cogs moved. Not saved.";
// CogOrder[228..251] = tiny cog slots (24 slots), mapped to side-rail UI indices 96..119
const COGORDER_SIDE_START = 228;

const PREMIUM_COG_IDS = new Set(["CogY", "CogZA00", "CogZA01", "CogZA02", "CogZA03"]);

/*
 * A cog's kind is the character after "Cog" in its name (CogOrder), and its shape the rest: its reach's two letters, or
 * A (one stat) or B (more) with a picture number. The game makes each kind with these reaches (_customEvent_
 * WorkbenchStuff2 "k", version 146) and has a picture for each name they give. Sniper (cn) it never makes.
 * The board's sums read only the stats (CogMap), never the name: the name gives the cog its picture and its own name.
 */
const REACH = {
    adjacent: { code: "ad", name: "Adjay", words: "The 4 spots next to it", matrix: 0 },
    diagonal: { code: "di", name: "Diggle", words: "The 4 spots on its corners", matrix: 1 },
    up: { code: "up", name: "Uppy", words: "6 spots above it", matrix: 4 },
    down: { code: "do", name: "Downer", words: "6 spots below it", matrix: 5 },
    left: { code: "le", name: "Leff", words: "6 spots to its left", matrix: 2 },
    right: { code: "ri", name: "Rite", words: "6 spots to its right", matrix: 3 },
    row: { code: "ro", name: "Rowow", words: "Its whole row" },
    column: { code: "co", name: "Collumm", words: "Its whole column" },
    corners: { code: "cr", name: "Omni", words: "4 spots two steps out on the diagonals", matrix: 8 },
    around: { name: "Yang", words: "12 spots around it", matrix: 10 },
    everything: { name: "Yin", words: "The whole board" },
};
const KINDS = [
    { key: "0", name: "Nooby", reach: ["adjacent", "diagonal"] },
    { key: "1", name: "Decent", reach: ["adjacent", "diagonal", "up", "down", "left", "right"] },
    { key: "2", name: "Superb", reach: ["adjacent", "diagonal", "up", "down", "left", "right", "row", "column"] },
    { key: "3", name: "Ultimate", reach: ["up", "down", "left", "right", "row", "column", "corners"] },
    // The game makes a jeweled cog with build rate and EXP bonus, and with a reach one of two boosts; never the others.
    { key: "C", name: "Jeweled", reach: ["row", "column"], stats: ["a", "d", "e", "f"] },
    // Each time the board opens, the game sets every Yang cog's build rate and EXP boosts and drops its flaggy boost.
    { key: "Y", name: "Yang", reach: ["around"], gameSets: ["e", "f", "g"] },
];
const kindByKey = (key) => KINDS.find((kind) => kind.key === key);
// What each stat does (the game's board sums, _customEvent_WorkbenchStuff2 "m"): a, c and d count over the whole
// board, the boosts only on the spots the cog's reach (h) reaches; b counts only on characters, k does nothing.
const STATS = {
    a: { name: "Build rate", note: "Per hour" },
    c: { name: "Flaggy rate", note: "Per hour" },
    d: { name: "Construction EXP bonus", note: "% for the whole board", percent: true },
    e: { name: "Build rate boost", note: "% to what it reaches", percent: true, boost: true },
    g: { name: "Flaggy rate boost", note: "% to what it reaches", percent: true, boost: true },
    f: { name: "Character EXP boost", note: "% to characters it reaches", percent: true, boost: true },
    j: { name: "Flag speed boost", note: "% to flags it reaches", percent: true, boost: true },
    b: { name: "Construction EXP", note: "Counts only on characters", dead: true },
    k: { name: "Nothing", note: "The game's empty stat", dead: true },
};
const BOOSTS = Object.keys(STATS).filter((key) => STATS[key].boost);
const statKeys = (stats) => Object.keys(STATS).filter((key) => Object.prototype.hasOwnProperty.call(stats ?? {}, key));

/** The kind a cog's name says ("0" to "3", "C" jeweled, "Y" Yang), or null for anything else. */
export const cogKind = (id) => {
    const name = String(id ?? "");
    if (name === "CogY") return "Y";
    if (/^CogCry[0-5]$/.test(name)) return "C";
    return /^Cog[0-3](A\d\d?|B\d|[a-z]{2})$/.test(name) ? name.charAt(3) : null;
};

/**
 * The name the game gives a cog of `kind` with these stats: its reach's letters, or A (one stat) or B (more) with the
 * picture number it had, as far as the kind has pictures (Nooby 1 to Ultimate 4). A00, the game's plain first cog,
 * stays. A jeweled cog keeps its gem; `oldId` CogCry<n> picks one.
 */
export const cogIdFor = (kind, stats, oldId) => {
    if (kind === "Y") return "CogY";
    if (kind === "C") return `CogCry${/^CogCry([0-5])$/.exec(oldId)?.[1] ?? 0}`;
    const code = REACH[stats.h]?.code;
    if (code) return `Cog${kind}${code}`;
    const number = /^Cog\d[AB](\d\d?)$/.exec(oldId)?.[1] ?? "0";
    if (number === "00") return `Cog${kind}A00`;
    const shape = Object.keys(stats).length === 1 ? "A" : "B";
    return `Cog${kind}${shape}${Math.min(Number(number), Number(kind) + 1)}`;
};

/** A cog made another kind: a reach the kind can't have goes with its boosts, and so do stats it can't have. */
export const toKind = (stats, key) => {
    const kind = kindByKey(key);
    const next = { ...stats };
    const said = [];
    if (key === "Y") next.h = "around";
    else if (next.h !== undefined && !kind.reach.includes(next.h)) {
        const boosted = BOOSTS.some((stat) => stat in next);
        said.push(`${kind.name} cogs can't reach like ${REACH[next.h]?.name ?? next.h}.`);
        if (boosted) said.push("Its boosts went with it.");
        delete next.h;
        BOOSTS.forEach((stat) => delete next[stat]);
    }
    const lost = statKeys(next).filter((stat) => kind.stats && !kind.stats.includes(stat));
    lost.forEach((stat) => delete next[stat]);
    if (lost.length)
        said.push(
            `${kind.name} cogs can't have ${lost.map((stat) => STATS[stat].name).join(" or ")}, so ${lost.length > 1 ? "they're" : "it's"} gone.`
        );
    return { stats: next, said: said.join(" ") };
};

/** A cog given another reach ("none" for none): no reach takes its boosts; a first reach brings a boost along. */
export const toReach = (stats, reach) => {
    const next = { ...stats };
    if (reach === "none") {
        const boosted = BOOSTS.some((stat) => stat in next);
        delete next.h;
        BOOSTS.forEach((stat) => delete next[stat]);
        return { stats: next, said: boosted ? "No reach, so its boosts went too." : "" };
    }
    if (next.h === undefined && !BOOSTS.some((stat) => stat in next)) next.e = 10;
    next.h = reach;
    return { stats: next, said: "" };
};

/** The stats a cog of `key` can be given: the board's, and with a reach its boosts, but none the game sets itself. */
export const addableStats = (key, stats) => {
    // A Refresh that finds a character or a Yin part in the spot reads the old rows once more, with no kind.
    const { stats: allowed, gameSets = [] } = kindByKey(key) ?? {};
    return ["a", "c", "d", ...(stats.h !== undefined ? BOOSTS : [])].filter(
        (stat) => !(stat in stats) && (!allowed || allowed.includes(stat)) && !gameSets.includes(stat)
    );
};

/**
 * Why `next` can't be saved as cog `nextId` over `stats` as cog `id`, or null when it can: a reach or a new stat its kind
 * can't have, a value the game sets, or no stat left that counts. A save checks it when its turn comes, as a save before
 * it may have changed the cog's kind since the pick was offered. A cog the game made keeps what it has.
 */
export const refuseChange = (stats, id, next, nextId) => {
    const kind = kindByKey(cogKind(nextId));
    const newKind = kind.key !== cogKind(id);
    if (newKind || next.h !== stats.h) {
        if (next.h === undefined && kind.key === "Y") return "Yang cogs always reach around them.";
        if (next.h !== undefined && !kind.reach.includes(next.h))
            return `${kind.name} cogs can't reach like ${REACH[next.h]?.name ?? next.h}.`;
    }
    for (const key of statKeys(next)) {
        if ((newKind || !(key in stats)) && kind.stats && !kind.stats.includes(key))
            return `${kind.name} cogs can't have ${STATS[key].name}.`;
        if (next[key] !== stats[key] && kind.gameSets?.includes(key))
            return `The game sets a ${kind.name} cog's ${STATS[key].name}.`;
    }
    const counts = (all) => statKeys(all).some((key) => !STATS[key].dead);
    return counts(stats) && !counts(next) ? "A cog keeps at least one stat." : null;
};

/** The board spots a cog's reach covers from `spot`: rows of the game's CogMatrices are [columns, rows] away. */
export const reachOf = (pattern, spot, matrices) => {
    const column = spot % MAIN_COLS;
    const row = Math.floor(spot / MAIN_COLS);
    const others = [...Array(MAIN_SLOT_COUNT).keys()].filter((other) => other !== spot);
    if (pattern === "row") return others.filter((other) => Math.floor(other / MAIN_COLS) === row);
    if (pattern === "column") return others.filter((other) => other % MAIN_COLS === column);
    if (pattern === "everything") return others;
    return (matrices[REACH[pattern]?.matrix] ?? [])
        .map(([x, y]) => [column + Number(x), row + Number(y)])
        .filter(([x, y]) => x >= 0 && x < MAIN_COLS && y >= 0 && y < MAIN_ROWS)
        .map(([x, y]) => x + MAIN_COLS * y);
};

// The cogs' pictures: line shapes in the kind's colour, never the game's art. A cog has more teeth the better its kind;
// the mark inside says its reach.
const svgTag = van.tags("http://www.w3.org/2000/svg");
const MARKS = {
    up: "M12 14.5v-5M9.8 11.6 12 9.4l2.2 2.2",
    down: "M12 9.5v5M9.8 12.4 12 14.6l2.2-2.2",
    left: "M14.5 12h-5M11.6 9.8 9.4 12l2.2 2.2",
    right: "M9.5 12h5M12.4 9.8 14.6 12l-2.2 2.2",
    row: "M8.8 12h6.4",
    column: "M12 8.8v6.4",
    adjacent: "M12 9.6v4.8M9.6 12h4.8",
    diagonal: "m10.3 10.3 3.4 3.4M13.7 10.3l-3.4 3.4",
};
const teeth = (n, r1, r2, c = 12) =>
    Array.from({ length: n }, (_, i) => {
        const a = (i / n) * Math.PI * 2 + Math.PI / n;
        const at = (r) => `${(c + Math.cos(a) * r).toFixed(2)} ${(c + Math.sin(a) * r).toFixed(2)}`;
        return `M${at(r1)}L${at(r2)}`;
    }).join("");
const dot = (cx, cy, r = 0.7) => svgTag.circle({ cx, cy, r, fill: "currentColor" });
const picture = (tone, ...shapes) =>
    svgTag.svg(
        {
            viewBox: "0 0 24 24",
            class: `cogs-pic cogs-pic--${tone}`,
            fill: "none",
            stroke: "currentColor",
            "stroke-width": "1.6",
            "stroke-linecap": "round",
            "stroke-linejoin": "round",
            "aria-hidden": "true",
        },
        ...shapes
    );
const cogShape = (tone, count, mark) =>
    picture(tone, svgTag.circle({ cx: 12, cy: 12, r: 6 }), svgTag.path({ d: teeth(count, 6, 8.6) }), mark);
const reachMark = (pattern, plain) => {
    if (pattern === "corners") return svgTag.g(dot(10, 10), dot(14, 10), dot(10, 14), dot(14, 14));
    return MARKS[pattern] ? svgTag.path({ d: MARKS[pattern] }) : plain;
};

/** A spot's picture, from the name and stats in it; null for an empty spot. */
const CogPicture = (id, stats = {}) => {
    const name = String(id ?? "Blank");
    if (name === "Blank") return null;
    if (isPlayerCog(name))
        return picture(
            "player",
            svgTag.circle({ cx: 12, cy: 9, r: 3.2 }),
            svgTag.path({ d: "M6 19c0-3.3 2.7-6 6-6s6 2.7 6 6" })
        );
    if (/^CogZA0[0-3]$/.test(name)) {
        // A quarter of the Yin cog: the four make one round cog as a 2×2 square.
        const part = Number(name.slice(-1));
        const cx = part % 2 ? 2 : 22;
        const cy = part > 1 ? 2 : 22;
        return picture("yin", svgTag.circle({ cx, cy, r: 15 }), svgTag.circle({ cx, cy, r: 8 }));
    }
    if (name.startsWith("CogSm"))
        return picture("tiny", svgTag.circle({ cx: 12, cy: 12, r: 4 }), svgTag.path({ d: teeth(6, 4, 6.4) }));
    const kind = cogKind(name);
    if (kind === "Y") return cogShape("yang", 6, dot(12, 12, 1.6));
    if (kind === "C")
        return cogShape("jeweled", 9, reachMark(stats.h, svgTag.path({ d: "M12 9.4 14.6 12 12 14.6 9.4 12Z" })));
    const plain = svgTag.circle({ cx: 12, cy: 12, r: 1.8 });
    if (kind === null) return cogShape("other", 8, plain);
    return cogShape(`tier-${kind}`, [7, 8, 10, 12][Number(kind)], reachMark(stats.h, plain));
};

const FlagMark = () =>
    svgTag.svg(
        {
            viewBox: "0 0 24 24",
            class: "cogs-flag",
            fill: "none",
            stroke: "currentColor",
            "stroke-width": "2",
            "stroke-linecap": "round",
            "stroke-linejoin": "round",
            "aria-hidden": "true",
        },
        svgTag.path({ d: "M7 20V5M7 5h9l-2 3.5 2 3.5H7" })
    );

const isMainSlot = (index) => index >= 0 && index < MAIN_SLOT_COUNT;
const isSideSlot = (index) => index >= MAIN_SLOT_COUNT && index < TOTAL_SLOT_COUNT;
const TINY_COG_TYPES = new Set(["_", "a", "b"]);
const TINY_COG_MAX_TIER = 11;

const getCogOrderIndex = (uiIndex) =>
    uiIndex < MAIN_SLOT_COUNT ? uiIndex : COGORDER_SIDE_START + (uiIndex - MAIN_SLOT_COUNT);

const getTinyTier = (cogId) => {
    const id = String(cogId ?? "");
    if (!id.startsWith("CogSm")) return null;
    const tier = Number(id.substring(6));
    return Number.isFinite(tier) ? tier : null;
};

const getTinyTypeCode = (cogId) => {
    const id = String(cogId ?? "");
    return id.startsWith("CogSm") ? id.charAt(5) || null : null;
};

const clampTinyTier = (value) => Math.max(0, Math.min(TINY_COG_MAX_TIER - 1, Math.round(toNum(value))));

const cloneCogMapStats = (entry) => {
    if (!entry || typeof entry !== "object" || !entry.h || typeof entry.h !== "object") return {};
    return { ...entry.h };
};

const getSlotState = (rawValue) => {
    const val = toNum(rawValue);
    if (val <= UNLOCKED_SENTINEL) return "unlocked";
    if (val === 0) return "locked";
    return "charging";
};

/** Where a spot is, in the player's words: "Row 5 · spot 1", "Tiny spot 3". */
const spotName = (index) =>
    isMainSlot(index)
        ? `Row ${Math.floor(index / MAIN_COLS) + 1} · spot ${(index % MAIN_COLS) + 1}`
        : `Tiny spot ${index - LEFT_SIDE_START + 1}`;

const getSideSlotCap = (index) => {
    const r0 = Math.round(index - 96);
    const r1 = Math.round(index - 97);
    return Math.round(5e6 * (1 + Math.min(9, 9 * r0) + Math.max(0, 10 * r1)) * Math.pow(4, r0));
};

const formatMainCharge = (rawValue, rawCap) => {
    const state = getSlotState(rawValue);
    const cap = Math.max(0, Math.round(toNum(rawCap) * 25));
    const capLabel = cap > 0 ? formatNumber(cap) : "?";
    const cur = state === "locked" ? 0 : Math.max(0, Math.round(toNum(rawValue)));
    return `${formatNumber(cur)} / ${capLabel}`;
};

const formatSideCharge = (rawValue, index) => {
    const cur = Math.max(0, Math.round(toNum(rawValue)));
    const cap = getSideSlotCap(index);
    return `${formatNumber(cur)} / ${formatNumber(cap)}`;
};

const stateLabel = (state) => {
    if (state === "unlocked") return "Unlocked";
    if (state === "locked") return "Locked";
    return "Unlocking";
};

const isPlayerCog = (cogId) => String(cogId ?? "").startsWith("Player_");

// One status line that stays in place, so assistive technology hears each change. A `reason` stands before the labels.
const renderWriteStatus = (statusState, labels, reason) =>
    span(
        {
            class: () => {
                const status = reason() ? "error" : statusState.val;
                return `write-status${status ? ` write-status--${status}` : ""}`;
            },
            role: "status",
        },
        () => reason() || (labels[statusState.val] ?? "")
    );

/**
 * One of the cog's values as the shared value row: what it is, what it means under it, and its field or pick.
 * `save` (a useAutoSave) saves this row on its own; `state` only shows one that a group of rows shares.
 */
const CogsEditorRow = ({ stat, name, meaning, inputNode, save = null, state = save, rowProps = {}, extraClass = "" }) =>
    AccountRow({
        rowClass: () =>
            joinClasses(
                "account-row--value",
                typeof extraClass === "function" ? extraClass() : extraClass,
                state && saveStateClass(state.status.val, state.undo)
            ),
        rowProps: { "data-stat": stat, ...(save?.handlers ?? {}), ...rowProps },
        info: RowTitles({ bonus: name, name: meaning }),
        controls: [state ? SaveState(state) : null, inputNode],
    });

// A value the game holds that can't be changed here, as the row's text.
const CogsValue = (text, word = false) => span({ class: joinClasses("cogs-value", word && "cogs-value--word") }, text);

const CogsTab = () => {
    // The cog's saves go one at a time, each from the stats the one before it left: kind, reach, gem, a stat added or
    // taken away, and each stat's own field. A read waits for them.
    const inTurn = oneAtATime();
    const { loading, error, run } = useAccountLoad({ label: "Cogs", busy: inTurn.busy });

    const activeSlot = van.state(null);
    const slotValues = Array.from({ length: TOTAL_SLOT_COUNT }, () => van.state(0));
    const slotCaps = Array.from({ length: MAIN_SLOT_COUNT }, () => van.state(0));
    const flaggedSlots = van.state(new Set());
    const flagsRaw = van.state([]);
    // Lock and Unlock wait for a read of the board that worked: before it, every slot reads as locked and no flag is
    // known, so an Unlock would leave the slot's flag behind.
    const loaded = van.state(false);
    const cogOrders = Array.from({ length: TOTAL_SLOT_COUNT }, () => van.state("Blank"));
    const cogMapStats = Array.from({ length: TOTAL_SLOT_COUNT }, () => van.state({}));
    // The game's CogMatrices: for each reach that isn't a row or column, the spots it reaches as [columns, rows] away.
    const matrices = van.state([]);
    const activeCogName = van.state("Blank");
    const activeCogNameStatus = van.state("idle");
    const cogNameCache = new Map();
    let activeCogNameRequestId = 0;
    const tinyTypeInput = van.state("_");
    const tinyTierInput = van.state("1");

    const { status: lockStatus, run: runLockWrite, clearStatus: clearLockStatus } = useWriteStatus({ errorMs: 0 });
    // One Lock or Unlock runs at a time, and its result shows only on the slot it was for. A failure waits until
    // that slot is open, then shows like any other result.
    const lockSlot = van.state(null);
    const shownLockStatus = van.derive(() => (activeSlot.val === lockSlot.val ? lockStatus.val : null));
    let lockErrorTimer = null;
    van.derive(() => {
        if (shownLockStatus.val !== "error") return;
        clearTimeout(lockErrorTimer);
        // It clears only the failure it showed: another slot's later one waits for that slot to open.
        const shownFor = lockSlot.rawVal;
        lockErrorTimer = setTimeout(() => {
            if (lockStatus.val === "error" && lockSlot.val === shownFor) clearLockStatus();
        }, 1200);
    });

    const getActiveIndex = () => activeSlot.val ?? 0;
    const getSlotCogId = (index) => String(cogOrders[index].val ?? "Blank");

    // The slot whose last save found another cog there, until the next save, read or opened slot.
    const movedAt = van.state(null);
    // Goes up when the open slot holds another cog: its fields are built again, and what was typed for the old cog goes.
    const cogVersion = van.state(0);
    // Each slot's count of cogs the page has found there: it goes up when a read or a refused save finds another cog
    // than the page showed. A save asked for one cog is never made to the next one.
    const slotSeen = Array(TOTAL_SLOT_COUNT).fill(0);
    const cogsMoved = (index) => {
        cogVersion.val++;
        slotSeen[index]++;
        void load();
        movedAt.val = index;
        return new Error(COGS_MOVED);
    };
    // Write a value of slot `index`, only while the game still holds the cog shown there: its name and, for one of its
    // stats, all its stats, as cogs share names. Otherwise nothing is written, and the board is read again.
    const writeToSlot = async (index, path, value) => {
        movedAt.val = null;
        try {
            await writeVerified(path, value, {
                still: [{ path: `CogOrder[${getCogOrderIndex(index)}]`, value: getSlotCogId(index), undo: true }],
            });
        } catch (error) {
            if (!error.changedSince) throw error;
            throw cogsMoved(index);
        }
    };

    /**
     * Saves a board cog: `change(stats, id)` gives its new stats, and its new name when that changes, from what the
     * page shows when the save's turn comes. One write of the spot's name and stats together, made only while the
     * game still holds the cog shown there; otherwise nothing is written and the board is read again.
     * Resolves to what a row's save takes: `{ warning }` says what else the change took, `{ cancelled }` nothing to do.
     * `seen`: the slot's slotSeen when the editor was built for the cog; once another is found there, nothing is saved.
     */
    const saveCog = (index, change, seen) =>
        inTurn(async () => {
            if (slotSeen[index] !== seen) {
                movedAt.val = index;
                throw new Error(COGS_MOVED);
            }
            const id = getSlotCogId(index);
            const stats = cogMapStats[index].rawVal;
            const { stats: next, id: nextId = id, said = "" } = change(stats, id);
            if (nextId === id && JSON.stringify(next) === JSON.stringify(stats)) return { cancelled: true };
            const refused = refuseChange(stats, id, next, nextId);
            if (refused) throw new Error(refused);
            const order = { path: `CogOrder[${index}]`, value: id };
            const map = { path: `CogMap[${index}].h`, value: stats };
            // A new value for one stat writes that stat alone, so its Undo puts back only it.
            const sameStats = nextId === id && Object.keys(next).join() === Object.keys(stats).join();
            const [only, ...more] = Object.keys(next).filter((key) => next[key] !== stats[key]);
            // The stats as a whole are checked too, as cogs share names.
            const still = [{ ...order, undo: true }, map];
            movedAt.val = null;
            try {
                if (sameStats && only && !more.length)
                    await writeVerified(`${map.path}.${only}`, next[only], { still });
                else if (nextId === id) await writeVerified(map.path, next, { still });
                else
                    await writeManyVerified([
                        { path: order.path, value: nextId, expect: id, together: true },
                        { path: map.path, value: next, expect: stats, together: true },
                    ]);
            } catch (error) {
                if (error.changedSince || error.results?.some((result) => result.error === "changed since"))
                    throw cogsMoved(index);
                // A write with no answer may have landed: the board is read again before the next save starts from it.
                if (!error.results) await load();
                throw error;
            }
            // The same stats with new values change in place, so a field holding a draft keeps it.
            if (statKeys(next).join() === statKeys(stats).join() && next.h === stats.h && nextId === id)
                Object.assign(stats, next);
            else cogMapStats[index].val = next;
            if (nextId !== id) {
                cogOrders[index].val = nextId;
                if (activeSlot.val === index) void refreshActiveCogName(index);
            }
            return said ? { warning: said } : {};
        });

    // A tiny cog id being written, by slot: reopening the slot meanwhile shows it, not the one it replaces.
    const pendingTiny = new Map();
    const syncTinyInputsFromSlot = (index) => {
        if (!isSideSlot(index)) return;
        const cogId = pendingTiny.get(index) ?? getSlotCogId(index);
        const typeCode = getTinyTypeCode(cogId);
        tinyTypeInput.val = TINY_COG_TYPES.has(typeCode) ? typeCode : "_";
        tinyTierInput.val = String(clampTinyTier(getTinyTier(cogId)) + 1);
    };

    const resolveCogName = async (cogId) => {
        const id = String(cogId ?? "Blank");
        if (!id || id === "Blank") return "Blank";
        if (isPlayerCog(id)) return id.substring("Player_".length) || id;
        if (cogNameCache.has(id)) return cogNameCache.get(id);
        const computedName = await readComputed("runCodeType", id, []);
        const parsedName = computedName ? String(computedName).replaceAll("_", " ") : id;
        cogNameCache.set(id, parsedName);
        return parsedName;
    };

    const refreshActiveCogName = async (index) => {
        const reqId = ++activeCogNameRequestId;
        const cogId = getSlotCogId(index);
        activeCogName.val = cogId;
        activeCogNameStatus.val = "loading";
        try {
            const name = await resolveCogName(cogId);
            if (reqId !== activeCogNameRequestId) return;
            activeCogName.val = name;
            activeCogNameStatus.val = "success";
        } catch {
            if (reqId !== activeCogNameRequestId) return;
            activeCogName.val = cogId;
            activeCogNameStatus.val = "error";
        }
    };

    const load = async () => {
        movedAt.val = null;
        return run(async () => {
            const [rawUnlock, rawCaps, rawFlags, rawCogOrder, rawCogMap, rawMatrices] = await Promise.all([
                gga("FlagUnlock"),
                readCList("FlagReqs"),
                gga("FlagsPlaced"),
                gga("CogOrder"),
                gga("CogMap"),
                matrices.rawVal.length ? matrices.rawVal : readCList("CogMatrices"),
            ]);

            const unlockArr = toIndexedArray(rawUnlock ?? []);
            const capArr = toIndexedArray(rawCaps ?? []);
            const flagsArr = toIndexedArray(rawFlags ?? []);
            const cogOrderArr = toIndexedArray(rawCogOrder ?? []);
            const cogMapArr = toIndexedArray(rawCogMap ?? []);
            const nextSlotValues = Array.from({ length: TOTAL_SLOT_COUNT }, (_, i) => toNum(unlockArr[i]));
            const nextSlotCaps = Array.from({ length: MAIN_SLOT_COUNT }, (_, i) => toNum(capArr[i]));
            const nextFlagsRaw = [...flagsArr];
            const nextFlaggedSlots = new Set(nextFlagsRaw.map((v) => toNum(v)).filter((v) => v >= 0));
            const nextCogOrders = Array.from({ length: TOTAL_SLOT_COUNT }, (_, i) => {
                const cogIdx = getCogOrderIndex(i);
                return cogOrderArr[cogIdx] ?? "Blank";
            });
            const nextCogMapStats = Array.from({ length: TOTAL_SLOT_COUNT }, (_, i) => {
                const cogIdx = getCogOrderIndex(i);
                return cloneCogMapStats(cogMapArr[cogIdx]);
            });

            // Another cog: another name or other stats. New values alone are the same cog's.
            const another = (i) =>
                nextCogOrders[i] !== cogOrders[i].rawVal ||
                statKeys(nextCogMapStats[i]).join() !== statKeys(cogMapStats[i].rawVal).join();
            const at = getActiveIndex();
            if (isMainSlot(at) && another(at)) cogVersion.val++;
            for (let i = 0; i < TOTAL_SLOT_COUNT; i++) {
                if (another(i)) slotSeen[i]++;
                slotValues[i].val = nextSlotValues[i];
                cogOrders[i].val = nextCogOrders[i];
                cogMapStats[i].val = nextCogMapStats[i];
            }
            for (let i = 0; i < MAIN_SLOT_COUNT; i++) slotCaps[i].val = nextSlotCaps[i];
            matrices.val = toIndexedArray(rawMatrices ?? []).map((row) => toIndexedArray(row).map(toIndexedArray));

            flaggedSlots.val = nextFlaggedSlots;
            flagsRaw.val = nextFlagsRaw;
            loaded.val = true;
            if (activeSlot.val !== null) {
                void refreshActiveCogName(activeSlot.val);
                syncTinyInputsFromSlot(activeSlot.val);
            }
        });
    };

    const setSlotLockState = async (index, unlock) => {
        const next = unlock ? UNLOCKED_SENTINEL : 0;
        lockSlot.val = index;
        await runLockWrite(async () => {
            // The flag goes first: if that fails the slot is as it was, and if the slot's write fails the flag's
            // removal stays, so the press can be tried again either way.
            if (flaggedSlots.val.has(index)) {
                const arr = flagsRaw.val;
                const pos = arr.findIndex((v) => toNum(v) === index);
                if (pos >= 0) {
                    const flagPath = `FlagsPlaced[${pos}]`;
                    await writeToSlot(index, flagPath, -1);
                    const newRaw = [...arr];
                    newRaw[pos] = -1;
                    flagsRaw.val = newRaw;
                    const newFlagged = new Set(flaggedSlots.val);
                    newFlagged.delete(index);
                    flaggedSlots.val = newFlagged;
                }
            }

            await writeToSlot(index, `FlagUnlock[${index}]`, next);
            slotValues[index].val = next;
        });
    };

    // A tiny cog's type and tier make one id: they save together on Enter or on leaving them. Each side slot has
    // its own save, so a save's saving…, ✓ or reason stays with the slot it was for.
    const tinyDrafts = () => ({ type: tinyTypeInput.val, tier: tinyTierInput.val });
    const createTinySave = (index) =>
        useAutoSave({
            // The type and tier as committed: a save waiting its turn still saves them after another slot opens.
            capture: tinyDrafts,
            prepare: (drafts) => {
                // Checked without a commit (moving between the two fields), the fields show the open slot only.
                if (!drafts) {
                    if (activeSlot.val !== index) return { unchanged: true };
                    drafts = tinyDrafts();
                }
                const normalizedType = String(drafts.type ?? "")
                    .trim()
                    .slice(0, 1);
                if (!TINY_COG_TYPES.has(normalizedType)) throw new Error("type is _, a or b");
                const tier = toNum(drafts.tier, NaN);
                if (!Number.isInteger(tier) || tier < 1 || tier > TINY_COG_MAX_TIER)
                    throw new Error(`tier 1 to ${TINY_COG_MAX_TIER}`);
                const newId = `CogSm${normalizedType}${tier - 1}`;
                if (newId === getSlotCogId(index)) return { unchanged: true };
                return {
                    write: async () => {
                        pendingTiny.set(index, newId);
                        try {
                            await writeToSlot(index, `CogOrder[${getCogOrderIndex(index)}]`, newId);
                        } finally {
                            if (pendingTiny.get(index) === newId) pendingTiny.delete(index);
                        }
                        cogOrders[index].val = newId;
                        if (activeSlot.val === index) void refreshActiveCogName(index);
                    },
                };
            },
            // Escape: the field shows the slot's tier at once, so the same Escape doesn't also close the editor.
            revert: () => {
                syncTinyInputsFromSlot(index);
                setNumberInputValue(tinyTierInput, tinyTierInput.rawVal);
            },
        });

    const tinySaves = new Map();
    const tinySaveFor = (index) => {
        if (!tinySaves.has(index)) tinySaves.set(index, createTinySave(index));
        return tinySaves.get(index);
    };

    // Names read once from the game's own: a tiny cog type's from its first tier ("Tiny T1 Flaggy Cog": Flaggy), a
    // gem's from its jeweled cog ("Topaz Cog": Topaz).
    const tinyTypeNames = van.state({});
    const readTinyTypeNames = async () => {
        if (Object.keys(tinyTypeNames.val).length) return;
        const names = await Promise.all(
            [...TINY_COG_TYPES].map((type) => resolveCogName(`CogSm${type}0`).catch(() => type))
        );
        tinyTypeNames.val = Object.fromEntries(
            [...TINY_COG_TYPES].map((type, i) => [type, names[i].replace(/^Tiny T\d+ /, "").replace(/ Cog$/, "")])
        );
    };
    const GEMS = [0, 1, 2, 3, 4, 5];
    const gemNames = van.state([]);
    const readGemNames = async () => {
        if (gemNames.val.length) return;
        const names = await Promise.all(
            GEMS.map((gem) => resolveCogName(`CogCry${gem}`).catch(() => `Gem ${gem + 1}`))
        );
        gemNames.val = names.map((name) => name.replace(/ Cog$/, ""));
    };

    const renderTinyEditor = (index) => {
        const tinySave = tinySaveFor(index);
        void readTinyTypeNames();
        const stepTinyTier = (delta) => {
            const tier = Math.round(toNum(tinyTierInput.val, 1)) + delta;
            setNumberInputValue(tinyTierInput, String(Math.max(1, Math.min(TINY_COG_MAX_TIER, tier))));
            void tinySave.save();
        };

        return div(
            {
                class: () => `cogs-tiny-editor ${saveStateClass(tinySave.status.val, tinySave.undo)}`,
                ...tinySave.handlers,
            },

            CogsEditorRow({
                stat: "type",
                name: "Tiny type",
                meaning: "What the tiny cog adds to",
                inputNode: StepPicker({
                    name: "Tiny type",
                    steps: [...TINY_COG_TYPES].map((type) => ({
                        value: type,
                        label: () => tinyTypeNames.val[type] ?? type,
                    })),
                    picked: () => tinyTypeInput.val,
                    onPick: (type) => {
                        tinyTypeInput.val = type;
                        void tinySave.save();
                    },
                }),
            }),
            CogsEditorRow({
                stat: "tier",
                name: "Tiny tier",
                meaning: `1 to ${TINY_COG_MAX_TIER}`,
                inputNode: NumberInput({
                    value: tinyTierInput,
                    mode: "int",
                    cap: TINY_COG_MAX_TIER,
                    "aria-label": "Tiny tier",
                    onDecrement: () => stepTinyTier(-1),
                    onIncrement: () => stepTinyTier(1),
                }),
                state: tinySave,
            })
        );
    };

    // The cog buttons by slot, so Escape can give focus back to the cog it opened.
    const slotButtons = [];

    const openSlot = (index, event) => {
        activeSlot.val = index;
        movedAt.val = null;
        syncTinyInputsFromSlot(index);
        void refreshActiveCogName(index);
        // Pressed from the keyboard (a click with no pointer), focus goes to the editor, so Tab reaches its fields
        // next instead of the rest of the board. A mouse press scrolls nothing: the next cog stays under the pointer.
        // After VanJS shows it: its update was queued first.
        if (event?.detail === 0) setTimeout(() => editor.focus());
    };

    const closeSlot = (backToCog = false) => {
        const index = activeSlot.val;
        activeSlot.val = null;
        if (backToCog && index !== null) slotButtons[index].focus({ preventScroll: true });
    };

    // The spots the open cog's boosts reach, washed on the board.
    const reached = van.derive(() => {
        const index = activeSlot.val;
        if (index === null || !isMainSlot(index)) return new Set();
        return new Set(reachOf(cogMapStats[index].val?.h, index, matrices.val));
    });

    // What a spot holds, in a word: read out for its button.
    const spotLabel = (index) => {
        const state = getSlotState(slotValues[index].val);
        const id = getSlotCogId(index);
        const kind = kindByKey(cogKind(id));
        const what =
            state !== "unlocked"
                ? stateLabel(state)
                : id === "Blank"
                  ? "Empty"
                  : isPlayerCog(id)
                    ? id.slice("Player_".length)
                    : kind
                      ? `${kind.name} cog`
                      : id.startsWith("CogZA0")
                        ? "Yin cog"
                        : "Cog";
        return `${spotName(index)}: ${what}`;
    };

    const renderSlot = (index) =>
        (slotButtons[index] = button(
            {
                type: "button",
                class: () =>
                    joinClasses(
                        "cogs-slot",
                        `cogs-slot--${getSlotState(slotValues[index].val)}`,
                        getSlotCogId(index) !== "Blank" && "cogs-slot--filled",
                        activeSlot.val === index && "cogs-slot--selected",
                        reached.val.has(index) && "cogs-slot--reached"
                    ),
                "data-spot": index,
                // The slot opens its editor under the board; pressed again, it closes it.
                "aria-expanded": () => String(activeSlot.val === index),
                "aria-controls": "cogs-editor",
                "aria-label": () => spotLabel(index),
                title: () => spotLabel(index),
                onclick: (e) => (activeSlot.val === index ? closeSlot() : openSlot(index, e)),
            },
            () => CogPicture(getSlotCogId(index), cogMapStats[index].val) ?? span(),
            () => (flaggedSlots.val.has(index) ? FlagMark() : span())
        ));

    // The board as the game lays it out, 12 by 8; the 24 tiny cog spots of its two sides as two rows under it.
    const boardPane = div(
        { class: "cogs-scroll" },
        div(
            { class: "cogs-board" },
            div(
                { class: "cogs-grid", role: "group", "aria-label": "Cog board" },
                ...Array.from({ length: MAIN_SLOT_COUNT }, (_, i) => renderSlot(i))
            ),
            div({ class: "cogs-board__label", "aria-hidden": "true" }, "Tiny cogs"),
            div(
                { class: "cogs-grid cogs-grid--tiny", role: "group", "aria-label": "Tiny cogs" },
                ...Array.from({ length: SIDE_SLOT_COUNT * 2 }, (_, i) => renderSlot(LEFT_SIDE_START + i))
            )
        )
    );

    // What a cog's panel shows: its kind, reach and stats for a board cog that can be changed; its values alone for
    // a character, a Yin part or a cog the page doesn't know.
    const panelKind = (id) =>
        id === "Blank"
            ? "blank"
            : isPlayerCog(id)
              ? "player"
              : String(id).startsWith("CogSm")
                ? "tiny"
                : cogKind(id) !== null
                  ? "cog"
                  : "fixed";

    // A stat's field is the shared one (NumberInput): it saves on Enter or on leaving it, − / + save at once, Escape
    // shows what the game holds. Remove takes the stat off the cog, unless it is the last that does something.
    const renderStatRow = (index, key, canRemove) => {
        const held = () => cogMapStats[index].rawVal?.[key];
        // The cog this row was built for: once the slot holds another, nothing left in the row is saved.
        const version = cogVersion.rawVal;
        const gone = () => version !== cogVersion.rawVal;
        const seen = slotSeen[index];
        const stat = STATS[key];
        const value = van.state(String(toNum(held(), 0)));
        // The field's text, or the exact value while it still shows the rounded one ("1.2M").
        const typed = () => {
            const raw = getNumberInputLiveRaw(value);
            return raw === undefined || raw === largeFormatter(value.val) ? value.val : raw;
        };
        // Text typed while a save runs is a draft even when it reads as the field showed (the old stat typed back): it
        // stays until it is saved or Escape puts back the game's.
        let saving = 0;
        let typedWhileSaving = false;
        // Each read shows what the game holds. Typed text stays, unless it is what the field showed or what the game
        // now holds: then it was no draft, and the field follows the game.
        van.derive(() => {
            const next = String(toNum(cogMapStats[index].val?.[key], 0));
            const raw = getNumberInputLiveRaw(value);
            const shown = !typedWhileSaving && raw === largeFormatter(value.rawVal);
            if (raw === undefined || shown || raw === largeFormatter(next)) setNumberInputValue(value, next);
            else value.val = next;
        });
        const save = useAutoSave({
            // The text as committed: a save waiting its turn (a second Raise while the first saves) saves its own value.
            capture: () => String(typed()).trim(),
            prepare: (committed) => {
                if (gone()) return { unchanged: true };
                const text = committed ?? String(typed()).trim();
                if (text === String(typed()).trim()) typedWhileSaving = false;
                if (text === "") throw new Error("enter a value");
                const next = parseNumber(text);
                if (next === null || !Number.isFinite(next)) throw new Error("not a number");
                // The game drops a stat of 0 or less from the board's sums: Remove takes it away.
                if (next <= 0) throw new Error("above 0");
                if (next === toNum(held(), 0)) return { unchanged: true };
                return {
                    write: async () => {
                        saving++;
                        try {
                            await saveCog(
                                index,
                                (stats) => {
                                    // Taken off by a save before this one: not put back.
                                    if (!(key in stats)) throw new Error(`${stat.name} was taken off.`);
                                    return { stats: { ...stats, [key]: next } };
                                },
                                seen
                            );
                        } finally {
                            saving--;
                        }
                        // Text typed or stepped to since stays, for its own save, even the old value typed back.
                        if (String(typed()).trim() === text) setNumberInputValue(value, String(next));
                    },
                };
            },
            revert: () => {
                typedWhileSaving = false;
                setNumberInputValue(value, String(toNum(held(), 0)));
            },
        });
        const step = (delta) => {
            // A short form typed and not yet left ("1K") steps from what it means.
            setNumberInputValue(value, String(Math.max(1, (parseNumber(String(typed()).trim()) ?? 0) + delta)));
            void save.save();
        };
        const remove = button(
            {
                type: "button",
                class: "account-btn btn-quiet btn-sm cogs-remove",
                disabled: !canRemove,
                title: canRemove ? "" : "A cog keeps at least one stat",
                onclick: () =>
                    save.run(() =>
                        saveCog(
                            index,
                            (stats, id) => {
                                const next = { ...stats };
                                delete next[key];
                                return { stats: next, id: cogIdFor(cogKind(id), next, id) };
                            },
                            seen
                        )
                    ),
            },
            "Remove"
        );
        return CogsEditorRow({
            stat: key,
            name: stat.name,
            meaning: stat.note,
            inputNode: [
                NumberInput({
                    value,
                    mode: "float",
                    formatter: largeFormatter,
                    parser: largeParser,
                    "aria-label": stat.name,
                    oninput: () => (typedWhileSaving ||= saving > 0),
                    onDecrement: () => step(-1),
                    onIncrement: () => step(1),
                }),
                remove,
            ],
            save,
            extraClass: stat.dead ? "cogs-row--dead" : "",
        });
    };

    // A stat that can't be changed here: its value as text, following each read.
    const fixedStatRow = (index, key, note = STATS[key]?.note ?? "") =>
        CogsEditorRow({
            stat: key,
            name: STATS[key]?.name ?? key,
            meaning: note,
            inputNode: CogsValue(
                () => `${formatNumber(toNum(cogMapStats[index].val?.[key]))}${STATS[key]?.percent ? "%" : ""}`
            ),
        });

    // The open cog's stat rows, built again when its stats or kind change (reads rawVal: statsShape says when).
    const renderStats = (index) => {
        const stats = cogMapStats[index].rawVal ?? {};
        const kind = kindByKey(cogKind(getSlotCogId(index)));
        const gameSets = kind.gameSets ?? [];
        const keys = statKeys(stats);
        const live = keys.filter((key) => !STATS[key].dead && !gameSets.includes(key));
        return keys.map((key) =>
            gameSets.includes(key)
                ? fixedStatRow(index, key, "Set by the game")
                : renderStatRow(index, key, STATS[key].dead || live.length > 1)
        );
    };
    const statsHost = div({ class: "cogs-editor__rows" });
    const statsShape = van.derive(() => {
        const index = getActiveIndex();
        return [index, statKeys(cogMapStats[index].val).join(""), cogKind(cogOrders[index].val), cogVersion.val].join(
            "|"
        );
    });

    // A board cog's kind, gem and reach: each pick saves at once, its row says how it went.
    const renderCogRows = (index) => {
        const id = () => getSlotCogId(index);
        const kindKey = () => cogKind(id());
        const stats = () => cogMapStats[index].val ?? {};
        const seen = slotSeen[index];
        const kindSave = useAutoSave({ prepare: () => ({ unchanged: true }) });
        const gemSave = useAutoSave({ prepare: () => ({ unchanged: true }) });
        const reachSave = useAutoSave({ prepare: () => ({ unchanged: true }) });
        const addSave = useAutoSave({ prepare: () => ({ unchanged: true }) });
        // A pick shows at once and stays while it saves; the game's answer replaces it.
        const pending = { kind: van.state(null), gem: van.state(null), reach: van.state(null) };
        const pickAndSave = (which, pick, save, change) => {
            pending[which].val = pick;
            return save
                .run(() => saveCog(index, change, seen))
                .finally(() => {
                    if (pending[which].val === pick) pending[which].val = null;
                });
        };
        void readGemNames();

        const reach = PickInPlace({
            name: "Reach",
            opener: () => (stats().h === undefined ? "Nothing" : (REACH[stats().h]?.name ?? stats().h)),
            options: () => [
                { id: "none", label: "Nothing", note: "No boosts" },
                ...(kindByKey(kindKey())?.reach ?? []).map((pattern) => ({
                    id: pattern,
                    label: REACH[pattern].name,
                    note: REACH[pattern].words,
                })),
            ],
            picked: () => pending.reach.val ?? stats().h ?? "none",
            onPick: (pattern) =>
                pickAndSave("reach", pattern, reachSave, (now, nowId) => {
                    const { stats: next, said } = toReach(now, pattern);
                    return { stats: next, id: cogIdFor(cogKind(nowId), next, nowId), said };
                }),
            panelClass: "row-detail cogs-list",
        });
        const reachRow = CogsEditorRow({
            stat: "reach",
            name: "Reach",
            meaning: () => REACH[stats().h]?.words ?? "Where its boosts go",
            // Both stay in the page: a node taken out and put back keeps the words it had (VanJS drops its bindings).
            inputNode: [
                span({ class: "cogs-value cogs-value--word", hidden: () => kindKey() !== "Y" }, "Around it"),
                reach.opener,
            ],
            extraClass: () => kindKey() === "Y" && "cogs-row--yang",
            state: reachSave,
        });

        const add = PickInPlace({
            name: "Add a stat",
            look: "row",
            openerClass: "cogs-add__opener",
            opener: [Icons.Plus(), span("Add a stat")],
            label: () => `${addableStats(kindKey(), stats()).length} to pick from`,
            options: () =>
                addableStats(kindKey(), stats()).map((key) => ({
                    id: key,
                    label: STATS[key].name,
                    note: STATS[key].note,
                })),
            onPick: async (key) => {
                const outcome = await addSave.run(() =>
                    saveCog(
                        index,
                        (now, nowId) => {
                            const next = { ...now, [key]: STATS[key].percent ? 10 : 50 };
                            return { stats: next, id: cogIdFor(cogKind(nowId), next, nowId) };
                        },
                        seen
                    )
                );
                // The new stat's field takes focus, once its row is built.
                if (outcome.ok) setTimeout(() => statsHost.querySelector(`[data-stat="${key}"] input`)?.focus());
                return outcome;
            },
            panelClass: "row-detail cogs-list",
        });
        const addRow = div(
            {
                class: () => joinClasses("cogs-add", saveStateClass(addSave.status.val)),
                hidden: () => !addableStats(kindKey(), stats()).length,
            },
            add.opener,
            SaveState(addSave),
            add.panel
        );

        return [
            CogsEditorRow({
                stat: "kind",
                name: "Kind",
                meaning: "Which cog it is",
                inputNode: StepPicker({
                    name: "Kind",
                    className: "cogs-kinds",
                    steps: KINDS.map((kind) => ({ value: kind.key, label: kind.name })),
                    picked: () => pending.kind.val ?? kindKey(),
                    onPick: (key) => {
                        reach.close();
                        return pickAndSave("kind", key, kindSave, (now, nowId) => {
                            const { stats: next, said } = toKind(now, key);
                            return { stats: next, id: cogIdFor(key, next, nowId), said };
                        });
                    },
                }),
                state: kindSave,
            }),
            CogsEditorRow({
                stat: "gem",
                name: "Gem",
                meaning: "Its jewel",
                inputNode: StepPicker({
                    name: "Gem",
                    className: "cogs-gems",
                    steps: GEMS.map((gem) => ({ value: gem, label: () => gemNames.val[gem] ?? `Gem ${gem + 1}` })),
                    picked: () => pending.gem.val ?? Number(/^CogCry([0-5])$/.exec(id())?.[1] ?? -1),
                    onPick: (gem) =>
                        pickAndSave("gem", gem, gemSave, (now, nowId) => {
                            // Made another kind by a save before this one: a gem would make it jeweled again.
                            if (cogKind(nowId) !== "C") throw new Error("Only Jeweled cogs have a gem.");
                            return { stats: now, id: `CogCry${gem}` };
                        }),
                }),
                state: gemSave,
                rowProps: { hidden: () => kindKey() !== "C" },
            }),
            reachRow,
            reach.panel,
            div({ class: "cogs-sub" }, "Stats"),
            statsHost,
            addRow,
            p(
                { class: "cogs-note", hidden: () => kindKey() !== "Y" },
                "The game sets a Yang cog's boosts each time the board opens."
            ),
        ];
    };

    // A character's rates and a Yin part's values come from the game: shown, never changed here.
    const renderFixedRows = (index, what) => {
        const stats = cogMapStats[index].rawVal ?? {};
        if (what === "player")
            return [
                ...["a", "b", "c"]
                    .filter((key) => key in stats)
                    .map((key) => fixedStatRow(index, key, "Per hour, from the character")),
                p(
                    { class: "cogs-note" },
                    "A character's rates come from the character. Move them in the game or with Automation."
                ),
            ];
        const yin = String(getSlotCogId(index)).startsWith("CogZA0");
        return [
            ...statKeys(stats).map((key) => fixedStatRow(index, key)),
            p({ class: "cogs-note" }, () =>
                yin
                    ? cogMapStats[index].val?.h === "everything"
                        ? "In a whole 2×2 square, so it boosts the whole board. The game sets its reach and boosts."
                        : "Not in a whole 2×2 square, so it has no reach. The game sets its reach and boosts."
                    : "This cog can't be changed here."
            ),
        ];
    };

    // What the editor is built from: the slot, whether it's unlocked, and what it holds. A read that changes only the
    // cog's values keeps the editor; its stat rows follow statsShape, each field the game on its own.
    const editorShape = van.derive(() => {
        const index = getActiveIndex();
        // rawVal: saving a tiny cog changes this id, and building the editor again would drop its focus.
        const cogId = String(cogOrders[index].rawVal ?? "Blank");
        return [index, getSlotState(slotValues[index].val), panelKind(cogId), isMainSlot(index) && cogVersion.val].join(
            "|"
        );
    });

    // Reads rawVal only: editorShape says when to build it again. The rows go straight into the editor's group.
    const renderEditor = (index) => {
        if (getSlotState(slotValues[index].rawVal) !== "unlocked") return [];
        if (!isMainSlot(index)) return [renderTinyEditor(index)];
        const what = panelKind(String(cogOrders[index].rawVal ?? "Blank"));
        if (what === "blank") return [];
        return what === "cog" ? renderCogRows(index) : renderFixedRows(index, what);
    };

    // The editor is built outside VanJS's dependency capture: a field's state, which NumberInput reads as it starts,
    // would otherwise build the editor again on every − / + and save, with the value from before the save.
    const editorHost = div({ class: "cogs-editor__rows" });
    const rebuild = (host, render) => {
        queueMicrotask(() => {
            // Focus in a row that goes stays in the editor.
            const focused = host.contains(document.activeElement);
            host.replaceChildren(...buildNodes(render));
            if (focused) editor.focus({ preventScroll: true });
        });
    };
    van.derive(() => {
        editorShape.val;
        const index = activeSlot.rawVal ?? 0;
        rebuild(editorHost, () => renderEditor(index));
    });
    van.derive(() => {
        statsShape.val;
        const index = activeSlot.rawVal ?? 0;
        rebuild(statsHost, () =>
            isMainSlot(index) && panelKind(String(cogOrders[index].rawVal ?? "Blank")) === "cog"
                ? renderStats(index)
                : []
        );
    });

    // The slot's state in plain words after where it is: "Unlocking 1,200 / 5,000", "Flag placed". An unlocked slot
    // says nothing of it.
    const stateWords = () => {
        const index = getActiveIndex();
        const state = getSlotState(slotValues[index].val);
        const charge =
            state === "unlocked"
                ? ""
                : ` ${isMainSlot(index) ? formatMainCharge(slotValues[index].val, slotCaps[index].val) : formatSideCharge(slotValues[index].val, index)}`;
        return [
            spotName(index),
            state !== "unlocked" && `${stateLabel(state)}${charge}`,
            flaggedSlots.val.has(index) && "Flag placed",
        ]
            .filter(Boolean)
            .join(" · ");
    };

    const cogTitle = () => {
        const name = activeCogNameStatus.val === "loading" ? "…" : activeCogName.val;
        return !name || name === "Blank" ? "Empty" : name;
    };

    // Lock or Unlock: a save that works hides the pressed one and shows the other. Focus still on the pressed one (or
    // dropped with it) goes to the one shown now; focus the player moved meanwhile stays where they put it.
    const lockAndHandOver = async (unlock) => {
        const index = getActiveIndex();
        const [from, to] = unlock ? [unlockButton, lockButton] : [lockButton, unlockButton];
        await setSlotLockState(index, unlock);
        if (activeSlot.val !== index || (getSlotState(slotValues[index].val) === "unlocked") !== unlock) return;
        // After VanJS shows the other one: its update was queued first. One that can't be pressed (a cog sits in the
        // slot) leaves focus on the editor.
        setTimeout(() => {
            const at = document.activeElement;
            if (at === from || at === document.body) (to.disabled ? editor : to).focus();
        });
    };
    const lockButton = ActionButton({
        label: "Lock",
        status: shownLockStatus,
        variant: "danger",
        // Only the change the slot can take shows: Lock on an unlocked slot, Unlock on the others.
        buttonProps: { hidden: () => getSlotState(slotValues[getActiveIndex()].val) !== "unlocked" },
        disabled: () => {
            const index = getActiveIndex();
            return (
                !loaded.val ||
                lockStatus.val === "loading" ||
                getSlotState(slotValues[index].val) === "locked" ||
                getSlotCogId(index) !== "Blank"
            );
        },
        onClick: () => lockAndHandOver(false),
    });
    const unlockButton = ActionButton({
        label: "Unlock",
        status: shownLockStatus,
        buttonProps: { hidden: () => getSlotState(slotValues[getActiveIndex()].val) === "unlocked" },
        disabled: () => {
            const index = getActiveIndex();
            return (
                !loaded.val ||
                lockStatus.val === "loading" ||
                getSlotState(slotValues[index].val) === "unlocked" ||
                PREMIUM_COG_IDS.has(getSlotCogId(index))
            );
        },
        onClick: () => lockAndHandOver(true),
    });

    // The editor opens in place, under the board, as one group of the page's value rows: the cog's picture and its
    // game name on the group's line, where it sits, Lock and Unlock at its end, then the cog's rows.
    const editor = div(
        {
            id: "cogs-editor",
            class: "cogs-editor",
            role: "region",
            "aria-label": () => `Cog at ${spotName(getActiveIndex())}`,
            tabindex: "-1",
            hidden: () => activeSlot.val === null,
        },
        AccountSection({
            title: [
                span({ class: "cogs-editor__pic" }, () => {
                    const index = getActiveIndex();
                    return CogPicture(getSlotCogId(index), cogMapStats[index].val) ?? span();
                }),
                span(cogTitle),
            ],
            meta: [
                span({ class: "cogs-editor__state" }, stateWords),
                renderWriteStatus(
                    shownLockStatus,
                    { loading: "Saving…", success: "Saved", error: "Couldn't save" },
                    () => (activeSlot.val !== null && movedAt.val === activeSlot.val ? COGS_MOVED : "")
                ),
                lockButton,
                unlockButton,
            ],
            body: editorHost,
        })
    );

    const node = div({ class: "cogs-tab" }, boardPane, editor);
    // Escape closes the editor and gives focus back to its cog. Escape in a field holding a draft only puts the
    // game's value back (the row does that), and an open pick closes itself first.
    // The field's text as Escape reached the tab, before its row put the game's value back.
    let escapeFrom;
    node.addEventListener("keydown", (e) => (escapeFrom = e.target.value), true);
    node.addEventListener("keydown", (e) => {
        if (e.key !== "Escape" || e.defaultPrevented || activeSlot.val === null || e.target.value !== escapeFrom)
            return;
        e.preventDefault();
        closeSlot(true);
    });

    load();

    // The board and its editor as the Cogs tab's content; the Workbench page reads it with the buildings.
    return { node, load, loading, error, close: () => closeSlot() };
};

const BUILDING_COUNT = 27;

// The game's three kinds, nine each, in its order: town buildings, worship towers, shrines.
const GROUPS = [{ title: "Buildings" }, { title: "Towers" }, { title: "Shrines" }];
const groupOf = (index) => Math.min(GROUPS.length - 1, Math.floor(index / 9));

// What a building does, in the game's words: a town building's current bonus ("Checkout Refresh Speed %"), a tower's or
// shrine's first line ("Zaps a single nearby monster", "Total Damage of all characters on the same map").
const buildingBonus = (index, description) => {
    const text = String(description ?? "");
    if (groupOf(index) === 0) {
        // The bonus line, and the next line too when the first runs on into it ("controlled via" "the Robotic Arm").
        const [line = "", next = ""] = (text.split("Current_Bonuses:")[1] ?? "").split("_@_").filter(Boolean);
        return bonusText(/^[a-z]/.test(next) ? `${line}_${next}` : line);
    }
    const first = cleanName(text.split(/(?<=[.!?])_|_@_/)[0]).replace(/^This shrine increases (the )?/, "");
    return (first.charAt(0).toUpperCase() + first.slice(1)).replace(/[.!]$/, "");
};

const BuildingRow = ({ index, name, bonus, maxLevel, levelState, inTurn, splitByRow, pictures }) =>
    ClampedLevelRow({
        valueState: levelState,
        max: maxLevel,
        // In turn with Max all, so neither writes one copy over the other's.
        write: (nextLevel) =>
            inTurn(async () => {
                // Both in one call to the game, so a dropped connection can't leave the level and its pending copy
                // apart. The game still writes them one by one: if it refuses one, the other stays written (History
                // lists it, and the row says why), and the row keeps the old level (see load), so the same save
                // writes both again. ponytail: an all-or-nothing write needs the game's writePaths to put it back.
                try {
                    await writeManyVerified([
                        { path: `TowerInfo[${index}]`, value: nextLevel },
                        { path: `TowerInfo[${index + BUILDING_COUNT}]`, value: nextLevel },
                    ]);
                } catch (error) {
                    if (error.results?.some((result) => result.ok)) splitByRow.add(index);
                    throw error;
                }
                splitByRow.delete(index);
                return nextLevel;
            }),
        renderInfo: () => [pictures.of(String(index)), RowTitles({ bonus, name })],
        rowClass: pictures.rowClass,
        maxAction: true,
    });

const ConstructionBuildingsTab = () => {
    // Row saves and Max all write one at a time: a row saved while Max all runs saves after it, and Max all waits for
    // a row save that started before it. A reload waits for them.
    const inTurn = oneAtATime();
    const { loading, error, run } = useAccountLoad({ label: "Construction Buildings", busy: inTurn.busy });
    const { status: bulkStatus, run: runMaxAll } = useWriteStatus();
    const levelStates = Array.from({ length: BUILDING_COUNT }, () => van.state(0));
    // The buildings whose last row save the game took only in part.
    const splitByRow = new Set();
    const rowList = div({ class: "account-page-pane" });
    const buildings = van.state([]);
    // ConTowerB<index>, the building as it stands on the game's list.
    const pictures = rowPictures({ kind: "building" });
    const rowOf = new Map();
    const reconcileRows = createStaticRowReconciler(rowList);

    const load = async () =>
        run(async () => {
            const buildingRows = await readLevelDefinitions({
                levelsPath: "TowerInfo",
                definitionsPath: "TowerInfo",
                selectDefinitions: (_, definitions) => definitions.slice(0, BUILDING_COUNT),
                mapEntry: ({ definition, rawLevel, levels, index }) => ({
                    index,
                    name: cleanName(definition[0], `Building ${index + 1}`),
                    bonus: buildingBonus(index, definition[1]),
                    baseMax: toNum(definition[8]),
                    level: toNum(rawLevel),
                    pending: toNum(levels[index + BUILDING_COUNT]),
                }),
            });
            const computedResults = await readComputedMany(
                "workbench",
                "ExtraMaxLvAtom",
                buildingRows.map((building, i) => [building.baseMax, i])
            );

            const next = buildingRows.map((building, i) => {
                if (!computedResults[i]?.ok) {
                    throw new Error(`ExtraMaxLvAtom failed for building ${i}`);
                }
                const extraMax = toNum(computedResults[i].value);
                return { ...building, extraMax, maxLevel: building.baseMax + extraMax };
            });

            await pictures.load(next.map((building) => String(building.index)));
            // One list in three quiet groups, like the Anvil's.
            reconcileRows(next.map((building) => `${building.name}:${building.maxLevel}`).join("|"), () =>
                GROUPS.map((group, g) =>
                    AccountSection({
                        title: group.title,
                        body: next
                            .filter((building) => groupOf(building.index) === g)
                            .map((building) => {
                                const row = BuildingRow({
                                    index: building.index,
                                    name: building.name,
                                    bonus: building.bonus,
                                    maxLevel: building.maxLevel,
                                    levelState: levelStates[building.index],
                                    inTurn,
                                    splitByRow,
                                    pictures,
                                });
                                rowOf.set(building.index, row);
                                return row;
                            }),
                    })
                )
            );

            // A building whose row save left its two copies apart (the game took one and refused the other) keeps
            // the copy the row showed, the one the save didn't change, so saving the new level again writes both, as
            // Liquid does. Max all plans from the game, so its own split shows the level and the next Max all ends it.
            // ponytail: lost when the tab opens again; a split found then shows the level.
            for (let i = 0; i < BUILDING_COUNT; i++) {
                const { level, pending } = next[i] ?? {};
                const kept = splitByRow.has(i) && pending !== level && toNum(levelStates[i].val) === pending;
                levelStates[i].val = toNum(kept ? pending : level);
            }
            buildings.val = next;
        });

    // The buildings Max all acts on: every one, or the ones the top bar's search shows.
    const shown = () => buildings.val.filter((building) => shownBySearch(rowOf.get(building.index)));
    const buildingWord = (n) => `building${n === 1 ? "" : "s"}`;

    // Max all runs on one press; a level above the max comes down to it.
    const doMaxAll = async () => {
        const entries = shown();
        const result = await runMaxAll(() =>
            inTurn(async () => {
                // Planned from the game at its turn, so a row saved before it is in what it plans from.
                const fresh = toIndexedArray(await gga("TowerInfo"));
                await runBulkSet({
                    entries,
                    getTargetValue: (building) => building.maxLevel,
                    getValueState: (building) => levelStates[building.index],
                    // Each copy only where the game holds another value; a building already there shows it.
                    getWrites: ({ entry, targetValue, valueState }) => {
                        const writes = [entry.index, entry.index + BUILDING_COUNT]
                            .filter((at) => toNum(fresh[at]) !== targetValue)
                            .map((at) => ({ path: `TowerInfo[${at}]`, value: targetValue }));
                        if (!writes.length) valueState.val = targetValue;
                        return writes;
                    },
                });
            })
        );
        // Some of it may have landed: the rows show what the game holds.
        if (!result.ok && !result.cancelled) await load();
    };

    load();

    // The buildings as the Buildings tab's rows and tray; the Workbench page reads them with the cog board.
    return {
        node: rowList,
        load,
        loading,
        error,
        tools: () =>
            div(
                { class: "tabbed-list__tool-group" },
                ActionButton({
                    label: "Max all",
                    status: bulkStatus,
                    disabled: () => loading.val || !shown().length,
                    onClick: (e) => {
                        e.preventDefault();
                        return doMaxAll();
                    },
                })
            ),
        toolsLabel: () => {
            const n = shown().length;
            return isSearching() ? `${n} matching ${buildingWord(n)}` : `All ${n} ${buildingWord(n)}`;
        },
    };
};

// The Workbench, as the game calls it: the buildings and the cog board as tabs on one page. The board is still as it
// was; its own pass comes later.
const PAGE_ID = "w3.construction.buildings";

const WorkbenchTab = () => {
    const buildings = ConstructionBuildingsTab();
    const cogs = CogsTab();
    // Leaving the page closes the cog editor, so it opens again on the board as left.
    whenLeft(PAGE_ID, cogs.close);
    // Shown again, the board may be another one: Automation arranges it from its own page.
    whenShown(PAGE_ID, cogs.load);
    const loading = van.derive(() => buildings.loading.val || cogs.loading.val);
    // The page fails only when both reads do; one that fails says so in its own tab, and the other tab still works.
    const error = van.derive(() => (buildings.error.val && cogs.error.val) || "");
    const load = () => Promise.all([buildings.load(), cogs.load()]);
    const activeId = van.state("buildings");
    const pane = (part, title) =>
        div(
            () =>
                part.error.val && !error.val
                    ? EmptyState({ failed: true, title, subtitle: part.error.val })
                    : div({ hidden: true }),
            part.node
        );
    return PersistentAccountListPage({
        rootClass: "tab-container scroll-container",
        title: "Construction",
        // Its tabs go by the same ids: the link opens the one open here.
        automation: { page: "automation.construction", tab: () => activeId.val },
        description: "Building levels, each up to its max with the Workbench's extra levels, and the cog board.",
        actions: RefreshButton({ onRefresh: load, disabled: () => loading.val }),
        state: { loading, error },
        loadingText: "Reading the workbench",
        errorTitle: "Couldn't read the workbench",
        initialWrapperClass: "account-list",
        body: div(
            { class: "account-list account-list--tabbed" },
            TabbedList({
                name: "Workbench",
                activeId,
                tabs: [
                    { id: "buildings", label: "Buildings", content: pane(buildings, "Couldn't read the buildings") },
                    { id: "cogs", label: "Cogs", content: pane(cogs, "Couldn't read the cog board") },
                ],
                // The cog editor belongs to the Cogs tab: leaving the tab closes it.
                onTab: (tabId) => tabId !== "cogs" && cogs.close(),
                tools: buildings.tools,
                toolsLabel: buildings.toolsLabel,
                toolsOn: (tabId) => tabId === "buildings",
            })
        ),
    });
};

// Its lines, for the menu's search.
const lines = async () =>
    linesOf(
        await readCList("TowerInfo"),
        (building, i) => i < BUILDING_COUNT && [cleanName(building[0]), buildingBonus(i, building[1])]
    );

export default definePage({
    id: "w3.construction.buildings",
    world: 3,
    system: "Construction",
    description: "Building levels and the cog board.",
    keywords: ["Workbench", "Buildings", "Towers", "Shrines", "Cogs", "Flags", "Cog board"],
    lines,
    component: WorkbenchTab,
});

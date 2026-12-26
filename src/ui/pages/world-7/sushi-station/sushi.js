/**
 * World 7 › Sushi Station: one page, laid out like the game's own screen. The slots lie on the left, on their plates
 * and over their fires; the game's three tabs, the Bucks, the shakers and the Fuel lead the right side, and what is
 * pressed shows under them (PressPage.js), over the page's cheats. Where the window has less room they are one line over
 * the slots.
 *
 * Station and Collection are two things: the first is what lies on the slots now, the second every sushi ever made, with
 * the level and bonus it keeps. Each tab's line under the title says so.
 *
 * Data sources:
 *   gga.Sushi[0][s]        - the sushi on slot s, as its tier's index (-1 for none)
 *   gga.Sushi[1][s]        - slot s's plate (-1 not unlocked, 0 plain, 1 Hot, 2 Cold, 3 Milktoast)
 *   gga.Sushi[2][u]        - upgrade u's level (cList.SushiUPG, in the shop's order: cList.Research[32])
 *   gga.Sushi[3][c]        - the fire under column c (-1 for none)
 *   gga.Sushi[4]           - Fuel, Bucks and the shakers' uses
 *   gga.Sushi[5], [6], [7] - each sushi's state, Knowledge XP and level
 *   cList.Research[30]     - the sushi's names; [33] and [34] its bonus
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { shownBySearch } from "../../../menu/pageSearch.js";
import { art, artReady, loadArt, NOTHING } from "../../../services/gamePictures.js";
import { executeCheatAction, gga, readCList } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { EmptyState } from "../../../components/EmptyState.js";
import { NumberInput } from "../../../components/NumberInput.js";
import { hideTooltip, withTooltip } from "../../../components/Tooltip.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import {
    bonusText,
    cleanName,
    createStaticRowReconciler,
    getOrCreateState,
    linesOf,
    oneAtATime,
    realMax,
    runBulkSet,
    toInt,
    toNum,
    useWriteStatus,
    writeVerified,
} from "../../../components/views/account/accountShared.js";
import { saveFailureReason } from "../../../components/views/account/autoSave.js";
import { AllToTool } from "../../../components/views/account/BulkActionBar.js";
import { SimpleNumberRow } from "../../../components/views/account/SimpleNumberRow.js";
import { LevelNote } from "../../../components/views/account/components/PressLevels.js";
import { TabbedList } from "../../../components/views/account/tabShared.js";
import { useUpgradeDoublers } from "../../../components/views/account/UpgradeDoublers.js";
import { AccountRow } from "../../../components/views/account/components/AccountRow.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { GamePicture, tabPictures } from "../../../components/views/account/components/GamePicture.js";
import { ItemSlot, widthOf } from "../../../components/views/account/components/ItemSlot.js";
import {
    ACCOUNT,
    bigBox,
    failedFlip,
    notSaved,
    pictureIn,
    PressHead,
    PressSide,
    PressSwitch,
    PressTile,
    usePress,
} from "../../../components/views/account/components/PressPage.js";
import {
    BigPicture,
    BoxGrid,
    PressAllLine,
    PressAmount,
    PressField,
    PressFrame,
    PressLevel,
    PressRest,
    PressSteps,
    SetAllLevels,
    useFailures,
} from "../../../components/views/account/components/PressParts.js";

const { div, img, p, span } = van.tags;

const COLUMNS = 15;
const ROWS = 8;

// What each plate and fire does, from the upgrades that unlock them.
const PLATES = {
    1: { name: "Hot Plate", does: "the sushi on it makes more Bucks." },
    2: { name: "Cold Plate", does: "gives Knowledge XP to every sushi of a lower tier than the one on it." },
    3: { name: "Milktoast Plate", does: "gives Knowledge XP to the sushi on it." },
};
const FIRES = [
    { name: "Red fire", does: "more Fuel, the higher the tiers in this column." },
    { name: "Green fire", does: "this column makes more Bucks." },
    { name: "Blue fire", does: "sushi in this column can go up 2 tiers at once." },
    { name: "Pink fire", does: "this column gives more Knowledge XP." },
    { name: "Purple fire", does: "makes sparks." },
];
const plateOf = (type) => (type > 0 ? (PLATES[type] ?? { name: `Plate ${type}`, does: "" }) : null);
const fireOf = (type) => (type >= 0 ? (FIRES[type] ?? { name: `Fire ${type}`, does: "" }) : null);

// A sushi's state as the game keeps it in Sushi[5].
const STATES = [
    { value: -1, label: "Not made" },
    { value: 0, label: "Made" },
    { value: 1, label: "Perfect" },
];

const RESOURCES = [
    { key: "bucks", index: 3, name: "Bucks", does: "Upgrades", picture: "Bucks", formatted: true },
    { key: "salt", index: 5, name: "Salt", does: "Tier up", picture: "Button7" },
    { key: "pepper", index: 6, name: "Pepper", does: "Perfect", picture: "Button8" },
    { key: "saffron", index: 7, name: "Saffron", does: "Hour of Bucks", picture: "Button9" },
    { key: "fuel", index: 0, name: "Fuel", does: "Cooks sushi", picture: "Fuel", formatted: true },
];

// The game's own three pages, by its words and its buttons' pictures; the old menu's names are search words, and so is
// what stands only in the card of a slot or sushi (`inCards`): the search opens the tab whose line says to press one.
const TABS = [
    {
        id: "station",
        label: "Station",
        picture: "Button0",
        says: "The sushi on your slots now. Two of the same tier merge into the next one. Press a slot to change it.",
        keywords: ["Slots", "Plates", "Fires", "Fireplaces", "Tier", "Hot Plate", "Cold Plate", "Milktoast Plate"],
        inCards: ["Empty"],
    },
    {
        id: "upgrades",
        label: "Upgrades",
        picture: "Button1",
        says: "What you buy with Bucks: more slots, more Fuel, new plates and fires.",
        keywords: ["Shop", "Sushi shop", "Sushi Upgrades", "Doubled"],
    },
    {
        id: "collection",
        label: "Collection",
        picture: "Button2",
        says: "Every sushi you've ever made. It keeps its level and bonus for good, even once it's gone from the station. Press one to change it.",
        keywords: ["General", "Tools", "Knowledge", "Bonus", "Perfect"],
        inCards: ["State", "Knowledge XP", "Add Knowledge XP"],
    },
];

const UI_PICTURES = [
    ...TABS.map((tab) => tab.picture),
    ...RESOURCES.map((resource) => resource.picture),
    ...Object.keys(PLATES).map((type) => `Slot${type}`),
    ...FIRES.map((_, type) => `Fire${type}`),
    "Perfect",
];

// Where the game's tabs and numbers stand (sushi.css, data-fit): on the right side over what is pressed, or in one line
// over the slots, on a phone in two. A slot is never narrower than a finger needs: where the station's columns would be,
// it is turned.
const TALL = 940;
const STRIP = 560;
const CELL = { most: 104, least: 44 };
// A turned station's fires stand at its lines' ends, in a narrow column of their own.
const FIRE_COLUMN = 48; // "Green" whole, where there is no picture
/** A sushi's picture in the collection. */
const BOX = [92, 80];
/** An upgrade's picture, as on the other pages of upgrades (UpgradesPage). */
const UPGRADE = [80, 76];
/** A sushi stands small in the middle of its picture, whose empty edges the box may cut: it is drawn in bigger steps. */
const sushiAt = (index, box) => pictureIn(`sushi:${index}`, box, box[0] >= 120 ? 3 : 2);

const stateOf = (raw) => Math.min(1, toInt(raw ?? -1, { min: -1 }));
const readSushi = (raw) => {
    const [state, xp, level] = raw.map((values) => toIndexedArray(values ?? []));
    return (index) => ({
        state: stateOf(state[index]),
        xp: toNum(xp[index]),
        level: toInt(level[index], { min: 0 }),
    });
};

/** The shop's upgrades in its own order (Research[32] holds their places, or their names). */
const upgradesOf = (rawDefinitions, rawOrder) => {
    const order = toIndexedArray(rawOrder ?? []).map((entry) => String(toIndexedArray(entry)[0] ?? entry).trim());
    const place = ({ index, rawName }) => {
        const at = order.findIndex((key) => key === rawName || (key !== "" && Number(key) === index));
        return at < 0 ? order.length + index : at;
    };
    return toIndexedArray(rawDefinitions ?? [])
        .map((raw, index) => {
            const definition = toIndexedArray(raw ?? []);
            const rawName = String(definition[0] ?? "").trim();
            return {
                index,
                rawName,
                name: cleanName(rawName),
                bonus: bonusText(definition[5]),
                maxLevel: realMax(definition[1]),
            };
        })
        .filter((entry) => entry.rawName)
        .sort((a, b) => place(a) - place(b));
};

/** The arrow keys on the slots go to the nearest one that way, however the grid lies (turned, its lines are its columns). */
const toNearest = (e) => {
    const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!way) return;
    e.preventDefault();
    e.stopPropagation(); // PressSide's own keys go line by line
    const middle = (node) => {
        const box = node.getBoundingClientRect();
        return [box.left + box.width / 2, box.top + box.height / 2];
    };
    const from = middle(e.currentTarget);
    const [next] = [...e.currentTarget.parentNode.childNodes]
        .filter((node) => node !== e.currentTarget && node.nodeName.toLowerCase() === "button")
        .filter((node) => !node.disabled && !node.hidden)
        .map((node) => {
            const by = middle(node).map((at, axis) => at - from[axis]);
            const along = by[0] * way[0] + by[1] * way[1];
            const aside = Math.abs(by[0] * way[1]) + Math.abs(by[1] * way[0]);
            return { node, along, cost: along + 3 * aside };
        })
        .filter(({ along }) => along > 4)
        .sort((a, b) => a.cost - b.cost);
    next?.node.focus();
};

function SushiStation() {
    // Slot and sushi saves, Add Knowledge XP and All to write one at a time, so what is read after one is never older
    // than the next; a reload waits for them.
    const inTurn = oneAtATime();
    const { loading, error, run } = useAccountLoad({ label: "Sushi Station", busy: inTurn.busy, rereads: true });
    const doublers = useUpgradeDoublers(
        { path: "Spelunk[52]", ownedMethod: "SushiDoublersOwned", eligiblePath: "Research[60]" },
        loading
    );
    const doublersRead = van.state(true);
    const activeId = van.state(TABS[0].id);
    const picturesOf = tabPictures(activeId);
    const stationPictures = picturesOf("station", { kind: "sushi" });
    const { shown } = stationPictures;
    const Picture = (name, sizes) => GamePicture({ kind: "sushi", name, shown, ...sizes });

    // What is pressed: "slot:4", "upgrade:3" or "sushi:12". Why a save failed is said on its picture too, once another is pressed.
    const press = usePress({ whose: ACCOUNT });
    const failures = useFailures(press);
    const slots = Array.from({ length: COLUMNS * ROWS }, (_, index) => ({
        tier: van.state(0),
        plate: van.state(-1),
        failure: failures.of(`slot:${index}`),
    }));
    const fires = Array.from({ length: COLUMNS }, () => van.state(-1));
    const resources = new Map(RESOURCES.map(({ key }) => [key, van.state(0)]));
    const sushi = van.state([]);
    const upgrades = van.state([]);
    // The highest tier the game has, counted from 1: an empty slot is tier 0 here and -1 in the game.
    const maxTier = van.state(0);
    const nameOf = (tier) => sushi.val.find((entry) => entry.index === tier - 1)?.name ?? `Tier ${tier}`;

    // ── How it lies ──────────────────────────────────────────────────────────

    const width = van.state(0);
    const tall = van.state(true);
    const fit = van.derive(() =>
        !press.sheet.val && tall.val ? "wide" : !width.val || width.val >= STRIP ? "strip" : "phone"
    );
    // The columns and lines the station shows: outer ones with no slot and no fire take no room.
    const extent = van.state({ left: 0, right: COLUMNS - 1, top: 0, bottom: ROWS - 1 });
    const board = van.derive(() => {
        const { left, right, top, bottom } = extent.val;
        const [columns, lines] = [right - left + 1, bottom - top + 1];
        // A scrollbar's room, kept so one that comes or goes changes no slot, and off a phone the first and last
        // picture's room to the edge.
        const edge = fit.val === "phone" ? 8 : 38;
        const room = (width.val || 1200) - edge;
        const turned = room / columns < CELL.least;
        const across = turned ? lines : columns;
        const cell = Math.min(CELL.most, Math.floor((room - (turned ? FIRE_COLUMN : 0)) / across));
        const picture = Math.max(26, cell - (turned ? 8 : cell > 80 ? 24 : 14));
        return { turned, across, cell, picture, fire: turned ? FIRE_COLUMN : picture + 4 };
    });
    const place = (column, line) => {
        const [x, y] = [column - extent.val.left + 1, line - extent.val.top + 1];
        return board.val.turned ? `${x} / ${y}` : `${y} / ${x}`;
    };
    const inExtent = (column, line = extent.val.top) => {
        const { left, right, top, bottom } = extent.val;
        return column >= left && column <= right && line >= top && line <= bottom;
    };
    const measureExtent = () => {
        const open = [...slots.keys()].filter((index) => slots[index].plate.val !== -1);
        if (!open.length) return;
        const lit = [...fires.keys()].filter((column) => fires[column].val !== -1);
        const columns = [...open.map((index) => index % COLUMNS), ...lit];
        const lines = open.map((index) => Math.floor(index / COLUMNS));
        const next = {
            left: Math.min(...columns),
            right: Math.max(...columns),
            top: Math.min(...lines),
            bottom: Math.max(...lines),
        };
        if (JSON.stringify(next) !== JSON.stringify(extent.val)) extent.val = next;
    };

    // ── What was pressed ─────────────────────────────────────────────────────

    const BigSushi = (which) => img({ alt: "", src: () => (which() < 0 ? NOTHING : sushiAt(which(), bigBox(press))) });

    const SlotDetail = (index) => {
        const { tier, plate, failure } = slots[index];
        const path = `Sushi[0][${index}]`;
        // The game keeps a sushi's tier less one, -1 for none.
        const sushiIn = (kept) => (Number(kept ?? -1) < 0 ? "Empty" : nameOf(Number(kept) + 1));
        const about = (what) => (what?.does ? `${what.name}: ${what.does}` : "");
        return PressLevel({
            art: BigSushi(() => tier.val - 1),
            name: () => (tier.val ? nameOf(tier.val) : "Empty slot"),
            lines: [
                `Slot ${index + 1}`,
                () => about(plateOf(plate.val)),
                () => about(fireOf(fires[index % COLUMNS].val)),
            ],
            word: "Tier",
            valueState: tier,
            writePath: path,
            // Saved and read back as the game holds it: one less, -1 for an empty slot.
            write: (next) =>
                inTurn(async () => {
                    const picture = `sushi:${(next || tier.val) - 1}`;
                    const says = { name: `Slot ${index + 1}`, picture, word: sushiIn };
                    return Number(await writeVerified(path, next - 1, { says })) + 1;
                }),
            max: () => maxTier.val,
            integerMode: "round",
            inputProps: { "aria-label": `Slot ${index + 1} tier` },
            extra: ({ applyValue }) =>
                ActionButton({
                    label: "Empty",
                    className: "sushi-empty",
                    disabled: () => tier.val === 0,
                    onClick: (e) => {
                        e.preventDefault();
                        void applyValue(0);
                    },
                }),
            failure,
        });
    };

    const SushiDetail = (index) => {
        const entry = sushi.val.find((each) => each.index === index);
        const [state, xp, level] = [5, 6, 7].map((part) => `Sushi[${part}][${index}]`);
        // Each number saves by itself, so the ones the game changed meanwhile stay as they are.
        const save = (path) => (next) => inTurn(() => writeVerified(path, next));
        return div(
            { class: "press-lines sushi-lines" },
            PressHead({
                art: BigSushi(() => index),
                name: entry.name,
                lines: [entry.bonus, `Tier ${index + 1}`].filter(Boolean),
            }),
            PressSteps({
                thing: entry.name,
                label: "State",
                steps: STATES,
                valueState: entry.state,
                failure: failures.of(`sushi:${index}`, "state"),
                save: save(state),
                read: async () => stateOf(await gga(state)),
            }),
            PressAmount({
                thing: entry.name,
                label: "Level",
                valueState: entry.level,
                write: save(level),
                failure: failures.of(`sushi:${index}`, "level"),
            }),
            PressAmount({
                thing: entry.name,
                label: "Knowledge XP",
                float: true,
                valueState: entry.xp,
                write: save(xp),
                failure: failures.of(`sushi:${index}`, "xp"),
            }),
            AddXp(entry)
        );
    };

    // Knowledge XP as if the player had made this sushi: it goes to its tier and every one below, so all are read again.
    const AddXp = (entry) => {
        const { status, run: runXp } = useWriteStatus();
        const times = van.state("1");
        const said = van.state({ text: "", failed: false });
        const step = (delta) => (times.val = String(Math.max(1, (Number.parseInt(times.val, 10) || 1) + delta)));
        const add = () =>
            runXp(
                () =>
                    inTurn(async () => {
                        said.val = { text: "", failed: false };
                        const quantity = Number(times.val);
                        if (!Number.isSafeInteger(quantity) || quantity < 1) throw new Error("A whole number from 1.");
                        try {
                            const response = await executeCheatAction(
                                `w7 sushitools knowledge ${entry.index + 1} ${quantity}`
                            );
                            JSON.parse(response.message);
                        } catch (caught) {
                            // Only the game's own no is sure. After no answer, or one that can't be read, the XP may
                            // be in: never "try again", which would add it twice.
                            if (caught.refused) throw caught;
                            throw new Error("No clear answer. Check the XP before adding more.");
                        } finally {
                            await rereadSushi().catch(() => {});
                        }
                        said.val = { text: "Added, to every tier below it too.", failed: false };
                    }),
                { onError: (caught) => (said.val = { text: saveFailureReason(caught), failed: true }) }
            );
        const row = AccountRow({
            rowClass: "press-values press-field sushi-make",
            info: span({ class: "press-field__word" }, "XP as if you made"),
            controls: [
                NumberInput({
                    value: times,
                    mode: "int",
                    "aria-label": `How many ${entry.name} the XP is for`,
                    oninput: (e) => (times.val = e.target.value),
                    onDecrement: () => step(-1),
                    onIncrement: () => step(1),
                }),
                ActionButton({ label: "Add XP", status, onClick: add }),
            ],
        });
        row.append(
            p(
                { class: () => `sushi-make__said${said.val.failed ? " is-failed" : ""}`, role: "status" },
                () => said.val.text
            )
        );
        return row;
    };

    // ── Station ──────────────────────────────────────────────────────────────

    const pressedBy = (key) => ({
        tabIndex: -1,
        "aria-pressed": () => String(press.open.val === key),
        onclick: (e) => {
            hideTooltip(e.currentTarget);
            press.toggle(key);
            // From the keyboard the keys go on in what it opened.
            if (e.detail === 0 && press.open.rawVal === key) press.enter?.();
        },
    });
    const Slot = ({ tier, plate, failure }, index) => {
        const [column, line] = [index % COLUMNS, Math.floor(index / COLUMNS)];
        const says = () => (tier.val ? nameOf(tier.val) : "Empty");
        const node = ItemSlot({
            kind: "sushi",
            item: () => (tier.val ? String(tier.val - 1) : ""),
            name: says,
            amount: () => String(tier.val),
            picture: () => {
                const box = board.val.picture;
                return { box, size: box - 4, most: box + 2 };
            },
            state: () => (plate.val === -1 ? "closed" : "open"),
            selected: () => press.open.val === `slot:${index}`,
            props: {
                ...pressedBy(`slot:${index}`),
                onkeydown: toNearest,
                disabled: () => plate.val === -1,
                hidden: () => !inExtent(column, line),
                style: () => `--at: ${place(column, line)}`,
                "data-failed": () => String(Boolean(failure.val)),
                // One that isn't unlocked isn't seen, so no search counts it.
                "data-search": () =>
                    plate.val === -1
                        ? ""
                        : `Slot ${index + 1} ${says()} ${tier.val ? `Tier ${tier.val}` : ""} ${plateOf(plate.val)?.name ?? ""}`,
                "aria-label": () =>
                    [`Slot ${index + 1}`, plateOf(plate.val)?.name, says(), tier.val && `tier ${tier.val}`, failure.val]
                        .filter(Boolean)
                        .join(", "),
            },
        });
        node.prepend(
            span({ class: "sushi-plate", "aria-hidden": "true" }, () => {
                const box = board.val.picture + 6;
                return plate.val > 0 ? Picture(`Slot${plate.val}`, { box, size: box }) : span({ hidden: true });
            })
        );
        withTooltip(
            node,
            () => [tier.val && says(), plateOf(plate.val)?.name, failure.val].filter(Boolean).join(" · "),
            "top",
            () => press.open.val !== `slot:${index}`
        );
        // What the page's keys and its search know it by (PressPage.js), as Storage's slots.
        const tile = { node, picture: "", near: van.state(true) };
        press.tiles.set(`slot:${index}`, tile);
        press.watch(node, tile);
        node.addEventListener("searchfound", () => (press.open.val = `slot:${index}`));
        return node;
    };
    // The fire under a column (at its end, where the station is turned), read only as in the game's shop.
    const Fire = (fire, column) => {
        const name = () => `Fire${fire.val}`;
        // Its word where the game hands over no picture of it.
        const pictured = () => (artReady.val, Boolean(art.get(`sushi:${name()}`)));
        return withTooltip(
            span(
                {
                    class: "sushi-fire",
                    role: "img",
                    hidden: () => !inExtent(column) || fire.val === -1,
                    style: () => `--at: ${place(column, extent.val.bottom + 1)}`,
                    "aria-label": () => {
                        const about = fireOf(fire.val);
                        return about ? `Column ${column + 1}, ${about.name}: ${about.does}` : "";
                    },
                },
                () => {
                    if (fire.val === -1) return span();
                    const box = board.val.fire;
                    return pictured()
                        ? Picture(name(), { box, size: box - 2, most: box + 4 })
                        : span({ class: "sushi-fire__word" }, fireOf(fire.val).name.replace(" fire", ""));
                }
            ),
            () => {
                const about = fireOf(fire.val);
                return about ? `${about.name}: ${about.does}` : "";
            }
        );
    };
    const hasStation = () => slots.some(({ plate }) => plate.val !== -1);
    const Station = () => [
        div(
            {
                class: "sushi-board",
                hidden: () => !hasStation(),
                "data-turned": () => String(board.val.turned),
                style: () => {
                    const { across, cell, picture } = board.val;
                    return `--across: ${across}; --cell: ${cell}px; --picture: ${picture}px`;
                },
            },
            ...slots.map(Slot),
            ...fires.map(Fire)
        ),
        () =>
            hasStation() || loading.val
                ? span({ hidden: true })
                : EmptyState({ title: "No slots yet", subtitle: "Unlock the Sushi Station in the game first." }),
    ];

    // ── Collection ───────────────────────────────────────────────────────────

    const collection = BoxGrid({ box: BOX, longWords: true, className: "sushi-collection" });
    const reconcileCollection = createStaticRowReconciler(collection);
    const wordOf = (entry) => STATES.find((step) => step.value === entry.state.val).label;
    const Sushi = (entry) => {
        const key = `sushi:${entry.index}`;
        const node = PressTile({
            press,
            id: key,
            name: entry.name,
            note: () => (entry.state.val === -1 ? "Not made" : `Lv ${entry.level.val.toLocaleString("en-US")}`),
            art: () => sushiAt(entry.index, BOX),
            search: () => `Tier ${entry.index + 1} ${entry.bonus} ${wordOf(entry)}`,
            failed: () => failures.on(key),
            bare: () => entry.state.val === -1,
        });
        // The game's own mark of a Perfect one, on its picture's corner.
        node.querySelector(".press-tile__art").append(
            span({ class: "sushi-perfect", hidden: () => entry.state.val !== 1 }, () =>
                Picture("Perfect", { box: 18, size: 17 })
            )
        );
        entry.node = node;
        return node;
    };

    const bulk = useWriteStatus();
    // All to acts on the sushi the top bar's search shows; lowering one asks first.
    const shownSushi = () => sushi.val.filter((entry) => shownBySearch(entry.node));
    const AllTo = (ask) =>
        AllToTool({
            ask,
            bulk,
            steps: STATES,
            ordered: true,
            lines: shownSushi,
            pickedOf: (entry) => entry.state.val,
            word: () => "sushi",
            disabled: () => loading.val,
            write: (lines, value) =>
                inTurn(() =>
                    runBulkSet({
                        entries: lines,
                        getTargetValue: () => value,
                        getValueState: (entry) => entry.state,
                        getPath: (entry) => `Sushi[5][${entry.index}]`,
                    })
                ),
        });

    // ── Upgrades ─────────────────────────────────────────────────────────────

    const upgradeTiles = BoxGrid({ box: UPGRADE, longWords: true });
    const reconcileUpgrades = createStaticRowReconciler(upgradeTiles);
    // Their pictures are asked for once the tab is looked at.
    van.derive(() => {
        if (activeId.val === "upgrades")
            void loadArt(
                "sushi",
                upgrades.val.map(({ index }) => `Upg${index}`)
            );
    });
    const upgradeId = ({ index }) => `upgrade:${index}`;
    const isDoubled = (index) => doublers.selected.val.includes(index);
    const flips = new Map(); // index -> why its last flip failed
    const flipOf = (index) => getOrCreateState(flips, index, null);
    const UpgradeTile = (entry) => {
        const id = upgradeId(entry);
        const picture = `Upg${entry.index}`;
        return (entry.node = PressTile({
            press,
            id,
            name: entry.name,
            // A doubled one says so.
            note: () => span(LevelNote(entry.level.val, entry.maxLevel), isDoubled(entry.index) ? " ×2" : ""),
            picture,
            art: () => pictureIn(`sushi:${picture}`, UPGRADE),
            search: entry.bonus,
            failed: () => failures.on(id) || notSaved(failedFlip(flipOf(entry.index), isDoubled(entry.index))),
        }));
    };
    // The numbers and the doubled ones save by themselves. Only one that can be doubled has the switch.
    const UpgradeDetail = (index) => {
        const entry = upgrades.val.find((each) => each.index === index);
        const head = {
            art: BigPicture(press, `sushi:Upg${index}`),
            name: entry.name,
            lines: entry.bonus ? [entry.bonus] : [],
        };
        const level = {
            valueState: entry.level,
            writePath: `Sushi[2][${index}]`,
            max: entry.maxLevel,
            maxAction: entry.maxLevel === null ? null : true,
            integerMode: "round",
            failure: failures.of(upgradeId(entry)),
        };
        if (!doublers.eligible.val.includes(index)) return PressLevel({ ...head, ...level });
        return div(
            { class: "press-lines" },
            PressHead(head),
            PressField({ ...level, thing: entry.name, label: "Level" }),
            ...doublers
                .switchesOf(index)
                .map((own) => PressSwitch({ thing: entry.name, failed: flipOf(index), ...own }))
        );
    };
    const upgradeWord = (n) => (n === 1 ? "upgrade" : "upgrades");
    const shownUpgrades = () => upgrades.val.filter((entry) => shownBySearch(entry.node));
    const capped = () => shownUpgrades().filter(({ maxLevel }) => maxLevel !== null);
    const upgradeBulk = useWriteStatus();
    const UpgradeTools = (ask) => [
        SetAllLevels({
            press,
            ask,
            word: upgradeWord,
            bulk: upgradeBulk,
            disabled: () => loading.val,
            lines: () =>
                shownUpgrades().map((entry) => ({
                    row: upgradeId(entry),
                    id: upgradeId(entry),
                    valueState: entry.level,
                    max: entry.maxLevel,
                    path: `Sushi[2][${entry.index}]`,
                })),
            onDone: (result, all) => {
                if (result?.ok) all.forEach(({ id }) => failures.saved(id));
            },
        }),
        ActionButton({
            label: "Max all",
            status: upgradeBulk.status,
            disabled: () => loading.val || !capped().length,
            onClick: async (e) => {
                e.preventDefault();
                const { ok, cancelled } = await upgradeBulk.run(() =>
                    runBulkSet({
                        entries: capped(),
                        getTargetValue: ({ maxLevel }) => maxLevel,
                        getValueState: ({ level }) => level,
                        getPath: ({ index }) => `Sushi[2][${index}]`,
                    })
                );
                if (ok) capped().forEach((entry) => failures.saved(upgradeId(entry)));
                // Some of it may have landed: the page shows what the game holds.
                if (!ok && !cancelled) await load();
            },
        }),
    ];

    // ── Nothing pressed: all of the open tab's ───────────────────────────────

    const openSlots = () => slots.filter(({ plate }) => plate.val !== -1);
    const filled = () => openSlots().filter(({ tier }) => tier.val);
    const highest = (tiers) => [...new Set(tiers)].sort((a, b) => b - a);
    const made = () => shownSushi().filter((entry) => entry.state.val !== -1);
    const restOf = (id, opts) => PressRest({ press, activeId, hidden: () => activeId.val !== id, ...opts });
    const rest = div(
        restOf("station", {
            things: openSlots,
            stack: () => highest(filled().map(({ tier }) => tier.val)),
            artOf: (tier, box) => sushiAt(tier - 1, box),
            word: (n) => (n === 1 ? "slot" : "slots"),
            where: () => `${filled().length} with sushi`,
            tools: () => [],
            hidden: () => activeId.val !== "station" || !hasStation(),
        }),
        restOf("upgrades", {
            things: shownUpgrades,
            picture: ({ index }) => `sushi:Upg${index}`,
            word: upgradeWord,
            where: () =>
                doublersRead.val
                    ? doublers.capacity.val
                        ? `${doublers.selected.val.length} of ${doublers.capacity.val} doubled`
                        : ""
                    : "Couldn't read the 2×. Refresh tries again.",
            fieldWord: "Level",
            className: "press-pair",
            busy: () => upgradeBulk.status.val === "loading",
            tools: UpgradeTools,
        }),
        restOf("collection", {
            things: shownSushi,
            stack: () => made().reverse(),
            artOf: ({ index }, box) => sushiAt(index, box),
            word: () => "sushi",
            where: () => `${made().length} made`,
            busy: inTurn.busy,
            tools: (ask) => [div({ class: "press-steps-all sushi-states" }, AllTo(ask))],
        })
    );

    // ── The game's right side: its tabs, Bucks, shakers and Fuel ─────────────

    const Resource = ({ key, index, name, does, picture, formatted = false }) =>
        SimpleNumberRow({
            entry: {
                name,
                subLabel: does,
                path: `Sushi[4][${index}]`,
                // The shakers' fields are the narrow ones: whole to a million, then short.
                shortFrom: formatted ? 0 : 1e6,
                float: formatted,
                leading: () => Picture(picture, { box: 40, size: formatted ? 30 : 38, most: 40 }),
                rowClass: "account-row--wide-controls sushi-resource",
            },
            valueState: resources.get(key),
        });

    // ── Reading the game ─────────────────────────────────────────────────────

    const showSushi = (raw) => {
        const read = readSushi(raw);
        for (const entry of sushi.val) {
            const now = read(entry.index);
            entry.state.val = now.state;
            entry.xp.val = now.xp;
            entry.level.val = now.level;
        }
    };
    const rereadSushi = async () => showSushi(await Promise.all([gga("Sushi[5]"), gga("Sushi[6]"), gga("Sushi[7]")]));

    const load = () =>
        run(async () => {
            const [names, bonusKinds, bonusNames, definitions, order] = await Promise.all([
                readCList("Research[30]"),
                readCList("Research[33]"),
                readCList("Research[34]"),
                readCList("SushiUPG"),
                readCList("Research[32]"),
                // The 2x are one part of one tab: without them the rest still opens, and that tab says so.
                doublers.load().then(
                    () => (doublersRead.val = true),
                    () => (doublersRead.val = false)
                ),
            ]);
            const [tiers, plates, levels, rawFires, amounts, ...held] = (
                await Promise.all([0, 1, 2, 3, 4, 5, 6, 7].map((part) => gga(`Sushi[${part}]`)))
            ).map((part) => toIndexedArray(part ?? []));

            const named = toIndexedArray(names ?? [])
                .map((raw, index) => ({ index, rawName: String(raw ?? "").trim() }))
                .filter((entry) => entry.rawName);
            const kinds = toIndexedArray(bonusKinds ?? []);
            const bonuses = toIndexedArray(bonusNames ?? []);
            const known = new Map(sushi.val.map((entry) => [entry.index, entry]));
            const next = named.map(
                ({ index, rawName }) =>
                    known.get(index) ?? {
                        index,
                        rawName,
                        name: cleanName(rawName),
                        bonus: bonusText(bonuses[Number(kinds[index])]),
                        state: van.state(-1),
                        level: van.state(0),
                        xp: van.state(0),
                    }
            );
            const knownUpgrades = new Map(upgrades.val.map((entry) => [entry.index, entry]));
            const nextUpgrades = upgradesOf(definitions, order).map(
                (entry) => knownUpgrades.get(entry.index) ?? { ...entry, level: van.state(0) }
            );
            const pictures = next.map((entry) => String(entry.index));
            const onSlots = [...new Set(tiers.map(Number).filter((tier) => tier >= 0))].map(String);
            await Promise.all([
                loadArt("sushi", UI_PICTURES),
                stationPictures.load([...new Set([...onSlots, ...pictures])]),
                loadArt("sushi", pictures),
            ]);
            sushi.val = next;
            upgrades.val = nextUpgrades;
            maxTier.val = named.length ? named[named.length - 1].index + 1 : 0;
            showSushi(held);
            slots.forEach((slot, index) => {
                slot.tier.val = Math.min(maxTier.val - 1, toInt(tiers[index] ?? -1, { min: -1 })) + 1;
                slot.plate.val = toInt(plates[index] ?? -1, { min: -1 });
            });
            fires.forEach((fire, column) => (fire.val = toInt(rawFires[column] ?? -1, { min: -1 })));
            for (const { key, index, formatted } of RESOURCES)
                resources.get(key).val = formatted ? toNum(amounts[index]) : toInt(amounts[index], { min: 0 });
            for (const entry of upgrades.val) entry.level.val = toInt(levels[entry.index], { min: 0 });
            measureExtent();

            reconcileCollection(next.map((entry) => entry.rawName).join("|"), () => next.map(Sushi));
            reconcileUpgrades([...nextUpgrades.map((entry) => entry.rawName), doublers.eligible.val].join("|"), () => {
                side.forget(nextUpgrades.map(upgradeId));
                return nextUpgrades.map(UpgradeTile);
            });
            if (press.open.val?.startsWith("slot:") && slots[press.open.val.slice(5)].plate.val === -1) press.close();
        });
    load();

    // ── The page ─────────────────────────────────────────────────────────────

    const contents = { station: Station(), upgrades: upgradeTiles, collection };
    const list = TabbedList({
        name: "Sushi Station",
        className: "sushi-list bare-slots",
        page: "w7.sushistation",
        activeId,
        tabs: TABS.map((tab) => ({ ...tab, content: contents[tab.id] })),
        renderLabel: (tab) => [
            Picture(tab.picture, { box: 56, size: 48, most: 72 }),
            span({ class: "sushi-tab__word" }, tab.label),
        ],
        onTab: press.close,
        busy: inTurn.busy,
    });
    list.querySelector(".tabbed-list__head").append(
        div({ hidden: () => activeId.val === "station" }, PressAllLine(press))
    );
    const side = PressSide({
        press,
        list,
        name: "Sushi",
        rest,
        detail: (id) => {
            const [kind, index] = id.split(":");
            return { slot: SlotDetail, sushi: SushiDetail, upgrade: UpgradeDetail }[kind](Number(index));
        },
    });

    // The list's own tabs lead the game's part, as the game has them: over what is pressed, or in a line over the slots.
    const [bucks, salt, pepper, saffron, fuel] = RESOURCES.map(Resource);
    const own = div(
        { class: "sushi-side", "data-fit": () => fit.val },
        list.querySelector(".tabbed-list__tabs"),
        bucks,
        div({ class: "sushi-shakers number-fits" }, salt, pepper, saffron),
        fuel
    );
    van.derive(() => (fit.val === "wide" ? side : list).prepend(own));
    new ResizeObserver(() => {
        if (!list.clientWidth) return;
        width.val = widthOf(list);
        tall.val = window.innerHeight >= TALL;
    }).observe(list);

    return PressFrame({
        rootClass: "tab-container scroll-container press-page sushi-page",
        title: "Sushi Station",
        automation: { page: "automation.sushi" },
        description: () => TABS.find((tab) => tab.id === activeId.val).says,
        reads: "the station",
        load: () => {
            failures.clear();
            for (const flip of flips.values()) flip.val = null;
            return load();
        },
        busy: () => upgradeBulk.status.val === "loading",
        state: { loading, error },
        pictures: shown,
        list,
        side,
    });
}

// Its lines, for the menu's search.
const lines = async () => {
    const [names, kinds, bonuses, definitions] = await Promise.all(
        ["Research[30]", "Research[33]", "Research[34]", "SushiUPG"].map(readCList)
    );
    const bonusOf = (index) => bonusText(toIndexedArray(bonuses ?? [])[Number(toIndexedArray(kinds ?? [])[index])]);
    return [
        ...linesOf(names, (_, index, name) => [cleanName(name), bonusOf(index), "collection"]),
        ...upgradesOf(definitions, []).map(({ name, bonus }) => [name, bonus, "upgrades"]),
    ];
};

export default definePage({
    id: "w7.sushistation",
    world: 7,
    system: "Sushi Station",
    description: "The sushi on your slots, the upgrades, and every sushi you've ever made.",
    keywords: ["Sushi", "Bucks", "Money", "Fuel", "Salt Shaker", "Pepper Shaker", "Saffron Shaker"],
    tabs: TABS.map(({ id, label, keywords, inCards = [] }) => ({
        id,
        label,
        keywords: [...keywords, ...inCards],
        inCards,
    })),
    lines,
    component: SushiStation,
});

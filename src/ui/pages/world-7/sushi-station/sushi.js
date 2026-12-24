/**
 * World 7 › Sushi Station: one page, laid out like the game's own screen. The slots lie on the left, on their plates
 * and over their fires; the game's three tabs, the Bucks, the shakers and the Fuel stand on the right, and what is
 * pressed opens under them, so nothing on the page moves.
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
import { isSearching, shownBySearch } from "../../../menu/pageSearch.js";
import { art, artReady, loadArt } from "../../../services/gamePictures.js";
import { executeCheatAction, gga, readCList } from "../../../services/api.js";
import { Icons } from "../../../assets/icons.js";
import { toIndexedArray } from "../../../utils/index.js";
import { EmptyState } from "../../../components/EmptyState.js";
import { NumberInput } from "../../../components/NumberInput.js";
import { hideTooltip, withTooltip } from "../../../components/Tooltip.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import {
    bonusText,
    cleanName,
    createStaticRowReconciler,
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
import { AllToTool, trayLabel } from "../../../components/views/account/BulkActionBar.js";
import { ClampedLevelRow } from "../../../components/views/account/ClampedLevelRow.js";
import { ValueTableRow } from "../../../components/views/account/EditableFieldsRow.js";
import { SimpleNumberRow } from "../../../components/views/account/SimpleNumberRow.js";
import { TabbedList, toolsPerTab } from "../../../components/views/account/tabShared.js";
import { doublerRow, useUpgradeDoublers } from "../../../components/views/account/UpgradeDoublers.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { createBoardEditor } from "../../../components/views/account/components/BoardEditor.js";
import { GamePicture, tabPictures } from "../../../components/views/account/components/GamePicture.js";
import { ItemPicture, ItemSlot, widthOf } from "../../../components/views/account/components/ItemSlot.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";

const { button, div, p, span } = van.tags;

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
    { key: "bucks", index: 3, name: "Bucks", does: "Buys upgrades", picture: "Bucks", formatted: true },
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

// How the page lies at its list's own width (sushi.css, data-fit): the side beside the slots, over them in one line, or
// a phone's lines. A slot is never narrower than a finger needs: where the station's columns would be, it is turned.
const WIDE = { from: 1000, side: 276 + 56 };
const STRIP = 640;
const CELL = { most: 72, least: 44 };
// A turned station's fires stand at its lines' ends, in a narrow column of their own.
const FIRE_COLUMN = 28;

const readSushi = (raw) => {
    const [state, xp, level] = raw.map((values) => toIndexedArray(values ?? []));
    return (index) => ({
        state: Math.min(1, toInt(state[index] ?? -1, { min: -1 })),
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

/**
 * A grid of slots under the arrow keys: Tab reaches one slot, the last one used, and an arrow goes to the nearest one
 * that way, however the grid lies.
 */
const arrowGrid = () => {
    const nodes = [];
    let stop = null;
    const usable = (node) => !node.disabled && !node.hidden;
    const moveTab = (node) => {
        if (stop) stop.tabIndex = -1;
        stop = node;
        node.tabIndex = 0;
    };
    const middle = (node) => {
        const box = node.getBoundingClientRect();
        return [box.left + box.width / 2, box.top + box.height / 2];
    };
    return {
        add: (node) => (nodes.push(node), node),
        props: {
            tabIndex: -1,
            onfocus: (e) => moveTab(e.currentTarget),
            onkeydown: (e) => {
                const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
                if (!way) return;
                e.preventDefault();
                const from = middle(e.currentTarget);
                const [next] = nodes
                    .filter((node) => node !== e.currentTarget && usable(node))
                    .map((node) => {
                        const by = middle(node).map((at, axis) => at - from[axis]);
                        const along = by[0] * way[0] + by[1] * way[1];
                        const aside = Math.abs(by[0] * way[1]) + Math.abs(by[1] * way[0]);
                        return { node, along, cost: along + 3 * aside };
                    })
                    .filter(({ along }) => along > 4)
                    .sort((a, b) => a.cost - b.cost);
                next?.node.focus();
            },
        },
        /** Tab needs a slot that is there: the first one, until another is used. */
        settle: () => {
            if (stop && usable(stop)) return;
            const first = nodes.find(usable);
            if (first) moveTab(first);
        },
    };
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
    const collectionPictures = picturesOf("collection", { kind: "sushi" });
    const upgradePictures = picturesOf("upgrades", { kind: "sushi", box: 48, size: 40 });
    const { shown } = stationPictures;
    const Picture = (name, sizes) => GamePicture({ kind: "sushi", name, shown, ...sizes });

    const slots = Array.from({ length: COLUMNS * ROWS }, () => ({
        tier: van.state(0),
        plate: van.state(-1),
        // Why its last save failed: said on the slot too, once its card is closed.
        failure: van.state(""),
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
    const fit = van.derive(() =>
        !width.val || width.val >= WIDE.from ? "wide" : width.val >= STRIP ? "strip" : "phone"
    );
    // The columns and lines the station shows: outer ones with no slot and no fire take no room.
    const extent = van.state({ left: 0, right: COLUMNS - 1, top: 0, bottom: ROWS - 1 });
    const board = van.derive(() => {
        const { left, right, top, bottom } = extent.val;
        const [columns, lines] = [right - left + 1, bottom - top + 1];
        // Beside the slots: a scrollbar's room, kept so one that comes or goes changes no slot, and off a phone their
        // first and last picture's room to the edge.
        const edge = fit.val === "phone" ? 8 : 38;
        const room = (width.val || 1200) - (fit.val === "wide" ? WIDE.side : 0) - edge;
        const turned = room / columns < CELL.least;
        const across = turned ? lines : columns;
        const cell = Math.min(CELL.most, Math.floor((room - (turned ? FIRE_COLUMN : 0)) / across));
        const picture = Math.max(26, Math.min(52, cell - (turned ? 8 : 14)));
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

    // ── What was pressed: its card ───────────────────────────────────────────

    const Card = ({ picture, name, sub, row }) => {
        const head = div(
            { class: "sushi-card__head" },
            span({ class: "sushi-card__picture" }, picture),
            div(
                { class: "account-row__name-group" },
                span({ class: "account-row__name" }, name),
                span({ class: "account-row__sub-label" }, sub)
            )
        );
        return row(head);
    };

    const SlotCard = (index) => {
        const { tier, plate, failure } = slots[index];
        const path = `Sushi[0][${index}]`;
        const fire = fires[index % COLUMNS];
        const Note = (about) => () =>
            about()?.does ? p({ class: "sushi-card__note" }, `${about().name}: ${about().does}`) : p({ hidden: true });
        const row = Card({
            picture: () =>
                tier.val
                    ? ItemPicture(String(tier.val - 1), { box: 48, size: 42, most: 50 }, "sushi")
                    : span({ hidden: true }),
            name: () => (tier.val ? nameOf(tier.val) : "Empty slot"),
            sub: () => [`Slot ${index + 1}`, plateOf(plate.val)?.name].filter(Boolean).join(" · "),
            row: (head) =>
                ClampedLevelRow({
                    valueState: tier,
                    writePath: path,
                    // Saved and read back as the game holds it: one less, -1 for an empty slot.
                    write: (next) => inTurn(async () => Number(await writeVerified(path, next - 1)) + 1),
                    max: () => maxTier.val,
                    integerMode: "round",
                    renderInfo: () => head,
                    renderBadge: () => "Tier",
                    inputProps: { "aria-label": `Slot ${index + 1} tier` },
                    renderExtraActions: ({ applyValue }) =>
                        ActionButton({
                            label: "Empty",
                            disabled: () => tier.val === 0,
                            onClick: (e) => {
                                e.preventDefault();
                                void applyValue(0);
                            },
                        }),
                    more: false,
                    failure,
                }),
        });
        return div(
            { class: "sushi-card" },
            row,
            div(
                { class: "sushi-card__notes" },
                Note(() => plateOf(plate.val)),
                Note(() => fireOf(fire.val))
            )
        );
    };

    const SushiCard = (index) => {
        const entry = sushi.val.find((each) => each.index === index);
        const fields = [
            {
                key: "state",
                label: "State",
                steps: STATES,
                min: -1,
                valueState: entry.state,
                paths: [`Sushi[5][${index}]`],
            },
            { key: "level", label: "Level", valueState: entry.level, paths: [`Sushi[7][${index}]`] },
            {
                key: "xp",
                label: "Knowledge XP",
                formatted: true,
                valueState: entry.xp,
                paths: [`Sushi[6][${index}]`],
            },
        ];
        return div(
            { class: "sushi-card sushi-card--sushi number-fits" },
            Card({
                picture: ItemPicture(String(index), { box: 48, size: 42, most: 50 }, "sushi"),
                name: entry.name,
                sub: [`Tier ${index + 1}`, entry.bonus].filter(Boolean).join(" · "),
                row: (head) =>
                    ValueTableRow({
                        name: entry.name,
                        info: head,
                        fields,
                        // Only what the player changed is written; the rest shows what the game holds by then.
                        read: async () => {
                            const raw = await Promise.all(fields.map((field) => gga(field.paths[0])));
                            return readSushi([[raw[0]], [raw[2]], [raw[1]]])(0);
                        },
                        runWrite: inTurn,
                        failure: entry.failure,
                    }),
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
        return div(
            { class: "sushi-card__make" },
            span({ class: "sushi-card__word" }, "XP as if you made"),
            NumberInput({
                value: times,
                mode: "int",
                "aria-label": `How many ${entry.name} the XP is for`,
                oninput: (e) => (times.val = e.target.value),
                onDecrement: () => step(-1),
                onIncrement: () => step(1),
            }),
            ActionButton({ label: "Add Knowledge XP", status, onClick: add }),
            span(
                { class: () => `sushi-card__said${said.val.failed ? " is-failed" : ""}`, role: "status" },
                () => said.val.text
            )
        );
    };

    const editor = createBoardEditor({
        id: "sushi-card",
        titled: false,
        title: (key) => {
            const [kind, index] = key.split(":");
            return kind === "slot"
                ? `Slot ${Number(index) + 1}`
                : sushi.val.find((entry) => entry.index === Number(index)).name;
        },
        row: (key) => {
            const [kind, index] = key.split(":");
            return kind === "slot" ? SlotCard(Number(index)) : SushiCard(Number(index));
        },
    });
    editor.panel.classList.add("board-card");
    // Where the card lies over the slots it needs a way out beside the pressed one, which may be scrolled away.
    const close = () => {
        const square = list.querySelector(`[data-square="${editor.picked.val}"]`);
        editor.close();
        square?.focus({ preventScroll: true });
    };
    editor.panel.prepend(
        button(
            { type: "button", class: "sushi-card__close btn-quiet", "aria-label": "Close", onclick: close },
            Icons.Close()
        )
    );

    const press = (key) => ({
        ...editor.squareProps(key),
        onclick: (e) => {
            const node = e.currentTarget;
            hideTooltip(node);
            editor.toggle(key, e);
            // Once the card stands: a slot it would lie over comes out from under it (sushi.css keeps its height free).
            setTimeout(() => {
                if (editor.picked.val !== key || fit.val === "wide") return;
                list.style.setProperty("--card-height", `${editor.panel.offsetHeight}px`);
                node.scrollIntoView({ block: "nearest" });
            });
        },
    });

    // The card says it all for its own square. Over the slots it has scrolled them, and what comes to lie under the
    // finger says nothing either.
    const tells = (key) => editor.picked.val !== key && !(editor.picked.val && fit.val !== "wide");

    // ── Station ──────────────────────────────────────────────────────────────

    const slotGrid = arrowGrid();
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
            selected: () => editor.picked.val === `slot:${index}`,
            props: {
                ...slotGrid.props,
                ...press(`slot:${index}`),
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
            () => tells(`slot:${index}`)
        );
        return slotGrid.add(node);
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

    const sushiGrid = arrowGrid();
    const collection = div({ class: "sushi-collection" });
    const reconcileCollection = createStaticRowReconciler(collection);
    const Sushi = (entry) => {
        const key = `sushi:${entry.index}`;
        const tier = `Tier ${entry.index + 1}`;
        const word = () => STATES.find((step) => step.value === entry.state.val).label;
        const node = ItemSlot({
            kind: "sushi",
            item: () => String(entry.index),
            name: () => entry.name,
            amount: () => (entry.state.val === -1 ? "" : `Lv ${entry.level.val}`),
            picture: () => ({ box: 48, size: 44, most: 50 }),
            selected: () => editor.picked.val === key,
            props: {
                ...sushiGrid.props,
                ...press(key),
                "data-state": () => String(entry.state.val),
                "data-failed": () => String(Boolean(entry.failure.val)),
                "data-search": () => `${entry.name} ${tier} ${entry.bonus} ${word()}`,
                "aria-label": () =>
                    [entry.name, tier, word(), entry.state.val !== -1 && `level ${entry.level.val}`, entry.failure.val]
                        .filter(Boolean)
                        .join(", "),
            },
        });
        node.append(
            span({ class: "sushi-perfect", "aria-hidden": "true", hidden: () => entry.state.val !== 1 }, () =>
                Picture("Perfect", { box: 18, size: 17 })
            )
        );
        withTooltip(
            node,
            () => [entry.name, tier, entry.state.val !== 0 && word(), entry.failure.val].filter(Boolean).join(" · "),
            "top",
            () => tells(key)
        );
        entry.node = sushiGrid.add(node);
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
    const madeLabel = () => {
        const lines = shownSushi();
        if (isSearching()) return `${lines.length} matching sushi`;
        return `${lines.filter((entry) => entry.state.val >= 0).length} of ${lines.length} made`;
    };

    // ── Upgrades ─────────────────────────────────────────────────────────────

    const upgradeRows = div({ class: "field-columns" });
    const reconcileUpgrades = createStaticRowReconciler(upgradeRows);
    const UpgradeRow = (entry) =>
        (entry.node = ClampedLevelRow({
            valueState: entry.level,
            writePath: `Sushi[2][${entry.index}]`,
            max: entry.maxLevel,
            integerMode: "round",
            renderInfo: () => [
                upgradePictures.of(`Upg${entry.index}`),
                // The name first and big, as on the pages of pictures; what it gives stands smaller under it.
                div(
                    { class: "account-row__name-group" },
                    span({ class: "account-row__name" }, entry.name),
                    entry.bonus ? span({ class: "account-row__sub-label" }, entry.bonus) : null
                ),
            ],
            ...doublerRow(entry, doublers, upgradePictures.rowClass),
        }));
    const upgradesLabel = () => {
        const n = upgrades.val.filter((entry) => shownBySearch(entry.node)).length;
        const doubled = doublersRead.val
            ? `${doublers.selected.val.length} of ${doublers.capacity.val} doubled`
            : "couldn't read the 2×, Refresh tries again";
        return `${trayLabel(n, (count) => (count === 1 ? "upgrade" : "upgrades"))} · ${doubled}`;
    };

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
                        failure: van.state(""),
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
                collectionPictures.load(pictures),
                upgradePictures.load(nextUpgrades.map((entry) => `Upg${entry.index}`)),
            ]);
            // With none from the game, only the first ones were asked for: a slot says its sushi's name once it knows
            // there's no picture of it.
            if (!shown.val) await loadArt("sushi", pictures);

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
            reconcileUpgrades(nextUpgrades.map((entry) => entry.rawName).join("|"), () => nextUpgrades.map(UpgradeRow));
            const [kind, index] = (editor.picked.val ?? "").split(":");
            if (kind === "slot" && slots[index].plate.val === -1) editor.close();
            requestAnimationFrame(() => {
                slotGrid.settle();
                sushiGrid.settle();
            });
        });
    load();

    // ── The page ─────────────────────────────────────────────────────────────

    const contents = { station: Station(), upgrades: upgradeRows, collection };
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
        onTab: editor.close,
        busy: inTurn.busy,
        tools: toolsPerTab({ collection: AllTo }),
        toolsOn: (id) => id === "collection",
        toolsLabel: ({ val: id }) => (id === "collection" ? madeLabel() : upgradesLabel()),
        setAll: { word: (n) => (n === 1 ? "upgrade" : "upgrades") },
    });
    // The list's own tabs lead the right side, as the game has them; the slots and their tray stand beside it.
    const [bucks, salt, pepper, saffron, fuel] = RESOURCES.map(Resource);
    const side = div(
        { class: "sushi-side" },
        list.querySelector(".tabbed-list__tabs"),
        bucks,
        div({ class: "sushi-shakers number-fits" }, salt, pepper, saffron),
        fuel
    );
    const main = editor.closesOnEscape(div({ class: "sushi-main" }, ...list.childNodes));
    list.append(side, main, editor.closesOnEscape(editor.panel));
    new ResizeObserver(() => list.clientWidth && (width.val = widthOf(list))).observe(list);

    return PersistentAccountListPage({
        rootClass: "tab-container scroll-container sushi-page",
        title: "Sushi Station",
        automation: { page: "automation.sushi" },
        description: () => TABS.find((tab) => tab.id === activeId.val).says,
        actions: RefreshButton({ onRefresh: load, disabled: () => loading.val }),
        state: { loading, error },
        loadingText: "Reading the station",
        errorTitle: "Couldn't read the station",
        initialWrapperClass: "account-list",
        body: div({ class: "account-list account-list--tabbed", "data-fit": () => fit.val }, list),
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

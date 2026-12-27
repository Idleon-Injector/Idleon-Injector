/**
 * Account - Storage: the chest every character shares, one character's inventory, and the bags and storage chests that
 * give them their slots, as the game's own pictures (PressPage.js).
 *
 * A pressed slot shows on the right with its amount, Change item and Remove; an empty one with the list of items to put
 * in. The game works out every change (planStorage, src/cheats/helpers/storageSlots.js) and first checks that the slot
 * still holds what the player saw; the page saves that like any other, so it stands in History with its Undo. An amount
 * is saved as one value with the same check, so one typed for an item never lands on another after the game sorted.
 * After each change, worked or not, the slots are read again.
 *
 * A bag's or a chest's switch uses it without the item, or takes it back as if never used, its items moved to free
 * slots (the "bags" and "chests" cheats).
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { isSearching, searchHits, shownBySearch } from "../../../menu/pageSearch.js";
import { fetchChanges, readComputed } from "../../../services/api.js";
import { captureGesture, changesVersion, lastUndone } from "../../../services/changeLog.js";
import { art, artReady, loadArt } from "../../../services/gamePictures.js";
import { Icons } from "../../../assets/icons.js";
import { formatNumber, noCommas, parseNumber } from "../../../utils/numberFormat.js";
import { announce } from "../../../components/inPlace.js";
import { NumberInput, getNumberInputLiveRaw, setNumberInputValue } from "../../../components/NumberInput.js";
import { withTooltip } from "../../../components/Tooltip.js";
import { EditableNumberRow } from "../../../components/views/account/EditableNumberRow.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import {
    CHARACTER_CHANGED,
    adjustFormattedIntInput,
    buildNodes,
    joinClasses,
    oneAtATime,
    resolveNumberInput,
    useWriteStatus,
    writeManyVerified,
    writeVerified,
} from "../../../components/views/account/accountShared.js";
import { saveFailureReason } from "../../../components/views/account/autoSave.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { createCharacterSelector } from "../../../components/views/account/components/CharacterSelector.js";
import { ItemSlot, ListPicture } from "../../../components/views/account/components/ItemSlot.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import { PickInPlace } from "../../../components/views/account/components/PickInPlace.js";
import {
    bigBox,
    failedFlip,
    pictureIn,
    notSaved,
    PressAll,
    PressGrid,
    PressHead,
    PressSide,
    PressSwitch,
    PressTile,
    stackBox,
    usePress,
} from "../../../components/views/account/components/PressPage.js";
import { PressBlank } from "../../../components/views/account/components/PressParts.js";
import { TabbedList } from "../../../components/views/account/tabShared.js";
import { undoAction } from "../../../components/views/account/undo.js";

const { div, h2, img, p, span } = van.tags;

/** The page's tabs. `cheat`: what the game calls a tab's things, bags or chests. */
const TABS = [
    { id: "chest", label: "Chest", cheat: "chests", keywords: ["Storage chest", "Chest editor", "Items"] },
    { id: "inventory", label: "Inventory", cheat: "bags", keywords: ["Inventory editor", "Items"] },
    { id: "bags", label: "Bags", cheat: "bags", keywords: ["Inventory bags", "Inventory slots", "Bag space"] },
    { id: "chests", label: "Storage chests", cheat: "chests", keywords: ["Chests", "Chest slots", "Storage space"] },
];
// The game stops an inventory here; chests have no such limit.
const INVENTORY_CAP = 112;
const SLOTS_AT_ONCE = 90;
const MOVED = "It changed in the game. Look again.";

/** The whole number; what isn't one yet stays as it was typed. */
const exact = (n) => {
    const number = Number(noCommas(String(n)));
    return Number.isFinite(number) ? number.toLocaleString("en-US") : String(n);
};
// Over a slot: whole while it fits.
const short = (n) => (n < 1e5 ? exact(n) : formatNumber(n));
const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
/** A failure as a sentence of its own. */
const sentence = (error) => {
    const reason = saveFailureReason(error);
    return `${reason.charAt(0).toUpperCase()}${reason.slice(1)}${/[.!?]$/.test(reason) ? "" : "."}`;
};
const canHover = () => window.matchMedia("(hover: hover)").matches;
/** What an empty or a closed slot has for a picture. */
// How big a slot's picture is drawn (GamePicture), dials set by eye.
const PICTURE = { box: 56, size: 48, most: 54 };
const PHONE_PICTURE = { box: 46, size: 38, most: 44 };
/** A bag or a chest in its tile. */
const TILE = [72, 72];

const Row = (...buttons) => div({ class: "storage-buttons" }, ...buttons);

// Every item that can be put in, read once for both holders; `failed`: that read's reason, until the next try.
const addable = van.state([]);
const addableFailed = van.state("");
// One collator for them all: localeCompare would make one for each of the thousands of compares.
const { compare: byName } = new Intl.Collator("en", { numeric: true });
const readAddable = async () => {
    if (addable.val.length) return;
    addableFailed.val = "";
    try {
        const all = await readComputed("storage", "items");
        const named = new Map();
        all.forEach(({ name }) => named.set(name, (named.get(name) ?? 0) + 1));
        addable.val = all
            .map((entry) => ({ ...entry, twin: named.get(entry.name) > 1 }))
            .sort((a, b) => byName(a.name, b.name));
    } catch (error) {
        addableFailed.val = sentence(error);
    }
};

/** What one change writes (planStorage), as the game holds things now. */
const planOf = (what, ...args) => readComputed("storage", "plan", [what, ...args]);

const isItem = (item) => Boolean(item) && !["Blank", "LockedInvSpace"].includes(item);
const slotName = (owner, slot) => `${owner ? "Inventory" : "Chest"} slot ${slot + 1}`;
/** What History says of one of a plan's writes: the slot's item with its amount, or how many are used. */
const saysOfWrite = ({ part, owner, slot, value, expect }, { names }, all) => {
    if (part === "used") {
        const [name, one] = owner ? ["Bags", "bag"] : ["Storage chests", "chest"];
        return { name, word: ({ h }) => count(Object.keys(h).length, one) };
    }
    // A bag's or a chest's slots, and the items that move with them, go along with its switch.
    if (all.some((write) => write.part === "used")) return { beside: true };
    // Only opened: every bag or chest was used already, and the account had more slots than this session.
    if (!isItem(value) && !isItem(expect))
        return part === "order" && value === "Blank"
            ? { name: slotName(owner, slot), words: [[expect, "Not yours yet"], [value, "Empty"]] } // prettier-ignore
            : { beside: true };
    const at = (name) => all.find((write) => write.slot === slot && write.owner === owner && write.part === name);
    const isSame = at("order").value === at("order").expect;
    if (part !== (isSame ? "quantity" : "order")) return { beside: true };
    const name = slotName(owner, slot);
    if (isSame) return { name, picture: `item:${at("order").value}` };
    const worded = (item, amount) =>
        !isItem(item) ? "Empty" : Number(amount) === 1 ? names[item] : `${exact(amount)} ${names[item]}`;
    const { expect: had, value: has } = at("quantity");
    return {
        name,
        words: [
            [expect, worded(expect, had)],
            [value, worded(value, has)],
        ],
    };
};
/**
 * Saves a plan as one change: all of it, or nothing when the game holds something else by then. `undo`: it is the Undo
 * of a change instead (writeManyVerified's), which then counts as undone, and no change of its own.
 */
const savePlan = async (plan, { after, undo } = {}) => {
    const { writes, inPlay, account } = plan;
    // The game signs out and into another account without a new page: what was there isn't this one's.
    const still = [{ path: "GetPlayersUsernames[0]", value: account }];
    await writeManyVerified(
        writes.map(({ path, value, expect, missing, ...write }, i) => ({
            path,
            value,
            expect,
            missing,
            together: true,
            // Once for all of them: they go back together.
            ...(i === 0 && { still }),
            says: saysOfWrite({ ...write, value, expect }, plan, writes),
        })),
        { character: inPlay, after, undo }
    ).catch((error) => {
        throw error.results?.some((result) => result.error === "changed since") ? new Error(MOVED) : error;
    });
};

/**
 * What was in a holder's slots before a change here took it out, by slot, the last one each: from the change log, so an
 * Undo in History takes it off here too. `put`: what the change left there.
 */
const takenOut = (actions, { owner, account }, kind) => {
    const found = new Map();
    const keys =
        kind === "bags" ? ["InventoryOrder", "ItemQuantity", "ItemMap"] : ["ChestOrder", "ChestQuantity", "ChestMap"];
    for (const { id, entries } of actions) {
        const slot = Number(/\[(\d+)\]$/.exec(entries[0].slot)?.[1]);
        const [order, quantity, map] = keys.map((key) => entries.find((entry) => entry.slot === `${key}[${slot}]`));
        if (entries.length !== 3 || !order || !quantity || !map || found.has(slot)) continue;
        if (entries.some((entry) => entry.undone || entry.waiting || entry.unsure || !entry.hasBefore)) continue;
        if (!isItem(order.before) || (kind === "bags" && order.character !== owner)) continue;
        if (order.still[0]?.value !== account) continue;
        found.set(slot, {
            id,
            indexes: entries.map(({ index }) => index),
            kind,
            owner,
            slot,
            account,
            item: order.before,
            amount: quantity.before,
            stats: map.before,
            put: { item: order.after, amount: quantity.after, stats: map.after },
        });
    }
    return found;
};

/** One holder's slots with what a pressed one shows: the chest, or the shown character's inventory. */
const createHolder = ({ tab, press, inTurn, openTab }) => {
    const { id: where, cheat: kind } = tab;
    const info = van.state(null); // the last read (storageSlots, src/cheats/helpers/storageSlots.js)
    let taken = new Map(); // what an Undo here can put back, by slot (takenOut), as of that read
    const tiles = []; // by slot; `made` keeps those past the end, so what shows one still follows it when it's back
    const made = [];
    const shown = van.state(0); // how many of them the page has: a big chest's come a part at a time
    const items = new Map(); // id -> { name, type }
    const itemOf = (item) => items.get(item) ?? { name: item, type: "" };
    // The most one slot holds; null when the game's own number is broken or the item isn't in the game any more.
    const cap = (type) => info.val.limits[type] ?? null;
    const idOf = (slot) => `${where}:${slot}`;
    const picture = van.state(PICTURE);
    const grid = div({ class: "item-slots", role: "group", "aria-label": tab.label });

    const Tile = (slot) => {
        const item = van.state("");
        const amount = van.state(0);
        const state = van.state("open");
        const said = van.state(null); // what the last change of this slot said: { text, failed }
        const failure = van.state(""); // why its amount wasn't saved
        const name = () => (item.val ? itemOf(item.val).name : "Empty");
        const why = () => ({ locked: "Locked in the game", closed: "Not yours yet" })[state.val];
        const failed = () => Boolean(said.val?.failed || failure.val);
        const node = ItemSlot({
            item: () => item.val,
            name,
            amount: () => (amount.val === 1 ? "" : short(amount.val)),
            picture: () => picture.val,
            state: () => state.val,
            selected: () => press.open.val === idOf(slot),
            failed,
            props: {
                tabindex: -1,
                "aria-label": () =>
                    [name(), item.val && exact(amount.val), `slot ${slot + 1}`, why(), failed() && "not saved"]
                        .filter(Boolean)
                        .join(", "),
                "aria-pressed": () => String(press.open.val === idOf(slot)),
                // What the page search finds it by; an empty slot matches nothing.
                "data-search": () => (item.val ? `${name()} ${item.val}` : ""),
                onclick: (e) => {
                    press.toggle(idOf(slot));
                    if (e.detail === 0 && press.open.rawVal === idOf(slot)) press.enter?.();
                },
            },
        });
        withTooltip(
            node,
            () =>
                [item.val && name(), item.val && amount.val !== 1 && exact(amount.val), why()]
                    .filter(Boolean)
                    .join(" · "),
            "top",
            () => Boolean(item.val || why()) && press.open.val !== idOf(slot)
        );
        // The menu's search opens what it found.
        node.addEventListener("searchfound", () => press.open.rawVal === idOf(slot) || press.toggle(idOf(slot)));
        // `press`: what the page's keys and its search know it by (PressPage.js); `changing`: the list of items stands in the pressed one's place, to put another in.
        return {
            item,
            amount,
            state,
            mark: "",
            said,
            failure,
            changing: van.state(false),
            node,
            press: { node, picture: "", near: van.state(true) },
        };
    };

    // `first(next)` runs before the slots show what was read, so the right side doesn't show a step in between.
    const read = async (character, first = null) => {
        const [next, { actions }] = await Promise.all([
            readComputed("storage", "slots", [kind, character]),
            fetchChanges(),
        ]);
        const other = info.val && next.owner !== info.val.owner;
        const at = press.open.val?.startsWith(`${where}:`) ? Number(press.open.val.split(":")[1]) : -1;
        if (at >= next.slots.length || (other && at >= 0)) press.close();
        for (const [item, entry] of Object.entries(next.items)) items.set(item, entry);
        first?.(next);
        taken = takenOut(actions, next, kind);
        info.val = next;
        while (tiles.length > next.slots.length) {
            press.tiles.delete(idOf(tiles.length - 1));
            tiles.pop().node.remove();
        }
        const fill = (tile, slot) => {
            const [item = "", amount = 0, mark = ""] = next.slots[slot] ?? [];
            // What was said was about what it held.
            if (other) tile.said.val = null;
            // Said of an item that is gone from here by now.
            const { item: of = item } = tile.said.val ?? {};
            if (of !== item) tile.said.val = null;
            tile.mark = mark;
            tile.amount.val = amount;
            tile.item.val = item;
            tile.state.val = slot >= next.size ? "closed" : next.locked.includes(slot) ? "locked" : "open";
        };
        tiles.forEach(fill);
        // A chest has hundreds of slots: made a part at a time, the menu answers in between.
        while (tiles.length < next.slots.length) {
            if (tiles.length) await new Promise((resolve) => setTimeout(resolve));
            const added = [];
            while (added.length < SLOTS_AT_ONCE && tiles.length < next.slots.length) {
                const slot = tiles.length;
                // What a slot follows ends with its button.
                if (!made[slot]) buildNodes(() => (made[slot] = Tile(slot)).node);
                const tile = made[slot];
                tiles.push(tile);
                press.tiles.set(idOf(slot), tile.press);
                press.watch(tile.node, tile.press);
                fill(tile, slot);
                added.push(tile.node);
            }
            grid.append(...added);
        }
        shown.val = tiles.length;
        void loadArt("item", Object.keys(next.items));
        return next;
    };

    /**
     * Runs one change, then reads the slots again whether it worked or not, so they show what the game holds.
     * `show()` runs once it worked, before the slots change.
     */
    const change = (task, show = () => {}) =>
        inTurn(async () => {
            const { owner } = info.val;
            let failure = null;
            await task().catch((caught) => (failure = caught));
            await read(owner, () => failure || show()).catch(() => {
                throw failure ?? new Error("Couldn't read it back. Refresh.");
            });
            if (failure) throw failure;
        });
    // The writes belong to the press that asked for them, also after the game answered with the plan.
    const save = (...asked) => {
        const inGesture = captureGesture();
        return planOf(...asked).then((plan) => inGesture(() => savePlan(plan)));
    };

    const remove = (slot, { item, mark, owner }) => change(() => save("remove", kind, slot, `${item}#${mark}`, owner));
    const swap = (slot, { item, mark, owner }, entry, amount) =>
        change(
            () => save("change", kind, slot, `${item}#${mark}`, entry.item, amount, owner),
            () => (tiles[slot].changing.val = false)
        );
    const fill = (slot, owner, entry, amount) => change(() => save("fill", kind, slot, entry.item, amount, owner));
    /**
     * Puts back what was in the slot: History's own Undo while the slot is as the change left it. With something else
     * there by now the item goes in the first free one. That is the change's Undo too, marked by the server with the
     * same write, so the item never comes back twice, and no Undo of its own could take it away for good.
     */
    const putBack = (slot, was) => {
        let at = slot;
        return change(
            async () => {
                const plan = await planOf("back", was);
                // The game signed into another account since this page read it: the item isn't that one's.
                if (plan.account !== was.account) throw new Error(MOVED);
                if (plan.asLeft) {
                    const refused = await undoAction(was.id).then(
                        () => null,
                        (error) => error
                    );
                    if (!refused) return;
                    // The slot was changed and is as it was again: History keeps to the order, the item still goes back.
                    if (refused.message !== "changed since") throw refused;
                }
                const undo = { id: was.id, entries: plan.writes.map(() => null), back: was.indexes };
                await savePlan(plan, { undo });
                at = plan.slot;
                lastUndone.val = { id: was.id, done: true };
                changesVersion.val++;
            },
            () => {
                if (at === slot || press.open.val !== idOf(slot)) return;
                press.open.val = idOf(at);
                tiles[at].said.val = { text: `Back in slot ${at + 1}. Slot ${slot + 1} was taken.`, item: was.item };
            }
        );
    };
    const setAmount = (slot, { item, owner }, amount) =>
        inTurn(async () => {
            const { paths, inPlay, owner: shown } = info.val;
            if (shown !== owner) throw new Error(CHARACTER_CHANGED);
            const still = [
                { path: `${paths.order}[${slot}]`, value: item, undo: true },
                // An inventory's lists are the game's own while its character plays, and saved ones otherwise.
                kind === "bags" && { path: "UserInfo[0]", value: inPlay, undo: true },
                paths.locks && { path: `${paths.locks}[${slot}]`, value: 0, undo: true },
            ].filter(Boolean);
            let failure = null;
            await writeVerified(`${paths.quantity}[${slot}]`, amount, { still }).catch((caught) => (failure = caught));
            // The write read its own value back, so a read that fails here takes nothing away from it.
            await read(owner).catch(() => {});
            if (!failure) return amount;
            if (!failure.changedSince) throw failure;
            // Another item there shows in this one's place, which says why.
            if (tiles[slot]?.item.val !== item) tiles[slot].said.val = { text: MOVED, failed: true };
            throw new Error(MOVED);
        });

    // ---- A pressed slot ----

    /** Runs a button's change; why it failed is said under the buttons, in whatever the slot shows by then. */
    const act = async (status, slot, task, done) => {
        const { said } = made[slot];
        said.val = null;
        const { ok, error } = await status.run(task);
        if (ok) announce(done);
        else if (error) said.val = { text: sentence(error), failed: true };
    };
    const Said = (slot) =>
        p(
            { class: () => joinClasses("storage-said", made[slot].said.val?.failed && "is-failure"), role: "status" },
            () => made[slot].said.val?.text ?? ""
        );
    /** What was in this slot before Remove or Change item, with the way back. */
    const Before = (slot) => {
        const was = taken.get(slot);
        if (!was) return null;
        const undoing = useWriteStatus({ errorMs: 0 });
        const { name } = itemOf(was.item);
        return div(
            { class: "storage-before" },
            span({ class: "storage-before__words" }, isItem(was.put.item) ? `Was ${name}` : `${name} removed`),
            ActionButton({
                label: "Undo",
                status: undoing.status,
                onClick: (e) => {
                    e.preventDefault();
                    return act(undoing, slot, () => putBack(slot, was), `${name} is back.`);
                },
            })
        );
    };
    const big = (item) => img({ alt: "", src: () => pictureIn(`item:${item}`, bigBox(press)) });
    const roomFor = (type) => {
        const most = cap(type);
        return most === null ? "Couldn't read how many fit." : most === 1 ? "One per slot" : `Up to ${exact(most)}`;
    };

    const ItemView = (slot, held) => {
        const { item } = held;
        const { name, type } = itemOf(item);
        const most = cap(type);
        const { amount, changing, failure } = tiles[slot];
        const removing = useWriteStatus({ errorMs: 0 });
        // A stack can hold more than the limit read here (worked out with the talents of the character in play): it can
        // go down from there, and nothing lowers it by itself.
        const top = () => Math.max(most, amount.rawVal);
        // An amount typed and not saved goes with the item, instead of saving on what comes after it.
        const gone = van.state(false);
        const buttons = Row(
            ActionButton({
                label: "Change item",
                onClick: (e) => {
                    e.preventDefault();
                    gone.val = true;
                    tiles[slot].said.val = null;
                    changing.val = true;
                },
            }),
            ActionButton({
                label: "Remove",
                variant: "danger",
                status: removing.status,
                onClick: async (e) => {
                    e.preventDefault();
                    gone.val = true;
                    await act(removing, slot, () => remove(slot, held), `${name} removed.`);
                    gone.val = false;
                },
            })
        );
        return [
            PressHead({ art: big(item), name, lines: [`Slot ${slot + 1}`, roomFor(type)] }),
            most > 1
                ? EditableNumberRow({
                      valueState: amount,
                      normalize: (raw) =>
                          resolveNumberInput(noCommas(raw), { formatted: true, min: 1, max: top(), strict: true }),
                      write: (value) => setAmount(slot, held, value),
                      renderInfo: () => span({ class: "press-field__word" }, "Amount"),
                      rowClass: "press-values press-field has-buttons",
                      more: false,
                      failure,
                      disabled: () => gone.val,
                      dropWhenOff: true,
                      maxAction: { value: most, disabled: () => amount.val >= most },
                      inputProps: {
                          formatter: exact,
                          parser: (raw) => parseNumber(noCommas(raw)),
                          "aria-label": `Amount of ${name}`,
                      },
                      adjustInput: (raw, delta) =>
                          adjustFormattedIntInput(noCommas(raw), delta, 1, { min: 1, max: top() }),
                      // On the row itself: going from the field to a button isn't leaving it, so it saves nothing.
                      renderExtraActions: () => buttons,
                  })
                : buttons,
            Said(slot),
            Before(slot),
        ];
    };

    /** A slot nothing here changes: locked by the player in the game, or not theirs yet. */
    const StillView = (slot, item, state) => {
        const more = where === "chest" ? "chests" : "bags";
        const opens = where === "chest" ? "Storage chests" : "Bags";
        return [
            PressHead({
                art: item ? big(item) : PressBlank(Icons.Lock),
                name: item ? itemOf(item).name : state === "locked" ? "Locked" : "Not yours yet",
                lines: [
                    `Slot ${slot + 1}`,
                    state === "locked"
                        ? "Locked in the game. Unlock it there first."
                        : item
                          ? "Past the last slot you have. It waits here until you have more."
                          : `${opens} open more.`,
                ],
            }),
            state === "closed" ? Row(ActionButton({ label: `Open ${opens}`, onClick: () => openTab(more) })) : null,
            Said(slot),
        ];
    };

    /** An empty slot, or (`held`) one whose item is changed: the list of items, then how many of the picked one. */
    const PickView = (slot, { owner, held = null }) => {
        const { said, changing, amount: now } = tiles[slot];
        const picked = van.state(null);
        const amount = van.state("1");
        const adding = useWriteStatus({ errorMs: 0 });
        const most = () => (picked.val ? cap(picked.val.type) : null);
        const refuse = (text) => (said.val = { text, failed: true });
        const add = () => {
            if (adding.status.val === "loading") return;
            const entry = picked.val;
            const typed = noCommas(getNumberInputLiveRaw(amount) ?? amount.val);
            const n = most() === 1 ? 1 : resolveNumberInput(typed, { formatted: true });
            if (most() === null) return refuse("Couldn't read how many fit.");
            if (!(n >= 1)) return refuse("Type an amount, 1 or more.");
            if (n > most()) return refuse(`A slot holds ${formatNumber(most())} at most.`);
            return act(
                adding,
                slot,
                () => (held ? swap(slot, held, entry, n) : fill(slot, owner, entry, n)),
                `Added ${exact(n)} ${entry.name}.`
            );
        };
        void readAddable();
        const pick = PickInPlace({
            name: "Item",
            placeholder: "Search all items",
            startOpen: true,
            search: true,
            opener: "",
            // A name two items share gets its ID beside it.
            options: () =>
                addable.val.map((entry) => ({
                    id: entry.item,
                    label: entry.name,
                    note: entry.out ? (entry.twin ? entry.item : undefined) : "Not out yet",
                    disabled: !entry.out,
                    art: () => ListPicture(entry.item),
                })),
            picked: () => picked.val?.item ?? "",
            onPick: (item) => {
                said.val = null;
                const entry = addable.val.find((each) => each.item === item);
                void loadArt("item", [item]);
                if (held) amount.val = String(Math.max(1, Math.min(now.val, cap(entry.type) ?? 1)));
                picked.val = entry;
                // Not on a phone, where its keyboard would come up again.
                if (!canHover()) return;
                requestAnimationFrame(() => {
                    const field = view.querySelector(".storage-new input");
                    (field ?? view.querySelector(".storage-new .account-btn"))?.focus({ preventScroll: true });
                    field?.select();
                });
            },
            none: () => addableFailed.val || "Reading the items",
            // The list is all an empty slot shows.
            onLeave: () => (held ? (changing.val = false) : press.leave()),
            panelClass: "press-items",
        });
        const step = (delta) => () => {
            const raw = noCommas(getNumberInputLiveRaw(amount) ?? amount.val);
            setNumberInputValue(
                amount,
                String(adjustFormattedIntInput(raw, delta, 1, { min: 1, max: most() ?? Infinity }))
            );
        };
        const lookFor = () => {
            if (canHover())
                requestAnimationFrame(() => pick.panel.querySelector("input")?.focus({ preventScroll: true }));
        };
        const view = div(
            { class: "storage-pick" },
            div(
                { class: "storage-pick__list", hidden: () => Boolean(picked.val) },
                PressHead({
                    art: held ? big(held.item) : PressBlank(Icons.Plus),
                    name: held ? itemOf(held.item).name : "Empty slot",
                    lines: [`Slot ${slot + 1}`, held ? "Pick what goes in instead." : "Pick what goes in."],
                }),
                held ? null : Before(slot),
                p({ class: "storage-said is-failure", role: "status" }, () =>
                    picked.val ? "" : (said.val?.text ?? "")
                ),
                pick.panel
            ),
            // Made again for each item picked, around the one number.
            () => {
                const entry = picked.val;
                if (!entry) return div();
                return div(
                    { class: "storage-new" },
                    PressHead({
                        art: big(entry.item),
                        name: entry.name,
                        lines: [`Slot ${slot + 1}`, roomFor(entry.type)],
                    }),
                    most() > 1
                        ? div(
                              {
                                  class: "account-row press-values press-field",
                                  onkeydown: (e) => {
                                      if (e.key !== "Enter" || e.target.tagName !== "INPUT") return;
                                      e.preventDefault();
                                      void add();
                                  },
                              },
                              div({ class: "account-row__info" }, span({ class: "press-field__word" }, "Amount")),
                              div(
                                  { class: "account-row__controls" },
                                  NumberInput({
                                      value: amount,
                                      formatter: exact,
                                      parser: (raw) => parseNumber(noCommas(raw)),
                                      onDecrement: step(-1),
                                      onIncrement: step(1),
                                      "aria-label": "Amount",
                                  }),
                                  ActionButton({
                                      label: "Max",
                                      onClick: (e) => {
                                          e.preventDefault();
                                          setNumberInputValue(amount, String(most()));
                                      },
                                  })
                              )
                          )
                        : null,
                    Row(
                        ActionButton({
                            label: held ? "Change" : "Add",
                            variant: "main",
                            status: adding.status,
                            onClick: (e) => {
                                e.preventDefault();
                                return add();
                            },
                        }),
                        ActionButton({
                            label: "Another item",
                            onClick: (e) => {
                                e.preventDefault();
                                said.val = null;
                                picked.val = null;
                                pick.show();
                                lookFor();
                            },
                        })
                    ),
                    Said(slot)
                );
            }
        );
        lookFor();
        return [view];
    };

    /** What a pressed slot shows: made again when it holds something else, never when only the amount changes. */
    const detail = (slot) => {
        const node = div({ class: "press-lines storage-slot", tabindex: -1 });
        let shown = "";
        let swapped = false;
        van.derive(() => {
            const { item, state, changing } = made[slot];
            const { owner } = info.val;
            const now = item.val;
            const { mark } = made[slot];
            const swapping = changing.val && Boolean(now) && state.val === "open";
            const key = JSON.stringify([owner, now, mark, state.val, swapping, taken.get(slot)?.id ?? ""]);
            if (key === shown) return;
            // Another item came in: what was being picked was for the one before.
            if (changing.rawVal && !swapping) changing.val = false;
            shown = key;
            const held = { item: now, mark, owner };
            // A button that goes with the view it was in leaves the focus here, for a keyboard player's next Tab.
            const focused = node.contains(document.activeElement);
            node.dataset.changeLabel = now ? itemOf(now).name : "";
            node.replaceChildren(
                ...buildNodes(() =>
                    (state.val !== "open"
                        ? StillView(slot, now, state.val)
                        : swapping
                          ? PickView(slot, { owner, held })
                          : now
                            ? ItemView(slot, held)
                            : PickView(slot, { owner })
                    ).filter(Boolean)
                )
            );
            // Back from the list of items, it's at the button that opened it.
            const back =
                swapped && !swapping && canHover() ? node.querySelector(".storage-buttons .account-btn") : null;
            swapped = swapping;
            if (focused && !canHover()) node.focus({ preventScroll: true });
            else if (focused)
                requestAnimationFrame(
                    () => node.contains(document.activeElement) || (back ?? node).focus({ preventScroll: true })
                );
        });
        return node;
    };

    new ResizeObserver(() => {
        picture.val = window.matchMedia("(max-width: 600px)").matches ? PHONE_PICTURE : PICTURE;
    }).observe(grid);
    const mine = () => (shown.val, tiles.slice(0, info.val?.size ?? 0));
    return {
        grid,
        info,
        read,
        detail,
        failed: () => tiles.some(({ said, failure }) => said.val?.failed || failure.val),
        forgetFailures: () => {
            for (const { said, failure } of tiles) [said.val, failure.val] = [null, ""];
        },
        used: () => mine().filter((tile) => tile.item.val).length,
        openFirstFree: () => {
            const slot = mine().findIndex((tile) => !tile.item.val && tile.state.val === "open");
            press.toggle(idOf(slot));
        },
        hasFree: () => mine().some((tile) => !tile.item.val && tile.state.val === "open"),
        matching: () => tiles.filter((tile) => shownBySearch(tile.node)).length,
    };
};

const StoragePage = () => {
    // Every read and every change takes its turn, so an answer can't come after a newer one, and each change starts
    // from what the one before it left in the game.
    const inTurn = oneAtATime();
    const { loading, error, run } = useAccountLoad({ label: "Storage", busy: inTurn.busy, rereads: true });
    const press = usePress({
        want: (names) =>
            loadArt(
                "item",
                names.map((name) => name.split(":")[1])
            ),
    });
    const openTab = van.state(TABS[0].id);
    const pictures = van.state(true);
    // Whose inventory and bags show, empty before the first read (the one in play). The picker names this one, so it
    // only moves to a picked character once that character's slots are read.
    const character = van.state("");
    const goTo = (tab) => {
        press.close();
        openTab.val = tab;
    };
    const holders = Object.fromEntries(
        TABS.slice(0, 2).map((tab) => [tab.id, createHolder({ tab, press, inTurn, openTab: goTo })])
    );

    // ---- The bags and the storage chests ----
    const uses = Object.fromEntries(
        TABS.slice(2).map(({ id }) => [
            id,
            { grid: PressGrid(), status: van.state(null), bulk: useWriteStatus({ errorMs: 0 }), said: van.state(null) },
        ])
    );
    const pieces = new Map(); // "bags:InvBag1" -> { tabId, item, entry, failed, node }
    // False once a change got no answer and the read after it failed too: the switches may be wrong until a read works.
    let known = true;
    const piecesOf = (tabId) =>
        (uses[tabId].status.val?.items ?? []).map(({ item }) => pieces.get(`${tabId}:${item}`)).filter(Boolean);
    const allUsed = (tabId) => piecesOf(tabId).every(({ entry }) => entry.val.used);

    const Piece = (tabId, first) => {
        const id = `${tabId}:${first.item}`;
        const entry = van.state(first);
        const failed = van.state(null);
        const node = PressTile({
            press,
            id,
            // A long name breaks where its words meet ("Snakeskinventory").
            name: first.name.replace("skinv", "skin\u00ADv"),
            note: () => `+${count(entry.val.slots, "slot")}`,
            picture: `item:${first.item}`,
            art: () => pictureIn(`item:${first.item}`, TILE, 1),
            // The game's code stays off the page; the search finds it by that too ("InvBag5").
            search: `${first.name} ${first.item}`,
            failed: () => notSaved(failedFlip(failed, entry.val.used)),
            bare: () => !entry.val.used,
        });
        return { tabId, item: first.item, name: first.name, entry, failed, node };
    };
    const readUses = async (asked = character.val) => {
        const status = await readComputed("storage", "status", [asked]);
        await Promise.all(selectors.map((selector) => selector.setCharacters(status.characters)));
        known = true;
        character.val = status.character;
        for (const tabId of Object.keys(uses)) {
            const { grid } = uses[tabId];
            const added = [];
            for (const entry of status[tabId].items) {
                const id = `${tabId}:${entry.item}`;
                if (pieces.has(id)) pieces.get(id).entry.val = entry;
                else {
                    pieces.set(id, Piece(tabId, entry));
                    added.push(pieces.get(id).node);
                }
            }
            grid.append(...added);
            uses[tabId].status.val = status[tabId];
        }
    };
    // Saves what switches `entries` (a plan's name and arguments), then reads the game again whether it worked or not,
    // so the switches show what the game holds. `landed(failure)` says whether that is what was asked for: then a failed
    // answer (no reply in time) isn't a failure.
    const switching = async (asked, entries, on, landed) => {
        const inGesture = captureGesture();
        let failure = null;
        // Which slots there are is this session's: the game works that out again after the change, and after its Undo.
        await planOf(...asked)
            .then((plan) => inGesture(() => savePlan(plan, { after: { cheat: `${asked[1]} sizes` } })))
            .catch((caught) => (failure = caught));
        // Nothing was changed, and the switches stay the ones the player pressed until Refresh.
        if (failure?.message === CHARACTER_CHANGED) throw failure;
        try {
            await readUses();
        } catch {
            if (failure) {
                known = false;
                throw Object.assign(failure, { unread: true });
            }
            for (const entry of entries) entry.val = { ...entry.val, used: on };
            throw new Error("Couldn't read it back. Refresh.");
        }
        // The slots it gave or took, and where its items went.
        await Promise.all(Object.values(holders).map((holder) => holder.read(character.val))).catch(() => {});
        if (failure && !landed(failure)) throw failure;
    };
    // `owner`: the character whose bags the player saw.
    const flip = ({ tabId, item, entry }, on, owner) =>
        inTurn(() =>
            useWriteStatus().run(async () => {
                // A bag goes on the character the player saw: the change names it. Another one shown by now means the
                // press was for bags that are gone.
                const own = tabId === "bags" && !entry.val.shared;
                if (own && owner !== character.val) throw new Error(CHARACTER_CHANGED);
                // Use all, or a read since the press, can have it as asked already.
                if (known && entry.val.used === on) return { cancelled: true };
                const asked = [on ? "on" : "off", tabId, item, ...(own ? [owner] : [])];
                // Read for another character by then, it doesn't say how it went for this one.
                const landed = () => entry.val.used === on && (!own || owner === character.val);
                return switching(asked, [entry], on, landed);
            })
        );
    // The page shows one character's bags; `everyone` speaks for all of them.
    const isAllUsed = (tabId) => (tabId === "bags" ? uses.bags.status.val.everyone : allUsed("chests"));
    // Only adds, so it runs on one press.
    const useAll = async (tabId) => {
        const { bulk, said } = uses[tabId];
        said.val = null;
        const { ok, error } = await bulk.run(() =>
            inTurn(() =>
                switching(
                    ["all", tabId],
                    piecesOf(tabId).map(({ entry }) => entry),
                    true,
                    // With all used before, only slots were to open: a refused save didn't.
                    ({ message }) => message !== MOVED && isAllUsed(tabId)
                )
            )
        );
        // Shown while it's so: an Undo takes it back.
        if (ok)
            said.val = {
                text: tabId === "bags" ? "Every character uses every bag now." : "Every chest is used now.",
                isSo: () => isAllUsed(tabId),
            };
        else if (error) said.val = { text: sentence(error), failed: true };
    };

    const pieceDetail = (id) => {
        const piece = pieces.get(id);
        const { tabId, entry, name, item } = piece;
        return div(
            { class: "press-lines" },
            PressHead({
                art: img({ alt: "", src: () => pictureIn(`item:${item}`, bigBox(press)) }),
                name,
                lines: [
                    () => `+${count(entry.val.slots, "slot")}`,
                    () => (tabId === "bags" && !entry.val.shared ? `Only for ${character.val}` : "For every character"),
                ],
            }),
            PressSwitch({
                label: "Used",
                thing: name,
                note: () =>
                    entry.val.stays ??
                    (!entry.val.used
                        ? "On gives the slots, without the item."
                        : tabId === "bags"
                          ? "Off moves its items to free slots or the chest."
                          : "Off moves its items to free slots."),
                checked: () => entry.val.used,
                disabled: () => Boolean(entry.val.stays),
                failed: piece.failed,
                onFlip: (on) => flip(piece, on, character.val),
            })
        );
    };

    // ---- Nothing pressed: the tab's own. ----
    const Stack = (names) =>
        div(
            { class: "press-head__art press-stack", "aria-hidden": "true" },
            ...names.map((name) => img({ alt: "", src: () => pictureIn(`item:${name}`, stackBox(press)) }))
        );
    const Rest = ({ id, stack, name, line, body }) =>
        div(
            { class: "press-lines", hidden: () => openTab.val !== id },
            div(
                { class: "press-head" },
                Stack(stack),
                div(
                    { class: "press-head__words" },
                    h2({ class: "press-head__name" }, name),
                    p({ class: "press-head__line is-quiet" }, line)
                )
            ),
            ...body
        );
    /** How full it is, or what a search leaves of it. */
    const slotWords = (id) => {
        const { info, used, matching } = holders[id];
        if (!info.val) return "";
        if (isSearching()) return count(searchHits.val ? matching() : 0, "matching item");
        return `${used()} of ${info.val.size} slots full`;
    };
    const AddItem = (id) =>
        ActionButton({
            label: "Add item",
            disabled: () => !holders[id].info.val || !holders[id].hasFree(),
            onClick: (e) => {
                e.preventDefault();
                holders[id].openFirstFree();
            },
        });
    const holderRest = (id, stack, name) =>
        Rest({ id, stack, name, line: () => slotWords(id), body: [Row(AddItem(id))] });
    const useRest = (id, stack, one, extra) => {
        const { bulk, said } = uses[id];
        const shown = () => piecesOf(id).filter(({ node }) => shownBySearch(node));
        return Rest({
            id,
            stack,
            name: () =>
                isSearching() ? count(shown().length, `matching ${one}`) : `All ${count(shown().length, one)}`,
            line: () =>
                `${shown().filter(({ entry }) => entry.val.used).length} used · ${count(uses[id].status.val?.size ?? 0, "slot")}`,
            body: [
                Row(
                    ActionButton({
                        label: "Use all",
                        status: bulk.status,
                        // It takes every one, so it waits while the search hides some. Other characters can
                        // miss bags this one uses.
                        disabled: () => loading.val || isSearching() || (id === "chests" && allUsed(id)),
                        onClick: (e) => {
                            e.preventDefault();
                            return useAll(id);
                        },
                    }),
                    id === "bags" ? span({ class: "storage-aside" }, "on every character") : null
                ),
                p(
                    { class: () => joinClasses("storage-said", said.val?.failed && "is-failure"), role: "status" },
                    () => {
                        if (isSearching()) return "Clear the search to use all.";
                        const { text, isSo = () => true } = said.val ?? {};
                        return text && isSo() ? text : extra();
                    }
                ),
            ],
        });
    };
    const rest = div(
        holderRest("chest", ["InvStorage42", "InvStorage28", "InvStorage1"], "Chest"),
        holderRest("inventory", ["InvBag26", "InvBag8", "InvBag1"], () => character.val.replace(/_/g, "_\u200b")),
        useRest("bags", ["InvBag26", "InvBag8", "InvBag1"], "bag", () =>
            uses.bags.status.val?.size >= INVENTORY_CAP
                ? `Past ${INVENTORY_CAP} inventory slots, more bags add nothing.`
                : ""
        ),
        useRest("chests", ["InvStorage42", "InvStorage28", "InvStorage1"], "chest", () => "")
    );

    // ---- Reading ----
    const load = (asked) =>
        run(() =>
            inTurn(async () => {
                await holders.chest.read(asked ?? character.val);
                await holders.inventory.read(asked ?? character.val);
                await readUses(asked);
                await loadArt("item", [
                    "InvBag1",
                    "InvBag8",
                    "InvBag26",
                    "InvStorage1",
                    "InvStorage28",
                    "InvStorage42",
                ]);
                pictures.val = art.get("item:InvBag1") !== null;
            })
        );
    // Only the player's own Refresh, or another character picked, takes back why a change failed.
    const startOver = (asked) => {
        for (const holder of Object.values(holders)) holder.forgetFailures();
        for (const { failed } of pieces.values()) failed.val = null;
        for (const { said } of Object.values(uses)) said.val = null;
        return load(asked);
    };
    const stay = () =>
        Object.values(holders).some((holder) => holder.failed()) ||
        [...pieces.values()].some(({ failed }) => failed.val);
    // Waits, as Refresh does, while a read or change runs.
    const selectors = ["inventory", "bags"].map((id) =>
        createCharacterSelector({
            id: `storage-${id}-character`,
            selected: character,
            disabled: () => loading.val || inTurn.busy(),
            // A change that failed says so on its slot: it stays.
            stay,
            onChange: (event) => void startOver(event.target.value),
        })
    );

    // Where the right side is a sheet: what it says with nothing pressed, over the list.
    const slotsLine = (id) =>
        div(
            { class: "press-line storage-line", hidden: () => !press.sheet.val },
            span({ class: "storage-line__words" }, () => slotWords(id)),
            AddItem(id)
        );
    const usesLine = (label) => div({ class: "press-line", hidden: () => !press.sheet.val }, PressAll(press, label));
    const list = TabbedList({
        name: "Storage",
        page: "account.storage-tabs",
        activeId: openTab,
        onTab: press.close,
        tabs: [
            { id: "chest", label: "Chest", content: [slotsLine("chest"), holders.chest.grid] },
            {
                id: "inventory",
                label: "Inventory",
                content: [selectors[0].node, slotsLine("inventory"), holders.inventory.grid],
            },
            { id: "bags", label: "Bags", content: [selectors[1].node, usesLine("All bags"), uses.bags.grid] },
            { id: "chests", label: "Storage chests", content: [usesLine("All chests"), uses.chests.grid] },
        ],
    });
    const detail = (id) => {
        const [where, at] = id.split(":");
        return holders[where] ? holders[where].detail(Number(at)) : pieceDetail(id);
    };
    const side = PressSide({ press, list, name: "Slot", rest, detail });
    load();

    return PersistentAccountListPage({
        rootClass: "tab-container scroll-container press-page",
        title: "Storage",
        description: "What the chest and each character carry, and what gives the slots.",
        actions: RefreshButton({ onRefresh: () => startOver(), disabled: () => loading.val || inTurn.busy() }),
        state: { loading, error },
        loadingText: "Reading storage",
        errorTitle: "Couldn't read storage",
        initialWrapperClass: "account-list",
        body: div(
            {
                class: () =>
                    joinClasses(
                        "account-list account-list--tabbed press-boxed storage-page",
                        !(artReady.val, pictures.val) && "no-pictures"
                    ),
            },
            list,
            side
        ),
    });
};

export default definePage({
    id: "account.storage-tabs",
    world: "account",
    system: "Storage",
    description: "What the chest and each character's inventory hold, and which bags and storage chests are used.",
    keywords: ["Add items", "Give items", "Remove items", "Items", "Bags & Chests", "Slots"],
    tabs: TABS.map(({ id, label, keywords }) => ({ id, label, keywords })),
    component: StoragePage,
});

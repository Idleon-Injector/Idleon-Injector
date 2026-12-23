/**
 * Account - Storage: Items
 *
 * The chest, or one character's inventory, as the game's own slots: each item's picture with its amount. Pressing a
 * slot opens a small card beside it: an item's amount and Remove, or on an empty slot the item list with an amount and
 * Add. The page search leaves only the matching items.
 *
 * The game does every change itself (src/cheats/helpers/storageSlots.js) and first checks that the slot still holds
 * what the player saw. An amount is saved as one value, with the same check, so it has its Undo and its place in
 * History. After each one, worked or not, the slots are read again.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { isSearching, searchHits, shownBySearch } from "../../../menu/pageSearch.js";
import { executeCheatAction, readComputed } from "../../../services/api.js";
import { art, artReady, loadArt } from "../../../services/gamePictures.js";
import { formatNumber, parseNumber } from "../../../utils/numberFormat.js";
import { announce } from "../../../components/inPlace.js";
import { NumberInput, getNumberInputLiveRaw, setNumberInputValue } from "../../../components/NumberInput.js";
import { withTooltip } from "../../../components/Tooltip.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import {
    CHARACTER_CHANGED,
    adjustFormattedIntInput,
    buildNodes,
    joinClasses,
    oneAtATime,
    resolveNumberInput,
    useWriteStatus,
    writeVerified,
} from "../../../components/views/account/accountShared.js";
import { SaveState, saveFailureReason, saveStateClass } from "../../../components/views/account/autoSave.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { createCharacterSelector } from "../../../components/views/account/components/CharacterSelector.js";
import { ItemPicture, ItemSlot, ListPicture } from "../../../components/views/account/components/ItemSlot.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import { PickInPlace } from "../../../components/views/account/components/PickInPlace.js";
import { TabbedList, toolsPerTab } from "../../../components/views/account/tabShared.js";
import { useNumericEditor } from "../../../components/views/account/useNumericEditor.js";

const { div, p, span } = van.tags;

// A tab's id is the command its changes go through.
const HOLDERS = [
    { id: "chests", label: "Chest", keywords: ["Storage chest", "Chest editor"] },
    { id: "bags", label: "Inventory", keywords: ["Inventory editor"] },
];
const MOVED = "It changed in the game. Look again.";

const exact = (n) => Number(n).toLocaleString("en-US");
const plain = (raw) => String(raw ?? "").replace(/,/g, "");
/** A failure as a sentence of its own, under the item's name. */
const sentence = (error) => {
    const reason = saveFailureReason(error);
    return `${reason.charAt(0).toUpperCase()}${reason.slice(1)}${/[.!?]$/.test(reason) ? "" : "."}`;
};

const onPhone = () => window.matchMedia("(max-width: 600px)").matches;
// How big a slot's picture is drawn (GamePicture), dials set by eye.
const PICTURE = { box: 44, size: 36, most: 42 };
const PHONE_PICTURE = { box: 34, size: 28, most: 34 };
const canHover = () => window.matchMedia("(hover: hover)").matches;

// Every item that can be added, read once for both holders; `failed`: that read's reason, until the next try.
const addable = van.state([]);
const addableFailed = van.state("");
const readAddable = async () => {
    if (addable.val.length) return;
    addableFailed.val = "";
    try {
        const all = await readComputed("storage", "items");
        const named = new Map();
        all.forEach(({ name }) => named.set(name, (named.get(name) ?? 0) + 1));
        addable.val = all
            .map((entry) => ({ ...entry, twin: named.get(entry.name) > 1 }))
            .sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
    } catch (error) {
        addableFailed.val = sentence(error);
    }
};

/** One holder's slots with their card: the chest (`kind` "chests"), or the shown character's inventory ("bags"). */
const createHolder = ({ kind, inTurn }) => {
    const info = van.state(null); // the last read (storageSlots, src/cheats/helpers/storageSlots.js)
    const tiles = []; // by slot: { item, amount, mark, state, node }
    const open = van.state(-1); // the slot the card is about
    const loose = van.state(false); // the card isn't at its slot: the search hides the empty ones
    const removed = van.state(null); // what Remove just took out of the open slot ({ id, slot, item, mark })
    const said = van.state(null); // under the item's name in place of its slot: { text, failed }
    const items = new Map(); // id -> { name, type }
    const itemOf = (item) => items.get(item) ?? { name: item, type: "" };
    // The most one slot holds; null when the game's own number is broken or the item isn't in the game any more.
    const cap = (type) => info.val.limits[type] ?? null;

    const picture = van.state(PICTURE);
    const grid = div({ class: "item-slots", role: "group", "aria-label": kind === "chests" ? "Chest" : "Inventory" });

    const close = (backToSlot = false) => {
        const tile = tiles[open.val];
        open.val = -1;
        removed.val = null;
        said.val = null;
        if (backToSlot) tile?.node.focus({ preventScroll: true });
    };
    const openAt = (slot, { away = false } = {}) => {
        removed.val = null;
        said.val = null;
        loose.val = away;
        open.val = slot;
        moveTab(slot);
        if (!away) tiles[slot].node.scrollIntoView({ block: "nearest" });
    };

    // Tab reaches one slot, the last one used; the arrow keys move through the ones the search shows.
    let tabSlot = 0;
    const moveTab = (slot) => {
        if (tiles[tabSlot]) tiles[tabSlot].node.tabIndex = -1;
        tabSlot = slot;
        if (tiles[slot]) tiles[slot].node.tabIndex = 0;
    };
    grid.addEventListener("keydown", (e) => {
        const from = tiles.findIndex((tile) => tile.node === e.target);
        const columns = getComputedStyle(grid).gridTemplateColumns.split(" ").length || 1;
        const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[e.key];
        if (from < 0 || step === undefined) return;
        e.preventDefault();
        const shown = tiles.map((_, slot) => slot).filter((slot) => shownBySearch(tiles[slot].node));
        const to = shown[Math.max(0, Math.min(shown.length - 1, shown.indexOf(from) + step))];
        moveTab(to);
        tiles[to].node.focus();
    });

    const Tile = (slot) => {
        const item = van.state("");
        const amount = van.state(0);
        const state = van.state("open");
        const name = () => (item.val ? itemOf(item.val).name : "Empty");
        const why = () => ({ locked: "Locked in the game", closed: "Not yours yet" })[state.val];
        const node = ItemSlot({
            item: () => item.val,
            name,
            amount: () => (amount.val === 1 ? "" : formatNumber(amount.val)),
            picture: () => picture.val,
            state: () => state.val,
            selected: () => open.val === slot && !loose.val,
            props: {
                tabindex: slot === tabSlot ? 0 : -1,
                "aria-label": () =>
                    [name(), item.val && exact(amount.val), `slot ${slot + 1}`, why()].filter(Boolean).join(", "),
                "aria-expanded": () => String(open.val === slot),
                // What the page search finds it by; an empty slot matches nothing.
                "data-search": () => (item.val ? `${name()} ${item.val}` : ""),
                onfocus: () => moveTab(slot),
                onclick: async () => {
                    const again = open.val === slot && !loose.val;
                    if (await leave()) again ? close() : openAt(slot);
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
            () => Boolean(item.val || why()) && open.val !== slot
        );
        return { item, amount, state, mark: "", node };
    };

    // `first(next)` runs before the slots show what was read, so the card doesn't show an emptied slot in between.
    const read = async (character, first = null) => {
        const next = await readComputed("storage", "slots", [kind, character]);
        if (info.val && next.owner !== info.val.owner) close();
        if (open.val >= next.slots.length) close();
        for (const [item, entry] of Object.entries(next.items)) items.set(item, entry);
        first?.(next);
        info.val = next;
        while (tiles.length > next.slots.length) tiles.pop().node.remove();
        if (tabSlot >= next.slots.length) moveTab(0);
        const added = [];
        while (tiles.length < next.slots.length) {
            tiles.push(Tile(tiles.length));
            added.push(tiles[tiles.length - 1].node);
        }
        tiles.forEach((tile, slot) => {
            const [item = "", amount = 0, mark = ""] = next.slots[slot] ?? [];
            tile.mark = mark;
            tile.amount.val = amount;
            tile.item.val = item;
            tile.state.val = slot >= next.size ? "closed" : next.locked.includes(slot) ? "locked" : "open";
        });
        grid.append(...added);
        void loadArt("item", Object.keys(next.items));
        return next;
    };

    /**
     * Runs one command, then reads the slots again whether it worked or not, so they show what the game holds.
     * `landed(now, before, failure)`: the game holds what was asked. Then no answer in time isn't a failure (the game
     * saying no always is), and without it a good one isn't a success. `show(now)` runs once it landed, before the
     * slots change.
     */
    const change = (command, landed, show) =>
        inTurn(async () => {
            const before = info.val;
            let failure = null;
            await executeCheatAction(command).catch((caught) => (failure = caught));
            let done = false;
            try {
                await read(before.owner, (now) => {
                    done = !failure?.refused && landed(now, before, failure);
                    if (done) show(now);
                });
            } catch {
                throw failure ?? new Error("Couldn't read it back. Refresh.");
            }
            if (!done) throw failure ?? new Error("The game didn't keep it. Look again.");
        });
    // A slot's place in a command: its number from 1, and whose inventory it is.
    const command = (what, slot, rest) =>
        [kind, what, slot + 1, ...rest, kind === "bags" ? info.val.owner : ""].filter(Boolean).join(" ");

    // What the game can put back in this holder: the one that was in a slot last, or one by its id.
    const undoFor = (slot, { undo } = info.val) => undo.filter((was) => was.slot === slot).pop();
    const undoOf = (id, { undo } = info.val) => undo.find((was) => was.id === id);

    const remove = (slot) => {
        const { item, mark } = tiles[slot];
        const was = item.val;
        return change(
            command("remove", slot, [`${was}#${mark}`]),
            (now, before) => {
                const undo = undoFor(slot, now);
                return Boolean(undo) && undo.item === was && !before.undo.some(({ id }) => id === undo.id);
            },
            // The player can have opened another slot meanwhile: this one offers the Undo when it's opened again.
            (now) => open.val === slot && (removed.val = { ...undoFor(slot, now), mark })
        );
    };
    /** Puts back that item only, by its id: the game can have another one to put back by now. */
    const putBack = async (slot, was) => {
        const isBack = (entry) => entry?.[0] === was.item && (was.mark === undefined || entry[2] === was.mark);
        const held = ({ slots }) => slots.filter(isBack).length;
        await change(
            `${kind} undo ${was.id}`,
            // Without an answer it's back only when it's in a slot again: the game forgets it when it reloads.
            (now, before, failure) => !undoOf(was.id, now) && (!failure || held(now) > held(before)),
            (now) => {
                removed.val = null;
                if (open.val !== slot || isBack(now.slots[slot])) return;
                // Something else landed in its slot, so the game gave it the first free one.
                const at = now.slots.findIndex((entry, i) => isBack(entry) && tiles[i].item.val !== was.item);
                if (at < 0) return;
                openAt(at);
                said.val = { text: `Back in slot ${at + 1}. Slot ${slot + 1} was taken.` };
            }
        ).catch((error) => {
            // No Undo is left to press again, so the card shows the slot as it is.
            if (!undoOf(was.id)) removed.val = null;
            throw error;
        });
    };
    const fill = (slot, entry, amount) =>
        change(
            command("fill", slot, [entry.item, amount]),
            // Loot can go on top of it at once. Without an answer only the exact amount says it's not just loot.
            ({ slots }, before, failure) =>
                slots[slot]?.[0] === entry.item &&
                (failure ? !before.slots[slot] && slots[slot][1] === amount : slots[slot][1] >= amount),
            () => (loose.val = false)
        );
    const setAmount = (slot, item, owner, amount) =>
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
            // Another item there gets a card of its own, which says why.
            if (open.val === slot && tiles[slot].item.val !== item) said.val = { text: MOVED, failed: true };
            throw new Error(MOVED);
        });

    // ── The card ─────────────────────────────────────────────────────────────

    /** Runs a button's change; why it failed goes under the name, in whatever the slot's card shows by then. */
    const act = async (status, slot, task, done) => {
        said.val = null;
        const { ok, error } = await status.run(task);
        if (ok) announce(done);
        else if (error && open.val === slot) said.val = { text: sentence(error), failed: true };
    };
    // Which slot it is, or what there is to say about it.
    const Note = (slot) =>
        span(
            { class: () => joinClasses("item-card__note", said.val?.failed && "is-failure"), role: "status" },
            () => said.val?.text ?? `Slot ${slot + 1}`
        );
    const Head = ({ slot, item, more = null }) =>
        div(
            { class: "item-card__head" },
            span(
                { class: "item-card__picture", hidden: () => (artReady.val, art.get(`item:${item}`) === null) },
                ItemPicture(item, { box: 36, size: 30, most: 36 })
            ),
            div(
                { class: "item-card__words" },
                div({ class: "item-card__name", title: itemOf(item).name }, itemOf(item).name),
                div({ class: "item-card__line" }, Note(slot), more)
            )
        );
    const Quiet = (words) => span({ class: "item-card__quiet" }, words);
    const UndoButton = (slot, was) => {
        const undoing = useWriteStatus({ errorMs: 0 });
        return ActionButton({
            label: "Undo",
            status: undoing.status,
            onClick: (e) => {
                e.preventDefault();
                return act(undoing, slot, () => putBack(slot, was), `${itemOf(was.item).name} is back.`);
            },
        });
    };

    /** An amount, whole and with its commas, + up to `most()`; 1.5k and 2b are typed as in every other field. */
    const AmountInput = ({ value, most, ...props }) => {
        const step = (delta) => () => {
            const raw = plain(getNumberInputLiveRaw(value) ?? value.val);
            setNumberInputValue(value, String(adjustFormattedIntInput(raw, delta, 1, { min: 1, max: most() })));
        };
        return NumberInput({
            value,
            formatter: (shown) => (Number.isFinite(Number(plain(shown))) ? exact(plain(shown)) : String(shown)),
            parser: (raw) => parseNumber(plain(raw)),
            onDecrement: step(-1),
            onIncrement: step(1),
            ...props,
        });
    };

    const ItemView = (slot, item) => {
        const { name, type } = itemOf(item);
        const { owner } = info.val;
        const most = cap(type);
        const removing = useWriteStatus({ errorMs: 0 });
        const { amount } = tiles[slot];
        // A stack can hold more than the limit read here (worked out with the talents of the character in play): it can
        // go down from there, and nothing lowers it by itself.
        const top = () => Math.max(most, amount.rawVal);
        const editor = useNumericEditor({
            valueState: amount,
            normalize: (raw) => resolveNumberInput(plain(raw), { formatted: true, min: 1, max: top(), strict: true }),
            write: (value) => setAmount(slot, item, owner, value),
            format: exact,
            whole: true,
        });
        typed = editor;
        const field = () =>
            div(
                { class: "item-card__amount", ...editor.handlers },
                AmountInput({
                    value: editor.inputValue,
                    most: top,
                    "aria-label": `Amount of ${name}`,
                    onfocus: editor.focus,
                    onblur: editor.blur,
                })
            );
        return div(
            { class: () => joinClasses("item-card__view", saveStateClass(editor.status.val, editor.undo)) },
            Head({
                slot,
                item,
                more: SaveState({ status: editor.status, reason: editor.reason, undo: editor.undo }),
            }),
            div(
                { class: "item-card__row" },
                most === 1 ? Quiet("One per slot") : most === null ? Quiet("Couldn't read how many fit.") : field(),
                ActionButton({
                    label: "Remove",
                    variant: "danger",
                    status: removing.status,
                    onClick: (e) => {
                        e.preventDefault();
                        // An amount typed and not saved goes with the item, instead of saving on the empty slot.
                        editor.cancel();
                        return act(removing, slot, () => remove(slot), `${name} removed.`);
                    },
                })
            )
        );
    };

    const RemovedView = (slot, was) =>
        div(
            { class: "item-card__view is-removed" },
            Head({ slot, item: was.item }),
            div({ class: "item-card__row" }, Quiet("Removed"), UndoButton(slot, was))
        );

    /** A slot nothing here changes: locked by the player in the game, or not theirs yet. */
    const StillView = (slot, item, state) =>
        div(
            { class: "item-card__view" },
            item ? Head({ slot, item }) : div({ class: "item-card__title" }, `Slot ${slot + 1}`),
            // A press that found the slot locked says so under the name already.
            p(
                { class: "item-card__why", hidden: () => Boolean(item && said.val) },
                state === "locked"
                    ? "Locked in the game. Unlock it there first."
                    : item
                      ? "Past the last slot you have. It waits here until you have more."
                      : "Not yours yet. Bags & Chests opens more."
            )
        );

    const AddView = (slot) => {
        const picked = van.state(null);
        const amount = van.state("1");
        const adding = useWriteStatus({ errorMs: 0 });
        const most = () => (picked.val ? cap(picked.val.type) : null);
        const refuse = (text) => (said.val = { text, failed: true });
        const add = () => {
            if (adding.status.val === "loading") return;
            const entry = picked.val;
            const typed = plain(getNumberInputLiveRaw(amount) ?? amount.val);
            const n = most() === 1 ? 1 : resolveNumberInput(typed, { formatted: true });
            if (most() === null) return refuse("Couldn't read how many fit.");
            if (!(n >= 1)) return refuse("Type an amount, 1 or more.");
            if (n > most()) return refuse(`A slot holds ${formatNumber(most())} at most.`);
            return act(adding, slot, () => fill(slot, entry, n), `Added ${exact(n)} ${entry.name}.`);
        };
        void readAddable();
        const pick = PickInPlace({
            name: "Item",
            placeholder: "Search all items",
            startOpen: true,
            search: true,
            opener: () =>
                picked.val
                    ? span({ class: "item-card__picked" }, ListPicture(picked.val.item), span(picked.val.name))
                    : "",
            label: () => picked.val?.name ?? "none",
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
                picked.val = addable.val.find((entry) => entry.item === item);
                // Not on a phone, where its keyboard would come up again.
                if (!canHover()) return;
                requestAnimationFrame(() => {
                    const field = view.querySelector(".item-card__add input");
                    (field ?? view.querySelector(".item-card__add .account-btn"))?.focus({ preventScroll: true });
                    field?.select();
                });
            },
            openerClass: "item-card__pick",
            panelClass: "item-card__list",
        });
        // What Remove took out of this slot before, if the card was closed on it.
        const before = undoFor(slot);
        const view = div(
            { class: "item-card__view" },
            div({ class: "item-card__title" }, `Add to slot ${slot + 1}`),
            before
                ? div(
                      { class: "item-card__row", hidden: () => !undoOf(before.id) },
                      Quiet(`${itemOf(before.item).name} removed`),
                      UndoButton(slot, before)
                  )
                : null,
            div({ hidden: () => !picked.val }, pick.opener),
            pick.panel,
            div(
                { class: "item-card__row item-card__add", hidden: () => !picked.val || pick.isOpen() },
                () =>
                    most() === 1
                        ? Quiet("One per slot")
                        : div(
                              {
                                  class: "item-card__amount",
                                  onkeydown: (e) => {
                                      if (e.key !== "Enter" || e.target.tagName !== "INPUT") return;
                                      e.preventDefault();
                                      void add();
                                  },
                              },
                              AmountInput({ value: amount, most: () => most() ?? Infinity, "aria-label": "Amount" })
                          ),
                ActionButton({
                    label: "Add",
                    variant: "main",
                    status: adding.status,
                    onClick: (e) => {
                        e.preventDefault();
                        return add();
                    },
                })
            ),
            p(
                { class: "item-card__why is-failure", role: "status", hidden: () => !(said.val || addableFailed.val) },
                () => (said.val ? said.val.text : addableFailed.val)
            )
        );
        if (canHover()) requestAnimationFrame(() => pick.panel.querySelector("input")?.focus({ preventScroll: true }));
        return view;
    };

    // The open item's amount field (useNumericEditor), when it has one.
    let typed = null;
    /**
     * Whether the card can close or move on. A typed amount saves first (its field is left), and one that couldn't be
     * saved keeps the card open with its reason. An Undo that couldn't be done holds nothing back.
     */
    const leave = async () => {
        const field = typed;
        if (!field) return true;
        if (card.contains(document.activeElement)) document.activeElement.blur();
        // The save starts in a later microtask.
        await new Promise((resolve) => setTimeout(resolve));
        await new Promise((resolve) => van.derive(() => field.status.val !== "loading" && resolve()));
        return field.status.val !== "error" || field.undo.refused.val;
    };
    const card = div({ class: "item-card", hidden: true, role: "group", "aria-label": "Slot", tabindex: -1 });
    let side = null; // "up" or "down", kept while the card is open so a shorter view doesn't jump across its slot
    const place = () => {
        if (open.val < 0 || !card.offsetHeight) return;
        // On a phone, adding takes the top of the page's own area, so the phone's keyboard never covers it.
        const sheet = onPhone() && card.classList.contains("is-list");
        card.classList.toggle("is-sheet", sheet);
        node.closest(".account-list--tabbed").toggleAttribute("data-sheet", sheet);
        // The list scrolls, or the whole page on a short phone.
        let scroller = node.parentElement;
        while (scroller.parentElement && !/auto|scroll/.test(getComputedStyle(scroller).overflowY))
            scroller = scroller.parentElement;
        if (sheet) {
            const page = node.closest(".account-list--tabbed").getBoundingClientRect();
            const under = node.closest(".tab-pane, #pages-tab")?.getBoundingClientRect().top ?? 0;
            card.style.cssText = `left: ${page.left}px; width: ${page.width}px; top: ${Math.max(under, 0) + 8}px`;
            return;
        }
        card.style.width = "";
        const tile = tiles[open.val]?.node;
        const wrap = node.getBoundingClientRect();
        const view = scroller.getBoundingClientRect();
        const box =
            loose.val || !tile?.offsetWidth
                ? { left: wrap.left, top: Math.max(view.top, wrap.top), bottom: Math.max(view.top, wrap.top) }
                : tile.getBoundingClientRect();
        const below = view.bottom - box.bottom - 16;
        const above = box.top - view.top - 16;
        // The item list is as tall as the side it opens on has room for.
        const options = card.querySelector(".pick-in-place__options");
        const rest = card.offsetHeight - (options?.offsetHeight ?? 0);
        const wants = options?.offsetWidth ? rest + 260 : card.offsetHeight;
        if (loose.val || !tile?.offsetWidth) side = "down";
        side ??= below >= wants || below >= above ? "down" : "up";
        const room = side === "up" ? above : below;
        card.style.setProperty("--list-room", `${Math.round(Math.max(124, Math.min(260, room - rest)))}px`);
        const left = Math.max(0, Math.min(box.left - wrap.left, wrap.width - card.offsetWidth));
        card.style.left = `${Math.round(left)}px`;
        card.style.top = side === "up" ? "auto" : `${Math.round(box.bottom - wrap.top + 8)}px`;
        card.style.bottom = side === "up" ? `${Math.round(wrap.bottom - box.top + 8)}px` : "auto";
        // Room on neither side: the list scrolls just enough to show the whole card.
        const over = card.getBoundingClientRect().bottom + 8 - view.bottom;
        if (side !== "down" || over <= 0) return;
        node.style.minHeight = `${card.offsetTop + card.offsetHeight + 8}px`;
        scroller.scrollTop += over;
    };
    // The card is made again when it's about something else, never when only the amount changes.
    let shown = "";
    van.derive(() => {
        const slot = open.val;
        const item = tiles[slot]?.item.val ?? "";
        const state = tiles[slot]?.state.val ?? "";
        const was = removed.val;
        const key = slot < 0 ? "" : [slot, was ? "removed" : `${item} ${tiles[slot].mark}`, state].join("|");
        if (key === shown) return;
        const first = !shown;
        // Another slot, or closed: the side is picked again.
        if (key.split("|")[0] !== shown.split("|")[0]) side = null;
        shown = key;
        typed = null;
        // A button that goes with the view it was in leaves the focus on the card, for a keyboard player's next Tab.
        const focused = card.contains(document.activeElement);
        card.hidden = slot < 0;
        if (slot < 0) {
            delete node.dataset.card;
            node.closest(".account-list--tabbed")?.removeAttribute("data-sheet");
            node.style.minHeight = "";
            return card.replaceChildren();
        }
        const adds = !was && !item && state === "open";
        card.replaceChildren(
            ...buildNodes(() =>
                was
                    ? RemovedView(slot, was)
                    : state !== "open"
                      ? StillView(slot, item, state)
                      : item
                        ? ItemView(slot, item)
                        : AddView(slot)
            )
        );
        card.dataset.changeLabel = itemOf(was?.item ?? item).name;
        card.classList.toggle("is-list", adds);
        node.dataset.card = adds ? "list" : "slot";
        if (focused) card.focus({ preventScroll: true });
        if (first) requestAnimationFrame(place);
        else place();
    });
    new ResizeObserver(place).observe(card);
    new ResizeObserver(() => (picture.val = onPhone() ? PHONE_PICTURE : PICTURE)).observe(grid);
    van.derive(() => {
        const hits = searchHits.val;
        requestAnimationFrame(() => {
            // Tab needs a slot the search shows.
            if (hits && tiles.length && !hits.has(tiles[tabSlot].node)) {
                const first = tiles.findIndex((tile) => hits.has(tile.node));
                if (first >= 0) moveTab(first);
            }
            if (open.rawVal < 0) return;
            // A change made in the card can move its slot in or out of the search too: then the card stays.
            const { activeElement } = document;
            if (activeElement?.tagName === "INPUT" && !card.contains(activeElement)) close();
            else place();
        });
    });
    // Escape closes the card wherever the focus is; from the card or its slots it goes back to the slot.
    document.addEventListener(
        "keydown",
        (e) => {
            if (e.key !== "Escape" || open.val < 0 || !card.getClientRects().length) return;
            e.preventDefault();
            e.stopPropagation();
            // The typed amount isn't wanted: put back first, or leaving its field would save it.
            typed?.cancel();
            close(card.contains(document.activeElement) || grid.contains(document.activeElement));
        },
        true
    );
    // A press outside closes it, after a typed amount had its chance to save.
    document.addEventListener("pointerdown", (e) => {
        if (open.val < 0 || card.contains(e.target) || grid.contains(e.target)) return;
        const slot = open.val;
        void leave().then((left) => left && open.val === slot && close());
    });

    const node = div({ class: "item-holder" }, grid, card);
    const mine = () => tiles.slice(0, info.val.size);
    return {
        node,
        info,
        read,
        openAt: async (slot, how) => (await leave()) && openAt(slot, how),
        /** Whether the open card says why a change failed, or keeps an amount that couldn't be saved. */
        failed: () => open.val >= 0 && Boolean(said.val?.failed || typed?.status.val === "error"),
        used: () => mine().filter((tile) => tile.item.val).length,
        firstFree: () => mine().findIndex((tile) => !tile.item.val && tile.state.val === "open"),
        matching: () => tiles.filter((tile) => shownBySearch(tile.node)).length,
    };
};

const ItemsPage = () => {
    // Every read and every change takes its turn, so an answer can't come after a newer one, and each change starts
    // from what the one before it left in the game.
    const inTurn = oneAtATime();
    const { loading, error, run } = useAccountLoad({ label: "Items", busy: inTurn.busy, rereads: true });
    const openTab = van.state("chests");
    // Whose inventory shows, empty before the first read (the one in play). The picker names this one, so it only
    // moves to a picked character once that character's slots are read.
    const character = van.state("");
    const holders = Object.fromEntries(HOLDERS.map(({ id }) => [id, createHolder({ kind: id, inTurn })]));

    const load = (asked) =>
        run(() =>
            inTurn(async () => {
                await holders.chests.read(asked ?? character.val);
                const { owner, characters } = await holders.bags.read(asked ?? character.val);
                await selector.setCharacters(characters);
                character.val = owner;
            })
        );
    // Waits, as Refresh does, while a read or change runs.
    const selector = createCharacterSelector({
        id: "storage-items-character",
        selected: character,
        disabled: () => loading.val || inTurn.busy(),
        // A change that failed says so on its card: it stays.
        stay: () => holders.bags.failed() || holders.chests.failed(),
        // The chest is everyone's, so picking a character is about its inventory.
        onChange: (event) => {
            openTab.val = "bags";
            void load(event.target.value);
        },
        info: () => (openTab.val === "chests" ? "Every character shares the chest." : ""),
    });

    const toolsLabel = (activeId) => {
        const { info, used, matching } = holders[activeId.val];
        if (!info.val) return "";
        const whose = activeId.val === "chests" ? "the chest" : `${info.val.owner}'s inventory`;
        if (isSearching()) {
            const n = searchHits.val && matching();
            return `${n} matching item${n === 1 ? "" : "s"} in ${whose}`;
        }
        const { size } = info.val;
        return `${whose.charAt(0).toUpperCase()}${whose.slice(1)} · ${used()} of ${size} slots used${used() === size ? " · full" : ""}`;
    };
    const tools = (id) => () => {
        const { info, firstFree, openAt } = holders[id];
        return [
            div(
                { class: "tabbed-list__tool-group" },
                ActionButton({
                    label: "Add item",
                    disabled: () => !info.val || firstFree() < 0,
                    onClick: (e) => {
                        e.preventDefault();
                        openAt(firstFree(), { away: isSearching() });
                    },
                })
            ),
        ];
    };
    load();

    return PersistentAccountListPage({
        rootClass: "tab-container scroll-container items-page",
        title: "Items",
        description: "What the chest and each inventory hold. Press a slot to change it.",
        actions: RefreshButton({ onRefresh: () => load(), disabled: () => loading.val || inTurn.busy() }),
        toolbar: selector.node,
        state: { loading, error },
        loadingText: "Reading items",
        errorTitle: "Couldn't read items",
        initialWrapperClass: "account-list",
        body: div(
            { class: "account-list account-list--tabbed" },
            TabbedList({
                name: "Items",
                page: "account.storage-items",
                activeId: openTab,
                tabs: HOLDERS.map(({ id, label }) => ({ id, label, content: holders[id].node })),
                tools: toolsPerTab({ chests: tools("chests"), bags: tools("bags") }),
                toolsLabel,
            })
        ),
    });
};

export default definePage({
    id: "account.storage-items",
    world: "account",
    system: "Storage",
    tab: "Items",
    description: "What the chest and each character's inventory hold.",
    keywords: ["Add items", "Give items", "Remove items", "Storage"],
    tabs: HOLDERS.map(({ id, label, keywords }) => ({ id, label, keywords })),
    component: ItemsPage,
});

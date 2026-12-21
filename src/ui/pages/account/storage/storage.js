/**
 * Account - Storage
 *
 * The inventory bags of the picked character (at first the one in play) and the storage chests every character shares,
 * each with its slots and a switch. On uses one without the item, off takes it back as if never used, its items moved to free slots (the "bags"
 * and "chests" cheats, src/cheats/helpers/storageSlots.js). Use all sits in each tab's tray, and so does Add: any item,
 * picked by its game name, into the chest or the picked character's inventory ("chests add", "bags add").
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { executeCheatAction, readComputed } from "../../../services/api.js";
import { art, artReady, loadArt, NOTHING } from "../../../services/gamePictures.js";
import { paintFrame } from "../../../utils/index.js";
import { isSearching, shownBySearch } from "../../../menu/pageSearch.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { AccountRow, RowTitles } from "../../../components/views/account/components/AccountRow.js";
import { StateSwitch } from "../../../components/views/account/components/StateSwitch.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import { TabbedList, toolsPerTab } from "../../../components/views/account/tabShared.js";
import {
    CHARACTER_CHANGED,
    createStaticRowReconciler,
    oneAtATime,
    resolveNumberInput,
    useWriteStatus,
} from "../../../components/views/account/accountShared.js";
import { announce, useSaid } from "../../../components/inPlace.js";
import { SetAllNumberControl } from "../../../components/views/account/BulkActionBar.js";
import { PickInPlace } from "../../../components/views/account/components/PickInPlace.js";
import { createCharacterSelector } from "../../../components/views/account/components/CharacterSelector.js";

const { div, img, span } = van.tags;

// The game stops an inventory here; chests have no such limit.
const INVENTORY_CAP = 112;

// A tab's id is its cheat's name and its part of the status.
const TABS = [
    { id: "bags", label: "Bags", one: "bag", place: "inventory", keywords: ["Inventory bags", "Inventory slots"] },
    { id: "chests", label: "Chests", one: "chest", place: "chest", keywords: ["Storage chests", "Chest slots"] },
];
const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// An item's picture in the pick's list: cut to the part it fills (alpha above 8), then grown to fit the ICON box
// (storage.css) as the pets and cards pages draw theirs (paintFrame), crisp at any screen scale.
const ICON = 28;
const painted = new Map();
const paintItem = (item) => {
    const pic = art.get(`item:${item}`);
    if (!pic) return null;
    const ratio = window.devicePixelRatio || 1;
    const key = `${item}|${ratio}`;
    if (painted.has(key)) return painted.get(key);
    const cell = document.createElement("canvas");
    cell.width = pic.width;
    cell.height = pic.height;
    const pen = cell.getContext("2d");
    pen.drawImage(pic.image, pic.x, 0, pic.width, pic.height, 0, 0, pic.width, pic.height);
    const pixels = pen.getImageData(0, 0, pic.width, pic.height).data;
    let [left, top, right, bottom] = [pic.width, pic.height, -1, -1];
    for (let y = 0; y < pic.height; y++) {
        for (let x = 0; x < pic.width; x++) {
            if (pixels[(y * pic.width + x) * 4 + 3] <= 8) continue;
            left = Math.min(left, x);
            right = Math.max(right, x);
            top = Math.min(top, y);
            bottom = y;
        }
    }
    if (right < 0) [left, top, right, bottom] = [0, 0, pic.width - 1, pic.height - 1];
    const crop = document.createElement("canvas");
    crop.width = right - left + 1;
    crop.height = bottom - top + 1;
    crop.getContext("2d").drawImage(cell, left, top, crop.width, crop.height, 0, 0, crop.width, crop.height);
    const scale = ICON / Math.max(crop.width, crop.height);
    const out = document.createElement("canvas");
    out.width = Math.max(1, Math.round(crop.width * scale * ratio));
    out.height = Math.max(1, Math.round(crop.height * scale * ratio));
    paintFrame(out, crop, 0, crop.width, crop.height);
    const shown = { url: out.toDataURL("image/png"), width: out.width / ratio, height: out.height / ratio };
    painted.set(key, shown);
    return shown;
};
// The pictures the list asks for while it draws, fetched together once it's drawn.
let wanted = new Set();
const drawn = new Set();
const askPicture = (item) => {
    drawn.add(item);
    if (art.has(`item:${item}`)) return;
    wanted.add(item);
    if (wanted.size > 1) return;
    queueMicrotask(() => {
        const items = [...wanted];
        wanted = new Set();
        void loadArt("item", items);
    });
};
/** An item's picture in its box, empty while it's on its way; the box goes when the game has none. */
const ItemIcon = (item) => {
    askPicture(item);
    const shown = () => (artReady.val, paintItem(item));
    return span(
        {
            class: "storage-item-icon",
            "aria-hidden": "true",
            hidden: () => (artReady.val, art.get(`item:${item}`) === null),
            style: () => (shown() ? `--icon-w: ${shown().width}px; --icon-h: ${shown().height}px` : ""),
        },
        img({ class: "storage-item-icon__art", alt: "", src: () => shown()?.url ?? NOTHING })
    );
};

const StorageTab = () => {
    // Every read and every change takes its turn, so an answer can't come after a newer one, and each change starts
    // from what the one before it left in the game.
    const inTurn = oneAtATime();
    const { loading, error, run: runLoad } = useAccountLoad({ label: "Storage", busy: inTurn.busy });
    // Whose bags the rows are, empty before the first read (the one in play). The picker names this one, so it only
    // moves to a picked character once that character's rows are read.
    const character = van.state("");
    const usedOnAll = useSaid();
    // Add's pick: every item it can add (read once), the one picked, and the amount typed. Both trays share them.
    const items = van.state([]);
    const itemsFailed = van.state(false);
    const picked = van.state("");
    const amount = van.state("");
    const pickedItem = () => items.val.find((entry) => entry.item === picked.val);
    // item -> { entry, failed, node }: a row keeps its node through a read. `failed` is why its last flip did, kept here
    // so it's still said when another character's rows replace these.
    const rows = new Map();
    // False once a change got no answer and the read after it failed too: the rows may be wrong until a read works.
    let known = true;
    const parts = Object.fromEntries(
        TABS.map(({ id }) => {
            const node = div({ class: "account-item-stack storage-list" });
            const bulk = useWriteStatus();
            const adding = useWriteStatus();
            const reconcile = createStaticRowReconciler(node);
            return [id, { node, reconcile, status: van.state(null), bulk, adding, added: useSaid() }];
        })
    );

    const StorageRow = (tabId, { item, name }) => {
        const { entry, failed } = rows.get(item);
        const owner = character.val;
        return AccountRow({
            rowClass: "storage-row",
            // The game's code stays off the page; the search finds a row by it ("InvBag5").
            rowProps: { "data-change-label": name, "data-code": item, "data-search": item },
            info: RowTitles({
                name,
                // Its slots, and why a used bag can't be switched off, else that its switch is everyone's.
                note: () =>
                    [
                        `+${count(entry.val.slots, "slot")}`,
                        entry.val.stays ?? (entry.val.shared ? "Shared by every character." : null),
                    ]
                        .filter(Boolean)
                        .join(" · "),
            }),
            controls: StateSwitch({
                checked: () => entry.val.used,
                // The word shows only when on: "Not used" would repeat down the list.
                words: ["Used", ""],
                name,
                disabled: () => Boolean(entry.val.stays),
                ownStatus: true,
                failed,
                onFlip: (on) => flip(tabId, item, on, owner),
            }),
        });
    };

    // `asked`: whose bags to read, the shown character's by default. The game answers with the one in play when the
    // one asked for is gone.
    const read = async (asked = character.val) => {
        const status = await readComputed("storage", "status", [asked]);
        known = true;
        character.val = status.character;
        selector.setCharacters(status.characters);
        for (const { id } of TABS) {
            const { items } = status[id];
            for (const entry of items) {
                if (!rows.has(entry.item)) rows.set(entry.item, { entry: van.state(entry), failed: van.state(null) });
                rows.get(entry.item).entry.val = entry;
            }
            // Another character's bags are other rows, so a flip waiting on the last one's stays theirs.
            const owner = id === "bags" ? status.character : "";
            parts[id].reconcile([owner, ...items.map((entry) => entry.item)].join("|"), () =>
                items.map((entry) => (rows.get(entry.item).node = StorageRow(id, entry)))
            );
            parts[id].status.val = status[id];
        }
    };

    // Runs a command that switches `entries`, then reads the game again whether it worked or not, so the rows show what
    // the game holds. `landed()` says whether that is what was asked for: then a failed answer (no reply in time) isn't
    // a failure.
    const change = async (command, entries, on, landed) => {
        let failure = null;
        await executeCheatAction(command).catch((caught) => (failure = caught));
        // Nothing was changed, and the rows stay the ones the player pressed until Refresh.
        if (failure?.message === CHARACTER_CHANGED) throw failure;
        try {
            await read();
        } catch {
            if (failure) {
                known = false;
                throw Object.assign(failure, { unread: true });
            }
            for (const entry of entries) entry.val = { ...entry.val, used: on };
            throw new Error("Couldn't read it back. Refresh.");
        }
        if (failure && !landed()) throw failure;
    };

    // `owner`: the character the row was made for.
    const flip = (tabId, item, on, owner) => {
        const { entry } = rows.get(item);
        return inTurn(() =>
            useWriteStatus().run(async () => {
                // A bag goes on the character whose rows the player saw: the command names it. Rows of another one by
                // now mean the press was for rows that are gone.
                const own = tabId === "bags" && !entry.val.shared;
                if (own && owner !== character.val) throw new Error(CHARACTER_CHANGED);
                // Use all, or a read since the press, can have it as asked already.
                if (known && entry.val.used === on) return { cancelled: true };
                const command = `${tabId} ${on ? "on" : "off"} ${item}${own ? ` ${owner}` : ""}`;
                // Read for another character by then, the row doesn't say how it went for this one.
                const landed = () => entry.val.used === on && (!own || owner === character.val);
                return change(command, [entry], on, landed);
            })
        );
    };

    // Only adds, so it runs on one press. Its failure is said on the tray's line.
    const useAll = (tabId) => {
        usedOnAll.clear();
        return parts[tabId].bulk.run(
            () =>
                inTurn(() =>
                    change(
                        `${tabId} all`,
                        entriesOf(tabId).map((row) => row.entry),
                        true,
                        // The rows show one character's bags; `everyone` speaks for all of them.
                        () => (tabId === "bags" ? parts.bags.status.val.everyone : allUsed("chests"))
                    )
                ),
            // The rows show the bags of the character in play only, so the tray says the rest.
            { onSuccess: () => tabId === "bags" && usedOnAll.say("done", "Every character uses every bag now.") }
        );
    };

    /**
     * Adds the typed amount of the picked item to the chest, or to the inventory of the character the Bags tab shows:
     * all of it or nothing (the game says how many fit). The item, amount and character are the ones at the press. The
     * game's answer says how it went; only when none came does the count before and after, so a reply that's lost
     * doesn't hide an add that landed. The count alone can't say it: the player can pick up or use the item meanwhile.
     */
    const add = (tabId) => {
        const { item, name } = pickedItem();
        const n = resolveNumberInput(amount.val, { fallback: null });
        const owner = tabId === "bags" ? character.val : "";
        const { added, adding } = parts[tabId];
        added.clear();
        return adding.run(
            () =>
                inTurn(async () => {
                    const held = () => readComputed("storage", "held", owner ? [tabId, item, owner] : [tabId, item]);
                    const before = await held();
                    let failure = null;
                    await executeCheatAction(`${tabId} add ${item} ${n}${owner ? ` ${owner}` : ""}`).catch(
                        (caught) => (failure = caught)
                    );
                    if (!failure) return;
                    const after = await held().catch(() => {
                        throw failure;
                    });
                    // A refused 0 leaves the count as it was, which isn't an add either.
                    if (!(n > 0) || after < before + n) throw failure;
                }),
            {
                onSuccess: () => {
                    const where = owner ? `${owner}'s inventory` : "the chest";
                    const text = `Added ${n.toLocaleString("en-US")} ${name} to ${where}.`;
                    added.say("done", text);
                    announce(text);
                },
            }
        );
    };

    // Add, in each tray: the item picked in place (by its game name, with its picture), then the amount and Add, as
    // one shape. The list opens across the tray under its tools.
    const addTool = (tabId) => {
        const pick = PickInPlace({
            name: "Item",
            label: () => pickedItem()?.label ?? (itemsFailed.val ? "Couldn't read items. Refresh." : "none"),
            opener: () =>
                pickedItem()
                    ? span({ class: "storage-add__picked" }, ItemIcon(picked.val), span(pickedItem().label))
                    : span(
                          { class: "storage-add__placeholder" },
                          itemsFailed.val ? "Couldn't read items. Refresh." : "Item"
                      ),
            options: () =>
                items.val.map(({ item, label, out }) => ({
                    id: item,
                    label,
                    note: out ? undefined : "Not out yet",
                    icon: () => ItemIcon(item),
                })),
            picked: () => picked.val,
            onPick: (item) => (picked.val = item),
            search: true,
            disabled: () => itemsFailed.val,
            openerClass: "storage-add__item",
            panelClass: "storage-add__list",
        });
        const control = SetAllNumberControl({
            label: "",
            placeholder: "Amount",
            applyLabel: "Add",
            value: amount,
            status: parts[tabId].adding.status,
            min: 1,
            disabled: () => loading.val || !pickedItem(),
            onApply: () => add(tabId),
            before: pick.opener,
        });
        return [div({ class: "storage-add" }, control), pick.panel];
    };

    const entriesOf = (tabId) => (parts[tabId].status.val?.items ?? []).map((entry) => rows.get(entry.item));
    const allUsed = (tabId) => entriesOf(tabId).every((row) => row.entry.val.used);
    const toolsLabel = (activeId) => {
        const tabId = activeId.val;
        if (parts[tabId].added.said.val) return parts[tabId].added.said.val.text;
        if (tabId === "bags" && usedOnAll.said.val) return usedOnAll.said.val.text;
        const { one, place } = TABS.find((tab) => tab.id === tabId);
        const shown = entriesOf(tabId).filter((row) => shownBySearch(row.node));
        const used = shown.filter((row) => row.entry.val.used).length;
        const words = isSearching() ? count(shown.length, `matching ${one}`) : `All ${count(shown.length, one)}`;
        return `${words} · ${used} used · ${count(parts[tabId].status.val?.size ?? 0, `${place} slot`)}`;
    };

    // `done`: nothing is left to use, as far as the page can see. The note says what a press does beyond the rows.
    const tools = (tabId, done, note) => () => [
        div(
            { class: "tabbed-list__tool-group" },
            ActionButton({
                label: "Use all",
                status: parts[tabId].bulk.status,
                // The command takes every one, so it waits while the search hides some.
                disabled: () => loading.val || isSearching() || done(),
                onClick: (e) => {
                    e.preventDefault();
                    return useAll(tabId);
                },
            })
        ),
        span({ class: "tabbed-list__tools-note", hidden: () => !isSearching() && !note() }, () =>
            isSearching() ? "Clear the search to use all." : note()
        ),
        ...addTool(tabId),
    ];

    // Add's items, once. Bags and chests don't need them, so a failed read only leaves Add without items until Refresh.
    const readItems = async () => {
        itemsFailed.val = false;
        try {
            const all = await readComputed("storage", "items");
            // Two items with one name keep their IDs, so the pick tells them apart.
            const named = new Map();
            all.forEach(({ name }) => named.set(name, (named.get(name) ?? 0) + 1));
            items.val = all
                .map((entry) => ({
                    ...entry,
                    label: named.get(entry.name) > 1 ? `${entry.name} (${entry.item})` : entry.name,
                }))
                .sort((a, b) => a.label.localeCompare(b.label));
        } catch {
            itemsFailed.val = true;
        }
    };
    // A read asked for by itself starts over: what an earlier flip said doesn't stay.
    const readAgain = async (asked) => {
        await read(asked);
        if (!items.val.length) await readItems();
        // A picture the game didn't have is asked again, here since the list only asks as it draws. Only this page's
        // own: another open page's rows hide their box by their null (see forgetMissing).
        for (const item of drawn) if (art.get(`item:${item}`) === null) art.delete(`item:${item}`);
        void loadArt("item", [...drawn]);
        for (const { failed } of rows.values()) failed.val = null;
    };
    const load = (asked) => runLoad(() => inTurn(() => readAgain(asked)));
    // Waits, as Refresh does, while a read or change runs: a pick then would read past the rows being switched.
    const selector = createCharacterSelector({
        id: "storage-character",
        selected: character,
        disabled: () => loading.val || inTurn.busy(),
        onChange: (event) => {
            void load(event.target.value);
        },
    });
    load();

    return PersistentAccountListPage({
        rootClass: "tab-container scroll-container",
        title: "Storage",
        description:
            "Each character's inventory bags, and the storage chests every character shares. Switching one off moves its items to free slots. Add puts any item in.",
        actions: RefreshButton({ onRefresh: () => load(), disabled: () => loading.val || inTurn.busy() }),
        toolbar: selector.node,
        state: { loading, error },
        loadingText: "Reading storage",
        errorTitle: "Couldn't read storage",
        initialWrapperClass: "account-list",
        body: div(
            { class: "account-list account-list--tabbed" },
            TabbedList({
                name: "Storage",
                page: "account.storage",
                tabs: TABS.map(({ id, label }) => ({ id, label, content: parts[id].node })),
                tools: toolsPerTab({
                    // Other characters may miss bags this one uses, so Use all stays.
                    bags: tools(
                        "bags",
                        () => false,
                        () =>
                            `Uses every bag on every character.${
                                parts.bags.status.val?.size >= INVENTORY_CAP
                                    ? ` Past ${INVENTORY_CAP} inventory slots, more bags add nothing.`
                                    : ""
                            }`
                    ),
                    chests: tools(
                        "chests",
                        () => allUsed("chests"),
                        () => ""
                    ),
                }),
                toolsLabel,
            })
        ),
    });
};

export default definePage({
    id: "account.storage",
    world: "account",
    system: "Storage",
    description: "Which inventory bags and storage chests are used, and items to add.",
    keywords: ["Inventory", "Bag space", "Storage space", "Slots", "Add items", "Give items"],
    tabs: TABS.map(({ id, label, keywords }) => ({ id, label, keywords })),
    component: StorageTab,
});

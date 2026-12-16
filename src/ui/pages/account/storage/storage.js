/**
 * Account - Storage
 *
 * The inventory bags of the character in play and the storage chests every character shares, each with its slots and a
 * switch. On uses one without the item, off takes it back as if never used, its items moved to free slots (the "bags"
 * and "chests" cheats, src/cheats/helpers/storageSlots.js). Use all sits in each tab's tray.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { executeCheatAction, readComputed } from "../../../services/api.js";
import { isSearching, shownBySearch } from "../../../menu/pageSearch.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { AccountRow, RowTitles } from "../../../components/views/account/components/AccountRow.js";
import { StateSwitch } from "../../../components/views/account/components/StateSwitch.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import { TabbedList, toolsPerTab } from "../../../components/views/account/tabShared.js";
import {
    createStaticRowReconciler,
    oneAtATime,
    readCharacterInPlay,
    useWriteStatus,
} from "../../../components/views/account/accountShared.js";
import { useSaid } from "../../../components/inPlace.js";

const { div, span } = van.tags;

// The game stops an inventory here; chests have no such limit.
const INVENTORY_CAP = 112;

// A tab's id is its cheat's name and its part of the status.
const TABS = [
    { id: "bags", label: "Bags", one: "bag", place: "inventory", keywords: ["Inventory bags", "Inventory slots"] },
    { id: "chests", label: "Chests", one: "chest", place: "chest", keywords: ["Storage chests", "Chest slots"] },
];
const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

const StorageTab = () => {
    // Every read and every change takes its turn, so an answer can't come after a newer one, and each change starts
    // from what the one before it left in the game.
    const inTurn = oneAtATime();
    const { loading, error, run: runLoad } = useAccountLoad({ label: "Storage", busy: inTurn.busy });
    const character = van.state("");
    const usedOnAll = useSaid();
    // item -> { entry, node }: a row keeps its node through a read.
    const rows = new Map();
    const parts = Object.fromEntries(
        TABS.map(({ id }) => {
            const node = div({ class: "account-item-stack storage-list" });
            const bulk = useWriteStatus();
            return [id, { node, reconcile: createStaticRowReconciler(node), status: van.state(null), bulk }];
        })
    );

    const StorageRow = (tabId, { item, name }) => {
        const { entry } = rows.get(item);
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
                onFlip: (on) => flip(tabId, item, on, owner),
            }),
        });
    };

    const read = async () => {
        const status = await readComputed("storage", "status");
        character.val = status.character;
        for (const { id } of TABS) {
            const { items } = status[id];
            for (const entry of items) {
                if (!rows.has(entry.item)) rows.set(entry.item, { entry: van.state(entry) });
                rows.get(entry.item).entry.val = entry;
            }
            // Another character's bags are other rows, so a failure said on the last one's doesn't stay.
            const owner = id === "bags" ? status.character : "";
            parts[id].reconcile([owner, ...items.map((entry) => entry.item)].join("|"), () =>
                items.map((entry) => (rows.get(entry.item).node = StorageRow(id, entry)))
            );
            parts[id].status.val = status[id];
        }
    };

    // Runs a command, then reads the game again whether it worked or not, so the rows show what the game holds.
    // `landed()` says whether that is what was asked for: then a failed answer (no reply in time) isn't a failure.
    const change = async (command, landed) => {
        let failure = null;
        await executeCheatAction(command).catch((caught) => (failure = caught));
        await read().catch(() => {
            throw failure ?? new Error("Couldn't read it back. Refresh.");
        });
        if (failure && !landed()) throw failure;
    };

    // `owner`: the character the row was made for.
    const flip = (tabId, item, on, owner) => {
        const { entry } = rows.get(item);
        return inTurn(() =>
            useWriteStatus().run(async () => {
                // A bag goes on the character in play, so it has to be the one the player saw.
                if (tabId === "bags" && !entry.val.shared) await readCharacterInPlay(owner);
                // Use all, or a read since the press, can have it as asked already.
                if (entry.val.used === on) return { cancelled: true };
                return change(`${tabId} ${on ? "on" : "off"} ${item}`, () => entry.val.used === on);
            })
        );
    };

    // Only adds, so it runs on one press. Its failure is said on the tray's line.
    const useAll = (tabId) => {
        usedOnAll.clear();
        return parts[tabId].bulk.run(
            () => inTurn(() => change(`${tabId} all`, () => tabId === "chests" && allUsed("chests"))),
            // The rows show the bags of the character in play only, so the tray says the rest.
            { onSuccess: () => tabId === "bags" && usedOnAll.say("done", "Every character uses every bag now.") }
        );
    };

    const entriesOf = (tabId) => (parts[tabId].status.val?.items ?? []).map((entry) => rows.get(entry.item));
    const allUsed = (tabId) => entriesOf(tabId).every((row) => row.entry.val.used);
    const toolsLabel = (activeId) => {
        const tabId = activeId.val;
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
    ];

    const load = () => runLoad(() => inTurn(read));
    load();

    return PersistentAccountListPage({
        rootClass: "tab-container scroll-container",
        title: "Storage",
        description: () =>
            `Inventory bags of ${character.val || "the character in play"}, and the storage chests every character shares. Switching one off moves its items to free slots.`,
        actions: RefreshButton({ onRefresh: load, disabled: () => loading.val || inTurn.busy() }),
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
    description: "Which inventory bags and storage chests are used.",
    keywords: ["Inventory", "Bag space", "Storage space", "Slots"],
    tabs: TABS.map(({ id, label, keywords }) => ({ id, label, keywords })),
    component: StorageTab,
});

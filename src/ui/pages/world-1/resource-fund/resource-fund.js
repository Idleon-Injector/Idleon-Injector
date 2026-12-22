/**
 * World 1 - Resource Fund
 *
 * Mr Pigibank's Resource Fund, in the Stamps menu: which upgrades the account owns, edited without paying. One tab per
 * part the game sells (Mining and Class in v145), each upgrade with its bonus first and an Owned switch. Own all and
 * Remove all sit in the tray and act on the open tab's upgrades the top bar's search shows; Remove all asks first.
 *
 * gga.ResFund[tab][row] is 1 while the row is owned ([5] and [6] are the menu's scroll and view). cList.ResourceFund
 * [tab][row] is [name, resource item, cost tier, bonus type, amount, _]: its cost is cList.ResourceFundInfo[5][tier] of
 * the resource, its line ResourceFundInfo[tab][bonus type] with the amount for "{" and its multiplier for "}". After
 * every write the game's Stuff2("ResFund_BonTOT", -1, 0) counts the bonuses again, as the menu's own buy does.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { gga, readCList, readComputed, readGgaEntries } from "../../../services/api.js";
import { formatNumber } from "../../../utils/numberFormat.js";
import { toIndexedArray } from "../../../utils/index.js";
import { isSearching, shownBySearch } from "../../../menu/pageSearch.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { rowPictures } from "../../../components/views/account/components/GamePicture.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import { AccountRow, RowTitles } from "../../../components/views/account/components/AccountRow.js";
import { StateSwitch } from "../../../components/views/account/components/StateSwitch.js";
import { TabbedList } from "../../../components/views/account/tabShared.js";
import {
    cleanName,
    createStaticRowReconciler,
    oneAtATime,
    unwrapH,
    useWriteStatus,
    writeManyVerified,
} from "../../../components/views/account/accountShared.js";

const { div } = van.tags;
// The menu's tabs, drawn as pictures in the game: it names them nowhere in its text.
const TAB_NAMES = ["Mining", "Choppin", "Fishing", "Catching", "Class"];
// The tabs the menu opens: its click (_event_STAMPS2) refuses 1 to 3 (popup 187), whose rows are stand-ins.
const TABS = [0, 4];
// The cost tiers' list in ResourceFundInfo, after one bonus list per tab.
const COSTS = 5;

const tabName = (tab) => TAB_NAMES[tab];
const upgradeWord = (n) => `upgrade${n === 1 ? "" : "s"}`;
// The menu's line for a bonus: "+{_Base_Mining_Efficiency" with the amount, "+}x_..." with its multiplier (1.05).
const bonusLine = (line, amount) =>
    cleanName(
        String(line)
            .replace("{", amount.toLocaleString("en-US"))
            .replace("}", (1 + amount / 100).toFixed(2))
    );

const readSnapshot = async () => {
    const [rawFund, rawInfo, rawOwned] = await Promise.all([
        readCList("ResourceFund"),
        readCList("ResourceFundInfo"),
        gga("ResFund"),
    ]);
    const fund = toIndexedArray(unwrapH(rawFund)).map((rows) => toIndexedArray(unwrapH(rows)));
    const info = toIndexedArray(unwrapH(rawInfo)).map((lines) => toIndexedArray(unwrapH(lines)));
    const owned = toIndexedArray(unwrapH(rawOwned)).map((flags) => toIndexedArray(unwrapH(flags)));
    if (!fund.length || info.length <= COSTS) throw new Error("The game sent no Resource Fund. Refresh.");

    // ponytail: the menu's lock copied as a list; when the game opens another tab, add it to TABS.
    const live = TABS.map((tab) => ({ tab, rows: fund[tab] ?? [] }));
    if (live.some(({ rows }) => !rows.length)) throw new Error("The game sent no Resource Fund. Refresh.");

    const resources = [...new Set(live.flatMap(({ rows }) => rows.map((row) => String(row[1]))))];
    const items = await readGgaEntries("ItemDefinitionsGET.h", resources, ["displayName"]);

    const tabs = live.map(({ tab, rows }) => ({
        tab,
        entries: rows.map((row, index) => {
            const [name, resource, tier, bonusType, amount] = row;
            const cost = Number(info[COSTS][Number(tier)]);
            const line = info[tab]?.[Number(bonusType)];
            if (
                !name ||
                !resource ||
                !Number.isFinite(cost) ||
                line === undefined ||
                !Number.isFinite(Number(amount))
            ) {
                throw new Error(`The game's ${tabName(tab)} upgrade ${index + 1} can't be read. Refresh.`);
            }
            return {
                tab,
                row: index,
                key: `${tab}:${index}`,
                name: cleanName(name),
                resource: String(resource),
                bonus: bonusLine(line, Number(amount)),
                // Ores are named "Copper Ore" as items; the note says the ore ("10 Copper"), as the names do.
                cost: `${formatNumber(cost)} ${cleanName(unwrapH(items[resource])?.displayName, resource).replace(/ Ore$/, "")}`,
            };
        }),
    }));
    const isOwned = (tab, row) => Number(owned[tab]?.[row]) === 1;
    return { tabs, isOwned };
};

const ResourceFundTab = () => {
    // A switch flipped while another write runs waits its turn (and reads the game again then), so it isn't lost. A
    // reload waits for them all.
    const inTurn = oneAtATime();
    const { loading, error, run: runLoad } = useAccountLoad({ label: "Resource Fund", busy: inTurn.busy });
    const busy = van.state(false);
    const ready = van.state(false);
    const bulk = useWriteStatus();
    const rows = new Map(); // key -> { entry, owned, node }
    const tabsNode = div();
    const reconcileTabs = createStaticRowReconciler(tabsNode);
    const activeTab = van.state("0");
    // The resource an upgrade costs, as the game's menu shows it on the upgrade's line; the open tab's.
    const pictures = rowPictures({ kind: "item" });
    const showPictures = (tabId) =>
        pictures.load(
            [...rows.values()]
                // rawVal: a tab's opening runs this, and must not run again when a load changes it.
                .map((row) => row.entry.rawVal)
                .filter((entry) => String(entry.tab) === tabId)
                .map((entry) => entry.resource)
        );

    const applySnapshot = ({ tabs, isOwned }) => {
        const keys = new Set(tabs.flatMap(({ entries }) => entries.map((entry) => entry.key)));
        // An upgrade the game no longer lists leaves the tray's count too.
        for (const key of rows.keys()) if (!keys.has(key)) rows.delete(key);
        for (const { entries } of tabs) {
            for (const entry of entries) {
                if (!rows.has(entry.key)) rows.set(entry.key, { entry: van.state(entry), owned: van.state(false) });
                const row = rows.get(entry.key);
                row.entry.val = entry;
                row.owned.val = isOwned(entry.tab, entry.row);
            }
        }
        reconcileTabs(tabs.map(({ tab, entries }) => `${tab}:${entries.length}`).join(","), () =>
            TabbedList({
                name: "Resource Fund",
                activeId: activeTab,
                onTab: showPictures,
                page: "w1.resourcefund",
                busy: () => bulk.status.val === "loading",
                tabs: tabs.map(({ tab, entries }) => ({
                    id: String(tab),
                    label: tabName(tab),
                    content: div({ class: "account-page-pane" }, ...entries.map((entry) => UpgradeRow(entry.key))),
                })),
                tools: (activeId, ask) => Tools(activeId, ask),
                toolsLabel: (activeId) => {
                    const shownRows = shown(activeId.val);
                    const n = shownRows.length;
                    const words = `${tabName(Number(activeId.val)).toLowerCase()} ${upgradeWord(n)}`;
                    const owned = shownRows.filter((row) => row.owned.val).length;
                    return `${isSearching() ? `${n} matching ${words}` : `All ${n} ${words}`} · ${owned} owned`;
                },
            })
        );
        ready.val = true;
    };

    const UpgradeRow = (key) => {
        const row = rows.get(key);
        row.node = AccountRow({
            rowClass: "resfund-row",
            info: [
                pictures.of(() => row.entry.val.resource),
                RowTitles({
                    bonus: () => row.entry.val.bonus,
                    name: () => row.entry.val.name,
                    note: () => row.entry.val.cost,
                }),
            ],
            controls: StateSwitch({
                checked: () => row.owned.val,
                // The word shows only when on: "Not owned" would repeat down the list.
                words: ["Owned", ""],
                name: () => row.entry.val.name,
                disabled: () => !ready.val,
                ownStatus: true,
                onFlip: (owned) => setOwnership(owned, [key]),
            }),
        });
        return row.node;
    };

    const load = async () => {
        if (busy.val) return;
        busy.val = true;
        ready.val = false;
        try {
            await runLoad(async () => {
                applySnapshot(await readSnapshot());
                await showPictures(activeTab.val);
            });
        } finally {
            busy.val = false;
        }
    };

    // Owns (or removes) the upgrades `keys` names, from what the game holds now, then has the game count the bonuses
    // again. Returns the save's outcome, so a switch can say why it failed.
    const setOwnership = (owned, keys, write = useWriteStatus()) =>
        inTurn(() =>
            write.run(async () => {
                busy.val = true;
                let attempted = false;
                try {
                    const snapshot = await readSnapshot();
                    applySnapshot(snapshot);
                    const targets = snapshot.tabs
                        .flatMap(({ entries }) => entries)
                        .filter((entry) => keys.includes(entry.key))
                        .filter((entry) => snapshot.isOwned(entry.tab, entry.row) !== owned);
                    if (!targets.length) return { cancelled: true };
                    attempted = true;
                    await writeManyVerified(
                        targets.map((entry) => ({ path: `ResFund[${entry.tab}][${entry.row}]`, value: owned ? 1 : 0 }))
                    );
                    // The Stamps menu counts them again when it opens, so a recount that fails is said, not undone.
                    await readComputed("stuff2", "ResFund_BonTOT", [-1, 0]).catch(() => {
                        throw new Error("Saved. Bonuses update when you open Stamps.");
                    });
                    for (const entry of targets) rows.get(entry.key).owned.val = owned;
                } catch (caught) {
                    // A write that failed may have landed: the list shows what the game holds now. When that can't
                    // be read either, the switches wait for a Refresh instead of showing what may be old.
                    if (!attempted) throw caught;
                    const read = await readSnapshot()
                        .then(applySnapshot)
                        .then(
                            () => true,
                            () => (ready.val = false)
                        );
                    if (!read) throw new Error(`${caught.message.replace(/\.?$/, ".")} It may have saved. Refresh.`);
                    throw caught;
                } finally {
                    busy.val = false;
                }
            })
        );

    // The upgrades the tools act on: the open tab's, all or the ones the top bar's search shows.
    // `ready` follows each read, so the tray counts again once the rows are made.
    const shown = (tabId) =>
        (ready.val, [...rows.values()]).filter(
            (row) => String(row.entry.val.tab) === tabId && row.node && shownBySearch(row.node)
        );
    const changing = (tabId, owned) => shown(tabId).filter((row) => row.owned.val !== owned);

    // Owning only adds, so it runs on one press; Remove all takes bonuses away, so it asks first.
    const Tools = (activeId, ask) =>
        div(
            { class: "tabbed-list__tool-group" },
            ActionButton({
                label: "Own all",
                status: bulk.status,
                disabled: () => !ready.val || !changing(activeId.val, true).length,
                onClick: (e) => {
                    e.preventDefault();
                    return setOwnership(
                        true,
                        changing(activeId.val, true).map((row) => row.entry.val.key),
                        bulk
                    );
                },
            }),
            ActionButton({
                label: "Remove all",
                variant: "danger",
                status: bulk.status,
                disabled: () => !ready.val || !changing(activeId.val, false).length,
                onClick: (e) => {
                    e.preventDefault();
                    const from = e.currentTarget;
                    // The tab asked about, so a question answered after a tab switch still removes what it named.
                    const tabId = activeId.val;
                    const asked = () => changing(tabId, false).map((row) => row.entry.val.key);
                    const askRemove = () => {
                        const n = asked().length;
                        return ask({
                            question: `Remove ${n} owned ${upgradeWord(n)}? ${n === 1 ? "Its bonus goes" : "Their bonuses go"}, with no refund.`,
                            confirmLabel: n === 1 ? "Remove it" : "Remove them",
                            from,
                            lowers: asked,
                            again: askRemove,
                            onConfirm: () => setOwnership(false, asked(), bulk),
                        });
                    };
                    askRemove();
                },
            })
        );

    load();

    return PersistentAccountListPage({
        rootClass: "tab-container scroll-container",
        title: "Resource Fund",
        automation: { page: "automation.resfund" },
        description: "Mr Pigibank's upgrades, owned without paying. Turning one off takes its bonus away.",
        actions: RefreshButton({ onRefresh: load, disabled: () => loading.val || busy.val }),
        state: { loading, error },
        loadingText: "Reading the Resource Fund",
        errorTitle: "Couldn't read the Resource Fund",
        initialWrapperClass: "account-list",
        body: div({ class: "account-list account-list--tabbed" }, tabsNode),
    });
};

// Its lines, for the menu's search.
const lines = async () =>
    (await readSnapshot()).tabs.flatMap(({ entries }) => entries.map(({ name, bonus }) => [name, bonus]));

export default definePage({
    id: "w1.resourcefund",
    world: 1,
    system: "Resource Fund",
    description: "Which Resource Fund upgrades are owned.",
    keywords: ["Mr Pigibank", "Stamps", "Pigibank"],
    tabs: TABS.map((tab) => ({ id: String(tab), label: TAB_NAMES[tab] })),
    lines,
    component: ResourceFundTab,
});

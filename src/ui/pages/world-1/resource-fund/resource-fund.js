/**
 * World 1 - Resource Fund
 *
 * Mr Pigibank's Resource Fund, in the Stamps menu: which upgrades the account owns, edited without paying. One tab per
 * part the game sells (Mining and Class in v145), each upgrade the picture of what it costs (PressPage), dim while it
 * isn't owned. The pressed one's bonus and its Owned switch are on the right, and with none pressed Own all and Remove
 * all, for the open tab's upgrades the top bar's search shows; Remove all asks first.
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
import { shownBySearch } from "../../../menu/pageSearch.js";
import { art, loadArt } from "../../../services/gamePictures.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import {
    ACCOUNT,
    failedFlip,
    notSaved,
    pictureIn,
    PressHead,
    PressSide,
    PressSwitch,
    PressTile,
    tileSwitch,
    usePress,
} from "../../../components/views/account/components/PressPage.js";
import {
    BigPicture,
    BoxGrid,
    PressAllLine,
    PressFrame,
    PressRest,
    useTiles,
} from "../../../components/views/account/components/PressParts.js";
import { TabbedList } from "../../../components/views/account/tabShared.js";
import {
    cleanName,
    oneAtATime,
    unwrapH,
    useWriteStatus,
    mayHaveSaved,
    writeManyVerified,
} from "../../../components/views/account/accountShared.js";

const { div } = van.tags;
// The menu's tabs, drawn as pictures in the game: it names them nowhere in its text.
const TAB_NAMES = ["Mining", "Choppin", "Fishing", "Catching", "Class"];
// The tabs the menu opens: its click (_event_STAMPS2) refuses 1 to 3 (popup 187), whose rows are stand-ins.
const TABS = [0, 4];
// The cost tiers' list in ResourceFundInfo, after one bonus list per tab.
const COSTS = 5;

const BOX = [72, 72];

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
    const pictures = van.state(true);
    const press = usePress({ whose: ACCOUNT });
    const tiles = useTiles(press);
    const rows = new Map(); // key -> { key, entry, owned, flip (why its last switch failed) }
    const activeTab = van.state(String(TABS[0]));
    const grids = new Map(TABS.map((tab) => [tab, BoxGrid({ box: BOX, atLeast: 108, className: "resfund-grid" })]));

    /** Whether an upgrade is owned: its picture's circle, and its switch on the right. */
    const switchOf = (key) => {
        const { entry, owned, flip } = rows.get(key);
        return {
            thing: entry.rawVal.name,
            checked: () => owned.val,
            failed: flip,
            disabled: () => !ready.val,
            onFlip: (on) => setOwnership(on, [key]),
        };
    };
    const upgradeTile = (key) => {
        const { entry, owned, flip } = rows.get(key);
        return PressTile({
            press,
            id: key,
            name: () => entry.val.name,
            note: () => entry.val.cost,
            art: () => pictureIn(`item:${entry.val.resource}`, BOX, 1),
            search: entry.val.bonus,
            failed: () => notSaved(failedFlip(flip, owned.val)),
            bare: () => !owned.val,
            ...tileSwitch(switchOf(key)),
        });
    };

    const applySnapshot = ({ tabs, isOwned }) => {
        const keys = tabs.flatMap(({ entries }) => entries.map((entry) => entry.key));
        // An upgrade the game no longer lists leaves the count too.
        for (const key of rows.keys()) if (!keys.includes(key)) rows.delete(key);
        for (const entry of tabs.flatMap(({ entries }) => entries)) {
            const { key } = entry;
            if (!rows.has(key))
                rows.set(key, { key, entry: van.state(entry), owned: van.state(false), flip: van.state(null) });
            rows.get(key).entry.val = entry;
            rows.get(key).owned.val = isOwned(entry.tab, entry.row);
        }
        tiles({
            key: keys,
            side,
            ids: keys,
            make: () => {
                for (const { tab, entries } of tabs)
                    grids.get(tab).replaceChildren(...entries.map(({ key }) => upgradeTile(key)));
            },
        });
        ready.val = true;
    };

    const load = async () => {
        if (busy.val) return;
        busy.val = true;
        ready.val = false;
        try {
            await runLoad(async () => {
                const snapshot = await readSnapshot();
                applySnapshot(snapshot);
                const resources = snapshot.tabs.flatMap(({ entries }) => entries.map(({ resource }) => resource));
                await loadArt("item", [...new Set(resources)]);
                pictures.val = resources.some((resource) => art.get(`item:${resource}`));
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
                    for (const { key } of targets) {
                        rows.get(key).owned.val = owned;
                        rows.get(key).flip.val = null;
                    }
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
                    if (!read) throw mayHaveSaved(caught);
                    throw caught;
                } finally {
                    busy.val = false;
                }
            })
        );

    // ---- A pressed one ----
    const detail = (key) => {
        const { entry, owned } = rows.get(key);
        const { name } = entry.val;
        return div(
            { class: "press-lines" },
            PressHead({
                art: BigPicture(press, () => `item:${entry.val.resource}`),
                name,
                lines: [() => entry.val.bonus, () => `Costs ${entry.val.cost} in the game.`],
            }),
            PressSwitch({
                ...switchOf(key),
                label: "Owned",
                note: () => (owned.val ? "Off takes its bonus away." : "On costs nothing."),
            })
        );
    };

    // ---- Nothing pressed: the open tab's upgrades, or the ones the top bar's search shows ----
    // `ready` follows each read, so they are counted again once the tiles are made.
    const shown = (tabId = activeTab.val) =>
        (ready.val, [...rows.values()]).filter(
            ({ key, entry }) => String(entry.val.tab) === tabId && shownBySearch(press.tiles.get(key)?.node)
        );
    const changing = (tabId, owned) => shown(tabId).filter((row) => row.owned.val !== owned);
    const words = (n) => `${tabName(Number(activeTab.val)).toLowerCase()} ${upgradeWord(n)}`;
    const rest = PressRest({
        press,
        things: shown,
        word: words,
        picture: ({ entry }) => `item:${entry.val.resource}`,
        // One of each ore, so three different ones stand there.
        stack: () =>
            shown().filter(
                ({ entry }, i, all) => all.findIndex((other) => other.entry.val.resource === entry.val.resource) === i
            ),
        where: () => `${changing(activeTab.val, false).length} owned`,
        activeId: activeTab,
        busy: () => bulk.status.val === "loading",
        className: "press-pair",
        // Owning only adds, so it runs on one press; Remove all takes bonuses away, so it asks first.
        tools: (ask) => [
            ActionButton({
                label: "Own all",
                status: bulk.status,
                disabled: () => !ready.val || !changing(activeTab.val, true).length,
                onClick: (e) => {
                    e.preventDefault();
                    return setOwnership(
                        true,
                        changing(activeTab.val, true).map(({ key }) => key),
                        bulk
                    );
                },
            }),
            ActionButton({
                label: "Remove all",
                variant: "danger",
                status: bulk.status,
                disabled: () => !ready.val || !changing(activeTab.val, false).length,
                onClick: (e) => {
                    e.preventDefault();
                    const from = e.currentTarget;
                    // The tab asked about, so a question answered after a tab switch still removes what it named.
                    const tabId = activeTab.val;
                    const asked = () => changing(tabId, false).map(({ key }) => key);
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
            }),
        ],
    });

    // Only the player's own Refresh takes back what failed: a refused undo reads the page too, and its reason stays.
    const refresh = () => {
        rest.clear();
        for (const { flip } of rows.values()) flip.val = null;
        return load();
    };
    const list = TabbedList({
        name: "Resource Fund",
        page: "w1.resourcefund",
        activeId: activeTab,
        onTab: press.close,
        tabs: TABS.map((tab) => ({
            id: String(tab),
            label: tabName(tab),
            content: [
                PressAllLine(press, () => `Change all ${shown().length} ${words(shown().length)}`),
                grids.get(tab),
            ],
        })),
    });
    const side = PressSide({ press, list, name: "Upgrade", rest, detail });
    load();

    return PressFrame({
        title: "Resource Fund",
        automation: { page: "automation.resfund" },
        description: "Mr Pigibank's upgrades, owned without paying.",
        reads: "the Resource Fund",
        load: refresh,
        busy: () => busy.val,
        state: { loading, error },
        pictures,
        className: "resfund-page",
        list,
        side,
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

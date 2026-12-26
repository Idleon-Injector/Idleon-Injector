/**
 * Automation › Resource Fund: the automation's one switch, with its line saying what it is doing (the next upgrade, or why
 * it waits), and what the Resource Fund's upgrades cost, a picture per ore, with how many of its upgrades are owned and
 * which come next. There is nothing to pick: it buys every upgrade the account's ores pay for, cheapest first, on every
 * tab the menu opens.
 *
 * Reads gga.ResFund and the game's lists of it, as World 1 › Resource Fund does (see there).
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { gga, readCList, readGgaEntries } from "../../../services/api.js";
import { formatNumber } from "../../../utils/numberFormat.js";
import { setIfChanged, toIndexedArray } from "../../../utils/index.js";
import { cleanName, getOrCreateState, unwrapH } from "../../../components/views/account/accountShared.js";
import { AutomationStats, useAutomationTab } from "../../../components/views/account/automation.js";
import {
    AutomationPress,
    GroupPart,
    factThing,
    levelNote,
    useAutomationPress,
} from "../../../components/views/account/automationPress.js";

const { div } = van.tags;

const CHEAT = "automation resfund";
const DESCRIPTION = "Buys the upgrades your ores pay for, cheapest first.";
// The tabs the menu opens: its click refuses 1 to 3, whose rows are stand-ins.
// ponytail: the menu's lock copied as a list; when the game opens another tab, add it here.
const TABS = [
    { tab: 0, title: "Mining" },
    { tab: 4, title: "Class" },
];
// The cost tiers' list in ResourceFundInfo, after one bonus list per tab.
const COSTS = 5;

const lists = (value) => toIndexedArray(unwrapH(value)).map((rows) => toIndexedArray(unwrapH(rows)));

/** Every upgrade the game sells, the cheapest first: { tab, row, name, ore, cost }, and the ores' names. */
const readFund = async () => {
    const [fund, info] = (await Promise.all([readCList("ResourceFund"), readCList("ResourceFundInfo")])).map(lists);
    const upgrades = TABS.flatMap(({ tab }) =>
        (fund[tab] ?? []).map(([name, ore, tier], row) => ({
            tab,
            row,
            name: cleanName(name),
            ore: String(ore),
            cost: Number(info[COSTS]?.[Number(tier)]),
        }))
    )
        .filter(({ cost }) => Number.isFinite(cost))
        .sort((a, b) => a.cost - b.cost);
    if (!upgrades.length) throw new Error("The game sent no Resource Fund. Refresh.");
    const items = await readGgaEntries(
        "ItemDefinitionsGET.h",
        [...new Set(upgrades.map(({ ore }) => ore))],
        ["displayName"]
    );
    // Ores are named "Copper Ore" as items; an upgrade's cost says the ore ("10 Copper").
    const oreName = (ore) => cleanName(unwrapH(items[ore])?.displayName, ore).replace(/ Ore$/, "");
    return { upgrades, oreName };
};

const ResourceFundAutomationTab = () => {
    let fund = null; // readFund's: the game's lists don't change while it runs
    const ores = new Map(); // "tab:ore" -> state of { owned, total, next }
    const page = useAutomationPress();
    const grids = TABS.map(({ title }) => page.group(title));
    const body = div(
        ...TABS.map(({ title }, i) => GroupPart({ title, hidden: () => !grids[i].ids.val.length }, grids[i].node))
    );
    const sum = (key) => (page.all(), [...ores.values()]).reduce((total, ore) => total + ore.val[key], 0);

    const oreThing = (id) => {
        const now = () => ores.get(id).val;
        const ore = id.slice(id.indexOf(":") + 1);
        const nextLine = (n) => () => {
            const next = now().next[n];
            if (!next) return "";
            return `${n ? "Then" : "Next"} ${next.name}, ${formatNumber(next.cost)} ${fund.oreName(ore)}`;
        };
        return factThing({
            tab,
            id,
            name: fund.oreName(ore),
            picture: `item:${ore}`,
            bare: () => !now().owned,
            note: () => levelNote(now().owned, { max: now().total }),
            facts: [() => `${now().owned} of ${now().total} upgrades owned`, nextLine(0), nextLine(1), nextLine(2)],
            search: fund.upgrades
                .filter((upgrade) => `${upgrade.tab}:${upgrade.ore}` === id)
                .map(({ name }) => name)
                .join(" "),
        });
    };

    const tab = useAutomationTab({
        label: "Resource Fund automation",
        cheats: [CHEAT],
        shownIn: [body],
        read: async () => {
            fund ??= await readFund();
            const flags = lists(await gga("ResFund"));
            const isOwned = ({ tab: of, row }) => Number(flags[of]?.[row]) === 1;
            const shown = TABS.map(({ tab: of }) => {
                const upgrades = fund.upgrades.filter((upgrade) => upgrade.tab === of);
                return [...new Set(upgrades.map(({ ore }) => ore))].map((ore) => {
                    const its = upgrades.filter((upgrade) => upgrade.ore === ore);
                    const left = its.filter((upgrade) => !isOwned(upgrade));
                    const id = `${of}:${ore}`;
                    setIfChanged(getOrCreateState(ores, id, null), {
                        owned: its.length - left.length,
                        total: its.length,
                        next: left.slice(0, 3).map(({ name, cost }) => ({ name, cost })),
                    });
                    return id;
                });
            });
            await page.ready(shown.flat().map((id) => `item:${id.slice(id.indexOf(":") + 1)}`));
            grids.forEach((grid, i) => grid.show(shown[i].map(oreThing)));
        },
    });

    tab.load();

    return AutomationPress({
        page,
        title: "Resource Fund",
        description: DESCRIPTION,
        total: AutomationStats(() => (page.all().length ? [[`${sum("owned")} / ${sum("total")}`, "owned"]] : [])),
        what: "the Resource Fund",
        name: "Ore",
        views: [
            {
                tab,
                title: () => `All ${sum("total")} upgrades`,
                where: () => `${sum("owned")} owned`,
                things: page.all,
            },
        ],
        body,
        state: { loading: tab.loading, error: tab.error },
        load: tab.load,
        busy: () => tab.loading.val,
    });
};

export default definePage({
    id: "automation.resfund",
    world: "automation",
    system: "Resource Fund",
    description: "Resource Fund upgrades bought with your own ores, cheapest first.",
    keywords: ["Resource Fund", "Mr Pigibank", "Stamps", "Ores"],
    component: ResourceFundAutomationTab,
});

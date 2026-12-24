/**
 * World 7 - Glimbo
 *
 * What Glimbo trades for (Research[27][n], an item's id), each with how often it was traded (Research[12][n]).
 */
import { definePage } from "../../../menu/menuModel.js";
import { gga, readCList, readGgaEntries } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { UpgradesPage } from "../../../components/views/account/components/UpgradesPage.js";
import { cleanName, toInt } from "../../../components/views/account/accountShared.js";

const readTrades = async () => {
    const ids = toIndexedArray((await readCList("Research[27]")) ?? [])
        .map((id) => String(id ?? "").trim())
        .filter(Boolean);
    const items = ids.length ? await readGgaEntries("ItemDefinitionsGET.h", ids, ["displayName"]) : {};
    return ids.map((id) => ({ id, name: cleanName(items[id]?.displayName, id) }));
};

const read = async () => {
    const [trades, rawLevels] = await Promise.all([readTrades(), gga("Research[12]")]);
    const levels = toIndexedArray(rawLevels ?? []);
    const things = trades.map(({ id, name }, index) => ({
        id: String(index),
        name,
        picture: `item:${id}`,
        fields: [{ path: `Research[12][${index}]`, value: toInt(levels[index], { min: 0 }) }],
    }));
    return [{ id: "trades", things }];
};

export default definePage({
    id: "w7.glimbo",
    world: 7,
    system: "Glimbo",
    description: "Glimbo trade levels.",
    keywords: ["Trades"],
    // Its lines, for the menu's search.
    lines: async () => (await readTrades()).map(({ name }) => [name]),
    component: () =>
        UpgradesPage({
            title: "Glimbo",
            description: "The level of Glimbo's trade for each item.",
            what: "Trade",
            word: (n) => (n === 1 ? "trade" : "trades"),
            read,
            empty: "No trades found",
        }),
});

/**
 * W6 - Beanstalk
 *
 * The gold foods on the Beanstalk behind the ninja castle, as pictures in the game's order, each with its level (0 to 3).
 *
 * Data sources:
 *   gga.Ninja[104][f]        - gold food f's level on the Beanstalk
 *   cList.NinjaInfo[29]      - the foods, three entries each, the item id last; names from ItemDefinitionsGET, the
 *                              item's picture as on the stalk
 */

import { definePage } from "../../../menu/menuModel.js";
import { gga, readCList, readGgaEntries } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { cleanName, toInt } from "../../../components/views/account/accountShared.js";
import { UpgradesPage } from "../../../components/views/account/components/UpgradesPage.js";

const LEVELS_PATH = "Ninja[104]";
const MAX_LEVEL = 3;

const readFoods = async () => {
    const ids = toIndexedArray((await readCList("NinjaInfo[29]")) ?? []).filter((_, i) => i % 3 === 2);
    const names = ids.length ? await readGgaEntries("ItemDefinitionsGET.h", ids, ["displayName"]) : {};
    return ids.map((id, n) => ({ n, id, name: cleanName(names[id]?.displayName, id) }));
};

const BeanstalkPage = () =>
    UpgradesPage({
        title: "Beanstalk",
        description: "Gold foods added to the Beanstalk.",
        what: "Gold food",
        word: (n) => (n === 1 ? "gold food" : "gold foods"),
        read: async () => {
            const [rawLevels, foods] = await Promise.all([gga(LEVELS_PATH), readFoods()]);
            const levels = toIndexedArray(rawLevels ?? []);
            const things = foods.map(({ n, id, name }) => ({
                id: String(n),
                name,
                picture: `item:${id}`,
                fields: [{ path: `${LEVELS_PATH}[${n}]`, value: toInt(levels[n], { min: 0 }), max: MAX_LEVEL }],
            }));
            return [{ id: "foods", things }];
        },
        empty: "No gold foods found",
    });

// Its lines, for the menu's search.
const lines = async () => (await readFoods()).map(({ name }) => [name]);

export default definePage({
    id: "w6.beanstalk",
    world: 6,
    system: "Beanstalk",
    description: "Gold foods added to the Beanstalk.",
    keywords: ["Beanstack", "Gold Food", "Golden Food"],
    lines,
    component: BeanstalkPage,
});

/**
 * W4 - Cooking › Spices
 *
 * Data source:
 *   gga.Meals[3][n] - how much of spice n the account holds, one per breeding territory
 *
 * The spice rack in the game's order, each jar with its amount.
 */

import { definePage } from "../../../menu/menuModel.js";
import { gga } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { toNum } from "../../../components/views/account/accountShared.js";
import { amountText, UpgradesPage } from "../../../components/views/account/components/UpgradesPage.js";
import { fullText } from "../../../components/views/account/components/PressParts.js";
import { SPICE_NAMES } from "../../../components/views/account/spiceNames.js";

const SPICE_AMOUNTS_PATH = "Meals[3]";

// The game holds -1 of a spice until the first one of it is claimed, and draws its jar empty.
const LOCKED = -1;
const inWords = (words) => (amount) => (Number(amount) < 0 ? "Locked" : words(amount));

const read = async () => {
    const amounts = toIndexedArray((await gga(SPICE_AMOUNTS_PATH)) ?? []);
    return [
        {
            id: "spices",
            columns: [7, 6, 5, 4],
            things: SPICE_NAMES.map((name, index) => ({
                id: String(index),
                // The page says what they are; the right side has the whole name.
                name: name.replace(/ Spice$/, ""),
                full: name,
                picture: `spice:${index}`,
                note: inWords(amountText),
                fields: [
                    {
                        label: "Amount",
                        path: `${SPICE_AMOUNTS_PATH}[${index}]`,
                        value: toNum(amounts[index], 0),
                        running: true,
                        locked: LOCKED,
                        says: inWords(fullText),
                    },
                ],
            })),
        },
    ];
};

export default definePage({
    id: "w4.cooking.spices",
    world: 4,
    system: "Cooking",
    tab: "Spices",
    description: "Spice amounts.",
    lines: () => SPICE_NAMES.map((name) => [name]),
    component: () =>
        UpgradesPage({
            title: "Spices",
            description: "Spices in the kitchen, one from each breeding territory.",
            what: "Spice",
            word: (n) => (n === 1 ? "spice" : "spices"),
            read,
        }),
});

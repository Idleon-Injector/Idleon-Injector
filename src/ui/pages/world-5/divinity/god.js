/**
 * W5 - Divinity
 *
 * Data sources:
 *   gga.Divinity[25]        - how many gods are unlocked (up to 10); above 10 it counts God Rank
 *   gga.Divinity[28 + g]    - god g's blessing level
 *   cList.GodsInfo[g][0]    - the god's name; [6] its blessing's bonus in the game's words
 *   readComputed("divinity", "BlessingMaxLV") and ("BlesssBonus", [g]) - the blessings' cap, and what one gives now
 *
 * How many gods there are over the grid, then the ten gods, each with its blessing.
 */

import { definePage } from "../../../menu/menuModel.js";
import { gga, readCList, readComputed, readComputedMany } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { UpgradesPage, upgradeWords } from "../../../components/views/account/components/UpgradesPage.js";
import { bonusText, cleanName, linesOf, toInt } from "../../../components/views/account/accountShared.js";

const BLESSING_START = 28;
const GOD_COUNT = 10;
// Coral Kid multiplies class EXP by up to 1.2 for every god past 10: 1e78 at 1000, and Infinity in the save past 3,900.
const COUNT_LIMIT = 1000;
const UNLOCKED = "unlocked";
const COUNT = "count";
const godsOf = (rawGods) =>
    toIndexedArray(rawGods ?? [])
        .slice(0, GOD_COUNT)
        .map((raw, index) => {
            const god = toIndexedArray(raw ?? []);
            return { index, name: cleanName(god[0], `God ${index + 1}`), text: god[6] };
        });

const read = async ({ held }) => {
    const [rawDivinity, rawGods, cap] = await Promise.all([
        gga("Divinity"),
        readCList("GodsInfo"),
        // Upgrades of other worlds raise it. A game that doesn't say leaves the levels without a max.
        readComputed("divinity", "BlessingMaxLV", [0, 0]).catch(() => null),
    ]);
    const divinity = toIndexedArray(rawDivinity ?? []);
    const max = Number(cap) > 0 ? Math.round(Number(cap)) : null;
    const isMissing = (index) => held(UNLOCKED, COUNT) <= index;
    return [
        {
            id: "has",
            small: true,
            things: [
                {
                    id: UNLOCKED,
                    name: "Gods unlocked",
                    picture: "god:0",
                    lines: ["Past 10 it counts your God Rank."],
                    note: (count) => (count > GOD_COUNT ? `10 · Rank ${count - GOD_COUNT}` : `${count} of 10`),
                    fields: [
                        {
                            key: COUNT,
                            label: "Gods",
                            path: "Divinity[25]",
                            value: toInt(divinity[25], { min: 0 }),
                            limit: COUNT_LIMIT,
                        },
                    ],
                },
            ],
        },
        {
            id: "gods",
            label: "Blessings",
            large: true,
            columns: [5],
            reset: { label: "Reset all", verb: "Reset", to: "to 0" },
            things: godsOf(rawGods).map(({ index, name, text }) => ({
                id: String(index),
                name,
                picture: `god:${index}`,
                words: upgradeWords(text),
                lines: [() => (isMissing(index) ? "Not unlocked yet." : "")],
                bare: () => isMissing(index),
                fields: [
                    {
                        path: `Divinity[${BLESSING_START + index}]`,
                        value: toInt(divinity[BLESSING_START + index], { min: 0 }),
                        max,
                    },
                ],
            })),
        },
    ];
};

// What each blessing gives now, by the game's own sum.
const gives = async () => {
    const [rawGods, bonuses] = await Promise.all([
        readCList("GodsInfo"),
        readComputedMany(
            "divinity",
            "BlesssBonus",
            Array.from({ length: GOD_COUNT }, (_, god) => [god, 0])
        ),
    ]);
    return godsOf(rawGods)
        .filter(({ index }) => bonuses[index]?.ok)
        .map(({ index, text }) => [
            String(index),
            bonusText(text, Math.round(Number(bonuses[index].value)).toLocaleString("en-US")),
        ]);
};

// Its lines, for the menu's search.
const lines = async () =>
    linesOf(await readCList("GodsInfo"), (god, i) => i < GOD_COUNT && [cleanName(god[0]), bonusText(god[6])]);

export default definePage({
    id: "w5.divinity",
    world: 5,
    system: "Divinity",
    description: "Gods unlocked, God Rank and each god's blessing level.",
    keywords: ["God", "Gods", "Blessing", "God Rank"],
    lines,
    component: () =>
        UpgradesPage({
            title: "Divinity",
            description: "Which gods you have, and the level of each god's blessing.",
            what: "God",
            word: (n) => (n === 1 ? "blessing" : "blessings"),
            read,
            gives,
            empty: "No gods found",
        }),
});

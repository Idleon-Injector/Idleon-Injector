/**
 * W4 - Laboratory › Jewels
 *
 * Data sources:
 *   gga.Lab[14][n]             - 1 when jewel n is unlocked
 *   cList.JewelDesc[n][3, 4]   - what the jewel does, in full and in short ("Boosts Meal Cooking speed")
 *   cList.JewelDesc[n][11]     - the jewel's name
 *
 * The jewels as they lie in the lab, clear once they are unlocked.
 */

import { definePage } from "../../../menu/menuModel.js";
import { readCList } from "../../../services/api.js";
import { cleanName, linesOf, readLevelDefinitions, toInt } from "../../../components/views/account/accountShared.js";
import { UpgradesPage, upgradeWords } from "../../../components/views/account/components/UpgradesPage.js";

const JEWEL_UNLOCKS_PATH = "Lab[14]";

// What it does, and what else the game says of it. Four only "Boost entire Lab" in short, so the full text says what.
const jewelTexts = (definition) => {
    const short = cleanName(definition[4] ?? "");
    const full = upgradeWords(definition[3]);
    const says = full.short.replace(/^%\s*/, "");
    return {
        does: short === "Boosts entire Lab" && says ? says.charAt(0).toUpperCase() + says.slice(1) : short,
        also: full.more,
    };
};

const read = async () => {
    const jewels = await readLevelDefinitions({
        levelsPath: JEWEL_UNLOCKS_PATH,
        definitionsPath: "JewelDesc",
        mapEntry: ({ index, definition, rawLevel }) => {
            const rawName = String(definition[11] ?? "").trim();
            if (!rawName) return null;
            const { does, also } = jewelTexts(definition);
            return {
                id: String(index),
                name: cleanName(rawName, `Jewel ${index + 1}`),
                picture: `jewel:${index}`,
                lines: [does, also].filter(Boolean),
                search: does,
                on: {
                    label: "Unlocked",
                    off: "Locked",
                    path: `${JEWEL_UNLOCKS_PATH}[${index}]`,
                    value: toInt(rawLevel, { min: 0 }) > 0,
                },
            };
        },
    });
    return [
        {
            id: "jewels",
            columns: [6, 5, 4],
            flip: { on: "Unlock all", did: "unlocked", off: { label: "Lock all", verb: "Lock" } },
            things: jewels,
        },
    ];
};

// Its lines, for the menu's search.
const lines = async () =>
    linesOf(await readCList("JewelDesc"), (jewel) => [cleanName(jewel[11]), jewelTexts(jewel).does]);

export default definePage({
    id: "w4.lab.jewels",
    world: 4,
    system: "Laboratory",
    tab: "Jewels",
    description: "Which lab jewels are unlocked.",
    keywords: ["Lab"],
    lines,
    component: () =>
        UpgradesPage({
            title: "Jewels",
            description: "Lab jewels the account has unlocked.",
            what: "Jewel",
            word: (n) => `jewel${n === 1 ? "" : "s"}`,
            read,
        }),
});

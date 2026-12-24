/**
 * W4 - Rift
 *
 * Data sources:
 *   gga.Rift[0]                   - the rift levels the account has completed (the Tome's "Rift Levels Completed")
 *   cList.RiftStuff[1][5n + 2]    - what the Rift unlocks, in the order it does
 *
 * The number over the things it unlocks, each with the game's own sign; one not reached yet stands back.
 */

import { definePage } from "../../../menu/menuModel.js";
import { gga, readCList } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { cleanName, toInt } from "../../../components/views/account/accountShared.js";
import { openedBy, UpgradesPage } from "../../../components/views/account/components/UpgradesPage.js";

const RIFT_PATH = "Rift[0]";

// What each one does, in short: the game explains them over a page of its own each.
const GIVES = {
    "Trap Box Vacuum": "Traps are collected every 24 hours, their critters go to your chest.",
    "Infinite Stars": "Turns star signs into infinite ones: always on, without their drawbacks.",
    "Skill Mastery": "The levels all characters have in a skill together give bonuses.",
    "Eclipse Skulls": "Death Note skulls at 1,000,000,000 kills. Each gives 5% more damage.",
    "Stamp Mastery": "A daily chance for a Gilded Stamp, which makes a stamp upgrade 95% cheaper.",
    "Eldritch Artifact": "Sailing can find the Eldritch form of an artifact you have in its Ancient form.",
    "Vial Mastery": "Every maxed vial makes all vials stronger.",
    "Construct Mastery": "The levels of all buildings together give bonuses.",
    "Ruby Cards": "Cards go up to 5 stars.",
    "Killroy Prime": "Your best Killroy kills give all characters more damage.",
    "Sneak Mastery": "Restart the Ninja Castle on a harder floor for more Jade and Sneaking EXP.",
    "Cooking Mastery": "Meals get a mastery, and ribbons go 5 ranks higher.",
    "Celestial Skulls": "Tasks for each monster give its Celestial Skull in the Death Note.",
    "Rift Guy": "Nothing more to unlock after him yet.",
};
// The rift levels an unlock takes: five each, but Cooking Mastery comes a level early (checked in game 146).
const needOf = (index) => (index === 11 ? 59 : 5 * (index + 1));

const readUnlocks = async () => {
    const raw = toIndexedArray((await readCList("RiftStuff[1]")) ?? []);
    return Array.from({ length: Math.floor(raw.length / 5) }, (_, index) => ({
        index,
        name: cleanName(raw[5 * index + 2], `Unlock ${index + 1}`),
        need: needOf(index),
    }));
};

const read = async (ctx) => {
    const [level, unlocks] = await Promise.all([gga(RIFT_PATH), readUnlocks()]);
    const opened = openedBy(ctx, { id: "level", path: RIFT_PATH, needOf: ({ need }) => need });
    return [
        {
            id: "count",
            small: true,
            things: [
                {
                    id: "level",
                    name: "Levels completed",
                    picture: "town:RiftRock",
                    note: (n) => n.toLocaleString("en-US"),
                    fields: [{ label: "Levels", path: RIFT_PATH, value: toInt(level, { min: 0 }) }],
                },
            ],
        },
        {
            id: "unlocks",
            label: "Unlocks",
            columns: [7, 5, 4],
            flip: {
                on: "Unlock all",
                did: "unlocked",
                off: { label: "Lock all", verb: "Lock" },
                write: opened.write,
            },
            things: unlocks.map(({ index, name, need }) => ({
                id: String(index),
                name,
                picture: `rift-bonus:${index}`,
                need,
                note: () => `Level ${need}`,
                lines: [GIVES[name] ?? "", `From rift level ${need}.`].filter(Boolean),
                search: GIVES[name],
                on: opened.on(need),
            })),
        },
    ];
};

export default definePage({
    id: "w4.rift",
    world: 4,
    system: "Rift",
    description: "Rift levels completed and what they unlock.",
    keywords: ["Rift level"],
    lines: async () => (await readUnlocks()).map(({ name }) => [name, GIVES[name] ?? ""]),
    component: () =>
        UpgradesPage({
            title: "Rift",
            description: "How far the account is in the Rift, and what that unlocks.",
            what: "Unlock",
            word: (n) => (n === 1 ? "unlock" : "unlocks"),
            read,
        }),
});

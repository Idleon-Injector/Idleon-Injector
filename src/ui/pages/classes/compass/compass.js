/**
 * Classes - Compass (Wind Walker)
 *
 * The Compass's paths as tabs (Elemental, Fighter, Survival, Nomadic, Abominations), each upgrade its picture, with the
 * dust that buys them all as small tiles over the open one; then the medallions, by world (UpgradesPage).
 *
 * Data sources:
 *   gga.Compass[0][n]               - Compass upgrade n's level (cList.CompassUpg: [0] name, [4] max level, 999999 for
 *                                     none, [10] its path, [11] its line; abominations past the last real one say
 *                                     "Titan_doesnt_exist")
 *   Windwalker("CompassBonus")      - what an upgrade gives now
 *   gga.Compass[3]                  - the medallions the player has: monster ids, as the game pushes them when one is
 *                                     picked up; the medallion bonuses count them live (Compass[3].length)
 *   cList.RANDOlist[112]            - the monsters that drop a medallion, in the order the game's medallion screen shows
 *   cList.MapAFKtarget[m]           - the monster map m fights, for a medallion's world
 *   gga.MonsterDefinitionsGET.h[id] - the monster's name
 *   gga.OptionsListAccount[357-362] - dust: Stardust, Moondust, Solardust, Cooldust, Novadust, collected in all
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { gga, readCList, readGgaEntries } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { UpgradesPage } from "../../../components/views/account/components/UpgradesPage.js";
import {
    givesNow,
    readCompassPictures,
    readUpgrades,
    spentThings,
    upgradeThings,
} from "../../../components/views/account/masterclassParts.js";
import { cleanName, writeManyVerified } from "../../../components/views/account/accountShared.js";

const LEVELS = "Compass[0]";
// The paths in the game's order, by the number in an upgrade's [10].
const PATHS = [
    { id: "elemental", label: "Elemental", keywords: ["Pathfinder", "Elemental Path", "Stardust", "Novadust", "Dust"] },
    { id: "fighter", label: "Fighter", keywords: ["Fighter Path", "Tempest Damage"] },
    { id: "survival", label: "Survival", keywords: ["Survival Path", "Tempest Defence"] },
    { id: "nomadic", label: "Nomadic", keywords: ["Nomadic Path", "Moon of"] },
    { id: "abominations", label: "Abominations", keywords: ["Abomination Slayer"] },
];
const TABS = [...PATHS, { id: "medallions", label: "Medallions", keywords: ["Medallion", "Tempest Medallions"] }];

/** Every path's upgrades, the list read once: [{ path, upgrades }]. */
const readPaths = async () => {
    const definitions = readCList("CompassUpg");
    const share = () => definitions;
    return Promise.all(
        PATHS.map(async (path, p) => ({
            path,
            upgrades: await readUpgrades({ definitions: "CompassUpg", only: (def) => Number(def[10]) === p, share }),
        }))
    );
};

const DUST = [
    { name: "Stardust", option: 357, picture: "dust:0_x1" },
    { name: "Moondust", option: 358, picture: "dust:1_x1" },
    { name: "Solardust", option: 359, picture: "dust:2_x1" },
    { name: "Cooldust", option: 360, picture: "dust:3_x1" },
    { name: "Novadust", option: 361, picture: "dust:4_x1" },
    { name: "Collected", full: "Dust collected", option: 362, picture: "class:29" },
];

const MEDALLIONS = "Compass[3]";

// A medallion's world (null: a boss or an event, which no world holds). The game's list runs world by world, each
// closed by its world's crystal (Crystal0 for World 1); after the last crystal, a world named in the id (mini3a,
// ChestA1, the game's "Bronze Chest (W1)"), else the world of a map that fights it (50 maps a world).
const worldsOf = (ids, mapTargets) => {
    const lastCrystal = ids.reduce((last, id, i) => (/^Crystal\d+$/.test(id) ? i : last), -1);
    let crystals = 0;
    return ids.map((id, i) => {
        if (i <= lastCrystal) return 1 + (/^Crystal\d+$/.test(id) ? crystals++ : crystals);
        const named = /^(?:w|mini|Chest[A-Z])(\d)/.exec(id);
        if (named) return Number(named[1]);
        const map = mapTargets.indexOf(id);
        return map >= 0 ? Math.floor(map / 50) + 1 : null;
    });
};

const readMedallions = async () => {
    const [rawList, rawTargets] = await Promise.all([
        gga("CustomLists.h.RANDOlist[112]"),
        gga("CustomLists.h.MapAFKtarget"),
    ]);
    const ids = toIndexedArray(rawList ?? []).map(String);
    const worlds = worldsOf(ids, toIndexedArray(rawTargets ?? []).map(String));
    const monsters = ids.length ? await readGgaEntries("MonsterDefinitionsGET.h", ids, ["Name"]) : {};
    // The game's chests say their world ("Bronze_Chest(W1)"); here the heading says it.
    const nameOf = (id) => cleanName(monsters[id]?.Name ?? monsters[id]?.h?.Name ?? id, id).replace(/\s*\(W\d+\)$/, "");
    return ids.map((id, i) => ({ id, name: nameOf(id), world: worlds[i] }));
};

// Every change starts from the list the game holds then and is refused if the game added one since (a medallion picked up
// meanwhile), so nothing it added is written over.
const owned = van.state([]);
const readOwned = async () => {
    const raw = await gga(MEDALLIONS);
    if (raw === null || raw === undefined) throw new Error("Couldn't read the medallions. Refresh.");
    return { raw, held: toIndexedArray(raw).map(String) };
};
const change = async (ids, on) => {
    const { raw, held } = await readOwned();
    const next = on ? [...held, ...ids.filter((id) => !held.includes(id))] : held.filter((id) => !ids.includes(id));
    if (next.length !== held.length) await writeManyVerified([{ path: MEDALLIONS, value: next, expect: raw }]);
    owned.val = next;
};

const medallionGroups = async () => {
    const [medallions, { held }] = await Promise.all([readMedallions(), readOwned()]);
    owned.val = held;
    return [...new Set(medallions.map(({ world }) => world))]
        .sort((a, b) => (a ?? Infinity) - (b ?? Infinity))
        .map((world) => {
            const own = medallions.filter((medal) => medal.world === world);
            return {
                id: `medallions-${world}`,
                tab: "medallions",
                label: world ? `World ${world}` : "Bosses and events",
                pick: world ? `World ${world}` : "Bosses",
                job: { id: "medallions", label: "All", each: true },
                word: (n) => (n === 1 ? "medallion" : "medallions"),
                note: () => `${own.filter(({ id }) => owned.val.includes(id)).length} / ${own.length}`,
                flip: {
                    on: "Unlock all",
                    off: "Lock all",
                    did: "owned",
                    write: (things, on) =>
                        change(
                            things.map(({ medal }) => medal),
                            on
                        ).then(() => things),
                },
                things: own.map(({ id, name }) => ({
                    id: `medallion-${id}`,
                    medal: id,
                    name,
                    picture: `mob:${id}`,
                    // The chests' monsters have none: the picture of the Compass's own medallions.
                    instead: "compass:5",
                    on: {
                        label: "Owned",
                        off: "Not owned",
                        value: held.includes(id),
                        write: (on) => change([id], on),
                    },
                })),
            };
        });
};

const read = async () => {
    const [paths, levels, pictureOf, dust, medallions] = await Promise.all([
        readPaths(),
        gga(LEVELS),
        readCompassPictures(),
        spentThings(DUST),
        medallionGroups(),
    ]);
    return [
        {
            id: "dust",
            tab: PATHS.map(({ id }) => id),
            small: true,
            pick: "Dust",
            word: () => "kinds of dust",
            sets: [{ field: null, label: "Amount" }],
            things: dust,
        },
        ...paths.map(({ path, upgrades }) => ({
            id: path.id,
            tab: path.id,
            pick: path.label,
            sets: [{ field: null, label: "Level", typed: true }],
            things: upgradeThings({
                upgrades,
                levels,
                levelsPath: LEVELS,
                pictureOf: (n) => `compass:${pictureOf(n)}`,
            }),
        })),
        ...medallions,
    ];
};

// Its lines, for the menu's search, each with its tab: a hit opens there.
const lines = async () => {
    const [paths, medallions] = await Promise.all([readPaths(), readMedallions()]);
    return [
        ...DUST.map(({ name }) => [name, "", PATHS[0].id]),
        ...paths.flatMap(({ path, upgrades }) => upgrades.map(({ name, bonus }) => [name, bonus, path.id])),
        ...medallions.map(({ name }) => [name, "", "medallions"]),
    ];
};

export default definePage({
    id: "classes.compass",
    world: "classes",
    system: "Compass",
    description: "The Wind Walker's Compass upgrades, dust and medallions.",
    keywords: ["Wind Walker", "Windwalker", "Tempest", "Masterclass"],
    tabs: TABS,
    lines,
    component: () =>
        UpgradesPage({
            title: "Compass",
            page: "classes.compass",
            description: "The Wind Walker's Compass upgrades, dust and medallions.",
            tabs: TABS.map(({ id, label }) => ({ id, label })),
            word: (n) => (n === 1 ? "upgrade" : "upgrades"),
            read,
            gives: async () =>
                givesNow({
                    upgrades: (await readPaths()).flatMap(({ upgrades }) => upgrades),
                    levelsPath: LEVELS,
                    namespace: "windwalker",
                    name: "CompassBonus",
                }),
            automation: { page: "automation.masterclasses", tab: "compass" },
        }),
});

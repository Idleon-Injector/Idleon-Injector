/**
 * Classes - Grimoire (Death Bringer)
 *
 * The Grimoire's upgrades as pictures, with the bones that buy them and AFK Bones as small tiles over them
 * (UpgradesPage). The Grimoire automation is in the Automation section, linked beside the title.
 *
 * Data sources:
 *   gga.Grimoire[n]                - Grimoire upgrade n's level (cList.GrimoireUpg: [0] name, [4] max level, 999999 for
 *                                    none, [9] its line; "Ripped Page" rows are pages still to come)
 *   Summoning("GrimoireUpgBonus")  - what an upgrade gives now
 *   gga.DNSM.h.GrimoireTotLV       - the game's sum of the levels, emptied after a save so the game counts again
 *   gga.OptionsListAccount[329-333] - bones: collected in all, Femur, Ribcage, Cranium, Bovinae
 *   gga.OptionsListAccount[367]    - AFK Bones unlocked (1)
 */
import { definePage } from "../../../menu/menuModel.js";
import { deleteGga, gga } from "../../../services/api.js";
import { UpgradesPage } from "../../../components/views/account/components/UpgradesPage.js";
import { givesNow, readUpgrades, spentThings, upgradeThings } from "../../../components/views/account/masterclassParts.js";
import { toNum } from "../../../components/views/account/accountShared.js";

const BONES = [
    { name: "Femur", option: 330, picture: "bone:0_x1" },
    { name: "Ribcage", option: 331, picture: "bone:1_x1" },
    { name: "Cranium", option: 332, picture: "bone:2_x1" },
    { name: "Bovinae", option: 333, picture: "bone:3_x1" },
    { name: "Bones collected", option: 329, picture: "bone:0_x1" },
];
const AFK_BONES = 367;

const upgradesNow = () => readUpgrades({ definitions: "GrimoireUpg" });

const read = async () => {
    const [upgrades, levels, bones, afk] = await Promise.all([
        upgradesNow(),
        gga("Grimoire"),
        spentThings(BONES),
        gga(`OptionsListAccount[${AFK_BONES}]`),
    ]);
    return [
        {
            id: "bones",
            small: true,
            pick: "Bones",
            word: (n) => (n === 1 ? "line of bones" : "lines of bones"),
            sets: [{ field: null, label: "Amount" }],
            things: [
                ...bones,
                {
                    id: "afk",
                    name: "AFK Bones",
                    picture: "bone:2_x1",
                    on: {
                        label: "Unlocked",
                        off: "Locked",
                        path: `OptionsListAccount[${AFK_BONES}]`,
                        value: Boolean(toNum(afk, 0)),
                    },
                    note: (on) => (on ? "Unlocked" : "Locked"),
                },
            ],
        },
        {
            id: "upgrades",
            label: "Upgrades",
            things: upgradeThings({
                upgrades,
                levels,
                levelsPath: "Grimoire",
                pictureOf: (n) => `grimoire:${n}`,
            }),
            // The game counts the levels again once its sum is gone.
            after: () => deleteGga("DNSM.h.GrimoireTotLV"),
        },
    ];
};

export default definePage({
    id: "classes.grimoire",
    world: "classes",
    system: "Grimoire",
    description: "The Death Bringer's Grimoire upgrades and bones.",
    keywords: ["Deathbringer", "Death Bringer", "Masterclass", "Wraith", "Grimoire upgrades", "Bone currency"],
    // Its lines, for the menu's search.
    lines: async () => [
        ...[...BONES.map(({ name }) => name), "AFK Bones"].map((name) => [name]),
        ...(await upgradesNow()).map(({ name, bonus }) => [name, bonus]),
    ],
    component: () =>
        UpgradesPage({
            title: "Grimoire",
            description: "The Death Bringer's Grimoire upgrades and bones.",
            word: (n) => (n === 1 ? "upgrade" : "upgrades"),
            read,
            gives: async () =>
                givesNow({
                    upgrades: await upgradesNow(),
                    levelsPath: "Grimoire",
                    namespace: "summoning",
                    name: "GrimoireUpgBonus",
                }),
            automation: { page: "automation.masterclasses", tab: "grimoire" },
        }),
});

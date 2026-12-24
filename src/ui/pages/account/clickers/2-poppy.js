/**
 * W2 - Poppy Tab
 *
 * Reads/writes OptionsListAccount 267-304 for Poppy and the Tar Pit, as their screens in the game show them. The game's
 * two places are tabs, each with what it has on a line of its own and its upgrades under it, four to a line as in the
 * game. Poppy's shiny fish and her Spirals (what her reset points buy) are groups of their own.
 */

import { definePage } from "../../../menu/menuModel.js";
import { readComputed, readComputedMany } from "../../../services/api.js";
import { bonusText } from "../../../components/views/account/accountShared.js";
import { amountText, ClickerPage } from "../../../components/views/account/components/ClickerPage.js";

const POPPY_VALUES = [
    { index: 267, label: "Bluefin Fish", picture: "clicker:Bluefin", live: true, formatted: true },
    {
        index: 280,
        label: "Lifetime Bluefin",
        search: "Lifetime Bluefin Caught",
        picture: "clicker:BluefinCaught",
        live: true,
        formatted: true,
    },
    { index: 290, label: "Reset Points", picture: "clicker:ResetPoints", formatted: true },
    { index: 289, label: "Shiny Progress", search: "Shiny Progress Bar", picture: "clicker:ShinyBar", float: true },
];
const POPPY_UPGRADES = [
    { index: 268, label: "Tasty Fishbait" },
    { index: 269, label: "Quick Reeling" },
    { index: 270, label: "Shiny Lure" },
    { index: 271, label: "Bonuses from Poppy", search: "Poppy Permanent Bonus" },
    { index: 272, label: "Fishy Discount" },
    { index: 273, label: "Juicy Worm" },
    { index: 274, label: "Fisheroo Reset" },
    { index: 275, label: "Fishing Buddy" },
    { index: 276, label: "Lightning Quickness" },
    { index: 277, label: "Fisheroo Investing" },
    { index: 278, label: "Multihook Fishing" },
    { index: 279, label: "Greatest Catch" },
].map((field, i) => ({ ...field, picture: `clicker:Poppy${i}` }));
// The game draws the shiny fish and names none: the colours are Lumi's, read off Poppy's shiny fish row in the game
// (#159), in slot order. Their old name, "Shiny Fish Counter 3", still finds them.
const SHINY_FISH = [
    { index: 281, label: "Yellow Shiny Fish", search: "Shiny Fish Counter 1" },
    { index: 282, label: "Red Shiny Fish", search: "Shiny Fish Counter 2" },
    { index: 283, label: "Green Shiny Fish", search: "Shiny Fish Counter 3" },
    { index: 284, label: "Purple Shiny Fish", search: "Shiny Fish Counter 4" },
    { index: 285, label: "Silver Shiny Fish", search: "Shiny Fish Counter 5" },
    { index: 286, label: "Blue Shiny Fish", search: "Shiny Fish Counter 6" },
].map((field, i) => ({
    ...field,
    picture: `poppy:FishS${i}`,
    formatted: true,
}));
const SPIRALS = [
    { index: 291, label: "Spiral 1", search: "Spiral Upgrade 1" },
    { index: 292, label: "Spiral 2", search: "Spiral Upgrade 2" },
    { index: 293, label: "Spiral 3", search: "Spiral Upgrade 3" },
    { index: 294, label: "Spiral 4", search: "Spiral Upgrade 4" },
    { index: 295, label: "Spiral 5", search: "Spiral Upgrade 5" },
].map((field, i) => ({ ...field, picture: `poppy:Reset${i}` }));
// What each Spiral gives, as the game writes it.
const SPIRALS_GIVE =
    "{x_bluefin_fish_caught|{x_shiny_fishing_speed_and_luck|All_upgrades_are_{x_cheaper|Other_Reset_bonuses_are_{x_higher|{x_Tartar_fish_caught";

const TAR_PIT_VALUES = [{ index: 296, label: "Tartar Fish", picture: "clicker:Tartar", live: true, formatted: true }];
const TAR_PIT_UPGRADES = [
    { index: 297, label: "Super Yummy Bait" },
    { index: 298, label: "Bonus Catching" },
    { index: 299, label: "Bluefin Frenzy" },
    { index: 300, label: "Fishy Reductions" },
    { index: 301, label: "Super Tarbait" },
    { index: 302, label: "Tarrific Resets" },
    { index: 303, label: "Mongo Multipliers" },
    { index: 304, label: "King Worm" },
].map((field, i) => ({ ...field, picture: `clicker:TarPit${i}` }));

const upgrades = (fields, size) => ({
    id: "upgrades",
    label: "Upgrades",
    word: (n) => (n === 1 ? "upgrade" : "upgrades"),
    fields,
    amount: "Level",
    columns: 4,
    size,
    tall: 90,
});

/** Each read on its own: one the game can't answer leaves only its own lines out. */
const gives = async () => {
    const lines = (key, first) =>
        readComputed("automation", key).then(({ upgrades: all }) => all.map(({ id, bonus }) => [first + id, bonus]));
    // The game's own multiplier for each, in its words; without it the words alone.
    const multipliers = (name, fields, textOf) =>
        readComputedMany(
            "summoning",
            name,
            fields.map((_, i) => [i, 0])
        )
            .catch(() => [])
            .then((read) =>
                fields.map(({ index }, i) => [
                    index,
                    bonusText(textOf(i), read[i]?.ok ? amountText(read[i].value) : null),
                ])
            );
    const read = await Promise.allSettled([
        lines("poppy", 268),
        lines("tarpit", 297),
        multipliers("RooShinyMulti", SHINY_FISH, () => "{x_Bluefin_Fish_caught"),
        multipliers("RooRESETbon", SPIRALS, (i) => SPIRALS_GIVE.split("|")[i]),
    ]);
    return read.flatMap((part) => part.value ?? []);
};

const PoppyTab = () =>
    ClickerPage({
        title: "Poppy",
        name: "Kangaroo",
        automation: { page: "automation.clickers", tab: "poppy" },
        description: "Poppy the kangaroo's fish, upgrades and Tar Pit.",
        tabs: [
            {
                id: "poppy",
                label: "Poppy",
                values: POPPY_VALUES,
                parts: [
                    upgrades(POPPY_UPGRADES, [84, 33]),
                    {
                        id: "shiny-fish",
                        label: "Shiny Fish",
                        word: () => "shiny fish",
                        fields: SHINY_FISH,
                        amount: "Caught",
                        columns: 6,
                        narrow: 3,
                        size: [22, 22],
                        tall: 66,
                    },
                    {
                        id: "spirals",
                        label: "Spirals",
                        word: (n) => (n === 1 ? "Spiral" : "Spirals"),
                        fields: SPIRALS,
                        amount: "Level",
                        columns: 5,
                        narrow: 3,
                        size: [46, 40],
                        tall: 80,
                    },
                ],
            },
            {
                id: "tar-pit",
                label: "Tar Pit",
                values: TAR_PIT_VALUES,
                parts: [upgrades(TAR_PIT_UPGRADES, [84, 40])],
            },
        ],
        gives,
    });

export default definePage({
    id: "account.poppy",
    world: "account",
    system: "Clickers",
    tab: "Poppy",
    description: "Poppy the kangaroo's fishing upgrades, Tar Pit and Spirals.",
    keywords: ["Kangaroo", "Poppy", "Clicker", "Tar Pit", "Spiral", "Bluefin", "Megafish"],
    component: PoppyTab,
});

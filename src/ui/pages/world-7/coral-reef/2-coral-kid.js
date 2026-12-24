/**
 * World 7 - Coral Reef: Coral Kid
 *
 * His six upgrades and the six of his Singularity Mode, in the game's order (Spelunky[25]: their texts), each with its
 * level (OptionsListAccount[427 + n] and [616 + n]). The game asks two options whether he is unlocked, so they go together.
 */
import { definePage } from "../../../menu/menuModel.js";
import { readCList, readComputed, readComputedMany, readGgaEntries } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { UpgradesPage, upgradeWords } from "../../../components/views/account/components/UpgradesPage.js";
import { bonusText, toInt, writeManyVerified } from "../../../components/views/account/accountShared.js";

const UNLOCKS = [426, 433];
// The game gives them no names and no pictures: each is named by what it gives and shows the thing it is about.
const UPGRADES = [
    { option: 427, name: "Divinity EXP", picture: "god:0" },
    { option: 428, name: "Max Blessing LV", picture: "god:1" },
    { option: 429, name: "God Rank Class EXP", picture: "page:ClassSwap" },
    { option: 430, name: "Minor Link Bonuses", picture: "god:2" },
    { option: 431, name: "Divinity PTS", picture: "god:3" },
    { option: 432, name: "Daily Coral", picture: "reef:z1" },
];
const SINGULARITY = [
    { option: 616, name: "Transmute", picture: "god:4" },
    { option: 617, name: "Transmute Value", picture: "god:5" },
    { option: 618, name: "Singular Divinity EXP", picture: "god:6" },
    { option: 619, name: "Time Elapsed", picture: "item:Timecandy5" },
    { option: 620, name: "Lumi Gain", picture: "page:LumiJel" },
    { option: 621, name: "God Rank DMG", picture: "god:7" },
];
const ALL = [...UPGRADES, ...SINGULARITY];

const read = async () => {
    const [options, texts] = await Promise.all([
        readGgaEntries("OptionsListAccount", [...UNLOCKS, ...ALL.map(({ option }) => option)].map(String)),
        readCList("Spelunky[25]"),
    ]);
    const said = toIndexedArray(texts ?? []);
    const thingOf = (upgrade) => ({
        id: String(upgrade.option),
        name: upgrade.name,
        picture: upgrade.picture,
        words: upgradeWords(said[ALL.indexOf(upgrade)]),
        fields: [{ path: `OptionsListAccount[${upgrade.option}]`, value: toInt(options[upgrade.option], { min: 0 }) }],
    });
    const word = (n) => (n === 1 ? "upgrade" : "upgrades");
    return [
        {
            id: "kid",
            small: true,
            things: [
                {
                    id: "unlock",
                    name: "Coral Kid",
                    picture: "town:CoralBoi",
                    note: (on) => (on ? "Unlocked" : "Locked"),
                    on: {
                        label: "Unlocked",
                        off: "Locked",
                        value: UNLOCKS.every((option) => Number(options[option] ?? 0) === 1),
                        write: (on) =>
                            writeManyVerified(
                                UNLOCKS.map((option) => ({ path: `OptionsListAccount[${option}]`, value: on ? 1 : 0 }))
                            ),
                    },
                },
            ],
        },
        { id: "upgrades", label: "Upgrades", columns: [6, 3], word, things: UPGRADES.map(thingOf) },
        {
            id: "singularity",
            label: "Singularity",
            columns: [6, 3],
            word: (n) => `singularity ${word(n)}`,
            things: SINGULARITY.map(thingOf),
        },
    ];
};

// What each gives, worked out by the game; Time Elapsed says how much of the hours count in a number of its own.
const TIME_ELAPSED = 9;
const gives = async () => {
    const [texts, bonuses, hours] = await Promise.all([
        readCList("Spelunky[25]"),
        readComputedMany(
            "thingies",
            "CoralKidUpgBonus",
            ALL.map((_, i) => [i, 0])
        ),
        readComputed("menagerie", "CK_NonDivHourTime", [0, 0]),
    ]);
    const said = toIndexedArray(texts ?? []);
    return ALL.map(({ option }, i) => {
        const text = String(said[i] ?? "");
        const own = i === TIME_ELAPSED ? text.replace("$", String(Math.floor(100 * Number(hours)))) : text;
        return bonuses[i]?.ok ? [String(option), upgradeWords(own, () => Number(bonuses[i].value)).now(1)] : null;
    }).filter(Boolean);
};

// Its lines, for the menu's search.
const lines = async () => {
    const said = toIndexedArray((await readCList("Spelunky[25]")) ?? []);
    return ALL.map(({ name }, i) => [name, bonusText(said[i])]);
};

export default definePage({
    id: "w7.coralreef.coralkid",
    world: 7,
    system: "Coral Reef",
    tab: "Coral Kid",
    description: "Coral Kid unlocks and upgrade levels.",
    keywords: ["Coral Kid", "Singularity"],
    lines,
    component: () =>
        UpgradesPage({
            title: "Coral Kid",
            description: "Coral Kid's unlock and his upgrade levels.",
            word: (n) => (n === 1 ? "upgrade" : "upgrades"),
            read,
            gives,
        }),
});

/**
 * W6 - Summoning
 *
 * One page, the game's summoning screens as its tabs: Upgrades (the board, a group per essence colour), Essence and
 * Battles, each thing a picture. The summoning automation is its own page in the Automation section
 * (automation/summoning).
 *
 * Data sources:
 *   gga.Summon[0][n]               - board upgrade n's level (cList.SummonUPG: [2] colour, [3] name, [8] max level, 9999
 *                                    for none, [11] bonus)
 *   gga.Summon[2][c]               - essence of colour c (White to Teal)
 *   gga.OptionsListAccount[319]    - Endless Summoning wins
 *   gga.Summon[1]                  - the opponents beaten, by id (cList.SummonEnemies: [0] id, [4] name, [5] the bonus
 *                                    slot a win adds to, [6] the bonuses' words, [8] the ladder's step)
 *   gga.DNSM.h.SummWinBonus        - the game's cache of the win bonuses, cleared after a save so it rebuilds at once
 *
 * Pictures: SumUpgIc<n>, SummC<c + 1>, and each opponent as the monster it is.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { deleteGga, gga, readCList } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { UpgradesPage, upgradeWords } from "../../../components/views/account/components/UpgradesPage.js";
import {
    bonusText,
    cleanName,
    linesOf,
    toInt,
    toNum,
    writeVerified,
} from "../../../components/views/account/accountShared.js";

const { span } = van.tags;

// The game's essence colours, in Summon[2] order (also the board's colour numbers and summoningSaving's order).
const COLOURS = ["White", "Green", "Yellow", "Blue", "Purple", "Red", "Cyan", "Teal"];
const NO_MAX = 9999;

const listOf = async (asked) => toIndexedArray((await asked) ?? []);
const word = (one, many) => (n) => (n === 1 ? one : many);

const ENDLESS_PATH = "OptionsListAccount[319]";
const WON_PATH = "Summon[1]";
// The game keeps the win bonuses in a scratch cache that it rebuilds only after a real win's chest, or on a fresh start.
// After a save here it goes, so the game works the bonuses out again from the new wins at once.
const WIN_BONUS_CACHE = "DNSM.h.SummWinBonus";
// The opponents of each colour, in the game's ladder (cList.SummonEnemies[8], easiest first): the first 9 are White's,
// the next 15 Green's, and so on.
const COLOUR_SIZES = [9, 15, 11, 14, 13, 13, 14, 18];
// The list's opponents that aren't on the colour ladder: the Rift and stone trials, the bosses and the gambits.
const OFF_LADDER = /^(rift|Crystal|mini|Boss|baba)|^slimeB$/;
// A win the game saves under another id.
const WON_AS = { poopD: ["poopD", "poopSmall"] };

// The opponents in the order they are fought.
const opponentsOf = (rawEnemies) => {
    const columns = toIndexedArray(rawEnemies ?? []).map((raw) => toIndexedArray(raw ?? []));
    const [ids = [], names = [], bonusSlots = [], bonuses = [], ladder = []] = [0, 4, 5, 6, 8].map(
        (column) => columns[column]
    );
    return ids
        .map((id, i) => ({
            id: String(id ?? ""),
            raw: String(names[i] ?? ""),
            name: cleanName(names[i]),
            // The game's bonus for a win ("<x_Total_DMG"): "<x" is its multiplier's mark.
            bonus: bonusText(String(bonuses[toInt(bonusSlots[i], { min: 1 }) - 1] ?? "").replace(/^</, "}")),
            step: Number(ladder[i]),
            i,
        }))
        .filter((opponent) => opponent.id && opponent.raw && opponent.raw !== "_" && Number.isFinite(opponent.step))
        .filter((opponent) => !OFF_LADDER.test(opponent.id))
        .sort((a, b) => a.step - b.step || a.i - b.i);
};

const TABS = [
    {
        id: "upgrades",
        label: "Upgrades",
        all: "All",
        keywords: ["Summoning Upgrades", "Board", "Familiar"],
    },
    { id: "essence", label: "Essence", keywords: ["Summoning Essence"] },
    {
        id: "battles",
        label: "Battles",
        all: "All",
        keywords: ["Rounds", "Endless", "Summoning Battles", "Opponents", "Win bonuses"],
    },
];

// ---- What each tab has -------------------------------------------------------------------------------------------

const upgradesOf = (levels, info) => {
    const upgrades = info
        .map((raw, n) => ({ n, def: toIndexedArray(raw ?? []) }))
        .filter(({ def }) => String(def[3] ?? "").trim())
        .map(({ n, def }) => {
            const max = toInt(def[8], { min: 0 });
            return {
                id: `upgrade-${n}`,
                colour: toInt(def[2], { min: 0 }),
                name: cleanName(def[3]),
                picture: `summon-upgrade:${n}`,
                words: upgradeWords(def[11]),
                fields: [
                    {
                        path: `Summon[0][${n}]`,
                        value: toInt(levels[n], { min: 0 }),
                        max: max && max < NO_MAX ? max : null,
                    },
                ],
            };
        });
    return COLOURS.map((label, c) => ({
        id: `upgrades-${c}`,
        tab: "upgrades",
        label,
        picture: `essence:${c + 1}`,
        word: word("upgrade", "upgrades"),
        things: upgrades.filter(({ colour }) => colour === c),
    }));
};

const essenceOf = (amounts) => ({
    id: "essence",
    tab: "essence",
    large: true,
    columns: [4],
    word: word("essence", "essences"),
    things: COLOURS.map((colour, c) => ({
        id: `essence-${c}`,
        name: `${colour} Essence`,
        picture: `essence:${c + 1}`,
        fields: [{ label: "Amount", path: `Summon[2][${c}]`, value: Math.max(0, toNum(amounts[c], 0)), running: true }],
    })),
});

// The wins are one list in the game: each save starts from the one the game holds now.
const saveWins = async (opponents, on) => {
    const now = await listOf(gga(WON_PATH));
    const next = opponents.reduce((held, { id }) => {
        const saved = WON_AS[id] ?? [id];
        if (!on) return held.filter((each) => !saved.includes(each));
        return held.some((each) => saved.includes(each)) ? held : [...held, id];
    }, now);
    await writeVerified(WON_PATH, next);
    await deleteGga(WIN_BONUS_CACHE);
};

const battlesOf = (endless, won, opponents) => {
    const things = opponents.map((opponent) => {
        const id = `opponent-${opponent.id}`;
        return {
            id,
            // "Pablo and his Plump Piggies": who he fights with is said once he is pressed.
            name: opponent.name.split(" and ")[0],
            full: opponent.name,
            opponent,
            picture: `mob:${opponent.id}`,
            lines: [opponent.bonus],
            search: opponent.bonus,
            note: (won) => span(opponent.bonus, span({ class: "press-state" }, won ? " · Won" : " · Not won")),
            on: {
                label: "Won",
                off: "Not won",
                path: WON_PATH,
                value: (WON_AS[opponent.id] ?? [opponent.id]).some((saved) => won.includes(saved)),
                write: (on) => saveWins([opponent], on),
            },
        };
    });
    let first = 0;
    return [
        {
            id: "endless",
            tab: "battles",
            small: true,
            things: [
                {
                    id: "endless",
                    name: "Endless wins",
                    picture: "summon-unit:0",
                    note: (wins) => wins.toLocaleString("en-US"),
                    fields: [
                        {
                            label: "Wins",
                            path: ENDLESS_PATH,
                            value: toInt(endless, { min: 0 }),
                            // The game's win bonuses follow the new count at once.
                            write: async (next) => {
                                await writeVerified(ENDLESS_PATH, next);
                                await deleteGga(WIN_BONUS_CACHE);
                                return next;
                            },
                        },
                    ],
                },
            ],
        },
        ...COLOURS.map((label, c) => ({
            id: `battles-${c}`,
            tab: "battles",
            label,
            picture: `essence:${c + 1}`,
            word: word("opponent", "opponents"),
            things: things.slice(first, (first += COLOUR_SIZES[c])),
            flip: {
                on: "Win all",
                did: "won",
                write: (own, on) =>
                    saveWins(
                        own.map(({ opponent }) => opponent),
                        on
                    ),
            },
        })),
    ];
};

// ---- The page ----------------------------------------------------------------------------------------------------

const SummoningPage = () =>
    UpgradesPage({
        title: "Summoning",
        automation: { page: "automation.summoning" },
        description: "The board's upgrades, essence and battles.",
        page: "w6.summoning",
        tabs: TABS,
        word: word("upgrade", "upgrades"),
        read: async () => {
            const [levels, info, amounts, endless, won, enemies] = await Promise.all([
                listOf(gga("Summon[0]")),
                listOf(readCList("SummonUPG")),
                listOf(gga("Summon[2]")),
                gga(ENDLESS_PATH),
                listOf(gga(WON_PATH)),
                readCList("SummonEnemies"),
            ]);
            return [...upgradesOf(levels, info), essenceOf(amounts), ...battlesOf(endless, won, opponentsOf(enemies))];
        },
    });

// Its lines, for the menu's search.
const lines = async () => {
    const [upgrades, enemies] = await Promise.all([readCList("SummonUPG"), readCList("SummonEnemies")]);
    return [
        ...linesOf(upgrades, (upgrade) => [cleanName(upgrade[3]), bonusText(upgrade[11]), "upgrades"]),
        ...opponentsOf(enemies).map(({ name, bonus }) => [name, bonus, "battles"]),
    ];
};

export default definePage({
    id: "w6.summoning",
    world: 6,
    system: "Summoning",
    description: "The board's upgrades, essence and battles.",
    // Each tab is found by its own name and words (tabs), and opens there.
    tabs: TABS,
    lines,
    component: SummoningPage,
});

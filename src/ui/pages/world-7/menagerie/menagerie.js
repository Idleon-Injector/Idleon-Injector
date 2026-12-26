/**
 * World 7 - Menagerie
 *
 * gga.Menagerie: [0] what it has and the side jellies' numbers, [1][n] how often mission n was done, [2][n] unlock n, [3][n]
 * boost n, [4][c] what was deposited in cave c for the Red Jellyfish. The lists grow with the game: missions
 * Research[52][n], unlocks Research[56][n], boosts Research[57][n] and what a level of each gives Research[58][n].
 *
 * Pictures (the game's "Mena" files): mission n is IconY<n>, unlock n IconO<n>, boost n IconP<n>, and the side jellies
 * Jelly1 to Jelly6 in their order here. A cave's deposits have its way in (cave "Door<c>").
 */
import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { gga, readCList, readComputed, readComputedMany } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { UpgradesPage, upgradeWords } from "../../../components/views/account/components/UpgradesPage.js";
import { bonusText, cleanName, largeFormatter } from "../../../components/views/account/accountShared.js";
import { BOOSTS, MISSIONS, shortName, UNLOCKS } from "../../../components/views/account/menagerieWords.js";

const { span } = van.tags;

const TABS = [
    { id: "overview", label: "Overview", keywords: ["Lumi balance", "Shell EXP", "Shell rank"] },
    { id: "unlocks", label: "Unlocks", keywords: ["Menagerie Unlocks"] },
    { id: "upgrades", label: "Boosts", keywords: ["Menagerie Boosts"] },
    { id: "missions", label: "Missions", keywords: ["Menagerie Missions"] },
    { id: "jellies", label: "Side jellies", keywords: ["Side Jellies", "Jellyfish"] },
];
// How many the game had of each at version 145: a shorter list has moved or gone.
const LEAST = { missions: 34, unlocks: 25, boosts: 25 };
// The slots the page writes to, by group: a save without them hasn't started its Menagerie.
const SLOTS = { 0: 16, 4: 14, 5: 9, 6: 17, 7: 17 };
// These two missions count in powers of ten.
const IN_POWERS = [20, 24];
// The wizard's boost gives seconds by a rule of its own.
const OWN_RULE = "Slow Roast Wiz";

const textOf = (raw) =>
    cleanName(raw)
        .replace(/\u819b/g, "")
        .replace(/@/g, " ")
        .replace(/\s+/g, " ")
        .trim();
/** An unlock's words, without a chance the game works out ("Mobs drop Omega Arcade Balls, 1 in $ chance"). */
const unlockText = (raw) => textOf(raw).replace(/,[^,]*\$[^,]*/, "");
const short = (n) => (n < 1e5 ? n.toLocaleString("en-US", { maximumFractionDigits: 2 }) : largeFormatter(n));
const listOf = async (asked) => toIndexedArray((await asked) ?? []);

const MenageriePage = () => {
    // Lumi per hour: undefined until the game said, null when it couldn't.
    const lumiRate = van.state(undefined);
    // By mission: [how far it is, its goal], null where the game didn't say.
    const progress = van.state([]);
    let missionTexts = [];

    const goalOf = (index) => {
        const goal = progress.val[index]?.[1];
        return goal === undefined ? null : `${IN_POWERS.includes(index) ? "10^" : ""}${short(goal)}`;
    };
    const missionWords = (index) => {
        const goal = goalOf(index);
        const text = textOf(missionTexts[index]);
        return goal === null ? bonusText(text) : text.replace(/[{$]/g, goal);
    };
    const missionAt = (index) => {
        const now = progress.val[index]?.[0];
        if (!progress.val.length) return "";
        if (now === undefined) return "The game didn't say how far it is.";
        return `Now at ${IN_POWERS.includes(index) ? "10^" : ""}${short(now)}`;
    };

    const read = async () => {
        const [rawMenagerie, green, missions, unlocks, boosts, gifts, caves] = await Promise.all([
            gga("Menagerie"),
            gga("Spelunk[17][28]"),
            listOf(readCList("Research[52]")),
            listOf(readCList("Research[56]")),
            listOf(readCList("Research[57]")),
            listOf(readCList("Research[58]")),
            listOf(readCList("Spelunky[6]")),
        ]);
        const menagerie = toIndexedArray(rawMenagerie ?? []).map(toIndexedArray);
        // Row i of a list saves to Menagerie[group][i], as the game reads it, so every one needs its slot.
        const slots = { ...SLOTS, 1: missions.length, 2: unlocks.length, 3: boosts.length };
        if (
            missions.length < LEAST.missions ||
            unlocks.length < LEAST.unlocks ||
            boosts.length < LEAST.boosts ||
            Object.entries(slots).some(([group, least]) => (menagerie[group]?.length ?? 0) < least)
        )
            throw new Error("The game's Menagerie isn't what the injector knows.");
        missionTexts = missions;

        const field = (group, index, more = {}) => ({
            path: `Menagerie[${group}][${index}]`,
            value: Math.max(0, Number(menagerie[group][index]) || 0),
            ...more,
        });
        const amount = (group, index, more) => field(group, index, { label: "Amount", running: true, ...more });
        const has = (id, name, picture, own, lines = []) => ({ id, name, picture, lines, fields: [own] });
        const jelly = (n, name, fields, lines = []) => ({
            id: `jelly-${n}`,
            name: `${name} Jellyfish`,
            picture: `menagerie:Jelly${n}`,
            lines,
            note: () => "",
            bare: () => false,
            search: fields.map(({ label }) => label).join(" "),
            fields: fields.map((each) => ({ key: each.path, ...each })),
        });
        const isCave = (cave) => Boolean(caves[cave]) && !/^Name\d*$/i.test(String(caves[cave]));
        const word = (one, many) => (n) => (n === 1 ? one : many);
        return [
            {
                id: "overview",
                tab: "overview",
                large: true,
                sets: [],
                things: [
                    has("lumi", "Lumi", "page:LumiJel", amount(0, 0), [
                        () => (typeof lumiRate.val !== "number" ? "" : `${short(lumiRate.val)} per hour`),
                    ]),
                    has("shell-exp", "Unspent Shell EXP", "reef:A1", amount(0, 1)),
                    has("shell-rank", "Shell Rank", "menagerie:IconP1", field(0, 2, { label: "Rank" })),
                ],
            },
            {
                id: "unlocks",
                tab: "unlocks",
                word: word("unlock", "unlocks"),
                flip: { on: "Unlock all", did: "unlocked" },
                things: unlocks.map((raw, i) => ({
                    id: `unlock-${i}`,
                    name: shortName(UNLOCKS, unlockText(raw)),
                    picture: `menagerie:IconO${i}`,
                    lines: [unlockText(raw)],
                    search: unlockText(raw),
                    on: {
                        label: "Unlocked",
                        off: "Locked",
                        path: `Menagerie[2][${i}]`,
                        value: Number(menagerie[2][i]) >= 1,
                    },
                })),
            },
            {
                id: "boosts",
                tab: "upgrades",
                word: word("boost", "boosts"),
                things: boosts.map((raw, i) => ({
                    id: `boost-${i}`,
                    name: shortName(BOOSTS, textOf(raw)),
                    picture: `menagerie:IconP${i}`,
                    words: upgradeWords(
                        textOf(raw),
                        textOf(raw).includes(OWN_RULE) ? undefined : (level) => level * Number(gifts[i])
                    ),
                    fields: [field(3, i)],
                })),
            },
            {
                id: "missions",
                tab: "missions",
                word: word("mission", "missions"),
                things: missions.map((raw, i) => ({
                    id: `mission-${i}`,
                    name: shortName(MISSIONS, textOf(raw)),
                    picture: `menagerie:IconY${i}`,
                    lines: [() => missionWords(i), () => missionAt(i)],
                    search: textOf(raw),
                    note: (done) => `Done ${done.toLocaleString("en-US")}×`,
                    fields: [field(1, i, { label: "Done" })],
                })),
            },
            {
                id: "jellies",
                tab: "jellies",
                sets: [],
                large: true,
                columns: [6, 3],
                things: [
                    jelly(1, "Pink", [field(0, 3, { label: "Shells bought" }), field(0, 4, { label: "Lumi bonus" })]),
                    jelly(2, "Blue", [amount(0, 5, { label: "Ladles in" })]),
                    jelly(
                        3,
                        "Red",
                        [field(0, 6, { label: "Rest days" })],
                        ["A reading uses up all rest days; what the caves got stays."]
                    ),
                    jelly(4, "Silver", [
                        field(0, 9, {
                            label: "Obol multi",
                            about: "Miscellaneous Obol multiplier, normally up to 100",
                        }),
                        field(0, 10, { label: "Auto-trash", about: "Obol auto-trash rate, normally up to 190" }),
                    ]),
                    jelly(5, "Yellow", [
                        field(0, 11, { label: "Build rate" }),
                        field(0, 12, { label: "Construct EXP" }),
                        field(0, 13, { label: "Flaggy rate" }),
                        field(0, 14, { label: "Lumi bonus" }),
                        amount(0, 15, { label: "Progress" }),
                    ]),
                    jelly(
                        6,
                        "Green",
                        [{ label: "Progress", path: "Spelunk[17][28]", value: Math.max(0, Number(green) || 0) }],
                        ["Spelunking progress. At 12, collect the nametag in the game."]
                    ),
                ],
            },
            {
                id: "deposits",
                tab: "jellies",
                label: "The Red Jellyfish's caves",
                word: word("cave's deposit", "caves' deposits"),
                things: menagerie[4]
                    .slice(0, SLOTS[4])
                    .map((held, cave) => ({ cave, held: Number(held) || 0 }))
                    // One the game keeps for later has no name.
                    .filter(({ cave, held }) => isCave(cave) || held > 0)
                    .map(({ cave }) => ({
                        id: `deposit-${cave}`,
                        name: isCave(cave) ? cleanName(caves[cave]) : `Cave ${cave + 1}`,
                        picture: `cave:Door${cave}`,
                        lines: ["Materials deposited there"],
                        fields: [amount(4, cave, { label: "Materials" })],
                    })),
            },
        ];
    };

    // What the game makes of it, asked again after every save: a boost moves the rate and the missions' goals.
    const gives = async () => {
        const every = missionTexts.map((_, i) => i);
        const [rate, reached, goals] = await Promise.all([
            readComputed("menagerie", "LumiGainRate", [0, 0]).catch(() => null),
            readComputedMany(
                "menagerie",
                "MissionProg",
                every.map((i) => [i, 0])
            ).catch(() => []),
            readComputedMany(
                "menagerie",
                "Cost",
                every.map((i) => [0, i])
            ).catch(() => []),
        ]);
        lumiRate.val = rate;
        progress.val = every.map((i) =>
            reached[i]?.ok && goals[i]?.ok ? [Number(reached[i].value), Number(goals[i].value)] : null
        );
        return [];
    };

    return UpgradesPage({
        title: "Menagerie",
        description: "Unlocks, boosts, missions and side jellies.",
        page: "w7.menagerie",
        tabs: TABS,
        total: () => {
            if (lumiRate.val === undefined) return "";
            if (lumiRate.val === null) return span({ class: "amount-left" }, "Couldn't read Lumi per hour");
            return span(
                { class: "amount-left" },
                span({ class: "amount-left__value" }, short(lumiRate.val)),
                " Lumi per hour"
            );
        },
        word: (n) => (n === 1 ? "line" : "lines"),
        read,
        gives,
        opens: "lumi",
    });
};

// What each side jelly has, for the menu's search.
const JELLY_NUMBERS = {
    Pink: "Shells bought, Lumi bonus",
    Blue: "Ladles in",
    Red: "Rest days",
    Silver: "Obol multi, Auto-trash",
    Yellow: "Build rate, Construct EXP, Flaggy rate, Lumi bonus, Progress",
    Green: "Progress",
};

// Its lines, for the menu's search.
const lines = async () => {
    const [unlocks, boosts, missions] = await Promise.all([
        listOf(readCList("Research[56]")),
        listOf(readCList("Research[57]")),
        listOf(readCList("Research[52]")),
    ]);
    return [
        ["Lumi", "Lumi balance", "overview"],
        ["Unspent Shell EXP", "", "overview"],
        ["Shell Rank", "", "overview"],
        ...unlocks.map((raw) => [shortName(UNLOCKS, unlockText(raw)), unlockText(raw), "unlocks"]),
        ...boosts.map((raw) => [shortName(BOOSTS, textOf(raw)), bonusText(textOf(raw)), "upgrades"]),
        ...missions.map((raw) => [shortName(MISSIONS, textOf(raw)), bonusText(textOf(raw)), "missions"]),
        ...Object.entries(JELLY_NUMBERS).map(([colour, numbers]) => [`${colour} Jellyfish`, numbers, "jellies"]),
    ];
};

export default definePage({
    id: "w7.menagerie",
    world: 7,
    system: "Menagerie",
    description: "Menagerie progress: unlocks, boosts, missions and side jellies.",
    keywords: ["Luminous Menagerie"],
    tabs: TABS,
    lines,
    component: MenageriePage,
});

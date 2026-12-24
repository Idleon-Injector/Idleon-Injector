/**
 * World 7 - Clam Work
 *
 * The Clamworks' nine upgrades and the Scurge's nine, each over the one it makes cheaper, as the game's two pages have
 * them (Spelunky[27]: the texts of both). The Clamworks: OptionsListAccount[455 + n], the pearls [454] and the Worker
 * Class [464]. The Scurge: Menagerie[5][n], its EXP Menagerie[0][7] and level [0][8]; an account whose Menagerie hasn't
 * started has none of it.
 */
import { definePage } from "../../../menu/menuModel.js";
import { gga, readCList, readComputed, readComputedMany, readGgaEntries } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { UpgradesPage, upgradeWords } from "../../../components/views/account/components/UpgradesPage.js";
import { bonusText, largeFormatter, toInt } from "../../../components/views/account/accountShared.js";

const PEARLS = 454;
const WORKER_CLASS = 464;
// Their names as the game's pages write them, and the thing each is about: it has no pictures for them.
const CLAMWORKS = [
    { name: "Pearl Value", picture: "item:ClamPearl0" },
    { name: "Clam Comrades", picture: "town:Musselini" },
    { name: "Lucky Day", picture: "item:Pearl6" },
    { name: "Multi-Scalping", picture: "skull:0" },
    { name: "Frugality", picture: "page:Coins3" },
    { name: "Pure Pearls", picture: "item:ClamPearl1" },
    { name: "Encystation Up", picture: "item:Pearl2" },
    { name: "Shinier Pearls", picture: "item:Pearl5" },
    { name: "Anti Inflation", picture: "page:Pigbank" },
];
const SCURGE = [
    { name: "Reckoning", picture: "skull:4" },
    { name: "Pearl Infection", picture: "item:Pearl1" },
    { name: "Self Affliction", picture: "skull:6" },
    { name: "Cost Dissolving", picture: "page:Coins3" },
    { name: "Even Better", picture: "skull:5" },
    { name: "Cross Culting", picture: "page:Pigbank" },
    { name: "Gravestart", picture: "skull:2" },
    { name: "Swarming", picture: "class:0" },
    { name: "True Scurge", picture: "item:Pearl4" },
];
const SLOTS = CLAMWORKS.length;

const readTexts = async () => toIndexedArray((await readCList("Spelunky[27]")) ?? []);

const read = async () => {
    const [options, rawCore, rawLevels, texts] = await Promise.all([
        readGgaEntries(
            "OptionsListAccount",
            Array.from({ length: SLOTS + 2 }, (_, i) => String(PEARLS + i))
        ),
        gga("Menagerie[0]"),
        gga("Menagerie[5]"),
        readTexts(),
    ]);
    const core = toIndexedArray(rawCore ?? []);
    const levels = toIndexedArray(rawLevels ?? []);
    const started = core.length > 8 && levels.length >= SLOTS;
    const option = (index) => ({
        path: `OptionsListAccount[${index}]`,
        value: Math.max(0, Number(options[index]) || 0),
    });
    const upgrades = CLAMWORKS.map(({ name, picture }, slot) => ({
        id: `clam-${slot}`,
        name,
        picture,
        words: upgradeWords(texts[slot]),
        fields: [option(PEARLS + 1 + slot)],
    }));
    const scurge = SCURGE.map(({ name, picture }, slot) => ({
        id: `scurge-${slot}`,
        name,
        picture,
        words: upgradeWords(texts[SLOTS + slot]),
        fields: [{ path: `Menagerie[5][${slot}]`, value: toInt(levels[slot], { min: 0 }) }],
    }));
    const word = (n) => (n === 1 ? "upgrade" : "upgrades");
    return [
        {
            id: "has",
            small: true,
            things: [
                {
                    id: "pearls",
                    name: "Pearls",
                    picture: "item:ClamPearl0",
                    fields: [{ ...option(PEARLS), label: "Amount", running: true }],
                },
                { id: "class", name: "Worker Class", picture: "menagerie:IconY8", fields: [option(WORKER_CLASS)] },
                ...(started
                    ? [
                          {
                              id: "scurge",
                              name: "Scurge",
                              picture: "skull:4",
                              lines: ["A Clamworks promotion takes its EXP, level and upgrades back to 0."],
                              fields: [
                                  { key: "level", path: "Menagerie[0][8]", value: toInt(core[8], { min: 0 }) },
                                  {
                                      key: "exp",
                                      label: "EXP",
                                      path: "Menagerie[0][7]",
                                      value: Math.max(0, Number(core[7]) || 0),
                                      running: true,
                                  },
                              ],
                          },
                      ]
                    : []),
            ],
        },
        { id: "clamworks", label: "Clamworks", columns: [SLOTS, 5], word, things: upgrades },
        ...(started
            ? [
                  {
                      id: "scurge-upgrades",
                      label: "Scurge",
                      columns: [SLOTS, 5],
                      word: (n) => `Scurge ${word(n)}`,
                      things: scurge,
                  },
              ]
            : []),
    ];
};

// What each gives, as the game's pages write it: "}" is its bonus as a multiplier, "$" a number of its own.
const cheaper = (bonus) => Math.floor(1e4 * (1 - 1 / (1 + bonus / 100))) / 100;
const gives = async () => {
    const slots = Array.from({ length: SLOTS }, (_, slot) => slot);
    const one = (namespace, name) => readComputed(namespace, name, [0, 0]).then(Number);
    const [texts, bonuses, afflicted, pearl, clams, pure, exp, start] = await Promise.all([
        readTexts(),
        readComputedMany("thingies", "ClamBonuses", [...slots.map((b) => [b, 0]), ...slots.map((b) => [b, 1])]),
        gga("Menagerie[5][2]"),
        one("thingies", "ClamPearlValue"),
        one("thingies", "Clam_Mobs"),
        one("thingies", "Clam_BlackPearlValue"),
        one("menagerie", "ScurgeEXPgain"),
        one("menagerie", "ScurgeStartingEXP"),
    ]);
    const bonusOf = (at) => Number(bonuses[at]?.value ?? 0);
    const own = new Map([
        [0, pearl],
        [1, Math.floor(clams)],
        [2, cheaper(bonusOf(2))],
        [4, cheaper(bonusOf(4))],
        [5, Math.floor(pure)],
        [SLOTS, exp],
        [SLOTS + 2, 100 ** Number(afflicted ?? 0)],
        [SLOTS + 3, cheaper(bonusOf(SLOTS + 3))],
        [SLOTS + 6, Math.floor(1e4 * start) / 100],
    ]);
    const plain = (n) => (n < 1e6 ? n.toLocaleString("en-US", { maximumFractionDigits: 2 }) : largeFormatter(n));
    return texts.slice(0, 2 * SLOTS).map((text, at) => [
        at < SLOTS ? `clam-${at}` : `scurge-${at - SLOTS}`,
        // The game says so itself while there are none.
        at === 5 && pure < 100
            ? "One level adds Pure Pearls to what the clams drop"
            : upgradeWords(own.has(at) ? String(text).replace("$", plain(own.get(at))) : text, () => bonusOf(at)).now(
                  1
              ),
    ]);
};

// Its lines, for the menu's search.
const lines = async () => {
    const texts = await readTexts();
    return [
        ["Pearls"],
        ["Worker Class"],
        ["Scurge", "Scurge EXP and Scurge level"],
        ...[...CLAMWORKS, ...SCURGE].map(({ name }, i) => [name, bonusText(texts[i])]),
    ];
};

export default definePage({
    id: "w7.clamwork",
    world: 7,
    system: "Clam Work",
    description: "Pearls, Clamworks upgrades, and Scurge EXP, level and upgrades.",
    keywords: ["Clam", "Clamworks", "Pearls", "Scurge"],
    lines,
    component: () =>
        UpgradesPage({
            title: "Clam Work",
            description: "Pearls, the Clamworks' upgrades, and the Scurge's EXP, level and upgrades.",
            word: (n) => (n === 1 ? "upgrade" : "upgrades"),
            read,
            gives,
        }),
});

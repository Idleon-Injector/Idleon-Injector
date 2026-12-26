/** What many pages read: the characters, monsters, maps and items. */
import { fakeName, h, list } from "./helpers.mjs";
import { CLASS_NAMES, CRITTER_NAMES, PREMIUM_HATS } from "./world-3-game.mjs";

/** Eleven characters, the game's most, each with a real class (ClassNames index in CLASSES). */
export const PLAYERS = [
    "Lumi_Main",
    "Lumi_Alt",
    "Lumi_Third",
    "Lumi_Knight",
    "Lumi_Reaper",
    "Lumi_Windy",
    "Lumi_Cultist",
    "Lumi_Berserk",
    "Lumi_Guard",
    "Lumi_Plague",
    "Lumi_Beasty",
];
// Warrior, Elemental Sorcerer, Rage Basics, Divine Knight, Death Bringer, Wind Walker, Arcane Cultist,
// Blood Berserker, Royal Guardian, Bubonic Conjuror, Beast Master.
const CLASSES = [7, 34, 6, 12, 14, 29, 40, 10, 16, 36, 25];
export const MONSTERS = list(30, (i) => `mob${i}`);
/** Map ids run 50 per world; the first six of each world are real maps here. */
export const MAPS = list(350, (i) => i).filter((i) => i % 50 < 6);
const isMap = (i) => i % 50 < 6;
const mapMob = (map) => MONSTERS[(Math.floor(map / 50) * 4 + (map % 50)) % MONSTERS.length];
// The way back, then where a map's portals lead: a town's to the next world and to its first map, a map's to the next.
const mapLinks = (i) => {
    if (!isMap(i)) return [];
    const to = i % 50 === 0 ? [i + 50, i + 1] : i % 50 < 5 ? [i + 1] : [];
    return [i - 1, ...to].map((map) => ["0", `Map${map}`]);
};
const MAP_WORDS = [
    ["Grassy", "Sandy", "Icy", "Starry", "Smoky", "Misty", "Coral"],
    ["Meadow", "Path", "Hollow", "Ridge", "Cave", "Shore"],
];

/** Items by id: ordinary drops, critters, refineries, premium hats, armor set pieces. */
export const ITEMS = {
    ...Object.fromEntries(
        list(30, (i) => [`item${i}`, { displayName: fakeName(i + 40), Type: "MATERIAL", typeGen: "dQuest" }])
    ),
    ...Object.fromEntries(
        list(6, (i) => [`Critter${i + 1}`, { displayName: CRITTER_NAMES[i], Type: "CRITTER", typeGen: "dCritters" }])
    ),
    ...Object.fromEntries(
        list(9, (i) => [
            `Refinery${i + 1}`,
            {
                // The game's own salt names.
                displayName: [
                    "Redox_Salts",
                    "Explosive_Salts",
                    "Spontaneity_Salts",
                    "Dioxide_Synthesis",
                    "Purple_Salt",
                    "Nullo_Salt",
                    "Crosslink_Salt",
                    "Propagated_Salt",
                    "Anionic_Salt",
                ][i],
                Type: "MATERIAL",
                typeGen: "dRefine",
            },
        ])
    ),
    ...Object.fromEntries(
        // Real premium hats, with the bonus each adds to the Hat Rack (UQ1txt, UQ2txt).
        PREMIUM_HATS.map(([id, displayName, UQ1txt, UQ1val, UQ2txt, UQ2val]) => [
            id,
            { displayName, Type: "PREMIUM_HELMET", typeGen: "aHelmetMTX", UQ1txt, UQ1val, UQ2txt, UQ2val },
        ])
    ),
    ...Object.fromEntries(
        list(12, (i) => [
            `SetPiece${i}`,
            { displayName: `${fakeName(i + 3)}_Plate`, Type: "HELMET", typeGen: "aHelmet" },
        ])
    ),
};

const skillLevels = (seed) => list(25, (i) => (i === 0 ? 120 + seed * 30 : (i * 17 + seed * 5) % 140));

const player = (seed) =>
    h({
        Lv0: skillLevels(seed),
        Exp0: list(25, (i) => (i * 7 + seed) % 90),
        ExpReq0: list(25, (i) => 100 + i * 10),
        Money: 1234567 * (seed + 1),
        CharacterClass: CLASSES[seed],
        Prayers: list(12, (slot) => (slot < 2 ? slot * 2 + seed : -1)),
        NPCdialogue: h({}),
        // Kills still needed on each map, never more than the map's portal needs (MapDetails).
        KillsLeft2Advance: list(350, (map) => [Math.max(0, 10 + (map % 50) * 5 - ((map * 7 + seed * 3) % 12)), 0]),
        // [map, x, progress, critter, qty, trap type, time to finish, exp, rare chance]; map -1 = empty. Every other
        // character's third trap is done, and the last character has none placed.
        PldTraps: list(4, (trap) =>
            trap === 3 || seed === PLAYERS.length - 1
                ? [-1, 0, 0, "", 0, 0, 0, 0, 0]
                : [
                      trap + 1,
                      300 + trap * 50,
                      trap === 2 && seed % 2 === 0 ? 7200 : 1800 * (trap + 1),
                      `Critter${((trap + seed) % 6) + 1}`,
                      3 + trap,
                      trap,
                      7200,
                      40,
                      0.05,
                  ]
        ),
        PlayerStuff: [40 + seed * 25, 0, 0],
        AnvilPAstats: [12, 40 + seed * 20, 30, 60, 50, 25],
        PostOfficeInfo: list(24, (box) => [(box * 37 + seed * 90) % 400, 0, 0]),
    });

export default () => ({
    gga: {
        UserInfo: [PLAYERS[0], 0, 0],
        GetPlayersUsernames: [...PLAYERS],
        PlayerDATABASE: h(Object.fromEntries(PLAYERS.map((name, seed) => [name, player(seed)]))),
        // The active character's own copies of its PlayerDATABASE fields.
        ...player(0).h,
        PrayersActive: player(0).h.Prayers,
        PlacedTraps: player(0).h.PldTraps,
        ItemDefinitionsGET: h(Object.fromEntries(Object.entries(ITEMS).map(([id, item]) => [id, h({ ...item })]))),
        MonsterDefinitionsGET: h(
            Object.fromEntries(
                MONSTERS.map((id, i) => [
                    id,
                    h({ Name: fakeName(i), MonsterHPTotal: 100 * (i + 1), AFKtype: "FIGHTING" }),
                ])
            )
        ),
        // How many characters a map's first portal wants to have it open.
        CustomMaps: h({ MapMulticharReq: h({ 3: 2 }) }),
        CustomLists: h({
            ClassNames: CLASS_NAMES,
            SkillNames: ["Blank", "Mining", "Smithing", "Chopping", "Fishing", "Alchemy", "Catching"],
            MapDispName: list(350, (i) =>
                isMap(i) ? `${MAP_WORDS[0][Math.floor(i / 50)]}_${MAP_WORDS[1][i % 50]}` : "Filler"
            ),
            // Scene names; no character is in one (the fake engine's scene has no name), so automations wait.
            MapName: list(350, (i) => `Map${i}`),
            MapAFKtarget: list(350, (i) => (isMap(i) ? mapMob(i) : "Nothing")),
            // [0][0]: the map's kill requirement base; [2]: where its dot is on the world's map, far off when it has none.
            MapDetails: list(350, (i) => [
                [String(10 + (i % 50) * 5), "0", "0"],
                [],
                isMap(i) ? [String(90 + (i % 50) * 130), String(150 + (i % 2) * 120)] : ["9999", "9999"],
            ]),
            SceneTransitions: list(350, mapLinks),
            // The monsters of each world, in Death Note order.
            DeathNoteMobs: list(7, (w) => list(4, (i) => MONSTERS[(w * 4 + i) % MONSTERS.length])),
        }),
    },
});

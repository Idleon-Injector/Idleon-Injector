// What the injector assumes about the game's lists and counts, checked against one version of the game's code.
// A game update that adds a mission, inserts a card set or asks a gem pack for more free slots breaks pages that
// expect the old count or copied the old list (5 of the 7 breakages of the v145 update on 2026-12-13 were that).
//
//   node scripts/game-assumptions.mjs [N.js path or URL]       (default: the web game) exit 1 with a list of what no
//                                                              longer holds, 0 when everything does
//   node scripts/game-assumptions.mjs pin [N.js path or URL]   pin list rows the code reads by place and that
//                                                              aren't pinned yet (game-assumptions.json)
//   node scripts/game-assumptions.mjs pin --all [N.js ...]     re-pin every row, once the code is fixed for a
//                                                              game update
//
// Each entry names the place in the injector, what the game's code says now (`actual`) and what the injector expects
// (`expected`: a value typed here, or for long lists read from the injector's own file). `atLeast` entries hold while
// the game has at least that many. A page that assumes a fixed count or copies a game list adds an entry here; a
// list row read by place (cList.Research[52]) is found by itself and needs only a pin.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { findWebGameUrl, functionSource, loadGame } from "./game-names.mjs";
import { lists, packItems, packSlots } from "./game-update/lib.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// One of the game's lists (the cList ones), read once per game file.
let cached = { game: null, lists: null };
export const readList = (game, name) => {
    if (cached.game !== game) cached = { game, lists: lists(game) };
    if (!cached.lists.has(name)) throw new Error(`cList.${name} isn't in the game's code as a list`);
    return cached.lists.get(name);
};

// The strings of the first `const NAME = [...]` in an injector file.
const stringsOf = (text, name) => {
    const list = text.match(new RegExp(`\\b${name}\\s*=\\s*\\[([^\\]]*)\\]`))?.[1];
    if (list === undefined) throw new Error(`no ${name} list`);
    return [...list.matchAll(/"([^"]*)"/g)].map((m) => m[1]);
};

const sorted = (list) => [...list].sort();
/** The Bundles page's words for each pack: [code, its entry's text]. */
const packWordsOf = (src) => {
    const text = src("src/ui/components/views/account/packWords.js").match(/packWords = \{([\s\S]*?)\n\};/)[1];
    return [...text.matchAll(/^ {4}(b\w\w_\w): (\{[\s\S]*?\}),$/gm)].map((m) => [m[1], m[2]]);
};
// { CardPack1: 4 } as "4 CardPack1".
const itemList = (items) =>
    Object.entries(items)
        .map(([item, amount]) => `${amount} ${item}`)
        .join(", ");
const letterOf = (cardId) => /^[A-Z]*/.exec(cardId)[0];

// What the game's cloud save reads, minus the scratch values and the two that go in a save copy's header.
const NOT_SAVE_DATA = new Set([
    "DNSM",
    "DummyList",
    "DummyList2",
    "DummyMap",
    "DummyNumber",
    "DummyText",
    "DummyText3",
    "UserInfo",
    "GetPlayersUsernames",
]);
const cloudSaveKeys = (game) => {
    const src = functionSource(game, "_customBlock_CloudSAVE");
    if (!src) throw new Error("_customBlock_CloudSAVE isn't in the game's code");
    const keys = new Set([...src.matchAll(/getGameAttribute\("(\w+)"\)/g)].map((m) => m[1]));
    return sorted([...keys].filter((k) => !NOT_SAVE_DATA.has(k)));
};

// The Account Options slots the game reads by number.
const accountSlots = (game) =>
    sorted(
        new Set(
            [...game.replace(/\n/g, "").matchAll(/getGameAttribute\("OptionsListAccount"\)\[(\d+)\]/g)].map((m) => m[1])
        )
    );

// The bag IDs the game writes by number, in quotes in the web game's code (.h["20"]=4) and bare in Steam's.
const bagIds = (game, pattern) =>
    [...new Set([...game.replace(/\n/g, "").matchAll(pattern)].map((m) => m[1]))].sort((a, b) => a - b);

// The names in one of gamePictures.js's lists, kept there as strings of names with spaces between.
const pictureNames = (src, list) => {
    const text = src("src/cheats/helpers/gamePictures.js").match(new RegExp(`const ${list} =([^;]*);`))[1];
    return [...text.matchAll(/"([^"]*)"/g)].flatMap((m) => m[1].split(" ")).filter(Boolean);
};
/** The Tome page's picture of each record, by the record's number. */
export const tomePictures = (src) => {
    const text = src("src/ui/pages/world-4/tome/tome.js").match(/const PICTURES = \[([\s\S]*?)\n\]\.flat\(\);/)[1];
    return [...text.replace(/\/\/.*/g, "").matchAll(/"([^"]*)"/g)].map((m) => m[1]);
};
const pageFiles = (src) => [...pictureNames(src, "PAGE_FILES"), ...pictureNames(src, "BACKGROUNDS")];
// The Sushi Station's signs as "font letter", the letter as the code writes it ("472 \\u7b52").
const sushiSigns = (src) =>
    // Not the bits' own: the game takes that one from its list of coins (its own entry below).
    [...src("src/cheats/helpers/gamePictures.js").matchAll(/(?<!Bits: )\[(\d+), "(\\u[0-9a-f]{4})"\]/g)].map(
        (m) => `${m[1]} ${m[2]}`
    );
// The clickers' upgrades as the game writes them: Orion's letters, then Poppy's with the Tar Pit's behind them.
const clickerLetters = (src) => {
    const [orion, poppy, tarPit] = [
        ...src("src/cheats/helpers/gamePictures.js").matchAll(/letters: "((?:\\u[0-9a-f]{4})+)"/g),
    ].map((m) => m[1]);
    return [orion, poppy + tarPit];
};
const placeNames = (src) =>
    [...src("src/ui/components/views/account/placeNames.js").matchAll(/"([^"]{2,})"/g)].map((m) => m[1]);
/** The items of a type whose names aren't its prefix with a number from 1 to 400, which is what the pages' itemKeys reads. */
const oddItems = (game, typeGen, prefix) => {
    const ids = [];
    let type = "";
    // The game writes an item's type, then adds the item by name.
    for (const [, setType, id] of game.matchAll(/typeGen="(\w+)"|addNewEquip\("(\w+)"/g)) {
        if (setType) type = setType;
        else if (type === typeGen) ids.push(id);
    }
    if (!ids.length) throw new Error(`no ${typeGen} items in the game's code`);
    return ids.filter((id) => !(id.replace(prefix, "") >= 1 && id.replace(prefix, "") <= 400));
};
const oddKeys = (src, file, name, prefix) => stringsOf(src(file), name).filter((id) => id !== prefix);

export const ASSUMPTIONS = [
    {
        where: "src/cheats/core/saveCopy.js (SAVE_KEYS)",
        what: "save keys a save copy keeps",
        actual: (game) => cloudSaveKeys(game),
        expected: (src) => sorted(stringsOf(src("src/cheats/core/saveCopy.js"), "SAVE_KEYS")),
    },
    {
        where: "src/cheats/helpers/magnifiers.js (MAX_MAGNIFIERS)",
        what: "maximum magnifier count and length of the Research magnifier row",
        actual: (game) => [
            Number(game.match(/"MagnifiersOwned"==\w+\)return Math.min\((\d+),/)?.[1]),
            Number(game.match(/(\d+)>\s*[\w.]+\.getGameAttribute\("Research"\)\[5\]\.length/)?.[1]),
        ],
        expected: [80, 320],
    },
    {
        where: "src/cheats/helpers/wardrobe/obols.js (STATS, SPECIALS)",
        what: "stats the game adds up from the equipped obols, in its order",
        actual: (game) => [...game.matchAll(/_ItemStatsDisplayOrder\.push\("(\w+)"\)/g)].map((m) => m[1]).slice(2, 11),
        expected: (src) => {
            const text = src("src/cheats/helpers/wardrobe/obols.js");
            return [...stringsOf(text, "STATS"), ...[...text.matchAll(/"(UQ\dtxt)"/g)].map((m) => m[1])];
        },
    },
    {
        where: "src/cheats/helpers/wardrobe/obols.js (SKILLS)",
        what: "skills an obol's Weapon Power goes to, by the item's name",
        actual: (game) =>
            sorted(
                new Set(
                    [...game.matchAll(/"ItemToDisplayStats"\)\.indexOf\("(\w+)"\)/g)]
                        .map((m) => m[1])
                        .filter((name) => game.includes(`_DummyList2[0]="${name}_Power"`))
                )
            ),
        expected: (src) => sorted(stringsOf(src("src/cheats/helpers/wardrobe/obols.js"), "SKILLS")),
    },
    {
        where: "src/cheats/helpers/bundles.js (bundleSlots)",
        what: "free inventory slots each gem pack needs",
        actual: (game) => Object.fromEntries([...packSlots(game)].filter(([, slots]) => slots > 0)),
        expected: (src) => {
            const text = src("src/cheats/helpers/bundles.js").match(/bundleSlots = \{([^}]*)\}/)[1];
            const slots = Object.fromEntries([...text.matchAll(/(\w+): (\d+)/g)].map((m) => [m[1], Number(m[2])]));
            // The starter packs ask for none; the injector keeps one free so their cape doesn't replace an item.
            // bun_a asks for one in its own way.
            for (const pack of ["bon_w", "bon_x", "bon_y", "bun_a"]) delete slots[pack];
            if (slots.bun_n) slots.bun_n = 2; // it gives four: the injector keeps a slot for each
            return slots;
        },
    },
    {
        where: "src/ui/components/views/account/packWords.js (always)",
        what: "packs the game's own formulas give a bonus for",
        actual: (game) =>
            sorted(
                new Set(
                    [
                        ...game
                            .replace(/\n/g, "")
                            .matchAll(
                                /(?:1==\s*|asNumber\()[\w$]+\.engine\.getGameAttribute\("BundlesReceived"\)\.h\.(b\w\w_\w)\b/g
                            ),
                    ].map((m) => m[1])
                )
            ),
        expected: (src) =>
            sorted(
                packWordsOf(src)
                    .filter(([, words]) => /always:/.test(words))
                    .map(([code]) => code)
            ),
    },
    {
        where: "src/ui/components/views/account/packWords.js (also)",
        what: "event plays, balls, bubbles and gift boxes each gem pack adds",
        actual: (game) => {
            const flat = game.replace(/\n/g, "");
            const counts = {};
            for (const { 1: code, index } of flat.matchAll(/"(b\w\w_\w)"==[\w$]+\[2\]/g)) {
                const next = flat.slice(index + 9, index + 5000).search(/"b\w\w_\w"==[\w$]+\[2\]/);
                const part = flat.slice(index, index + 9 + (next < 0 ? 900 : next));
                const adds = part.matchAll(
                    /"OptionsListAccount"\)\[(325|383|324|625|74)\]=[^,;]*?\[\1\]\)\s*\+\s*(\d+)/g
                );
                for (const [, slot, amount] of adds) (counts[code] ??= {})[slot] = Number(amount);
                const boxes = part.split('"GiveGiftbox"').length - 1;
                if (boxes) (counts[code] ??= {}).boxes = boxes;
            }
            return counts;
        },
        expected: (src) => {
            const slots = {
                "event plays": 325,
                "Prisma Bubbles": 383,
                "Cosmic Balls": 324,
                "Omega Balls": 625,
                "gift boxes": "boxes",
            };
            const counts = {};
            for (const [code, words] of packWordsOf(src))
                for (const [, amount, what] of words.matchAll(/"(\d+) ([\w ]+)"/g)) {
                    const slot = what === "arcade balls" ? 74 : slots[what];
                    if (slot) (counts[code] ??= {})[slot] = Number(amount);
                }
            return counts;
        },
    },
    {
        where: "src/cheats/helpers/bundles.js (bundleItems)",
        what: "items each gem pack gives",
        actual: (game) =>
            Object.fromEntries(
                [...packItems(game)].map(([pack, items]) => [pack, itemList(items)]).filter(([, items]) => items)
            ),
        expected: (src) => {
            const text = src("src/cheats/helpers/bundles.js").match(/bundleItems = \{([\s\S]*?)\n\};/)[1];
            const amounts = (items) => [...items.matchAll(/(\w+): (\d+)/g)].map((m) => [m[1], m[2]]);
            return Object.fromEntries(
                [...text.matchAll(/(\w+): \{([^}]*)\}/g)].map((m) => [
                    m[1],
                    itemList(Object.fromEntries(amounts(m[2]))),
                ])
            );
        },
    },
    {
        where: "src/ui/pages/account/task-board/tasks.js (MERITS)",
        what: "the merits that have a short name",
        // The page's own rule for one the game sells: words, and a price.
        actual: (game) =>
            sorted(
                new Set(
                    readList(game, "TaskShopDesc")
                        .flat()
                        .filter((merit) => merit[0] !== "IDK_YET" && merit[6] !== "cost")
                        .map((merit) => String(merit[10]).replace(/^Task/, "task:"))
                        .map((file) => (file.startsWith("task:") ? file : `item:${file}`))
                )
            ),
        expected: (src) =>
            sorted(
                [
                    ...src("src/ui/pages/account/task-board/tasks.js")
                        .match(/\bMERITS = \{([\s\S]*?)\n\};/)[1]
                        .matchAll(/"((?:task|item):\w+)":/g),
                ].map((m) => m[1])
            ),
    },
    {
        where: "src/ui/pages/account/task-board/tasks.js (STAGES)",
        what: "the most stages a task has",
        actual: (game) =>
            Math.max(
                ...readList(game, "TaskDescriptions")
                    .flat()
                    .map((task) => task.slice(5).filter((target) => String(target).trim()).length)
            ),
        expected: 10,
    },
    {
        where: "src/ui/pages/world-3/hat-rack/hat-rack.js (HAT_KEYS)",
        what: "premium hats that aren't EquipmentHats1 to 400",
        actual: (game) =>
            [...game.replace(/\n/g, "").matchAll(/typeGen="aHelmetMTX";(?:(?!addNewEquip\().)*addNewEquip\("(\w+)"/g)]
                .map((m) => m[1])
                .filter((id) => !(Number(/^EquipmentHats(\d+)$/.exec(id)?.[1]) <= 400)),
        expected: (src) =>
            stringsOf(src("src/ui/pages/world-3/hat-rack/hat-rack.js"), "HAT_KEYS").filter(
                (id) => id !== "EquipmentHats"
            ),
    },
    {
        where: "src/ui/pages/world-4/cape-vine/cape-vine.js (CAPE_KEYS)",
        what: "capes that aren't EquipmentCape1 to 400",
        actual: (game) => oddItems(game, "aCape", "EquipmentCape"),
        expected: (src) => oddKeys(src, "src/ui/pages/world-4/cape-vine/cape-vine.js", "CAPE_KEYS", "EquipmentCape"),
    },
    {
        where: "src/ui/pages/world-7/gallery/2-nametag.js (NAMETAG_KEYS)",
        what: "nametags that aren't EquipmentNametag1 to 400",
        // A replica isn't a nametag the Gallery shows.
        actual: (game) => oddItems(game, "aNametag", "EquipmentNametag").filter((id) => !id.includes("Replica")),
        expected: (src) =>
            oddKeys(src, "src/ui/pages/world-7/gallery/2-nametag.js", "NAMETAG_KEYS", "EquipmentNametag"),
    },
    {
        where: "src/cheats/helpers/storageSlots.js (SHARED_BAGS)",
        what: "bags the game gives every character at PLAY",
        actual: (game) => bagIds(game, /getGameAttribute\("InvBagsUsed"\)\.h\["?(\d+)"?\]=/g),
        expected: (src) =>
            src("src/cheats/helpers/storageSlots.js")
                .match(/SHARED_BAGS = \[([^\]]*)\]/)[1]
                .split(", "),
    },
    {
        where: "src/cheats/helpers/storageSlots.js (MERIT_BAGS)",
        what: "bags a merit gives every character",
        actual: (game) => bagIds(game, /\]\.h\.InvBagsUsed\.h\["?(\d+)"?\]=/g),
        expected: (src) => {
            const text = src("src/cheats/helpers/storageSlots.js").match(/MERIT_BAGS = \{([^}]*)\}/)[1];
            return [...text.matchAll(/(\d+):/g)].map((m) => m[1]);
        },
    },
    {
        where: "src/cheats/helpers/automation/outposts.js (UPGRADES)",
        what: "upgrades an outpost's points buy",
        actual: (game) => game.match(/\["Expanded_Barracks"[^\]]*\]/)?.[0].match(/\w+/g) ?? [],
        expected: (src) =>
            src("src/cheats/helpers/automation/outposts.js")
                .match(/UPGRADES = \[([^\]]*)\]/)[1]
                .match(/\w+/g),
    },
    {
        where: "src/cheats/helpers/mapPlaces.js (FOLLOWS)",
        what: "places the map window opens with another one",
        actual: (game) =>
            [
                ...game
                    .replace(/\n/g, "")
                    .matchAll(/contains\(this\._MapsUnlocked,(\d+)\)&&this\._MapsUnlocked\.push\((\d+)\)/g),
            ].map(([, open, follows]) => `${follows}: ${open}`),
        expected: (src) => [src("src/cheats/helpers/mapPlaces.js").match(/FOLLOWS = \{ ([^}]*) \}/)[1]],
    },
    {
        where: "src/cheats/helpers/mapPlaces.js (TOWN_OPENS)",
        what: "maps whose first portal the game opens by itself",
        actual: (game) =>
            sorted(
                new Set(
                    [
                        ...game
                            .replace(/\n/g, "")
                            .matchAll(/getGameAttribute\("KillsLeft2Advance"\)\[(\d+)\]\[0\]=\s*0/g),
                    ].map((m) => m[1])
                )
            ),
        expected: (src) => {
            const text = src("src/cheats/helpers/mapPlaces.js").match(/TOWN_OPENS = \{([^}]*)\}/)[1];
            return sorted([...text.matchAll(/(\d+): /g)].map((m) => m[1]));
        },
    },
    {
        where: "src/ui/pages/world-6/sneaking/1-sneaking.js (FLOORS), src/ui/components/views/account/undo.js (RUNS_ON)",
        what: "sneaking floors",
        actual: (game) => game.match(/"FloorsUnlocked"==\w+\)return Math\.min\((\d+),/)?.slice(1) ?? [],
        expected: (src) =>
            src("src/ui/pages/world-6/sneaking/1-sneaking.js")
                .match(/FLOORS = (\d+)/)
                .slice(1),
    },
    {
        where: "src/ui/pages/world-6/sneaking/1-sneaking.js (NINJAS, readCharmSlots, SYMBOL_WORDS), src/ui/components/views/account/ninjaItems.js (SYMBOL_MOST, symbolPath, wordsOf)",
        what: "the ninjas, a charm slot's highest symbol level, its bonus a level and where it is kept",
        actual: (game) => [
            game.match(/"NinjaBonus"==\w+\)\{if\(-1==\w+\)\{for\(\w+=0;(\d+)>/)?.[1],
            game.match(/"ItemIDtoSymbolLVID",this\._DN2,0\)(?:\|0)?\]=Math\.min\((\d+),/)?.[1],
            game.match(/"SneakSymbolBon"==\w+\)return.{0,150}?:(\d+)\*/)?.[1],
            game
                .match(/"ItemIDtoSymbolLVID"==\w+\)return ([^;]+);/)?.[1]
                .replace(/\s/g, "")
                .replace(/\b[a-z]\b/g, "slot"),
        ],
        expected: (src) => {
            const page = src("src/ui/pages/world-6/sneaking/1-sneaking.js");
            return [
                page.match(/NINJAS = (\d+)/)[1],
                src("src/ui/components/views/account/ninjaItems.js").match(/SYMBOL_MOST = (\d+)/)[1],
                "50",
                "60>slot?Math.round(slot-14)-2*Math.floor((slot-14)/4):Math.round(slot-36)",
            ];
        },
    },
    {
        where: "src/cheats/hooks/sneaking.js (SLOTS, FIRST_SLOT, item roll, FIRST_GEM, DOUBLE_GEMSTONES)",
        what: "Sneaking inventory size and start, roll and read order, first gemstone counter and Double Gemstones upgrade",
        actual: (game) => {
            const ninja = functionSource(game, "_customBlock_Ninja").replace(/\s/g, "");
            const drop = ninja.slice(ninja.indexOf('"GenerateItem"'));
            // The hook changes only the first read. Each level formula uses a power, then Auto Trash compares the roll.
            const roll = drop.match(/\.randomFloat\(\);\w+\.h\.(\w+)=/)?.[1];
            const reads = [...drop.matchAll(/\.h\.(\w+)\b(?!=)/g)]
                .filter((m) => m[1] === roll)
                .map((m) => drop.slice(m.index + m[0].length));
            const levelsFirst =
                reads.length > 1 &&
                reads.slice(0, -1).every((s) => /^\),[23]\)\*/.test(s)) &&
                reads.at(-1).startsWith(")<");
            const gem = game.match(
                /getGameAttribute\("OptionsListAccount"\)\[Math\.round\(\s*(\d+)\s*\+[^;]{1,180}?"NjGem"[^;]{0,490}?"NLbonuses"\s*,\s*(\d+)/
            );
            return [
                ninja.match(/"InvSpace"==\w+\)return(\d+)/)?.[1],
                drop.match(/"Blank"==[\w.]+\.getGameAttribute\("Ninja"\)\[(\d+)\+/)?.[1],
                roll,
                levelsFirst ? "level before Auto Trash" : "unknown roll order",
                gem?.[1],
                gem?.[2],
            ];
        },
        expected: (src) => {
            const hook = src("src/cheats/hooks/sneaking.js");
            return [
                hook.match(/SLOTS = (\d+)/)[1],
                hook.match(/FIRST_SLOT = (\d+)/)[1],
                hook.match(/property: "(\w+)"/)[1],
                "level before Auto Trash",
                hook.match(/FIRST_GEM = (\d+)/)[1],
                hook.match(/DOUBLE_GEMSTONES = (\d+)/)[1],
            ];
        },
    },
    {
        where: "src/ui/components/views/account/ninjaItems.js (RELEASED)",
        what: "sneaking items of each kind (before raising a number: does the game drop the new one?)",
        actual: (game) => {
            const codes = new Set([...game.matchAll(/\.h\.(Nj(?:Item|Wep|Gl|TrP|Tr|Gem|Sym)\d+)=/g)].map((m) => m[1]));
            const counts = {};
            for (const code of codes) counts[code.replace(/\d+$/, "")] = (counts[code.replace(/\d+$/, "")] ?? 0) + 1;
            return sorted(Object.entries(counts).map(([kind, count]) => `${kind}: ${count}`));
        },
        expected: (src) =>
            sorted(
                src("src/ui/components/views/account/ninjaItems.js")
                    .match(/RELEASED = \{ ([^}]*) \}/)[1]
                    .split(", ")
            ),
    },
    {
        where: "src/ui/components/views/account/placeNames.js (PLACE_NAMES)",
        what: "places the menu's search knows by name (cList.MapDispName)",
        actual: (game, src) => {
            const names = new Set(readList(game, "MapDispName").map((name) => String(name).replace(/_/g, " ")));
            return placeNames(src).filter((name) => names.has(name));
        },
        expected: (src) => placeNames(src),
    },
    {
        where: "src/ui/pages/world-7/menagerie/menagerie.js",
        what: "Menagerie missions (cList.Research[52])",
        actual: (game) => readList(game, "Research")[52].length,
        expected: 34,
        atLeast: true,
    },
    {
        where: "src/ui/pages/world-7/menagerie/menagerie.js",
        what: "Menagerie unlocks (cList.Research[56])",
        actual: (game) => readList(game, "Research")[56].length,
        expected: 25,
        atLeast: true,
    },
    {
        where: "src/ui/pages/world-7/menagerie/menagerie.js",
        what: "Menagerie boosts (cList.Research[57])",
        actual: (game) => readList(game, "Research")[57].length,
        expected: 25,
        atLeast: true,
    },
    {
        where: "src/ui/pages/account/cards/cards.js (CARD_REGIONS)",
        what: "card regions, by their first card's letter (cList.CardStuff)",
        actual: (game) => readList(game, "CardStuff").map((region) => letterOf(region[0][1])),
        expected: (src) => {
            const block = src("src/ui/pages/account/cards/cards.js").match(/\bCARD_REGIONS = \[([\s\S]*?)\n\]/)?.[1];
            if (block === undefined) throw new Error("no CARD_REGIONS list");
            return [...block.matchAll(/\["([A-Z]+)", "[^"]*"\]/g)].map((m) => m[1]);
        },
    },
    {
        // The page shows a pressed card's bonus as the card screen does; it asks the game for the level itself.
        where: "src/ui/pages/account/cards/cards.js (bonusOf)",
        what: "the card screen's bonus (the card's level times cList.CardStuff[..][..][4])",
        actual: (game) =>
            /RunCodeOfTypeXforThingY\("CardLv",""\+\w+\.string\(this\._GenINFO\[23\]\)\)\*\w+\.asNumber\(this\._GenINFO\[44\]\[4\]\)/.test(
                game
            ),
        expected: true,
    },
    {
        // The card screen draws CardsBorder + the card's level (tier + 1); the page shows tier 1 to 6 in frames 2 to 7.
        where: "src/ui/pages/account/cards/cards.js (FRAMES)",
        what: "card tier frames in the game's files (CardsBorder<n>.png)",
        actual: (game) =>
            sorted(new Set([...game.matchAll(/assets%2Fdata%2FCardsBorder(\d+)\.png/g)].map((m) => m[1]))),
        expected: ["1", "2", "3", "4", "5", "6", "7"],
    },
    {
        where: "src/cheats/helpers/wardrobe/presets.js (cardSet)",
        what: "preset card sets missing from cList.CardSets",
        actual: (game, src) => {
            const keys = new Set(readList(game, "CardSets").map((row) => row[0]));
            const used = src("src/cheats/helpers/wardrobe/presets.js").matchAll(/cardSet: "([^"]+)"/g);
            return sorted(new Set([...used].map((m) => m[1]).filter((key) => !keys.has(key))));
        },
        expected: [],
    },
    {
        where: "src/cheats/helpers/wardrobe (presets.js classIds, special.js, compare.js)",
        what: "the masterclass class ids the Wardrobe's sets and stats name (cList.ClassNames)",
        actual: (game) => {
            const names = readList(game, "ClassNames");
            return { 29: names[29], 40: names[40] };
        },
        expected: { 29: "WIND_WALKER", 40: "ARCANE_CULTIST" },
    },
    {
        where: "src/cheats/helpers/wardrobe/compare.js (ACTIVITIES)",
        what: "the AFK kinds whose hour the game works out (_customBlock_HourlyKillRate)",
        actual: (game) => {
            const src = functionSource(game, "_customBlock_HourlyKillRate");
            if (!src) throw new Error("_customBlock_HourlyKillRate isn't in the game's code");
            // The kinds it takes: the strings its argument (what "SurvivabilityPCT" is compared with) is compared with.
            const kind = src.match(/"SurvivabilityPCT"==(\w+)/)?.[1];
            if (!kind) throw new Error("_customBlock_HourlyKillRate no longer reads SurvivabilityPCT");
            return sorted(new Set([...src.matchAll(new RegExp(`"(\\w+)"==${kind}\\b`, "g"))].map((m) => m[1])));
        },
        expected: (src) => {
            const block = src("src/cheats/helpers/wardrobe/compare.js").match(/\bACTIVITIES = \{([^}]*)\}/)?.[1];
            if (block === undefined) throw new Error("no ACTIVITIES list");
            return sorted([...[...block.matchAll(/\["(\w+)",/g)].map((m) => m[1]), "SurvivabilityPCT"]);
        },
    },
    {
        where: "src/cheats/helpers/wardrobe/planner.js",
        what: "card sets paired with card regions by place (cList.CardSets rows that aren't blank vs cList.CardStuff)",
        actual: (game) => {
            const sets = readList(game, "CardSets").filter((row) => row[0] !== "_").length;
            return sets === readList(game, "CardStuff").length ? "paired" : `${sets} sets`;
        },
        expected: "paired",
    },
    {
        where: "src/ui/config/optionsAccountSchema.json",
        what: "Account Options slots the game reads that the schema doesn't name",
        actual: (game, src) => {
            const schema = JSON.parse(src("src/ui/config/optionsAccountSchema.json"));
            return accountSlots(game).filter((slot) => !(slot in schema));
        },
        expected: [],
    },
    {
        where: "src/ui/pages/world-2/alchemy/4-sigils.js (SIGIL_COUNT)",
        what: "sigils (cList.SigilDesc)",
        actual: (game) => readList(game, "SigilDesc").length,
        expected: 24,
    },
    {
        where: "src/ui/pages/world-3/construction/1-buildings.js (BUILDING_COUNT), src/cheats/cheats/standalone.js",
        what: "construction buildings (cList.TowerInfo); TowerInfo saves levels at 0-26 and max levels at 27-53",
        actual: (game) => readList(game, "TowerInfo").length,
        expected: 27,
    },
    {
        where: "src/cheats/core/saveCopy.js (checkWindows, CHEST_TAB, PLAYERS_PAGE)",
        what: "the start of the script that draws the Codex, Players, Menu and Storage windows: a storage tab, a Players page, a page of servers, and the pictures it names from the save",
        actual: (game) => {
            const code = game.replace(/\n/g, "");
            const servers = code.indexOf('"menuservertab"+');
            const start = code.lastIndexOf('"UISkillIcon"+', servers);
            const init = code.slice(start, code.indexOf(".addListener(", servers));
            const first = (pattern) => init.match(pattern)?.[1];
            return [
                first(/"ChestOrder"\)\[\w+\+(\d+)\*/),
                first(
                    /for\(\w+=0;(\d+)>\w+;\)\w+=\w+\+\+,this\._DummyList\.push\(\w+\._customBlock_addImgInst\("playerselect"/
                ),
                code.match(/WorldSelected\)\/(\d+)\)\);this\._GeneralINFO\.push/)?.[1],
                [...new Set([...init.matchAll(/addImgInst\("(\w+)"\+/g)].map((m) => m[1]))].sort().join(" "),
            ];
        },
        expected: [
            "24",
            "6",
            "160",
            "BribeEye BribeO ChestB ClassIcons Coins Mface RF_Rect RF_RectC RF_Title Stamp UIAnvilArrows UIAnvilArrowsT UIChestTabs UISkillIcon UIchopArrows UIstampTAB menubut menuserver menuservertab playerselect uiqT",
        ],
    },
    {
        where: "src/cheats/helpers/cogBoard.js (WIDTH, BOARD, SHELF, MATRIX, GOALS, gameMade), src/ui/pages/world-3/construction/1-buildings.js (REACH)",
        what: "the cog board: its row, its spots, the shelf's start and page, each pattern's row in cList.CogMatrices, a complete four-part cog's boosts, and the boosts an \"around\" cog gets again",
        actual: (game) => {
            const find = (pattern, src = game) =>
                [...src.replace(/\n/g, "").matchAll(pattern)].map((m) => m.slice(1).join(" "));
            const board = functionSource(game, "_customEvent_WorkbenchStuff2") ?? "";
            const pattern = String.raw`==this\._GenINFO\[8\]\[\w+\]\.h\.h\)`;
            return [
                find(new RegExp(`"row"${pattern}for\\(\\w+=0;(\\d+)>`, "g")),
                find(new RegExp(`"everything"${pattern}for\\(\\w+=0;(\\d+)>`, "g")),
                // The shelf spot a held cog is dropped on: 108 + 15 × the page.
                find(
                    /\((\d+)\+(\d+)\*\w+\.asNumber\(\w+\.__cast\(\w+\.engine\.getGameAttribute\("PixelHelperActor"\)\[8\]/g
                ),
                find(new RegExp(`"(\\w+)"${pattern}this\\._dummynumber3=(\\d+)`, "g")),
                [...new Set(find(/getGameAttribute\("CogMap"\)\[[^\]]+\]\.h\.([ef])=([\d.]+)[,;)]/g, board))],
                find(/getGameAttribute\("CogMap"\)\[\w+\]\.h\.([a-z])=Math\.floor\(50/g),
            ];
        },
        expected: [
            ["12"],
            ["96"],
            ["108 15"],
            ["adjacent 0", "diagonal 1", "left 2", "right 3", "up 4", "down 5", "corners 8", "around 10"],
            ["e 1.25", "f 20"],
            ["e", "f"],
        ],
    },
    {
        where: "src/ui/pages/world-3/construction/1-buildings.js (KINDS, cogIdFor)",
        what: "the board cogs the game has a picture for: each kind's reaches, its A and B picture numbers, the six gems",
        actual: (game) =>
            [
                ...new Set(
                    [...game.matchAll(/assets%2Fdata%2F(Cog(?:[0-3](?:[a-z]{2}|[AB]\d+)|Cry\d))\.png/g)].map(
                        (m) => m[1]
                    )
                ),
            ]
                .sort()
                .join(" "),
        expected: [
            "Cog0A0 Cog0A00 Cog0A1 Cog0B0 Cog0B1 Cog0ad Cog0di",
            "Cog1A0 Cog1A00 Cog1A1 Cog1A2 Cog1B0 Cog1B1 Cog1B2 Cog1ad Cog1di Cog1do Cog1le Cog1ri Cog1up",
            "Cog2A0 Cog2A00 Cog2A1 Cog2A2 Cog2A3 Cog2B0 Cog2B1 Cog2B2 Cog2B3 Cog2ad Cog2co Cog2di Cog2do Cog2le Cog2ri Cog2ro Cog2up",
            "Cog3A0 Cog3A00 Cog3A1 Cog3A2 Cog3A3 Cog3A4 Cog3B0 Cog3B1 Cog3B2 Cog3B3 Cog3B4 Cog3co Cog3cr Cog3do Cog3le Cog3ri Cog3ro Cog3up",
            "CogCry0 CogCry1 CogCry2 CogCry3 CogCry4 CogCry5",
        ].join(" "),
    },
    {
        // Between the item's letter going in and the buy's sound: each counter the buy adds to, and the item it asks for,
        // by a part of its name or by its place in the list.
        where: "src/cheats/helpers/eventShop.js (GIFTS)",
        what: "what buying an Event Shop item gives once: the item, the counter, how many",
        actual: (game) => {
            const code = game.replace(/\n/g, "");
            const buy = code.match(
                /getGameAttribute\("OptionsListAccount"\)\[311\]=(?:""\+)?\w+\.string\((?:(?!_TRIGGEREDtext=).)*?indexOf\("storage_chest"\).*?_TRIGGEREDtext=/
            )?.[0];
            if (!buy) throw new Error("the Event Shop's buy isn't in the game's code");
            const shop = readList(game, "NinjaInfo")[39];
            const gifts = buy.matchAll(
                /(?:indexOf\("(\w+)"\)|(\d+)==this\._GenINFO\[38\]\[[^=]*?)&&\(\w+\.engine\.getGameAttribute\("(\w+)"\)((?:\[\d+\])+)=Math\.round\([^;]*?\+(\d+)\)/g
            );
            return [...gifts].map(([, name, index, list, place, amount]) =>
                [name ?? shop[2 * index].split("_@")[0], `${list}${place}`, amount].join(" ")
            );
        },
        expected: (src) =>
            [
                ...src("src/cheats/helpers/eventShop.js").matchAll(
                    /\{ item: "(\w+)", path: "([^"]+)", amount: (\d+),/g
                ),
            ].map((m) => m.slice(1).join(" ")),
    },
    {
        where: "src/ui/pages/world-3/refinery/refinery.js (REFINERY_COUNT)",
        what: "refinery salts (cList.RefineryInfo)",
        actual: (game) => readList(game, "RefineryInfo").length,
        expected: 9,
    },
    {
        where: "src/ui/pages/world-5/divinity/god.js (GOD_COUNT)",
        what: "gods (cList.GodsInfo)",
        actual: (game) => readList(game, "GodsInfo").length,
        expected: 10,
    },
    {
        where: "src/cheats/helpers/automation/talents.js (SPECIAL, SPECIAL_COUNT)",
        what: "how many talents the order has (cList.TalentOrder), and which star talents the talent menu counts as spent",
        actual: (game) => [
            readList(game, "TalentOrder").length,
            // for (...; 65 > i; ) ... SkillLevels[i + 615]
            ...new Set(
                [
                    ...game
                        .replace(/\n/g, "")
                        .matchAll(/;(\d+)>\w+;\)[^;]{0,120}getGameAttribute\("SkillLevels"\)\[\w+\+(\d+)\]/g),
                ].map((m) => `${m[1]} from ${m[2]}`)
            ),
        ],
        expected: [680, "65 from 615"],
    },
    {
        where: "src/ui/pages/automation/talents/talents.js (specialPages)",
        what: "where the Special talent menu skips the first arrow and how many talents it advances per page",
        // TalentOrder[cell - floor(cell / 10) + 615 + 13 * (0 - SkillTabSelected)]
        actual: (game) =>
            game
                .replace(/\n/g, "")
                .match(/TalentOrder\[[\w.]+-Math\.floor\([\w.]+\/(\d+)\)\+615\+(\d+)\*\(0-/)
                ?.slice(1)
                .map(Number),
        expected: [10, 13],
    },
    {
        where: "src/ui/pages/world-7/legend-talents/legend-talents.js (LATER)",
        what: "the Legend Talents a Menagerie unlock names, and that unlock's number",
        actual: (game) => {
            const code = game.replace(/\n/g, "");
            const named = [...code.matchAll(/LegendTalents\[(\d+)\]\[0\]="([^"]+)"/g)].map((m) => `${m[1]} ${m[2]}`);
            const unlock = /"UnlockOwned",(\d+),0\)&&\([^;]{0,80}LegendTalents\[/.exec(code)?.[1];
            return [...named, unlock];
        },
        expected: ["40 Minehead_My_Beloved", "41 Two_Time_Jelly_Operation", "14"],
    },
    {
        where: "src/ui/pages/world-7/research/observations.js (OBSERVATIONS)",
        what: "research observations (cList.Occurrences)",
        actual: (game) => readList(game, "Occurrences").length,
        expected: 80,
    },
    {
        where: "src/ui/pages/account/clickers/3-bubba.js",
        what: "Bubba upgrades, traits, gifts and smoke bonuses (cList.BubbaUpg, Spelunky[36], [39], [34])",
        actual: (game) => {
            const spelunky = readList(game, "Spelunky");
            return [readList(game, "BubbaUpg").length, spelunky[36].length, spelunky[39].length, spelunky[34].length];
        },
        expected: [28, 6, 6, 5],
    },
    {
        where: "src/ui/pages/world-6/emperor/emperor.js",
        what: "Emperor bonus descriptions, amounts and fight mapping (cList.EmperorBon)",
        actual: (game) => readList(game, "EmperorBon").map((row) => row.length),
        expected: [12, 12, 48],
    },
    {
        where: "src/cheats/cheats/dangerous.js (chips), src/cheats/cheats/worlds.js",
        what: "lab chips (cList.ChipDesc); the cheats loop over chips 0-21",
        actual: (game) => readList(game, "ChipDesc").length,
        expected: 22,
    },
    {
        where: "src/ui/pages/world-4/laboratory/chips.js (OPENS_AT)",
        what: "chip slots a character has in the lab, and the lab level each one opens at",
        actual: (game) =>
            [
                ...(game
                    .replace(/\n/g, "")
                    .match(/push\(-40\);this\._GenINFO\.push\(\[\]\);((?:this\._GenINFO\[\d+\]\.push\(\d+\);)+)/)?.[1]
                    .matchAll(/push\((\d+)\)/g) ?? []),
            ].map((m) => m[1]),
        expected: (src) =>
            src("src/ui/pages/world-4/laboratory/chips.js")
                .match(/OPENS_AT = \[([^\]]*)\]/)[1]
                .split(", "),
    },
    {
        where: "src/ui/pages/world-6/farming/farming.js (MARKET_SIZE)",
        what: "farming market upgrades, 2 markets of 8 (cList.MarketInfo)",
        actual: (game) => readList(game, "MarketInfo").length,
        expected: 16,
    },
    {
        where: "src/cheats/helpers/automation/exotic.js (UPGRADES)",
        what: "Exotic Market upgrades the week's offers are rolled from, and the row that saves a buy (cList.MarketExoticInfo)",
        actual: (game) => {
            const list = readList(game, "MarketExoticInfo");
            return [
                list.filter(([name]) => name !== "NAME_MAGNI").length,
                list.findIndex(([name]) => name === "FREEXOTIC"),
            ];
        },
        expected: [60, 39],
    },
    {
        where: "src/cheats/helpers/automation/farming.js (GMO)",
        what: "the market's GMO upgrades, by row (cList.MarketInfo; FarmUpg is 2 + row), and the crops each asks for",
        actual: (game) =>
            readList(game, "MarketInfo").flatMap(([name, text], row) =>
                /_GMO$/.test(name) ? [`${row} ${name} ${/you_have_(\w+)/.exec(text)[1]}`] : []
            ),
        expected: [
            "9 EVOLUTION_GMO 200_of",
            "10 SPEED_GMO 1000_of",
            "12 EXP_GMO 2500_of",
            "14 VALUE_GMO 10000_of",
            "15 SUPER_GMO 100K",
        ],
    },
    {
        where: "src/cheats/helpers/automation/farming.js (MEDAL), src/cheats/cheats/automation.js (farmingFinalCrop)",
        what: "the Medal seed's row and the last Glassy crop (cList.SeedInfo)",
        actual: (game) =>
            readList(game, "SeedInfo").flatMap(([name, row, , last]) => (row >= 5 ? [`${row} ${name} ${last}`] : [])),
        expected: ["5 GLASSY 229", "6 MEDAL 329"],
    },
    {
        where: "src/ui/components/views/account/farmBeds.js (PLOT_COUNT, growthOf, MOST_TIMES), FarmField.js (UPGRADE_COUNT)",
        what: "a farm's plots and Land Rank upgrades, how long a seed grows (seed 6's its own), and what an overgrown plant counts at most",
        actual: (game) => {
            const farm = functionSource(game, "_customBlock_FarmingStuffs") ?? "";
            const number = (pattern) => Number(farm.match(pattern)?.[1]);
            return [
                number(/"PlotOwned"==\w+\)return Math\.round\(Math\.min\((\d+),/),
                // The points spent: a loop over the plots' ranks, then one over the upgrades' levels.
                number(/"LankRankPTSleft"==[^]*?=0;(\d+)>/),
                number(/"LankRankPTSleft"==[^]*?=0;\d+>[^]*?=0;(\d+)>/),
                number(/"GrowthReq"==\w+\)return 6==[^?]*\?(\d+)\*/),
                number(/"GrowthReq"==[^:]*:(\d+)\*Math\.pow\(1\.5,/),
                number(/"OGmulti"==\w+\)return Math\.min\((\w+),Math\.max\(1,Math\.pow\(2,/),
            ];
        },
        expected: [36, 36, 20, 25200, 14400, 1e9],
    },
    {
        where: "src/ui/pages/world-4/breeding/4-fenceyard.js (storageSize, YARD_SLOTS)",
        what: "mob storage: slots a row and more a row for each GemItemsPurchased[124]; Fenceyard slots: the first ones and more for each GemItemsPurchased[125]",
        actual: (game) => [
            ...(
                game.match(
                    /Math\.round\((\d+)\+(\d+)\*\w\.asNumber\(\w\.engine\.getGameAttribute\("GemItemsPurchased"\)\[124\]\)\)/
                ) ?? []
            ).slice(1),
            ...(
                game.match(
                    /"FenceYardSlots"==\w\)return Math\.round\((\d+)\+\([^;]*?\+(\d+)\*\w\.asNumber\(\w\.engine\.getGameAttribute\("GemItemsPurchased"\)\[125\]/
                ) ?? []
            ).slice(1),
        ],
        expected: ["12", "4", "5", "2"],
    },
    {
        where: "src/ui/pages/world-4/breeding/4-fenceyard.js (BREEDER, SHINY)",
        what: "genes 4 and 5 (cList.PetGenes)",
        actual: (game) =>
            readList(game, "PetGenes")
                .slice(4, 6)
                .map((row) => row[0]),
        expected: ["Breeder", "Shiny"],
    },
    {
        where: "src/ui/pages/world-4/breeding/5-territory.js (TERRITORIES)",
        what: "rows of cList.TerritoryInfo when the page had 26 territories, one per spice",
        actual: (game) => readList(game, "TerritoryInfo").length,
        expected: 29,
    },
    {
        where: "src/ui/pages/world-4/breeding/6-arena.js (ARENAS' pictures)",
        what: "how many bonuses the Mob Arena and the Crucible have (cList.LabMainBonusDESC, RANDOlist[53] and [115])",
        actual: (game) => [
            readList(game, "LabMainBonusDESC").length,
            readList(game, "RANDOlist")[53].length,
            readList(game, "RANDOlist")[115].length,
        ],
        expected: [32, 16, 16],
    },
    {
        where: "src/ui/pages/world-4/rift/rift.js (GIVES, needOf)",
        what: "the names of what the Rift unlocks, every fifth of cList.RiftStuff[1] from the third on",
        actual: (game) => readList(game, "RiftStuff")[1].filter((_, i) => i % 5 === 2),
        expected: (src) =>
            [...src("src/ui/pages/world-4/rift/rift.js").matchAll(/^ {4}"([^"]+)": "/gm)].map((m) =>
                m[1].replace(/ /g, "_")
            ),
    },
    {
        where: "src/ui/pages/world-5/sailing/sailing.js (CAPTAIN_LOOKS, BOAT_LOOKS), src/cheats/helpers/gamePictures.js (captainPicture)",
        what: "Sailing's captain rarities and the frames from one to the next, and how many looks a boat has",
        actual: (game) => [
            ...(
                game.match(
                    /setAnimation\("Captain"\);\s*for\(\w=0;(\d+)>\w;\)\w=\w\+\+,this\.actor\.setCurrentFrame\((\d+)\*\w\)/
                ) ?? []
            ).slice(1),
            ...(
                game.match(
                    /setAnimation\("CaptBoat"\);\s*for\(\w=0;(\d+)>\w;\)\w=\w\+\+,this\.actor\.setCurrentFrame\(\w\)/
                ) ?? []
            ).slice(1),
        ],
        expected: ["7", "18", "8"],
    },
    {
        where: "src/ui/pages/world-1/resource-fund/resource-fund.js (TABS), src/cheats/helpers/automation/resfund.js",
        what: "Resource Fund tabs and the size of the placeholder tabs Choppin, Fishing, Catching (cList.ResourceFund)",
        actual: (game) => {
            const tabs = readList(game, "ResourceFund");
            return [tabs.length, ...tabs.slice(1, 4).map((tab) => tab.length)];
        },
        expected: [5, 9, 15, 10],
    },
    {
        where: "src/cheats/helpers/automation/clickers.js",
        what: "owl upgrades: Orion rows 0-8, Poppy 9-20, Tar Pit 21-28 (cList.Owlz)",
        actual: (game) => readList(game, "Owlz").length,
        expected: 29,
    },
    {
        where: "src/ui/pages/world-5/sailing/sailing.js (ISLAND_NAMES)",
        what: "sailing islands, named by the page (cList.IslandInfo)",
        actual: (game) => readList(game, "IslandInfo").length,
        expected: (src) => stringsOf(src("src/ui/pages/world-5/sailing/sailing.js"), "ISLAND_NAMES").length,
    },
    {
        where: "src/ui/pages/world-5/hole/2-caverns.js (CAVERNS)",
        what: "the Hole's caverns, each with its own numbers on the page (cList.HolesInfo[68], BRUH is one to come)",
        actual: (game) => readList(game, "HolesInfo")[68].filter((name) => name !== "BRUH").length,
        expected: 18,
    },
    {
        where: "src/ui/pages/world-5/hole/2-caverns.js (WATERS)",
        what: "the Fountain's waters, named by the page (cList.HoleFountUPG)",
        actual: (game) => readList(game, "HoleFountUPG").length,
        expected: (src) => stringsOf(src("src/ui/pages/world-5/hole/2-caverns.js"), "WATERS").length,
    },
    {
        where: "src/ui/pages/world-3/worship/worship.js (WORSHIP_TOTEM_NAMES)",
        what: "worship totems, named by the page (cList.WorshipInfo)",
        actual: (game) => readList(game, "WorshipInfo").length,
        expected: (src) => stringsOf(src("src/ui/pages/world-3/worship/worship.js"), "WORSHIP_TOTEM_NAMES").length,
    },
    {
        where: "src/ui/pages/world-3/death-note/death-note.js (WORLD_LABELS)",
        what: "Death Note worlds (cList.DeathNoteMobs)",
        actual: (game) => readList(game, "DeathNoteMobs").length,
        expected: (src) => stringsOf(src("src/ui/pages/world-3/death-note/death-note.js"), "WORLD_LABELS").length,
    },
    {
        where: "src/ui/pages/world-3/death-note/death-note.js (MINIBOSS_SKULLS, WORLD_SKULLS)",
        what: "the kills each Death Note skull needs (DeathNoteRank): a miniboss's, then a world mob's",
        actual: (game) => {
            const rank = game.match(/"DeathNoteRank"==\w\)return 7842==\w\?([^;]*);/)?.[1];
            if (!rank) throw new Error("DeathNoteRank isn't in the game's code the way it was");
            return [...rank.matchAll(/([\d.]+(?:[eE]\d+)?)>\w\?/g)].map((m) => Number(m[1]));
        },
        expected: (src) => {
            const page = src("src/ui/pages/world-3/death-note/death-note.js");
            const steps = (name) =>
                page
                    .match(new RegExp(`\\b${name} = \\[([^\\]]*)\\]`))[1]
                    .split(",")
                    .map(Number);
            return [...steps("MINIBOSS_SKULLS"), ...steps("WORLD_SKULLS")];
        },
    },
    {
        where: "src/ui/pages/account/clickers/2-poppy.js (SPIRALS_GIVE)",
        what: "what each of Poppy's Spirals gives, in the game's words",
        actual: (game, src) => {
            const words = src("src/ui/pages/account/clickers/2-poppy.js").match(/SPIRALS_GIVE =\s*"([^"]+)"/)[1];
            return game.includes(words) ? words : null;
        },
        expected: (src) => src("src/ui/pages/account/clickers/2-poppy.js").match(/SPIRALS_GIVE =\s*"([^"]+)"/)[1],
    },
    {
        where: "src/cheats/helpers/gamePictures.js (SKULL_FONT)",
        what: "the font the Death Note writes its skulls in, letters 0 to 7",
        // The first font set after the game picks the letter "7", and the one it then writes the letter in.
        actual: (game) =>
            game
                .replace(/\n/g, "")
                .match(
                    /_DummyText2="7"\)(?:(?!getFont).){0,900}getFont\((\d+)\)\);[\w$]+\.drawString\(this\._DummyText2,/
                )?.[1] ?? null,
        expected: (src) => src("src/cheats/helpers/gamePictures.js").match(/\bSKULL_FONT = (\d+)/)[1],
    },
    {
        where: "src/cheats/helpers/gamePictures.js (DOT_FONT, DOTS)",
        what: "the font the world map writes its place dots in, and their letters",
        actual: (game, src) => {
            const [, font, code] =
                game
                    .replace(/\n/g, "")
                    .match(/getFont\((\d+)\)\);for\(b=0;50>b;\)e=b\+\+,this\._DummyRepeatIndex=(.{4500})/) ?? [];
            return [font, ...pictureNames(src, "DOTS").filter((letter) => code?.includes(`drawString("${letter}"`))];
        },
        expected: (src) => [
            src("src/cheats/helpers/gamePictures.js").match(/\bDOT_FONT = (\d+)/)[1],
            ...pictureNames(src, "DOTS"),
        ],
    },
    {
        where: "src/cheats/helpers/gamePictures.js (SUSHI_SIGNS, GAMING_SIGNS, CLICKER_SIGNS)",
        what: "the fonts and letters of the Sushi Station's signs (Bucks, Fuel, a perfect sushi's), Gaming's and the clickers'",
        actual: (game, src) => {
            const code = game.replace(/\n/g, "");
            // Each letter is written with its font set last before it.
            return sushiSigns(src).filter((sign) => {
                const [font, letter] = sign.split(" ");
                return new RegExp(`getFont\\(${font}\\)(?:(?!getFont).){0,900}"\\${letter}"`).test(code);
            });
        },
        expected: (src) => sushiSigns(src),
    },
    {
        where: "src/cheats/helpers/gamePictures.js (GAMING_SIGNS.Bits)",
        what: "the font the game writes amounts of bits in, and the sign out of its list of coins",
        actual: (game, src) => {
            const code = game.replace(/\n/g, "");
            const [, font, sign] = src("src/cheats/helpers/gamePictures.js").match(/Bits: \[(\d+), "(\\u[0-9a-f]{4})"/);
            const written = new RegExp(
                `getFont\\(${font}\\)(?:(?!getFont).){0,900}NotateNumber\\([^;]{0,200}"Bits"\\)`
            ).test(code);
            const coins = code.match(/CoinStrings=function\(\)\{return"([^"]+)"/)?.[1] ?? "";
            return written && coins.includes(sign) ? [font, sign] : null;
        },
        expected: (src) =>
            [...src("src/cheats/helpers/gamePictures.js").match(/Bits: \[(\d+), "(\\u[0-9a-f]{4})"/)].slice(1),
    },
    {
        where: "src/cheats/helpers/gamePictures.js (HARP_FONT, HARP_NOTES)",
        what: "the font of The Hole's harp strings, and the letter of the first",
        // Letter 13 is "m": Number2Letter starts with "_".
        actual: (game) => {
            const [, font, first] =
                game
                    .replace(/\n/g, "")
                    .match(
                        /"StringTypesOwned",0,0\)\|0;b<e;\)f=b\+\+,\w\.setFont\(\w\.getFont\((\d+)\)\),\w\.drawString\(""\+\w\.string\(a\.engine\.getGameAttribute\("Number2Letter"\)\[Math\.round\((\d+)\+f\)/
                    ) ?? [];
            return font ? [font, String.fromCharCode(96 + Number(first))] : null;
        },
        expected: (src) => {
            const text = src("src/cheats/helpers/gamePictures.js");
            return [text.match(/\bHARP_FONT = (\d+)/)[1], text.match(/\bHARP_NOTES = "(\w)/)[1]];
        },
    },
    {
        where: "src/cheats/helpers/gamePictures.js (DREAM_FONT, dreamPicture)",
        what: "the font of Equinox's upgrades and how many it draws (the last one's letter is empty)",
        actual: (game) =>
            game
                .replace(/\n/g, "")
                .match(/getFont\((\d+)\)\);for\(b=0;(\d+)>b;\)f=b\+\+,\w+\._customBlock_Dreamstuff\("UpgUnlocked"/)
                ?.slice(1) ?? null,
        expected: (src) => {
            const text = src("src/cheats/helpers/gamePictures.js");
            const last = text.match(/\^Upg\(\\d\|1\[0-(\d)\]\)/)[1];
            return [text.match(/\bDREAM_FONT = (\d+)/)[1], String(10 + Number(last) + 2)];
        },
    },
    {
        where: "src/cheats/helpers/gamePictures.js (CLICKER_UPGRADES)",
        what: "the letters of Orion's upgrades' pictures, and of Poppy's and the Tar Pit's (one string in the game)",
        actual: (game, src) => clickerLetters(src).filter((letters) => game.includes(`"${letters}"`)),
        expected: (src) => clickerLetters(src),
    },
    {
        where: "src/cheats/helpers/gamePictures.js (PAGE_FILES, BACKGROUNDS)",
        what: "the files of the menu pages' pictures and the worlds' backgrounds, in the game's list of its files",
        actual: (game, src) => {
            const listed = game.replace(/\n/g, "");
            return pageFiles(src).filter((name) => listed.includes(`assets%2Fdata%2F${name}.png`));
        },
        expected: (src) => pageFiles(src),
    },
    {
        where: "src/cheats/helpers/gamePictures.js (TOWN)",
        what: "the names of the menu pages' town pictures, as the game's code writes them (Weekly1 as Weekly and a number)",
        actual: (game, src) => {
            const code = game.replace(/\n/g, "");
            return pictureNames(src, "TOWN").filter((name) =>
                [name, name.replace(/\d+$/, "")].some((n) => code.includes(`"${n}"`))
            );
        },
        expected: (src) => pictureNames(src, "TOWN"),
    },
    {
        where: "src/ui/pages/world-4/tome/tome.js (PICTURES)",
        what: "the Tome's records (cList.Tome), each with the picture of what it counts",
        actual: (game) => readList(game, "Tome").length,
        expected: (src) => tomePictures(src).length,
    },
    {
        where: "src/ui/pages/world-1/ore-munchers/ore-munchers.js (MUNCHERS)",
        what: "ore munchers and their foods (cList.OreMunch)",
        actual: (game) => readList(game, "OreMunch").map((foods) => foods.length),
        expected: (src) => stringsOf(src("src/ui/pages/world-1/ore-munchers/ore-munchers.js"), "MUNCHERS").map(() => 5),
    },
    {
        where: "src/cheats/helpers/automation/shops.js (reached)",
        what: "the world map's gates: world w opens with the town portal of the world before, KillsLeft2Advance[50 * (w - 2)]",
        actual: (game) =>
            Object.fromEntries(
                [
                    ...game.matchAll(
                        /0>=\w+\.asNumber\(\w+\.engine\.getGameAttribute\("KillsLeft2Advance"\)\[(\d+)\]\[0\]\)&&\s*\(this\._GenINFO\[58\]=(\d+)\)/g
                    ),
                ].map((m) => [m[2], Number(m[1])])
            ),
        expected: { 2: 0, 3: 50, 4: 100, 5: 150, 6: 200, 7: 250 },
    },
];

// Maps compare by their entries, whatever order their keys come in.
const canonical = (value) => JSON.stringify(isObject(value) ? Object.entries(value).sort() : value);
const same = (a, b) => canonical(a) === canonical(b);
const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const show = (value) => (Array.isArray(value) ? `[${value.join(", ")}]` : JSON.stringify(value));

// The difference in plain words. A long list or a map names only what changed.
function describe(expected, actual, atLeast) {
    if (isObject(expected) && isObject(actual)) {
        const keys = sorted(new Set([...Object.keys(expected), ...Object.keys(actual)]));
        const changed = keys.filter((k) => expected[k] !== actual[k]);
        return changed
            .map((k) => `${k}: the injector has ${expected[k] ?? "none"}, the game ${actual[k] ?? "none"}`)
            .join("; ");
    }
    if (Array.isArray(expected) && Array.isArray(actual) && Math.max(expected.length, actual.length) > 16) {
        const added = actual.filter((x) => !expected.includes(x));
        const gone = expected.filter((x) => !actual.includes(x));
        const parts = [];
        if (added.length) parts.push(`the game has ${show(added)} that the injector doesn't`);
        if (gone.length) parts.push(`the injector has ${show(gone)} that the game doesn't`);
        if (parts.length) return parts.join("; ");
    }
    return `the injector expects ${atLeast ? "at least " : ""}${show(expected)}, the game has ${show(actual)}`;
}

// Rows of a game list the code reads by a fixed place (cList.Research[52], readCList("Spelunky[36]")) -> the files.
// A row the game puts in before it moves every later one, as v145's card set at 10 did. Each row's first entry is
// pinned in game-assumptions.json, so a moved row shows as changed first entries.
const ROW = /(?:\bcList\.|\breadCList\(\s*["'`])(\w+)\[(\d+)\]/g;
export function indexedRows(dir = root) {
    const rows = new Map();
    const walk = (d) => {
        for (const e of fs.readdirSync(d, { withFileTypes: true })) {
            const p = path.join(d, e.name);
            if (e.isDirectory()) walk(p);
            else if (p.endsWith(".js") && !p.includes(`${path.sep}vendor${path.sep}`)) {
                const rel = path.relative(dir, p).replaceAll("\\", "/");
                for (const [, list, i] of fs.readFileSync(p, "utf8").matchAll(ROW)) {
                    const row = `${list}[${i}]`;
                    if (!rows.has(row)) rows.set(row, new Set());
                    rows.get(row).add(rel);
                }
            }
        }
    };
    for (const d of ["src/cheats", "src/ui"]) walk(path.join(dir, d));
    return new Map([...rows].sort(([a], [b]) => a.localeCompare(b)));
}

export const PINS_PATH = path.join(root, "scripts", "game-assumptions.json");
// A row's first three entries, short: enough that two rows starting with the same number ("0") still differ, and a
// row that only grows at its end keeps its pin.
export const rowPin = (game, row) => {
    const [, list, i] = /^(\w+)\[(\d+)\]$/.exec(row);
    const value = readList(game, list)[Number(i)];
    return value === undefined ? null : JSON.stringify(Array.isArray(value) ? value.slice(0, 3) : value).slice(0, 100);
};

// What no longer holds, one readable line each. `src` reads an injector file by its path from the repo root.
export function checkAssumptions(
    game,
    {
        assumptions = ASSUMPTIONS,
        pins = JSON.parse(fs.readFileSync(PINS_PATH, "utf8")).rows,
        rows = indexedRows(),
        src = (file) => fs.readFileSync(path.join(root, file), "utf8"),
    } = {}
) {
    const broken = [];
    for (const a of assumptions) {
        try {
            const expected = typeof a.expected === "function" ? a.expected(src) : a.expected;
            const actual = a.actual(game, src);
            if (a.atLeast ? actual >= expected : same(actual, expected)) continue;
            broken.push(`- ${a.where}: ${a.what}: ${describe(expected, actual, a.atLeast)}`);
        } catch (err) {
            broken.push(`- ${a.where}: ${a.what}: couldn't read it (${err.message})`);
        }
    }
    for (const [row, pinned] of Object.entries(pins)) {
        const where = `${[...(rows.get(row) ?? ["(no longer used)"])].join(", ")}: cList.${row}`;
        try {
            const now = rowPin(game, row);
            if (now !== pinned)
                broken.push(
                    `- ${where} started with ${pinned}, now ${now}: a row put in or taken out before it moves it`
                );
        } catch (err) {
            broken.push(`- ${where}: couldn't read it (${err.message})`);
        }
    }
    return broken;
}

async function main(args) {
    const pin = args[0] === "pin";
    const all = pin && args[1] === "--all";
    const source = args[Number(pin) + Number(all)];
    const { text, meta } = await loadGame(source ?? (await findWebGameUrl()));
    if (pin) {
        // Without --all a row already pinned keeps its pin, so a moved row nobody fixed yet stays reported.
        const old = all || !fs.existsSync(PINS_PATH) ? {} : JSON.parse(fs.readFileSync(PINS_PATH, "utf8")).rows;
        const rows = {};
        for (const row of indexedRows().keys()) rows[row] = row in old ? old[row] : rowPin(text, row);
        const added = Object.keys(rows).filter((row) => !(row in old));
        fs.writeFileSync(PINS_PATH, `${JSON.stringify({ game: meta, rows }, null, 4)}\n`);
        console.log(
            `game-assumptions.json: ${added.length} of ${Object.keys(rows).length} rows pinned from ${meta.source}`
        );
        return 0;
    }
    const broken = checkAssumptions(text);
    const total = ASSUMPTIONS.length + Object.keys(JSON.parse(fs.readFileSync(PINS_PATH, "utf8")).rows).length;
    if (!broken.length) {
        console.log(`game assumptions: all ${total} hold for ${meta.source}`);
        return 0;
    }
    console.error(`${broken.length} of ${total} game assumptions don't hold for ${meta.source}:`);
    for (const line of broken) console.error(line);
    return 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    process.exitCode = await main(process.argv.slice(2)).catch((err) => {
        console.error(err.message);
        return 1;
    });
}

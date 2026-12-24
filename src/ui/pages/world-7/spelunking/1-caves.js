/**
 * World 7 - Spelunking: Caves
 *
 * The caves, each with its records, and the objects they hold, clear once they are discovered; then any stored object the
 * game's list doesn't know.
 *
 * Data sources:
 *   gga.Spelunk[1][c], [47][c], [2][c], [44][c] - cave c's deepest layer, manic deepest layer, biggest haul, grand
 *                                                discoveries (up to 10)
 *   gga.Spelunk[6]                              - the destroyed objects discovered, by id ("Rock_0_1")
 *   cList.Spelunky[6], [14], SpelunkRocks       - the caves' names and what each unlocks, each cave's objects
 *
 * Pictures (the game's "Cave" files): Door<c> for cave c's way in, Rock<letter><i> for its object i, the letter its cave's
 * (Number2Letter: "_" the first, then "a").
 */
import { definePage } from "../../../menu/menuModel.js";
import { gga, readCList } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { UpgradesPage } from "../../../components/views/account/components/UpgradesPage.js";
import { cleanName, toInt, writeVerified } from "../../../components/views/account/accountShared.js";

const DISCOVERED = "Spelunk[6]";
const GRAND_DISCOVERIES = 10;
const LETTERS = "_abcdefghijklmn";
const RECORDS = [
    { key: "deepest", label: "Deepest", path: "Spelunk[1]" },
    { key: "manic", label: "Manic deepest", path: "Spelunk[47]" },
    { key: "haul", label: "Biggest haul", path: "Spelunk[2]", running: true },
    { key: "discoveries", label: "Grand discoveries", path: "Spelunk[44]", max: GRAND_DISCOVERIES },
];

const namesOf = (raw) =>
    toIndexedArray(raw ?? [])
        .map((entry) => String(entry ?? ""))
        .filter(Boolean);
/** The caves the game names: the ones it keeps for later are "Name11" with a number for their words. */
const readCaves = async () => {
    const [names, texts, rocks] = (
        await Promise.all([readCList("Spelunky[6]"), readCList("Spelunky[14]"), readCList("SpelunkRocks")])
    ).map((raw) => toIndexedArray(raw ?? []));
    const about = (cave) => String(texts[cave] ?? "").trim();
    return {
        caves: names
            .map((name, cave) => ({ cave, name: cleanName(name), text: about(cave) }))
            .filter(({ name, text }) => name && !/^Name\d+$/i.test(name) && text && !/^\d+$/.test(text)),
        objects: rocks.flatMap((all, cave) =>
            toIndexedArray(all ?? [])
                .slice(0, -1)
                .map((rock, i) => ({ cave, i, object: String(toIndexedArray(rock ?? [])[0] ?? "") }))
                .filter(({ object }) => object)
        ),
    };
};

// Edits start from the game's list as it is now, not the page's last read: the game adds to it as objects are destroyed.
// The whole list in one write, so Undo has the list as it was.
const addObjects = async (ids) => {
    const now = namesOf(await gga(DISCOVERED));
    const missing = ids.filter((id) => !now.includes(id));
    if (missing.length) await writeVerified(DISCOVERED, [...now, ...missing]);
};
const removeObject = async (id) => {
    const now = namesOf(await gga(DISCOVERED));
    if (now.includes(id))
        await writeVerified(
            DISCOVERED,
            now.filter((other) => other !== id)
        );
};

const read = async () => {
    const [{ caves, objects }, discovered, ...records] = await Promise.all([
        readCaves(),
        gga(DISCOVERED),
        ...RECORDS.map(({ path }) => gga(path)),
    ]);
    const found = new Set(namesOf(discovered));
    const caveThings = caves.map(({ cave, name, text }) => ({
        id: `cave-${cave}`,
        name,
        picture: `cave:Door${cave}`,
        lines: [`Lore: ${cleanName(text).replace(/\s*@\s*/g, " ")}`],
        note: (deepest) => `Depth ${deepest.toLocaleString("en-US")}`,
        fields: RECORDS.map(({ path, ...record }, r) => {
            const held = toIndexedArray(records[r] ?? [])[cave];
            return {
                ...record,
                path: `${path}[${cave}]`,
                value: record.running
                    ? Math.max(0, Number(held) || 0)
                    : Math.min(record.max ?? Infinity, toInt(held, { min: 0 })),
            };
        }),
    }));
    const objectOf = (object, picture, lines = []) => ({
        id: `object-${object}`,
        name: cleanName(object),
        picture,
        lines,
        on: {
            label: "Discovered",
            off: "Not found",
            value: found.has(object),
            write: (on) => (on ? addObjects([object]) : removeObject(object)),
        },
    });
    const known = new Set(objects.map(({ object }) => object));
    const job = { id: "objects", label: "Objects" };
    const word = (n) => (n === 1 ? "object" : "objects");
    const flip = {
        on: "Add all",
        did: "discovered",
        write: (all) => addObjects(all.map(({ id }) => id.slice("object-".length))),
    };
    const nameOf = (cave) => caves.find((each) => each.cave === cave)?.name ?? `Cave ${cave + 1}`;
    const byCave = [...new Set(objects.map(({ cave }) => cave))].map((cave) => ({
        id: `objects-${cave}`,
        label: nameOf(cave),
        job,
        word,
        flip,
        things: objects
            .filter((each) => each.cave === cave)
            .map(({ object, i }) => objectOf(object, `cave:Rock${LETTERS[cave]}${i}`)),
    }));
    return [
        {
            id: "caves",
            label: "Caves",
            columns: [5],
            large: true,
            word: (n) => (n === 1 ? "cave" : "caves"),
            sets: [{ field: "deepest", label: "Deepest" }],
            things: caveThings,
        },
        ...byCave,
        {
            id: "objects-other",
            label: "Other",
            job,
            word,
            things: [...found]
                .filter((object) => !known.has(object))
                .map((object) => objectOf(object, "", ["Not a known object"])),
        },
    ];
};

// Its lines, for the menu's search.
const lines = async () => {
    const { caves, objects } = await readCaves();
    return [...caves.map(({ name }) => [name]), ...objects.map(({ object }) => [cleanName(object)])];
};

export default definePage({
    id: "w7.spelunking.caves",
    world: 7,
    system: "Spelunking",
    tab: "Caves",
    description: "Cave records and the destroyed objects you have discovered.",
    keywords: ["Spelunk", "Cave Records", "Destroyed Objects"],
    lines,
    component: () =>
        UpgradesPage({
            title: "Caves",
            description: "Each cave's records, and the destroyed objects you have discovered.",
            what: "Cave",
            word: (n) => (n === 1 ? "cave" : "caves"),
            read,
            empty: "No caves found",
        }),
});

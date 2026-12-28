/**
 * W4 - Tome
 *
 * Data sources:
 *   gga.DNSM.h.TomeQTY[n]   - record n's value as the Tome counted it when it was last opened
 *   TOME_EDITORS' paths     - what a record with a field says now
 *   cList.Tome[n][0]        - the record's name
 *   cList.NinjaInfo[32]     - the game's order of the records
 *
 * Two parts, each in the game's order. A record the injector can change is pressed, and its field on the right writes
 * to where the game keeps the value (TOME_EDITORS); the others show their value as plain text, since the Tome only
 * counts them. The game has no pictures for records, so each has one of the thing it counts (PICTURES).
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { gga, readCList, readGgaMany } from "../../../services/api.js";
import { art, loadArt } from "../../../services/gamePictures.js";
import { PagePicture } from "../../../components/PagePicture.js";
import { toIndexedArray } from "../../../utils/index.js";
import { formatNumber } from "../../../utils/numberFormat.js";
import { EditableNumberRow } from "../../../components/views/account/EditableNumberRow.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import {
    ACCOUNT,
    PressHead,
    PressSide,
    PressTile,
    usePress,
} from "../../../components/views/account/components/PressPage.js";
import {
    BoxGrid,
    PressAllLine,
    PressFrame,
    PressList,
    PressPart,
    PressRest,
    SetAllLevels,
    useFailures,
    useTiles,
} from "../../../components/views/account/components/PressParts.js";
import { shownBySearch } from "../../../menu/pageSearch.js";
import {
    GODS_LIMIT,
    ORION_LIMIT,
    adjustFormattedIntInput,
    cleanName,
    getOrCreateState,
    isOverLimit,
    largeFormatter,
    largeParser,
    resolveNumberInput,
    useWriteStatus,
    writeVerified,
} from "../../../components/views/account/accountShared.js";

const { div, span } = van.tags;

const TOME_VALUES_PATH = "DNSM.h.TomeQTY";
const directOption = (index) => ({ path: `OptionsListAccount[${index}]` });
const reciprocalOption = (index) => ({
    path: `OptionsListAccount[${index}]`,
    shown: (kept) => 1 / kept,
    toWrite: (value) => (value === 0 ? null : 1 / value),
    toShow: (kept) => 1 / kept,
});
const thousandMinusOption = (index) => ({
    path: `OptionsListAccount[${index}]`,
    shown: (kept) => 1000 - kept,
    toWrite: (value) => 1000 - value,
    toShow: (kept) => 1000 - kept,
});
const powerOfTwoOption = (index) => ({
    path: `OptionsListAccount[${index}]`,
    shown: (kept) => 2 ** kept,
    toWrite: (value) => (value <= 0 ? null : Math.log2(value)),
    toShow: (kept) => 2 ** kept,
});
// Its record shows 1 to 13: the row has that cap and floor, so Max and Set all stay inside them (#247).
const roundedClampedPlusOneOption = (index) => ({
    path: `OptionsListAccount[${index}]`,
    shown: (kept) => Math.round(Math.min(12, kept) + 1),
    cap: 13,
    min: 1,
    normalize: (value) => Math.round(Math.max(1, Math.min(13, value))),
    toWrite: (value) => Math.max(0, Math.min(12, Math.round(value) - 1)),
    toShow: (kept) => Math.min(12, kept) + 1,
});
const roundedOption = (index) => ({
    path: `OptionsListAccount[${index}]`,
    shown: Math.round,
    normalize: (value) => Math.round(value),
    toWrite: (value) => Math.round(value),
});
const divinityMinusTenOption = () => ({
    path: "Divinity[25]",
    limit: GODS_LIMIT - 10,
    shown: (kept) => Math.max(0, kept - 10),
    normalize: (value) => Math.max(0, value),
    toWrite: (value) => value + 10,
    toShow: (kept) => Math.max(0, kept - 10),
});

const TOME_EDITORS = new Map([
    [8, directOption(198)],
    [9, directOption(208)],
    [12, directOption(201)],
    [14, directOption(172)],
    [13, { path: "Tasks[0][0][2]" }],
    [16, reciprocalOption(202)],
    [18, directOption(200)],
    [20, directOption(203)],
    [25, directOption(199)],
    [27, directOption(204)],
    [28, directOption(205)],
    [29, directOption(206)],
    [30, thousandMinusOption(207)],
    [31, directOption(211)],
    [32, directOption(212)],
    [33, directOption(213)],
    [34, directOption(214)],
    [35, directOption(215)],
    [36, directOption(209)],
    [44, directOption(224)],
    [45, { path: "Rift[0]" }],
    [47, thousandMinusOption(220)],
    [54, directOption(217)],
    [58, divinityMinusTenOption()],
    [59, { path: "GamingSprout[28][1]" }],
    [61, { path: "Sailing[1][0]" }],
    [63, directOption(210)],
    [64, { path: "Gaming[8]" }],
    [66, { path: "Gaming[0]" }],
    [56, thousandMinusOption(218)],
    [67, powerOfTwoOption(219)],
    [78, directOption(221)],
    [79, directOption(222)],
    [85, { ...directOption(262), limit: ORION_LIMIT }],
    [86, directOption(279)],
    [90, directOption(356)],
    [94, roundedClampedPlusOneOption(353)],
    [95, roundedOption(369)],
    [100, directOption(445)],
    [101, directOption(446)],
    [106, directOption(443)],
    [108, { path: "Bubba[1][8]" }],
    [110, { path: "Research[7][4]" }],
    [113, directOption(498)],
    [117, directOption(594)],
    [87, { path: "Holes[11][73]" }],
    [88, { path: "Holes[11][74]" }],
    [89, { path: "Holes[11][75]" }],
    [91, { path: "Holes[11][8]" }],
]);

/**
 * What the records with a field say now, by their number. The game fills TomeQTY only when its Tome opens, so a value
 * saved here would read as the old one after a Refresh. One that can't be read keeps what the Tome says.
 */
const readEditableValues = async () => {
    const editors = [...TOME_EDITORS];
    const reads = await readGgaMany(editors.map(([, { path }]) => path));
    return new Map(
        editors
            .map(([index, { shown = (kept) => kept }], i) => {
                const { ok, value } = reads[i];
                return [index, ok && value !== null && value !== "" ? shown(Number(value)) : NaN];
            })
            .filter(([, value]) => Number.isFinite(value))
    );
};

/*
 * What each record counts, ten to a line by its number in cList.Tome: the thing's own picture in the game ("kind:name"),
 * or the sign its page has in this menu (services/pagePictures.js). Never something that means another thing.
 */
const PICTURES = [
    ["Stamps", "Statues", "Cards", "Library", "page:Qindicator1"],
    ["Player", "Task Board", "task:AchA1", "page:Coins5", "item:Grasslands1"],
    // 10: trophies, skills, Spiketrap, AFK hours, Shimmer Island, star talents, crystals, dungeon, drop rate, stars
    ["item:Trophy1", "Player", "town:SpikeTrap", "page:Afkz5", "island-sign:4"],
    ["item:TalentPoint6", "mob:Crystal0", "item:DungCredits1", "page:LootDrop_x1", "Star Signs"],
    // 20: the weekly battle's gravestone, obols, alchemy, the arcade, the post office, Killroy
    ["town:Grave", "item:ObolBronzeDamage", "bubble:O1", "vial:6", "sigil:0"],
    ["Arcade Shop", "post-box:0", "Killroy", "Killroy", "Killroy"],
    // 30: Chaotic Efaunt, the printer's samples, worship, the Death Note, Equinox's clouds
    ["page:Boss2B", "item:OakTree", "item:Copper", "item:Grasslands1", "item:Fish1"],
    ["item:Bug1", "Worship", "Worship", "Death Note", "dream:Cloud"],
    // 40: World 3's pages, tottoises, greenstacks, the Rift, power, the arena, kitchens, shiny mobs
    ["Refinery", "Atom Collider", "Construction", "item:Critter11A", "Storage"],
    ["Rift", "Breeding", "Breeding", "Cooking", "gene:5"],
    // 50: meals, breeders, chips, the Colosseum, giants (their prayer), onyx statues, Tremor Wurms, boats, gods, plants
    ["meal:0", "gene:4", "chip:3", "town:Colosseum", "prayer:5"],
    ["statue:O1", "mob:w5c2", "boat:0", "god:0", "plant:a3"],
    // 60: artifacts, gold bars, captains, the snail, the nugget, the Slab, bits, crops
    ["artifact:0", "treasure:0", "captain:0", "import:7", "gaming:Nugget"],
    ["Slab", "gaming:Bits", "Farming", "crop:0", "Beanstalk"],
    // 70: summoning, sneaking, familiars, jade, minigames, prayers, land rank, the magic bean, the arcade's balls
    ["summon-upgrade:0", "Summoning", "Sneaking", "page:SumFam0", "jade-upgrade:2"],
    ["page:HoopB", "Prayers", "land-rank:0", "crop:Bean", "arcade-ball:normal"],
    // 80: gold balls, the vault, the Gambit, the Hole, Orion, Poppy, the monuments
    ["arcade-ball:gold", "Upgrade Vault", "hole:Gambit0", "Hole", "Hole"],
    ["Orion", "Poppy", "hole:POI3", "hole:POI9", "hole:POI12"],
    // 90: Wraith Mode, the Dawg Den, the Motherlode's layers, opals, Pure Memory (Wisdom's), the Emperor, boss stones
    ["Grimoire", "hole:POI2", "hole:POI1", "page:Opal", "hole:POI12"],
    ["Emperor", "page:SummSt0", "Coral Reef", "Spelunking", "ninja-upgrade:0"],
    // 100: Tempest and Arcanist Mode, spelunking, Lava's streams, nametags, Bubba, hats
    ["Compass", "Tesseract", "cave:Amber0", "cave:ShopUpg3", "cave:Rocka3"],
    ["Spelunking", "page:Lavaflame2", "item:EquipmentNametag1", "Bubba", "Hat Rack"],
    // 110: Minehead, crowns, stickers, tournaments, World 7's pages
    ["Minehead", "gaming:Crown", "sticker:0", "page:TournyRank2", "Research"],
    ["Glimbo", "Sushi Station", "The Button", "royal-statue:0", "Outposts"],
    ["royal:0", "Jelly Operator", "Menagerie", "menagerie:IconP3"],
].flat();
// A record the game adds later wears the Tome until it has its own.
const pictureOf = (index) => PICTURES[index] ?? "Tome";
const RecordPicture = ({ index }, size) => PagePicture(pictureOf(index), size, "Tome");

const orderedTomeIndexes = (rawTomeRows, rawOrder) => {
    const namedIndexes = toIndexedArray(rawTomeRows ?? [])
        .map((rawRow, index) => {
            const row = toIndexedArray(rawRow ?? []);
            const rawName = String(row[0] ?? "").trim();
            return rawName ? index : null;
        })
        .filter((index) => index !== null);
    const namedIndexSet = new Set(namedIndexes);
    const orderedIndexes = toIndexedArray(rawOrder ?? [])
        .map((rawIndex) => Number(rawIndex))
        .filter((index) => Number.isInteger(index) && namedIndexSet.has(index));
    const seen = new Set(orderedIndexes);

    return [...orderedIndexes, ...namedIndexes.filter((index) => !seen.has(index))];
};

const buildTomeEntries = (rawValues, rawTomeRows, rawOrder, kept = new Map()) => {
    const values = toIndexedArray(rawValues ?? []);
    const tomeRows = toIndexedArray(rawTomeRows ?? []);

    return orderedTomeIndexes(tomeRows, rawOrder).map((index) => {
        const row = toIndexedArray(tomeRows[index] ?? []);
        const rawName = String(row[0] ?? "").trim();

        return {
            index,
            key: `tome:${index}:${rawName}`,
            // "Unique_Quests_Completed_膛" and "(Tap_for_more_info)": the game's marks for a record with a longer note.
            name: cleanName(rawName.replace(/膛/g, "").replace(/_?\(Tap_for_more_info\)/, ""), `Tome ${index + 1}`),
            value: kept.get(index) ?? values[index] ?? 0,
            editor: TOME_EDITORS.get(index) ?? null,
        };
    });
};

const normalizeEditableValue = (rawValue, editor, held) => {
    const normalized = resolveNumberInput(rawValue, {
        formatted: true,
        float: true,
        min: -Infinity,
        fallback: null,
    });
    if (normalized === null || normalized === undefined || Number.isNaN(normalized)) return null;
    if (isOverLimit(normalized, editor.limit, held)) throw new Error(`max ${formatNumber(editor.limit)}`);
    return typeof editor.normalize === "function" ? editor.normalize(normalized) : normalized;
};

// What the game keeps for a shown value, or null when the record can't hold it (0 in a 1 / x record).
const gameValueOf = (editor, value) => {
    const writeValue = typeof editor.toWrite === "function" ? editor.toWrite(value) : value;
    return writeValue === undefined || Number.isNaN(writeValue) ? null : writeValue;
};

const writeEditableValue = async ({ index, name, editor }, nextValue) => {
    const writeValue = gameValueOf(editor, nextValue);
    if (writeValue === null) throw new Error(`Can't be ${nextValue}.`);
    // The game keeps some records turned around (1000 less, 1 / x): History says them as the page does.
    const word = (kept) => largeFormatter(editor.toShow?.(Number(kept ?? 0)) ?? kept ?? 0);
    await writeVerified(editor.path, writeValue, { says: { name, picture: pictureOf(index), word } });
    // What the record shows for it: a Set all that went past a cap shows the cap, as the game does.
    return typeof editor.normalize === "function" ? editor.normalize(nextValue) : nextValue;
};

// Four to a line beside the right side, each picture in the same box before its record's name.
const ART = 40;
const GRID = { box: [ART, ART], per: 4, small: true, atLeast: 200, longWords: true };
/** The pressed record's picture, by how big the right side draws its things (PressPage.js). */
const bigSize = (press) => ({ 5: 132, 4: 116, 3: 100 })[press.sizes.val.big] ?? 84;
const BOOK = "town:Tome";
const recordWord = (n) => (n === 1 ? "record" : "records");

// A record only the game counts: its value as plain text, found by the search like the others.
const CountedRecord = ({ entry, valueState }) =>
    div(
        { class: "press-tile press-tile--small tome-counted", "data-search": entry.name },
        span({ class: "press-tile__art", "aria-hidden": "true" }, RecordPicture(entry, ART)),
        span({ class: "press-tile__name" }, entry.name),
        span({ class: "press-tile__note" }, () => largeFormatter(valueState.val ?? 0))
    );

const TomeTab = () => {
    const { loading, error, run } = useAccountLoad({ label: "Tome" });
    const valueStates = new Map();
    const stateOf = ({ index }) => getOrCreateState(valueStates, index);
    const records = van.state([]);
    // Whether the game hands the Tome's picture over; without it no room is kept for one.
    const pictures = van.state(true);
    const bulk = useWriteStatus();
    const press = usePress({ want: () => Promise.resolve(), whose: ACCOUNT });
    const failures = useFailures(press);
    const remake = useTiles(press);
    const changed = div();
    const counted = div();

    const tile = (entry) =>
        PressTile({
            press,
            id: entry.key,
            name: entry.name,
            small: true,
            drawn: RecordPicture(entry, ART),
            note: () => largeFormatter(stateOf(entry).val ?? 0),
            failed: () => failures.on(entry.key),
        });
    const detail = (key) => {
        const entry = records.rawVal.find((each) => each.key === key);
        const { editor, name } = entry;
        const row = EditableNumberRow({
            valueState: stateOf(entry),
            failure: failures.of(key),
            normalize: (rawValue) => normalizeEditableValue(rawValue, editor, stateOf(entry).val),
            write: (nextValue) => writeEditableValue(entry, nextValue),
            renderInfo: () => span({ class: "press-field__word" }, "Record"),
            rowClass: "press-values press-field",
            more: false,
            adjustInput: (rawValue, delta, currentValue) =>
                adjustFormattedIntInput(rawValue, delta, currentValue ?? 0, {
                    max: Math.max(editor.limit ?? Infinity, Number(currentValue ?? 0)),
                }),
            inputMode: "float",
            inputProps: { formatter: largeFormatter, parser: largeParser, "aria-label": name },
            cap: editor.cap ?? null,
        });
        row.setAttribute("data-change-label", name);
        return div({ class: "press-lines" }, PressHead({ art: () => RecordPicture(entry, bigSize(press)), name }), row);
    };

    const load = () =>
        run(async () => {
            const [rawValues, rawTomeRows, rawOrder, kept] = await Promise.all([
                gga(TOME_VALUES_PATH),
                readCList("Tome"),
                readCList("NinjaInfo[32]"),
                readEditableValues(),
                loadArt("town", ["Tome"]),
            ]);
            pictures.val = Boolean(art.get(BOOK));
            const entries = buildTomeEntries(rawValues, rawTomeRows, rawOrder, kept);
            for (const entry of entries) stateOf(entry).val = entry.value;
            const own = entries.filter(({ editor }) => editor);
            records.val = own;
            remake({
                key: entries.map(({ key }) => key),
                side,
                ids: own.map(({ key }) => key),
                make: () => {
                    changed.replaceChildren(BoxGrid(GRID, ...own.map(tile)));
                    counted.replaceChildren(
                        BoxGrid(
                            GRID,
                            ...entries
                                .filter(({ editor }) => !editor)
                                .map((entry) => CountedRecord({ entry, valueState: stateOf(entry) }))
                        )
                    );
                },
            });
        });

    // ---- Nothing pressed: every record with a field ----
    // Each one's write takes the value as its field shows it, so Set all saves through it; a value its record can't hold
    // (0 in a 1 / x or 2 ^ x record) stops Set all before anything is written.
    const lines = () =>
        records.val
            .filter(({ key }) => shownBySearch(press.tiles.get(key)?.node))
            .map((entry) => ({
                row: entry.key,
                id: entry.key,
                valueState: stateOf(entry),
                max: entry.editor.cap ?? entry.editor.limit ?? null,
                min: entry.editor.min ?? 0,
                write: (value) => writeEditableValue(entry, value),
                refuse: (value) => {
                    const { editor, name } = entry;
                    if (value > (editor.limit ?? Infinity)) return `max ${formatNumber(editor.limit)}`;
                    return gameValueOf(editor, value) === null ? `${name} can't be ${value}.` : null;
                },
            }));
    const rest = PressRest({
        press,
        things: lines,
        word: recordWord,
        stack: () => [BOOK],
        picture: (key) => key,
        busy: () => bulk.status.val === "loading",
        tools: (ask) => [
            SetAllLevels({
                press,
                ask,
                bulk,
                lines,
                word: recordWord,
                isLevel: () => false,
                big: true,
                disabled: () => loading.val || !lines().length,
                onDone: (result, all) => {
                    if (result?.ok) all.forEach(({ id }) => failures.saved(id));
                },
            }),
        ],
    });
    const list = PressList({
        line: PressAllLine(press),
        body: div(
            { class: "tome-records" },
            PressPart({ title: "Records you can change" }, changed),
            PressPart({ title: "Counted by the game" }, counted)
        ),
    });
    const side = PressSide({ press, list, name: "Record", rest, detail });
    // Only the player's own Refresh takes back what failed.
    const refresh = () => {
        failures.clear();
        rest.clear();
        return load();
    };

    load();

    return PressFrame({
        title: "Tome",
        description: "What the Tome has counted. Press a record to change it.",
        reads: "the tome",
        load: refresh,
        busy: () => bulk.status.val === "loading",
        state: { loading, error },
        pictures,
        className: "tome-page",
        list,
        side,
    });
};

// Its lines, for the menu's search.
const lines = async () => buildTomeEntries([], await readCList("Tome"), []).map(({ name }) => [name]);

export default definePage({
    id: "w4.tome",
    world: 4,
    system: "Tome",
    description: "Tome records, with the editable ones written to where the game keeps them.",
    lines,
    component: TomeTab,
});

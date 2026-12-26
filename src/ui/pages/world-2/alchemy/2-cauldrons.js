/**
 * World 2 › Alchemy › Cauldrons: the four brewing cauldrons and the four liquid ones as the game draws them, then the vials'
 * and the player's Pay 2 Win upgrades. The pressed one's numbers are on the right; with none pressed, Max all for the
 * upgrades and one amount for every liquid.
 *
 * Liquid names are hardcoded - they couldn't be easily sourced from game data at runtime and were taken from the IdleOn
 * wiki / in-game descriptions:
 *   Liquid 1 (unlocked Alchemy Lv  1): Water Droplets
 *   Liquid 2 (unlocked Alchemy Lv 20): Liquid Nitrogen
 *   Liquid 3 (unlocked Alchemy Lv 35): Trench Seawater
 *   Liquid 4 (unlocked Alchemy Lv 80): Toxic Mercury
 *
 * Data paths:
 *   CauldronInfo[6][i]         -> current liquid amount   (i = 0..3)
 *   CauldronInfo[8][4+i][2][1] -> cap upgrade level       (i = 0..3), copied in OptionsListAccount[371 + 2i]
 *   CauldronInfo[8][4+i][3][1] -> rate upgrade level      (i = 0..3), copied in OptionsListAccount[372 + 2i]
 *   CauldronP2W[0][f + 3*e]    -> Brewing cauldrons
 *   CauldronP2W[1][f + 2*e]    -> Liquid cauldrons
 *   CauldronP2W[2][e]          -> Vial upgrades
 *   CauldronP2W[3][e]          -> Player boosts
 *   OptionsListAccount[123]    -> Draconic cauldron count: liquid cauldron n is draconic from n + 1 on
 *   GemItemsPurchased[106]     -> golden liquid cauldrons, counted the same way
 *   OptionsListAccount[32]     -> golden brewing cauldrons, a "1" at each one's place
 *
 * Max levels are read via readComputedMany("alchemy", "CauldronLvMAX", ...).
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { isSearching, shownBySearch } from "../../../menu/pageSearch.js";
import { gga, readComputedMany, readGgaEntries } from "../../../services/api.js";
import { art, loadArt } from "../../../services/gamePictures.js";
import { toIndexedArray } from "../../../utils/index.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import {
    ACCOUNT,
    bigBox,
    layersIn,
    PressHead,
    PressSide,
    PressTile,
    stepFor,
    usePress,
} from "../../../components/views/account/components/PressPage.js";
import {
    BoxGrid,
    PressAllLine,
    PressAmount,
    PressField,
    PressFrame,
    PressList,
    PressPart,
    PressRest,
    SetAllLevels,
    useFailures,
} from "../../../components/views/account/components/PressParts.js";
import { runBulkSet, useWriteStatus, writeManyVerified } from "../../../components/views/account/accountShared.js";

const { div, img, p } = van.tags;

const LIQUIDS = [
    { id: "water-droplets", label: "Water Droplets", index: 0, upgradeIndex: 4 },
    { id: "liquid-nitrogen", label: "Liquid Nitrogen", index: 1, upgradeIndex: 5 },
    { id: "trench-seawater", label: "Trench Seawater", index: 2, upgradeIndex: 6 },
    { id: "toxic-mercury", label: "Toxic Mercury", index: 3, upgradeIndex: 7 },
];

// Each liquid's Cap and Rate upgrades again, kept by the game in OptionsListAccount.
const capCopy = (liquid) => String(371 + 2 * liquid.index);
const rateCopy = (liquid) => String(372 + 2 * liquid.index);
const COPIES = LIQUIDS.flatMap((liquid) => [capCopy(liquid), rateCopy(liquid)]);

// The game's CauldronInfo and the second copies of the upgrades.
const readLiquids = async () => {
    const [raw, copies] = await Promise.all([gga("CauldronInfo"), readGgaEntries("OptionsListAccount", COPIES)]);
    return { raw, copies };
};

// A liquid's three values as the game holds them. An upgrade whose two copies differ (the game took one and refused
// the other) keeps the copy the line showed, the one the save didn't change, so saving the new value again writes
// both; a line that showed neither shows CauldronInfo's.
const liquidValues = ({ raw, copies }, liquid, states) => {
    const upgrades = toIndexedArray(toIndexedArray(raw?.[8] ?? [])[liquid.upgradeIndex] ?? []);
    const upgrade = (at, copy, state) => {
        const value = Number(toIndexedArray(upgrades[at] ?? [])[1] ?? 0);
        const other = Number(copies?.[copy] ?? value);
        return other !== value && Number(state.val) === other ? other : value;
    };
    return {
        amount: Math.max(0, Math.round(Number(toIndexedArray(raw?.[6] ?? [])[liquid.index] ?? 0))),
        cap: upgrade(2, capCopy(liquid), states.cap),
        rate: upgrade(3, rateCopy(liquid), states.rate),
    };
};

// Kept while the menu runs, not per opening: a liquid whose save split an upgrade's copies still shows the copy the save
// didn't change when the page opens again, so saving the new value writes both.
// ponytail: lost when the injector restarts; a split found then shows CauldronInfo's copy.
const liquidStates = LIQUIDS.map(() => ({
    amount: van.state(0),
    cap: van.state(0),
    rate: van.state(0),
}));
// Each opening loads in its own turn, so a load from an earlier opening can end after a newer one: only the newest
// load shows its values. A load keeps its number when it reads again after a save, so that read can't hide a newer one.
let liquidLoads = 0;

// Pay 2 Win's groups. A brewing cauldron's three upgrades sit at column + 3 × cauldron in bucket 0, a liquid's two at
// column + 2 × liquid in bucket 1; vials and player are lists of their own.
const BREWING = { bucket: 0, stride: 3, columns: ["Speed", "New bubble", "Boost req"] };
const LIQUID_P2W = { bucket: 1, stride: 2, columns: ["Regen", "Capacity"] };
const VIALS = { bucket: 2, rows: ["Attempts", "RNG"] };
const PLAYER = { bucket: 3, rows: ["Alchemy speed", "Extra EXP"] };
const P2W_GROUPS = [BREWING, LIQUID_P2W, VIALS, PLAYER];
const slotsOf = (group) => (group.rows ? group.rows.length : 4 * group.stride);

// The brewing cauldrons, in the game's order (Bubbles' Orange, Green, Purple, Yellow).
const CAULDRONS = [
    { id: "power", name: "Power", colour: "Orange" },
    { id: "quicc", name: "Quicc", colour: "Green" },
    { id: "high-iq", name: "High-IQ", colour: "Purple" },
    { id: "kazam", name: "Kazam", colour: "Yellow" },
];
const DRACONIC_MAX = 4;
const PARTS = [
    { id: "brewing", title: "Brewing cauldrons" },
    { id: "liquid", title: "Liquid cauldrons" },
    { id: "other", title: "Vials and player" },
];
const BOX = [192, 144];

const CauldronsTab = () => {
    const { loading, error, run } = useAccountLoad({ label: "Cauldrons" });
    const pictures = van.state(true);
    const press = usePress({ whose: ACCOUNT });
    const failures = useFailures(press);
    // Each Pay 2 Win upgrade's level and max, at its place in its group's bucket.
    const levels = P2W_GROUPS.map((group) => Array.from({ length: slotsOf(group) }, () => van.state(0)));
    const maxes = P2W_GROUPS.map((group) => Array.from({ length: slotsOf(group) }, () => van.state(0)));
    const draconic = van.state(0);
    // Which cauldrons are golden: a "1" at each brewing one's place, and how many of the liquid ones.
    const goldenBrewing = van.state("");
    const goldenLiquid = van.state(0);

    // ---- What stands on the page: each thing's picture (layers on `size` px of the game) and its fields ----
    const upgrade = (g, slot, label) => ({
        label,
        state: levels[g][slot],
        max: () => maxes[g][slot].val || Infinity,
        paths: [`CauldronP2W[${P2W_GROUPS[g].bucket}][${slot}]`],
    });
    const things = [
        ...CAULDRONS.map(({ id, name, colour }, c) => ({
            id,
            name,
            colour,
            part: "brewing",
            size: [192, 144],
            // The cauldron with what brews in it, as they stand in the game.
            layers: () => [
                [`cauldron:Cauldron${goldenBrewing.val[c] === "1" ? "B" : ""}`, 0, 30],
                [`brew:${c}5`, 41, 0],
            ],
            lines: ["Pay 2 Win upgrades of this cauldron."],
            fields: BREWING.columns.map((label, column) => upgrade(0, column + BREWING.stride * c, label)),
        })),
        ...LIQUIDS.map((liquid, i) => ({
            id: liquid.id,
            name: liquid.label,
            part: "liquid",
            size: [148, 120],
            layers: () => [
                [`cauldron:CauldronB${i}${draconic.val > i ? "c" : goldenLiquid.val > i ? "b" : ""}`, 0, 32],
                [`liquid:${i + 1}_x1`, 56, 0],
            ],
            lines: [() => (draconic.val > i ? "A draconic cauldron." : "")],
            liquid,
            states: liquidStates[i],
            fields: [
                { label: "Amount", state: liquidStates[i].amount, paths: [`CauldronInfo[6][${i}]`] },
                {
                    label: "Cap upgrade",
                    state: liquidStates[i].cap,
                    paths: [`CauldronInfo[8][${liquid.upgradeIndex}][2][1]`, `OptionsListAccount[${capCopy(liquid)}]`],
                },
                {
                    label: "Rate upgrade",
                    state: liquidStates[i].rate,
                    paths: [`CauldronInfo[8][${liquid.upgradeIndex}][3][1]`, `OptionsListAccount[${rateCopy(liquid)}]`],
                },
                ...LIQUID_P2W.columns.map((label, column) => ({
                    ...upgrade(1, column + LIQUID_P2W.stride * i, label),
                    part: column === 0 ? "Pay 2 Win" : "",
                })),
            ],
        })),
        {
            id: "draconic",
            name: "Draconic cauldrons",
            part: "liquid",
            size: [148, 120],
            layers: () => [["cauldron:CauldronB0c", 0, 32]],
            lines: ["How many liquid cauldrons are draconic, from Water Droplets on."],
            fields: [
                { label: "Cauldrons", state: draconic, max: () => DRACONIC_MAX, paths: ["OptionsListAccount[123]"] },
            ],
        },
        {
            id: "vials",
            name: "Vials",
            part: "other",
            size: [104, 120],
            layers: () => [["vial:6", 0, 0]],
            lines: ["Pay 2 Win upgrades of the vials."],
            fields: VIALS.rows.map((label, i) => upgrade(2, i, label)),
        },
        {
            id: "player",
            name: "Player",
            part: "other",
            size: [38, 36],
            layers: () => [["class:46", 0, 0]],
            lines: ["Pay 2 Win upgrades of every character."],
            fields: PLAYER.rows.map((label, i) => upgrade(3, i, label)),
        },
    ];
    for (const thing of things)
        for (const field of thing.fields) Object.assign(field, { thing, failure: failures.of(thing.id, field.label) });
    const artOf = ({ layers, size }, box, scale = null) => layersIn(layers(), size, box, scale);
    const upgradesOf = ({ fields }) => fields.filter(({ max }) => max);
    const isMax = ({ state, max }) => state.val === max();

    // ---- Saving ----
    // Both copies of a liquid's upgrade go in one request, so a dropped connection can't leave them split. The game still
    // writes them one by one: if it refuses one, the other stays written (History lists it, and the field says why), and
    // the field keeps the old value so the same save can be tried again. ponytail: an all-or-nothing write needs the
    // game's writePaths to put the first back.
    const save = async ({ thing, paths }, value) => {
        try {
            await writeManyVerified(paths.map((path) => ({ path, value })));
        } catch (caught) {
            if (thing.liquid)
                await readLiquids().then(
                    (read) => showLiquid(read, thing),
                    () => {}
                );
            throw caught;
        }
        return value;
    };
    const showLiquid = (read, { liquid, states }) => {
        const values = liquidValues(read, liquid, states);
        for (const key of Object.keys(values)) states[key].val = values[key];
    };

    // ---- The tiles ----
    const noteOf = ({ liquid, states, fields, ...thing }) => {
        if (liquid) return states.amount.val.toLocaleString("en-US");
        if (thing.id === "draconic") return `${draconic.val} / ${DRACONIC_MAX}`;
        const done = fields.filter(isMax).length;
        return done === fields.length ? "At max" : `${done} of ${fields.length} at max`;
    };
    // The cauldrons' pixels are two of the screen's each: in a narrow window, one each.
    const zoom = () => (press.narrow.val ? 0.5 : 1);
    const box = () => BOX.map((side) => side * zoom());
    // The small ones (Player's) stand as big as a liquid cauldron.
    const step = ({ size }) => stepFor(size, 148, 120) * zoom();
    const tile = (thing) =>
        PressTile({
            press,
            id: thing.id,
            name: thing.name,
            note: () => noteOf(thing),
            art: () => artOf(thing, box(), step(thing)),
            search: [thing.colour && `${thing.colour} cauldron`, ...thing.fields.map(({ label }) => label)]
                .filter(Boolean)
                .join(" "),
            failed: () => failures.on(thing.id),
            bare: () => thing.fields.every(({ state }) => state.val === 0),
        });
    const shown = () => things.filter(({ id }) => shownBySearch(press.tiles.get(id)?.node));
    const list = PressList({
        line: PressAllLine(press, () => "Change all"),
        body: PARTS.map(({ id, title }) => {
            const own = things.filter(({ part }) => part === id);
            return PressPart({ title }, BoxGrid({ box, per: 5 }, ...own.map(tile)));
        }),
    });

    // ---- A pressed one ----
    const rowOf = ({ name }, field) => ({
        thing: name,
        label: field.label,
        valueState: field.state,
        write: (value) => save(field, value),
        failure: field.failure,
    });
    const detail = (id) => {
        const thing = things.find((each) => each.id === id);
        return div(
            { class: "press-lines" },
            PressHead({
                art: img({ alt: "", src: () => artOf(thing, bigBox(press)) }),
                name: thing.name,
                lines: thing.lines,
            }),
            ...thing.fields.flatMap((field) => [
                field.part ? p({ class: "press-head__line is-quiet" }, field.part) : null,
                field.max
                    ? PressField({ ...rowOf(thing, field), max: field.max, integerMode: "round" })
                    : PressAmount(rowOf(thing, field)),
            ])
        );
    };

    // ---- Nothing pressed: an amount for every liquid and Max all for every upgrade, on what the search shows ----
    const bulk = useWriteStatus();
    const upgrades = () => shown().flatMap(upgradesOf);
    const liquids = () => shown().filter(({ liquid }) => liquid);
    // One line each and kept, so a question can tell whether its liquids changed while it was open.
    const amounts = new Map(
        things
            .filter(({ liquid }) => liquid)
            .map(({ id, fields: [field] }) => [
                id,
                { id, field, valueState: field.state, max: null, path: field.paths[0] },
            ])
    );
    const rest = PressRest({
        press,
        things: shown,
        label: () => (isSearching() ? `${shown().length} matching` : "All cauldrons"),
        artOf,
        where: () => `${upgrades().filter(isMax).length} of ${upgrades().length} upgrades at max`,
        busy: () => bulk.status.val === "loading",
        fieldWord: "Liquids",
        tools: (ask) => [
            // The liquids' amounts have no max, so Set all asks only before it lowers one.
            SetAllLevels({
                press,
                ask,
                bulk,
                lines: () => liquids().map(({ id }) => amounts.get(id)),
                word: (n) => `liquid${n === 1 ? "" : "s"}`,
                disabled: () => !liquids().length,
                onDone: (result, all) => {
                    if (result?.ok) for (const { field } of all) field.failure.val = "";
                },
            }),
            // Each upgrade to its max; one above it comes down to it.
            div(
                { class: "press-buttons" },
                ActionButton({
                    label: "Max all upgrades",
                    status: bulk.status,
                    disabled: () => loading.val || upgrades().every(isMax),
                    onClick: (e) => {
                        e.preventDefault();
                        const all = upgrades().filter(({ max }) => Number.isFinite(max()));
                        return bulk.run(async () => {
                            await runBulkSet({
                                entries: all,
                                getTargetValue: ({ max }) => max(),
                                getValueState: ({ state }) => state,
                                getPath: ({ paths }) => paths[0],
                            });
                            for (const { failure } of all) failure.val = "";
                        });
                    },
                })
            ),
        ],
    });
    const side = PressSide({ press, list, name: "Cauldron", rest, detail });

    // ---- Reading ----
    const load = () => {
        const id = ++liquidLoads;
        return run(async () => {
            const [liquids, rawP2W, options, gems] = await Promise.all([
                readLiquids(),
                gga("CauldronP2W"),
                readGgaEntries("OptionsListAccount", ["32", "123"]),
                gga("GemItemsPurchased[106]").catch(() => 0),
            ]);
            const p2w = toIndexedArray(rawP2W ?? []);
            const slots = P2W_GROUPS.flatMap((group, g) =>
                levels[g].map((_, at) => ({
                    g,
                    at,
                    level: Number(toIndexedArray(p2w[group.bucket] ?? [])[at] ?? 0),
                    // The game asks for a max by group, line and column ("0" for a list's row).
                    args: group.rows
                        ? [group.bucket, at, "0"]
                        : [group.bucket, Math.floor(at / group.stride), String(at % group.stride)],
                }))
            );
            const read = await readComputedMany(
                "alchemy",
                "CauldronLvMAX",
                slots.map(({ args }) => args)
            );
            slots.forEach(({ args }, i) => {
                if (read[i]?.ok) return;
                throw new Error(
                    `CauldronLvMAX failed for target ${i} (args=${JSON.stringify(args)}): ${read[i]?.error ?? "unknown"}`
                );
            });
            await Promise.all([
                loadArt("cauldron", [
                    "Cauldron",
                    "CauldronB",
                    ...LIQUIDS.flatMap((_, i) => ["", "b", "c"].map((look) => `CauldronB${i}${look}`)),
                ]),
                loadArt(
                    "brew",
                    CAULDRONS.map((_, c) => `${c}5`)
                ),
                loadArt(
                    "liquid",
                    LIQUIDS.map((_, i) => `${i + 1}_x1`)
                ),
                loadArt("vial", ["6"]),
                loadArt("class", ["46"]),
            ]);
            if (id !== liquidLoads) return;
            pictures.val = Boolean(art.get("cauldron:Cauldron"));
            for (const thing of things) if (thing.liquid) showLiquid(liquids, thing);
            slots.forEach(({ g, at, level }, i) => {
                levels[g][at].val = level;
                maxes[g][at].val = Number(read[i].value ?? 0);
            });
            // What the game holds, even past the max, so the page never hides it.
            draconic.val = Number(options?.["123"] ?? 0) || 0;
            goldenBrewing.val = String(options?.["32"] ?? "");
            goldenLiquid.val = Number(gems) || 0;
        });
    };
    // Only the player's own Refresh takes back what failed: a refused undo reads the page too, and its reason stays.
    const refresh = () => {
        failures.clear();
        rest.clear();
        return load();
    };
    load();

    return PressFrame({
        title: "Cauldrons",
        description: "Each cauldron's Pay 2 Win upgrades, the liquids, and the vial and player upgrades.",
        reads: "cauldrons",
        load: refresh,
        busy: () => bulk.status.val === "loading",
        state: { loading, error },
        pictures,
        className: "cauldrons-page",
        list,
        side,
    });
};

// Its lines, for the menu's search.
const lines = () => [
    ...CAULDRONS.map(({ name, colour }) => [name, `${colour} cauldron: ${BREWING.columns.join(", ")}`]),
    ...LIQUIDS.map(({ label }) => [
        label,
        `Liquid: amount, cap upgrade, rate upgrade, ${LIQUID_P2W.columns.join(", ")}`,
    ]),
    ["Draconic cauldrons", ""],
    ["Vials", VIALS.rows.join(", ")],
    ["Player", PLAYER.rows.join(", ")],
];

export default definePage({
    id: "w2.cauldrons",
    world: 2,
    system: "Alchemy",
    tab: "Cauldrons",
    description: "Each cauldron's Pay 2 Win upgrades, the liquids, and the vial and player upgrades.",
    keywords: ["Cauldrons", "Liquid", "Liquids", "Pay 2 Win", "P2W", "Draconic", "Brewing"],
    lines,
    component: CauldronsTab,
});

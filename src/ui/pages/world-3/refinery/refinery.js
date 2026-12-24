/**
 * W3 - Refinery Tab
 *
 * Data sources:
 *   gga.Refinery[3..11][0]                    - current charge (salt stored)
 *   gga.Refinery[3..11][1]                    - level
 *   gga.ItemDefinitionsGET.h.Refinery1..9.h.displayName - salt names; the item's picture is the salt's
 *
 * The refinery's three tabs as the game has them (Combustion, Synthesis, Polymerization, three salts each), under each
 * other. A pressed salt shows on the right with its level and its charge; with none pressed the same place sets every
 * salt's level (components/PressLevels.js). Polymerization needs the "Polymer Refinery" research.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { readGgaEntries } from "../../../services/api.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { usePressLevels } from "../../../components/views/account/components/PressLevels.js";
import { PressHead } from "../../../components/views/account/components/PressPage.js";
import { PressAmount, BigPicture } from "../../../components/views/account/components/PressParts.js";
import {
    cleanName,
    createIndexedStateGetter,
    readLevelDefinitions,
    toNum,
    useWriteStatus,
    writeVerified,
} from "../../../components/views/account/accountShared.js";

const { div } = van.tags;

const REFINERY_COUNT = 9;
const REFINERY_OFFSET = 3;
// The game's refinery tabs, three salts (chambers) each.
const CYCLES = ["Combustion", "Synthesis", "Polymerization"];
const SALT_KEYS = Array.from({ length: REFINERY_COUNT }, (_, i) => `Refinery${i + 1}`);

const pathOf = ({ index }, field) => `Refinery[${index + REFINERY_OFFSET}][${field}]`;
const LEVEL = 1;
const CHARGE = 0;

const RefineryTab = () => {
    const bulk = useWriteStatus();
    const { loading, error, run } = useAccountLoad({ label: "Refinery", busy: () => bulk.status.val === "loading" });
    const charges = createIndexedStateGetter();

    const load = () =>
        run(async () => {
            const rows = await readLevelDefinitions({
                levelsPath: "Refinery",
                readDefinitions: () => readGgaEntries("ItemDefinitionsGET.h", SALT_KEYS, ["displayName"]),
                selectLevels: (_, levels) => levels.slice(REFINERY_OFFSET, REFINERY_OFFSET + REFINERY_COUNT),
                selectDefinitions: (nameEntries) => SALT_KEYS.map((key) => nameEntries[key]),
                mapEntry: ({ rawDefinition, rawLevel, index }) => ({
                    index,
                    name: cleanName(rawDefinition?.displayName, `Salt ${index + 1}`),
                    picture: `item:${SALT_KEYS[index]}`,
                    charge: toNum(rawLevel?.[CHARGE]),
                    level: toNum(rawLevel?.[LEVEL]),
                    max: null,
                }),
            });
            rows.forEach(({ index, charge }) => (charges(index).val = charge));
            const things = rows.map(({ charge: _, ...salt }) => salt);
            await salts.show(CYCLES.map((title, i) => ({ title, things: things.slice(i * 3, i * 3 + 3) })));
        });
    const salts = usePressLevels({
        one: "Salt",
        word: (n) => `salt${n === 1 ? "" : "s"}`,
        path: (salt) => pathOf(salt, LEVEL),
        setAll: { word: "Level" },
        note: (_, level) => `Level ${level.toLocaleString("en-US")}`,
        across: [3],
        state: { loading, error },
        reload: () => load(),
        bulk,
        detail: (salt) => {
            const field = (label, key, valueState) =>
                PressAmount({
                    thing: salt.name,
                    label,
                    valueState,
                    write: (value) => writeVerified(pathOf(salt, key), value),
                    failure: salts.failures.of(salt.index, label === "Level" ? "" : label),
                });
            return div(
                { class: "press-lines" },
                PressHead({ art: BigPicture(salts.press, salt.picture), name: salt.name }),
                field("Level", LEVEL, salts.levels(salt.index)),
                field("Charge", CHARGE, charges(salt.index))
            );
        },
    });
    load();

    return salts.page({
        title: "Refinery",
        description: "Salt levels and charge. Polymerization needs the Polymer Refinery research.",
        reads: "the refinery",
        className: "press-tall-2",
    });
};

// Its lines, for the menu's search.
const lines = async () =>
    Object.values(await readGgaEntries("ItemDefinitionsGET.h", SALT_KEYS, ["displayName"])).map((salt) => [
        cleanName(salt?.displayName),
    ]);

export default definePage({
    id: "w3.refinery",
    world: 3,
    system: "Refinery",
    description: "Refinery salt charge and levels.",
    keywords: ["Salts", "Polymer", "Charge"],
    lines,
    component: RefineryTab,
});

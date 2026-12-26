/**
 * W4 - Breeding › Territory
 *
 * Data sources:
 *   gga.OptionsListAccount[85]   - how many territories are unlocked, out of the 26 the game has
 *   gga.OptionsListAccount[100]  - spice claims used today (the daily reset takes 25 off per Trasher mob, so it can be
 *                                  below 0)
 *
 * The territories in the game's order, each in its spice; the ones not unlocked yet stand back. Over them the two numbers.
 */

import { definePage } from "../../../menu/menuModel.js";
import { readGgaEntries } from "../../../services/api.js";
import { openedBy, UpgradesPage } from "../../../components/views/account/components/UpgradesPage.js";
import { fullText } from "../../../components/views/account/components/PressParts.js";
import { SPICE_NAMES } from "../../../components/views/account/spiceNames.js";

const UNLOCKED_PATH = "OptionsListAccount[85]";
const SPICE_CLAIMS_PATH = "OptionsListAccount[100]";
// Grasslands to Murky Trenches: each has the spice of its name.
const TERRITORIES = SPICE_NAMES.map((spice) => spice.replace(/ Spice$/, ""));

// An account option as a count. Untouched options read as undefined, null or "" (nothing yet: 0); anything else that
// isn't a whole number at or above `min` is refused, so a bad value never shows as an editable 0.
const optionCount = (raw, what, min = 0) => {
    if (raw === undefined || raw === null || raw === "") return 0;
    const value = Number(raw);
    if (
        !["number", "string"].includes(typeof raw) ||
        !Number.isFinite(value) ||
        String(raw).trim() === "" ||
        value < min
    ) {
        throw new Error(`Couldn't read ${what}. Refresh to try again.`);
    }
    return Math.trunc(value);
};

// The daily reset sets the claims used to 25 below 0 per Trasher mob: none used, and that many more than usual left.
const claimWords = (used) => (Number(used) < 0 ? "None" : fullText(used));

const read = async (ctx) => {
    const claims = () => ctx.held("claims", "used");
    const options = await readGgaEntries("OptionsListAccount", ["85", "100"]);
    const opened = openedBy(ctx, { id: "unlocked", path: UNLOCKED_PATH, needOf: ({ need }) => need });
    return [
        {
            id: "counts",
            small: true,
            things: [
                {
                    id: "unlocked",
                    name: "Territories unlocked",
                    picture: "breeding-upgrade:5",
                    lines: ["In the game's order, from Grasslands on."],
                    fields: [
                        {
                            label: "Unlocked",
                            path: UNLOCKED_PATH,
                            value: optionCount(options["85"], "the territories unlocked"),
                            max: TERRITORIES.length,
                        },
                    ],
                },
                {
                    id: "claims",
                    name: "Spice claims today",
                    picture: "spice:0",
                    lines: [
                        "The game sets it back every day.",
                        () => (claims() < 0 ? `${fullText(-claims())} more than usual left today.` : ""),
                    ],
                    note: claimWords,
                    fields: [
                        {
                            key: "used",
                            label: "Claims",
                            path: SPICE_CLAIMS_PATH,
                            // No max: the game works out the daily limit on the breeding screen, and a value past it only
                            // stops claims.
                            value: optionCount(options["100"], "the spice claims", -Infinity),
                            min: () => -Infinity,
                            says: claimWords,
                        },
                    ],
                },
            ],
        },
        {
            id: "territories",
            label: "Territories",
            columns: [7, 6, 5, 4],
            flip: {
                on: "Unlock all",
                did: "unlocked",
                off: { label: "Lock all", verb: "Lock" },
                ...opened.flip,
            },
            things: TERRITORIES.map((name, index) => ({
                id: String(index),
                name,
                picture: `spice:${index}`,
                need: index + 1,
                lines: [`Gives ${SPICE_NAMES[index]}.`],
                on: opened.on(index + 1),
            })),
        },
    ];
};

export default definePage({
    id: "w4.breeding.territory",
    world: 4,
    system: "Breeding",
    tab: "Territory",
    description: "Territories unlocked and the spice claim counter.",
    keywords: ["Mob Territories", "Spice claims"],
    component: () =>
        UpgradesPage({
            title: "Territory",
            description:
                "Territories unlocked and today's spice claims. The game may need a cloud save to show a change.",
            what: "Territory",
            word: (n) => (n === 1 ? "territory" : "territories"),
            read,
        }),
});

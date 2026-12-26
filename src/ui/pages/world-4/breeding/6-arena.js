/**
 * W4 - Breeding › Arena
 *
 * Data sources:
 *   gga.OptionsListAccount[89]    - the best Mob Arena round; cList.RANDOlist[53] the rounds its bonuses need
 *   gga.OptionsListAccount[628]   - the best Crucible round; cList.RANDOlist[115] the rounds its bonuses need
 *   cList.LabMainBonusDESC[n]     - the bonuses in the game's words, the Mob Arena's first, then the Crucible's
 *   gga.Menagerie[2][8]           - whether the Menagerie opened the Crucible
 *
 * The two records over the bonuses they bring; a bonus the record hasn't reached stands back.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { gga, readCList, readGgaEntries } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { normalCase, toInt } from "../../../components/views/account/accountShared.js";
import { openedBy, UpgradesPage } from "../../../components/views/account/components/UpgradesPage.js";

// The game has no pictures of these bonuses: Breeding's own sign stands for them on the right.
const BREEDING = "page:ClassIcons52";
const ARENAS = [
    {
        id: "arena",
        label: "Mob Arena",
        record: { key: "89", name: "Best round" },
        needs: () => readCList("RANDOlist[53]"),
    },
    {
        id: "crucible",
        label: "Crucible",
        record: { key: "628", name: "Best Crucible round" },
        needs: () => readCList("RANDOlist[115]"),
    },
];

// "UNLOCKS_3RD_MOB|BATTLE_SLOT": "3rd Mob Battle Slot".
const bonusName = (raw) =>
    normalCase(String(raw ?? "").replace(/\|/g, "_"))
        .replace(/^Unlocks /, "")
        .replace(/\b(Dna|Vip|Pow)\b/g, (short) => short.toUpperCase());

// A best round. Untouched options read as undefined, null or "" (no round yet: 0); anything else that isn't a whole
// number from 0 up is refused, so a bad value never shows as an editable 0.
const bestRound = (raw, name) => {
    if (raw === undefined || raw === null || raw === "") return 0;
    const value = Number(raw);
    if (
        !["number", "string"].includes(typeof raw) ||
        !Number.isFinite(value) ||
        String(raw).trim() === "" ||
        value < 0
    ) {
        throw new Error(`Couldn't read the ${name.toLowerCase()}. Refresh to try again.`);
    }
    return Math.trunc(value);
};

const ArenaTab = () => {
    const crucibleOpen = van.state(true);

    const read = async (ctx) => {
        const [options, texts, unlock, ...needs] = await Promise.all([
            readGgaEntries(
                "OptionsListAccount",
                ARENAS.map(({ record }) => record.key)
            ),
            readCList("LabMainBonusDESC"),
            gga("Menagerie[2][8]").catch(() => 0),
            ...ARENAS.map((arena) => arena.needs()),
        ]);
        crucibleOpen.val = toInt(unlock, { min: 0 }) > 0;
        const words = toIndexedArray(texts ?? []);
        let at = 0;
        const groups = ARENAS.map(({ id, label, record }, i) => {
            const path = `OptionsListAccount[${record.key}]`;
            const opened = openedBy(ctx, {
                id: record.key,
                path,
                label: "Reached",
                off: "Not reached",
                needOf: ({ need }) => need,
            });
            const start = at;
            const rounds = toIndexedArray(needs[i] ?? []).map(Number);
            at += rounds.length;
            return {
                id,
                label,
                words: true,
                picture: BREEDING,
                ...(id === "crucible" && {
                    note: () => (crucibleOpen.val ? "" : "Not open yet: a Menagerie unlock opens it"),
                }),
                flip: {
                    on: "Reach all",
                    did: "reached",
                    off: { label: "Clear all", verb: "Clear" },
                    ...opened.flip,
                },
                things: rounds.map((need, n) => ({
                    id: `${id}:${n}`,
                    name: bonusName(words[start + n]),
                    need,
                    note: () => `Round ${need}`,
                    lines: [`From round ${need} of the ${label}.`],
                    on: opened.on(need),
                })),
            };
        });
        return [
            {
                id: "records",
                small: true,
                words: true,
                things: ARENAS.map(({ record }) => ({
                    id: record.key,
                    name: record.name,
                    picture: BREEDING,
                    note: (round) => round.toLocaleString("en-US"),
                    fields: [
                        {
                            label: "Round",
                            path: `OptionsListAccount[${record.key}]`,
                            value: bestRound(options[record.key], record.name),
                        },
                    ],
                })),
            },
            ...groups,
        ];
    };

    return UpgradesPage({
        title: "Arena",
        description: "The Mob Arena's best rounds and the bonuses they bring.",
        what: "Bonus",
        word: (n) => (n === 1 ? "bonus" : "bonuses"),
        read,
    });
};

// Its lines, for the menu's search.
const lines = async () =>
    toIndexedArray((await readCList("LabMainBonusDESC")) ?? []).map((bonus) => [bonusName(bonus)]);

export default definePage({
    id: "w4.breeding.arena",
    world: 4,
    system: "Breeding",
    tab: "Arena",
    description: "Best Mob Arena and Crucible rounds and what they bring.",
    keywords: ["Mob Arena", "Crucible"],
    lines,
    component: ArenaTab,
});

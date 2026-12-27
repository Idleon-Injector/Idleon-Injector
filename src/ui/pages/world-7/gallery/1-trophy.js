/**
 * World 7 - Gallery: Trophy
 *
 * Every trophy the game has, clear while it is in the gallery, then any slot value the game doesn't know. In the gallery
 * a trophy stands in the first empty slot; taken out, its slot is empty. Empty slots stay where they are.
 *
 * Data sources:
 *   gga.Spelunk[16][s]       - gallery slot s: a trophy's number, or -1 when empty
 *   gga.ItemDefinitionsGET.h - TrophyN item definitions, for names
 */
import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { gga, readGgaEntries } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { UpgradesPage } from "../../../components/views/account/components/UpgradesPage.js";
import { cleanName, itemKeys, unwrapH, writeVerified } from "../../../components/views/account/accountShared.js";

const { span } = van.tags;

const SLOTS = "Spelunk[16]";
const EMPTY = -1;

const slotsOf = (raw) =>
    toIndexedArray(raw ?? []).map((held) => {
        const number = Number(held);
        return Number.isFinite(number) ? Math.round(number) : held;
    });

// Only the trophies' names: the game's whole item table is most of a megabyte.
const readTrophies = async () =>
    Object.entries(
        (await readGgaEntries("ItemDefinitionsGET.h", itemKeys("Trophy"), ["displayName", "desc_line1"])) ?? {}
    )
        .map(([id, raw]) => {
            const item = unwrapH(raw);
            return {
                id,
                number: Number(id.slice("Trophy".length)),
                name: cleanName(item?.displayName || item?.desc_line1),
            };
        })
        .filter(({ name }) => name)
        .sort((a, b) => a.number - b.number);

// What History says of a slot: whether its trophy is in, not its number.
const HELD = { word: (held) => (held === undefined || Number(held) === EMPTY ? "Not in" : "In gallery") };

const TrophyPage = () => {
    const slots = van.state([]);
    const empty = () => slots.val.filter((held) => held === EMPTY).length;
    const emptyWords = () => `${empty()} empty slot${empty() === 1 ? "" : "s"}`;

    // Every change starts from the slots the game holds now, so nothing it filled since the page read them is written
    // over, and after any outcome the page knows the slots again.
    const change = async (task) => {
        const now = slotsOf(await gga(SLOTS));
        try {
            return await task(now);
        } finally {
            slots.val = await gga(SLOTS).then(slotsOf, () => now);
        }
    };
    // Each one not in the gallery yet goes in the first empty slot, in order; resolves to the ones that are in.
    const add = (numbers) =>
        change(async (now) => {
            const missing = numbers.filter((number) => !now.includes(number));
            if (missing.length && !now.includes(EMPTY)) throw new Error("No empty slot left.");
            for (const number of missing) {
                const slot = now.indexOf(EMPTY);
                if (slot < 0) break;
                await writeVerified(`${SLOTS}[${slot}]`, number, { thing: number, says: HELD });
                now[slot] = number;
            }
            return numbers.filter((number) => now.includes(number));
        });
    const remove = (number) =>
        change(async (now) => {
            const slot = now.indexOf(number);
            if (slot < 0) return;
            await writeVerified(`${SLOTS}[${slot}]`, EMPTY, { thing: number, says: HELD });
            now[slot] = EMPTY;
        });

    const thingOf = ({ number, name, picture, lines = [] }) => ({
        id: String(number),
        name,
        picture,
        lines,
        on: {
            label: "In gallery",
            off: "Not in",
            value: slots.rawVal.includes(number),
            note: () => (slots.val.includes(number) || empty() ? emptyWords() : "No empty slot left"),
            disabled: (on) => !on && !empty(),
            takesMore: true, // off and on again puts it in the first empty slot, not back on its podium
            write: (on) => (on ? add([number]) : remove(number)),
        },
    });
    const read = async () => {
        const [trophies, held] = await Promise.all([readTrophies(), gga(SLOTS)]);
        slots.val = slotsOf(held);
        const known = new Set(trophies.map(({ number }) => number));
        const others = [...new Set(slots.rawVal)].filter((number) => number !== EMPTY && !known.has(number));
        return [
            {
                id: "trophies",
                things: [
                    ...trophies.map((trophy) => thingOf({ ...trophy, picture: `item:${trophy.id}` })),
                    ...others.map((number) =>
                        thingOf({
                            number,
                            name: `Trophy ${number}`,
                            picture: `item:Trophy${number}`,
                            lines: ["Not a known trophy"],
                        })
                    ),
                ],
                flip: {
                    on: "Add all",
                    did: "in the gallery",
                    // Adding only fills empty slots.
                    disabled: () => !empty(),
                    write: async (all) => {
                        const now = await add(all.map(({ id }) => Number(id)));
                        return all.filter(({ id }) => now.includes(Number(id)));
                    },
                },
            },
        ];
    };
    return UpgradesPage({
        title: "Trophy",
        description: "The trophies in your gallery. One goes in the first empty slot.",
        what: "Trophy",
        word: (n) => (n === 1 ? "trophy" : "trophies"),
        total: () => span({ class: "amount-left" }, emptyWords),
        read,
        empty: "No trophies found",
    });
};

export default definePage({
    id: "w7.gallery.trophy",
    world: 7,
    system: "Gallery",
    tab: "Trophy",
    description: "The trophies in your gallery slots.",
    keywords: ["Trophies"],
    // Its lines, for the menu's search.
    lines: async () => (await readTrophies()).map(({ name }) => [name]),
    component: TrophyPage,
});

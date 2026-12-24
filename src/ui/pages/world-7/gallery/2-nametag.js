/**
 * World 7 - Gallery: Nametag
 *
 * Every nametag the game has (ItemDefinitionsGET's EquipmentNametag<n>), each with how many were delivered
 * (Spelunk[17][n]).
 */
import { definePage } from "../../../menu/menuModel.js";
import { gga, readGgaEntries } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { UpgradesPage } from "../../../components/views/account/components/UpgradesPage.js";
import { cleanName, itemKeys, toInt, unwrapH } from "../../../components/views/account/accountShared.js";

// The game names nametag 6 "EquipmentNametag6b" (there is no EquipmentNametag6); its count is still Spelunk[17][6].
const NAMETAG = /^EquipmentNametag(\d+)b?$/;
const NAMETAG_KEYS = [...itemKeys("EquipmentNametag"), "EquipmentNametag6b"];

// Only the nametags' names: the game's whole item table is most of a megabyte.
const readNametags = async () =>
    Object.entries((await readGgaEntries("ItemDefinitionsGET.h", NAMETAG_KEYS, ["displayName", "desc_line1"])) ?? {})
        .map(([id, raw]) => {
            const item = unwrapH(raw);
            return {
                id,
                number: Number(id.match(NAMETAG)[1]),
                name: cleanName(item?.displayName || item?.desc_line1, id),
            };
        })
        .sort((a, b) => a.number - b.number);

const read = async () => {
    const [nametags, rawCounts] = await Promise.all([readNametags(), gga("Spelunk[17]")]);
    const counts = toIndexedArray(rawCounts ?? []);
    const things = nametags.map(({ id, number, name }) => ({
        id,
        // "Nametag" is on all of them.
        name: name.replace(/ Nametag$/i, "") || name,
        full: name,
        picture: `item:${id}`,
        fields: [{ label: "Amount", path: `Spelunk[17][${number}]`, value: toInt(counts[number], { min: 0 }) }],
    }));
    return [{ id: "nametags", things }];
};

export default definePage({
    id: "w7.gallery.nametag",
    world: 7,
    system: "Gallery",
    tab: "Nametag",
    description: "How many of each nametag you have delivered.",
    keywords: ["Nametags"],
    // Its lines, for the menu's search.
    lines: async () => (await readNametags()).map(({ name }) => [name]),
    component: () =>
        UpgradesPage({
            title: "Nametag",
            description: "How many of each nametag you have delivered.",
            what: "Nametag",
            word: (n) => (n === 1 ? "nametag" : "nametags"),
            read,
            empty: "No nametags found",
        }),
});

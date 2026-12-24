/**
 * W4 - Breeding › Eggs
 *
 * Data sources:
 *   gga.Breeding[0][n]   - egg n's rarity, up to 11; 0 is an empty place
 *   TotalEggCapacity     - how many eggs the incubator holds (the game works it out)
 *
 * The incubator as the game shows it: each egg in the picture of its rarity. A pressed one gets another out of the
 * eleven, or none. With none pressed: Max all, and Reset all, which asks.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { loadArt } from "../../../services/gamePictures.js";
import { gga, readComputed } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { toInt, useWriteStatus, writeVerified } from "../../../components/views/account/accountShared.js";
import { usePressLevels } from "../../../components/views/account/components/PressLevels.js";
import { pictureIn, PressHead } from "../../../components/views/account/components/PressPage.js";
import { BigPicture, PressPick } from "../../../components/views/account/components/PressParts.js";

const { div, img } = van.tags;

const EGGS_PATH = "Breeding[0]";
const MAX_RARITY = 11;
const RARITIES = Array.from({ length: MAX_RARITY }, (_, i) => i + 1);
// Last, the empty place, drawn as the grid draws it.
const PICKS = [...RARITIES, 0];
// The pictures the rarity is picked from.
const PICK_BOX = [56, 56];

const pathOf = (index) => `${EGGS_PATH}[${index}]`;
// An empty place shows the plainest egg, which stands back.
const eggOf = (rarity) => `egg:${Math.min(MAX_RARITY, Math.max(1, rarity))}`;
const said = (rarity) => (rarity > 0 ? `Rarity ${rarity}` : "Empty");

const EggsTab = () => {
    const bulk = useWriteStatus();
    const { loading, error, run } = useAccountLoad({
        label: "Breeding eggs",
        busy: () => bulk.status.val === "loading",
    });
    const rarityOf = (index) => eggs.levels(index);

    const detail = ({ index, name }) => {
        const rarity = rarityOf(index);
        return div(
            { class: "press-lines" },
            PressHead({
                art: BigPicture(eggs.press, () => eggOf(rarity.val)),
                name,
                lines: [() => said(rarity.val)],
            }),
            PressPick({
                thing: name,
                label: "Rarity",
                className: "egg-pick",
                box: PICK_BOX,
                failure: eggs.failures.of(index),
                options: PICKS.map((n) => ({
                    id: n,
                    art: img({ alt: "", src: () => pictureIn(eggOf(n), PICK_BOX, 2) }),
                    label: n ? String(n) : said(0),
                    say: said(n),
                })),
                picked: () => rarity.val,
                save: async (n) => {
                    await writeVerified(pathOf(index), n);
                    rarity.val = n;
                },
            })
        );
    };

    const eggs = usePressLevels({
        one: "Egg",
        word: (n) => `egg${n === 1 ? "" : "s"}`,
        path: ({ index }) => pathOf(index),
        fresh: async () => toIndexedArray((await gga(EGGS_PATH)) ?? []),
        across: [5, 4, 3],
        // The game's egg has as much air as egg around it.
        scale: (side) => (side >= 96 ? 3 : 2),
        state: { loading, error },
        reload: () => load(),
        note: (_, rarity) => said(rarity),
        detail,
        bulk,
    });

    const load = async () =>
        run(async () => {
            const [rawEggs, capacity] = await Promise.all([
                gga(EGGS_PATH),
                readComputed("breeding", "TotalEggCapacity", []),
                loadArt("egg", RARITIES.map(String)),
            ]);
            const held = toIndexedArray(rawEggs ?? []);
            await eggs.show([
                {
                    things: Array.from({ length: toInt(capacity, { min: 0 }) }, (_, index) => ({
                        index,
                        name: `Egg ${index + 1}`,
                        picture: () => eggOf(rarityOf(index).val),
                        level: toInt(held[index], { min: 0 }),
                        max: MAX_RARITY,
                    })),
                },
            ]);
        });

    load();

    return eggs.page({ title: "Eggs", description: "The rarity of each egg in the incubator.", reads: "the eggs" });
};

export default definePage({
    id: "w4.breeding.eggs",
    world: 4,
    system: "Breeding",
    tab: "Eggs",
    description: "Egg rarity in the incubator.",
    keywords: ["Incubator", "Egg rarity", "Mob eggs"],
    component: EggsTab,
});

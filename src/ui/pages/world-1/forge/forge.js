/**
 * W1 - Forge Tab
 *
 * FurnaceLevels layout (indices 0-5 in the game's order, index 6 = XP progress, ignored):
 *     [0] New Forge Slot      - max 16
 *     [1] Ore Capacity Boost  - max 50
 *     [2] Forge Speed         - max 90
 *     [3] Forge EXP Gain      - max 85
 *     [4] Bar Bonanza         - max 75
 *     [5] Puff Puff Go        - max 60
 * One grid (the game's Page 1 and Page 2 are only its screens). A pressed upgrade shows on the right (PressPage) with
 * what a level gives, in the game's words, and its level; with none pressed the same place maxes all six.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { isSearching, shownBySearch } from "../../../menu/pageSearch.js";
import { gga } from "../../../services/api.js";
import { art, loadArt } from "../../../services/gamePictures.js";
import { toIndexedArray } from "../../../utils/index.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import {
    ACCOUNT,
    PressSide,
    PressTile,
    pictureIn,
    usePress,
} from "../../../components/views/account/components/PressPage.js";
import {
    BigPicture,
    BoxGrid,
    PressAllLine,
    PressFrame,
    PressLevel,
    PressList,
    PressRest,
    useFailures,
} from "../../../components/views/account/components/PressParts.js";
import { runBulkSet, useWriteStatus } from "../../../components/views/account/accountShared.js";

// `says` is the game's line about it ("Increases max ores per slot"), with what a level adds. The game has no picture of
// an upgrade: each has one of what it is about.
const FORGE_UPGRADES = [
    { label: "New Forge Slot", index: 0, max: 16, picture: "town:Furnace", says: "Another slot to smelt ores in." },
    { label: "Ore Capacity Boost", index: 1, max: 50, picture: "item:Copper", says: "More ores fit in each slot." },
    { label: "Forge Speed", index: 2, max: 90, picture: "page:ForgeB", says: "+5% forge speed a level." },
    { label: "Forge EXP Gain", index: 3, max: 85, picture: "item:ExpSmith1", says: "+1% EXP from the forge a level." },
    { label: "Bar Bonanza", index: 4, max: 75, picture: "item:GoldBar", says: "+1% chance for an extra bar a level." },
    {
        label: "Puff Puff Go",
        index: 5,
        max: 60,
        picture: "card:A0",
        says: "+1% chance for a card while forging a level.",
    },
];
const upgradeWord = (n) => `forge upgrade${n === 1 ? "" : "s"}`;

const ForgeTab = () => {
    const { loading, error, run } = useAccountLoad({ label: "Forge" });
    const { status: maxAllStatus, run: runMaxAll } = useWriteStatus();
    const levels = FORGE_UPGRADES.map(() => van.state(0));
    const levelOf = ({ index }) => levels[index].val;
    const full = (upgrade) => levelOf(upgrade) >= upgrade.max;
    const pictures = van.state(true);
    const press = usePress({ whose: ACCOUNT });
    const failures = useFailures(press);

    const load = () =>
        run(async () => {
            const [raw] = await Promise.all([
                gga("FurnaceLevels"),
                loadArt("town", ["Furnace"]),
                loadArt("item", ["Copper", "ExpSmith1", "GoldBar"]),
                loadArt("page", ["ForgeB"]),
                loadArt("card", ["A0"]),
            ]);
            const held = toIndexedArray(raw);
            levels.forEach((level, i) => (level.val = Number(held[i] ?? 0)));
            pictures.val = Boolean(art.get("item:Copper"));
        });
    // Only the player's own Refresh takes back what failed: a refused undo reads the page too, and its reason stays.
    const refresh = () => {
        failures.clear();
        rest.clear();
        return load();
    };

    const box = () => (press.sheet.val ? [96, 96] : [120, 120]);
    const grid = BoxGrid(
        { box, className: "forge-grid" },
        ...FORGE_UPGRADES.map((upgrade) =>
            PressTile({
                press,
                id: String(upgrade.index),
                name: upgrade.label,
                note: () => `${levelOf(upgrade)} / ${upgrade.max}`,
                art: () => pictureIn(upgrade.picture, box()),
                failed: () => failures.on(upgrade.index),
                bare: () => levelOf(upgrade) === 0,
            })
        )
    );

    // Every one, or the ones the top bar's search shows.
    const shown = () => FORGE_UPGRADES.filter(({ index }) => shownBySearch(press.tiles.get(String(index))?.node));
    // Max all only raises (and brings a level above its max down to it), so it runs on one press.
    const maxAll = () =>
        runMaxAll(async () => {
            const all = shown();
            await runBulkSet({
                entries: all,
                getTargetValue: ({ max }) => max,
                getValueState: ({ index }) => levels[index],
                getPath: ({ index }) => `FurnaceLevels[${index}]`,
            }).finally(() => {
                for (const { index, max } of all) if (levels[index].val === max) failures.of(index).val = "";
            });
        });
    const rest = PressRest({
        press,
        things: shown,
        stack: () => (isSearching() ? shown() : [0, 4, 3].map((i) => FORGE_UPGRADES[i])),
        word: upgradeWord,
        picture: ({ picture }) => picture,
        where: () => `${shown().filter(full).length} at max`,
        tools: () => [
            ActionButton({
                label: "Max all",
                status: maxAllStatus,
                disabled: () =>
                    loading.val || Boolean(error.val) || shown().every((upgrade) => levelOf(upgrade) === upgrade.max),
                onClick: (e) => {
                    e.preventDefault();
                    return maxAll();
                },
            }),
        ],
    });
    const detail = (id) => {
        const { index, label, max, picture, says } = FORGE_UPGRADES[Number(id)];
        return PressLevel({
            valueState: levels[index],
            writePath: `FurnaceLevels[${index}]`,
            max,
            failure: failures.of(index),
            art: BigPicture(press, picture),
            name: label,
            lines: [says],
        });
    };

    const list = PressList({ line: PressAllLine(press, () => `Change all ${shown().length}`), body: grid });
    const side = PressSide({ press, list, name: "Forge upgrade", rest, detail });
    load();
    return PressFrame({
        title: "Forge",
        description: "Forge upgrade levels, each up to its cap.",
        reads: "the forge",
        load: refresh,
        busy: () => maxAllStatus.val === "loading",
        state: { loading, error },
        pictures,
        className: "forge-page",
        list,
        side,
    });
};

export default definePage({
    id: "w1.forge",
    world: 1,
    system: "Forge",
    description: "Forge upgrade levels.",
    keywords: ["Furnace", "Upgrades"],
    component: ForgeTab,
});

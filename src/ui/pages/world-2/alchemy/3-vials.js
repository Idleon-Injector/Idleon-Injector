/**
 * W2 - Vials Tab (Alchemy Vials)
 *
 * Vial definitions: cList.AlchemyDescription[4]
 *   entry[0] = internal name key (for example "COPPER_CORONA")
 *   entry[9] = the bonus in the game's words ("Monsters_drop_+{%_more_money.")
 * The item each vial is made of, which the game draws in it: cList.AlchemyVialItems[i]
 *
 * Levels stored in: CauldronInfo[4]
 * Level range: 0-13 (integer)
 *
 * Every vial is its bottle with its item in it, as the game draws it; the pressed one's level is on the right, and with none
 * pressed all of them at once.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { shownBySearch } from "../../../menu/pageSearch.js";
import { readCList } from "../../../services/api.js";
import { art, loadArt } from "../../../services/gamePictures.js";
import { toIndexedArray } from "../../../utils/index.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import {
    ACCOUNT,
    bigBox,
    layersIn,
    PressSide,
    PressTile,
    usePress,
} from "../../../components/views/account/components/PressPage.js";
import {
    BoxGrid,
    PressAllLine,
    PressFrame,
    PressLevel,
    PressList,
    PressRest,
    SetAllLevels,
    useFailures,
    useTiles,
} from "../../../components/views/account/components/PressParts.js";
import {
    bonusText,
    normalCase,
    readLevelDefinitions,
    runBulkSet,
    toNum,
    useWriteStatus,
    linesOf,
} from "../../../components/views/account/accountShared.js";

const { div, img } = van.tags;

const MAX_VIAL_LEVEL = 13;
const vialWord = (n) => `vial${n === 1 ? "" : "s"}`;

// A vial as the game draws it: the bottle of its level, its item in it, and the liquid over the item. One that isn't made
// yet is the first bottle, dimmed.
const SIZE = [104, 120];
const vialArt = ({ item, level }, box, scale = null) => {
    const bottle = Math.max(1, Math.min(MAX_VIAL_LEVEL, level.val));
    return layersIn(
        [
            [`vial:${bottle}`, 0, 0],
            [`item:${item}`, 12, 22],
            [`vial:Overlay${bottle}`, 0, 0],
        ],
        SIZE,
        box,
        scale
    );
};
const BOTTLES = Array.from({ length: MAX_VIAL_LEVEL }, (_, i) => i + 1).flatMap((n) => [String(n), `Overlay${n}`]);

const VialTab = () => {
    const { loading, error, run } = useAccountLoad({ label: "Vials" });
    // Each vial the game lists: its place, name, bonus, item and level.
    const vials = van.state([]);
    const pictures = van.state(true);
    const press = usePress({ whose: ACCOUNT });
    const failures = useFailures(press);
    const tiles = useTiles(press);
    const shown = () => vials.val.filter(({ id }) => shownBySearch(press.tiles.get(id)?.node));

    // ---- The tiles ----
    // The bottles' pixels are two of the screen's each: where eight to a line are narrow, one each.
    const step = () => (press.narrow.val ? 0.5 : 1);
    const box = () => SIZE.map((side) => side * step());
    const tile = (vial) =>
        PressTile({
            press,
            id: vial.id,
            name: vial.name,
            note: () => `${vial.level.val} / ${MAX_VIAL_LEVEL}`,
            art: () => vialArt(vial, box(), step()),
            search: vial.bonus,
            failed: () => failures.on(vial.id),
            bare: () => vial.level.val === 0,
        });
    const grid = BoxGrid({ box, longWords: true });
    const list = PressList({
        line: PressAllLine(press, () => `Change all ${shown().length} ${vialWord(shown().length)}`),
        body: grid,
    });

    // ---- A pressed one ----
    const detail = (id) => {
        const vial = vials.val.find((each) => each.id === id);
        return PressLevel({
            valueState: vial.level,
            writePath: vial.path,
            max: MAX_VIAL_LEVEL,
            integerMode: "round",
            failure: failures.of(id),
            art: img({ alt: "", src: () => vialArt(vial, bigBox(press)) }),
            name: vial.name,
            lines: [vial.bonus].filter(Boolean),
        });
    };

    // ---- Nothing pressed: all of them, or the ones the top bar's search shows ----
    const bulk = useWriteStatus();
    const under = () => shown().filter(({ level }) => level.val < MAX_VIAL_LEVEL);
    const rest = PressRest({
        press,
        things: shown,
        word: vialWord,
        artOf: vialArt,
        where: () => `${shown().length - under().length} at max`,
        busy: () => bulk.status.val === "loading",
        fieldWord: "Level",
        tools: (ask) => [
            // Every vial stops at 13: a higher level asks whether to stop at it.
            SetAllLevels({
                press,
                ask,
                bulk,
                lines: () => shown().map(({ line }) => line),
                word: vialWord,
                disabled: () => !shown().length,
                onDone: (result, all) => {
                    if (result?.ok) for (const { vial } of all) failures.of(vial.id).val = "";
                },
            }),
            div(
                { class: "press-buttons" },
                ActionButton({
                    label: "Max all",
                    status: bulk.status,
                    disabled: () => !under().length,
                    onClick: (e) => {
                        e.preventDefault();
                        const all = under();
                        return bulk.run(async () => {
                            await runBulkSet({
                                entries: all,
                                getTargetValue: () => MAX_VIAL_LEVEL,
                                getValueState: ({ level }) => level,
                                getPath: ({ path }) => path,
                            });
                            for (const { id } of all) failures.of(id).val = "";
                        });
                    },
                })
            ),
        ],
    });
    const side = PressSide({ press, list, name: "Vial", rest, detail });

    // ---- Reading ----
    const load = () =>
        run(async () => {
            const [read, rawItems] = await Promise.all([
                readLevelDefinitions({
                    levelsPath: "CauldronInfo",
                    definitionsPath: "AlchemyDescription",
                    selectLevels: (_, levels) => levels[4],
                    selectDefinitions: (_, definitions) => definitions[4],
                    mapEntry: ({ definition, rawLevel, index }) => {
                        const name = normalCase(definition[0] ?? "");
                        if (name.toUpperCase() === "VIAL" || name === "") return null;
                        return {
                            id: String(index),
                            index,
                            name,
                            bonus: bonusText(definition[9]),
                            now: toNum(rawLevel),
                        };
                    },
                }),
                readCList("AlchemyVialItems").catch(() => []),
            ]);
            const known = new Map(vials.val.map((vial) => [vial.id, vial]));
            for (const { id, now } of read) if (known.has(id)) known.get(id).level.val = now;
            const items = toIndexedArray(rawItems ?? []);
            const all = read.map((vial) => ({ ...vial, item: String(items[vial.index] ?? "") }));
            await Promise.all([loadArt("item", all.map(({ item }) => item).filter(Boolean)), loadArt("vial", BOTTLES)]);
            pictures.val = Boolean(art.get("vial:1"));
            tiles({
                key: all.map(({ id, name, bonus, item }) => [id, name, bonus, item]),
                side,
                ids: all.map(({ id }) => id),
                make: () => {
                    vials.val = all.map(({ now, ...each }) => {
                        const vial = {
                            ...each,
                            path: `CauldronInfo[4][${each.index}]`,
                            level: known.get(each.id)?.level ?? van.state(now),
                        };
                        // One line each and kept, so a question can tell whether its vials changed while it was open.
                        vial.line = {
                            id: vial.id,
                            vial,
                            valueState: vial.level,
                            max: MAX_VIAL_LEVEL,
                            // The game has no bottle over 13 to draw: with one, its alchemy window no longer opens.
                            refuse: (level) => (level > MAX_VIAL_LEVEL ? `max ${MAX_VIAL_LEVEL}` : null),
                            path: vial.path,
                        };
                        return vial;
                    });
                    grid.replaceChildren(...vials.val.map(tile));
                },
            });
        });
    // Only the player's own Refresh takes back what failed: a refused undo reads the page too, and its reason stays.
    const refresh = () => {
        failures.clear();
        rest.clear();
        return load();
    };
    load();

    return PressFrame({
        title: "Vials",
        description: "Vial levels, each up to 13.",
        reads: "vials",
        load: refresh,
        busy: () => bulk.status.val === "loading",
        state: { loading, error },
        pictures,
        className: "vials-page",
        list,
        side,
    });
};

// Its lines, for the menu's search.
const lines = async () =>
    linesOf(toIndexedArray((await readCList("AlchemyDescription")) ?? [])[4], (vial) => {
        const name = normalCase(vial[0] ?? "");
        return name !== "Vial" && [name, bonusText(vial[9])];
    });

export default definePage({
    id: "w2.vials",
    world: 2,
    system: "Alchemy",
    tab: "Vials",
    description: "Vial levels.",
    keywords: ["Alchemy"],
    lines,
    component: VialTab,
});

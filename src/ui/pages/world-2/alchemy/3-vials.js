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
 * One list in the game's order. Set all sits in the tray and acts on the vials the top bar's search shows.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { isSearching, shownBySearch } from "../../../menu/pageSearch.js";
import { readCList } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { SetAllTool } from "../../../components/views/account/BulkActionBar.js";
import { ClampedLevelRow } from "../../../components/views/account/ClampedLevelRow.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { rowPictures } from "../../../components/views/account/components/GamePicture.js";
import { RowTitles } from "../../../components/views/account/components/AccountRow.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import { ListPanel } from "../../../components/views/account/tabShared.js";
import {
    bonusText,
    createIndexedStateGetter,
    createStaticRowReconciler,
    normalCase,
    readLevelDefinitions,
    toNum,
    useWriteStatus,
    linesOf,
} from "../../../components/views/account/accountShared.js";

const { div, span } = van.tags;

const MAX_VIAL_LEVEL = 13;

const VialRow = ({ vial, levelState, pictures }) =>
    ClampedLevelRow({
        valueState: levelState,
        writePath: `CauldronInfo[4][${vial.index}]`,
        max: MAX_VIAL_LEVEL,
        integerMode: "round",
        renderInfo: () => [
            span({ class: "account-row__index" }, `#${vial.index}`),
            pictures.of(vial.item),
            RowTitles({ bonus: vial.bonus, name: vial.name }),
        ],
        rowClass: pictures.rowClass,
    });

const VialTab = () => {
    const { loading, error, run } = useAccountLoad({ label: "Vials" });
    const bulk = useWriteStatus();
    const vialDefs = van.state([]);
    const getLevelState = createIndexedStateGetter();
    const listNode = div({ class: "account-page-pane" });
    const reconcileRows = createStaticRowReconciler(listNode);
    // Each vial's row, so the tools act only on the vials the top bar's search shows.
    const rowOf = new Map();
    const pictures = rowPictures({ kind: "item" });

    const load = async () =>
        run(async () => {
            const [nextVialDefs, rawItems] = await Promise.all([
                readLevelDefinitions({
                    levelsPath: "CauldronInfo",
                    definitionsPath: "AlchemyDescription",
                    selectLevels: (_, levels) => levels[4],
                    selectDefinitions: (_, definitions) => definitions[4],
                    mapEntry: ({ definition, rawLevel, index }) => {
                        const name = normalCase(definition[0] ?? "");
                        if (name.toUpperCase() === "VIAL" || name === "") return null;
                        return { name, bonus: bonusText(definition[9]), index, level: toNum(rawLevel) };
                    },
                }),
                readCList("AlchemyVialItems").catch(() => []),
            ]);
            const items = toIndexedArray(rawItems ?? []);

            nextVialDefs.forEach((vial) => {
                getLevelState(vial.index).val = vial.level;
            });

            vialDefs.val = nextVialDefs.map(({ name, bonus, index }) => ({
                name,
                bonus,
                index,
                item: String(items[index] ?? ""),
            }));
            await pictures.load(vialDefs.val.map((vial) => vial.item).filter(Boolean));
            reconcileRows(vialDefs.val.map((vial) => Object.values(vial).join(":")).join("|"), () =>
                vialDefs.val.map((vial) => {
                    const row = VialRow({ vial, levelState: getLevelState(vial.index), pictures });
                    rowOf.set(vial.index, row);
                    return row;
                })
            );
        });

    const shown = () => vialDefs.val.filter((vial) => shownBySearch(rowOf.get(vial.index)));
    const vialWord = (n) => `vial${n === 1 ? "" : "s"}`;

    const tools = (_activeId, ask) => {
        // Every vial stops at 13: a higher level asks whether to stop at it or go past.
        const setAllControl = SetAllTool({
            ask,
            bulk,
            lines: () =>
                shown().map((vial) => ({
                    row: rowOf.get(vial.index),
                    valueState: getLevelState(vial.index),
                    max: MAX_VIAL_LEVEL,
                    path: `CauldronInfo[4][${vial.index}]`,
                })),
            word: vialWord,
        });
        return setAllControl;
    };

    load();

    return PersistentAccountListPage({
        rootClass: "tab-container scroll-container",
        title: "Vials",
        description: "Vial levels, each up to 13.",
        actions: RefreshButton({ onRefresh: load, disabled: () => loading.val }),
        state: { loading, error },
        loadingText: "Reading vials",
        errorTitle: "Couldn't read vials",
        initialWrapperClass: "account-list",
        body: div(
            { class: "account-list account-list--tabbed" },
            ListPanel({
                body: listNode,
                tools,
                toolsLabel: () => {
                    const n = shown().length;
                    return isSearching() ? `${n} matching ${vialWord(n)}` : `All ${n} ${vialWord(n)}`;
                },
            })
        ),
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

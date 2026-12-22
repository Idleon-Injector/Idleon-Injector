import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { gga, readCList } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { ClampedLevelRow } from "../../../components/views/account/ClampedLevelRow.js";
import { SimpleNumberRow } from "../../../components/views/account/SimpleNumberRow.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { AccountSection } from "../../../components/views/account/components/AccountSection.js";
import { RowTitles } from "../../../components/views/account/components/AccountRow.js";
import { rowPictures } from "../../../components/views/account/components/GamePicture.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import { ListPanel } from "../../../components/views/account/tabShared.js";
import {
    bonusText,
    cleanName,
    createStaticRowReconciler,
    getOrCreateState,
    realMax,
    toInt,
    linesOf,
} from "../../../components/views/account/accountShared.js";
import { doublerRow, useUpgradeDoublers } from "../../../components/views/account/UpgradeDoublers.js";

const { div } = van.tags;

const MINEHEAD_STATS_PATH = "Research[7]";
const MINEHEAD_UPGRADES_PATH = "Research[8]";
const MINEHEAD_STATS = [
    { id: "tries", index: 8, label: "Tries Left", mode: "int" },
    { id: "currency", index: 5, label: "Minehead Currency", mode: "currency" },
    { id: "opponents", index: 4, label: "Opponents Beaten", mode: "int" },
];

const MineheadStatRow = ({ stat, valueState }) => {
    const isCurrency = stat.mode === "currency";

    return SimpleNumberRow({
        entry: {
            ...stat,
            path: `${MINEHEAD_STATS_PATH}[${stat.index}]`,
            name: stat.label,
            showIndex: false,
            formatted: isCurrency,
        },
        valueState,
    });
};

const MineheadUpgradeRow = ({ entry, levelState, doublers, pictures }) =>
    ClampedLevelRow({
        valueState: levelState,
        writePath: `${MINEHEAD_UPGRADES_PATH}[${entry.index}]`,
        max: entry.maxLevel,
        integerMode: "round",
        renderInfo: () => [pictures.of(String(entry.index)), RowTitles({ bonus: entry.bonus, name: entry.name })],
        ...doublerRow(entry, doublers, pictures.rowClass),
    });

const MineheadTab = () => {
    const { loading, error, run } = useAccountLoad({ label: "Minehead" });
    const doublers = useUpgradeDoublers(
        { path: "Spelunk[51]", ownedMethod: "MineheadDoublersOwned", eligiblePath: "Research[59]" },
        loading
    );
    const statStates = new Map(MINEHEAD_STATS.map((stat) => [stat.id, van.state(0)]));
    const upgradeEntries = van.state([]);
    const upgradeStates = new Map();
    const pictures = rowPictures({ kind: "minehead", box: 48, size: 40 });
    const upgradeListNode = div();
    const reconcileRows = createStaticRowReconciler(upgradeListNode);

    const buildUpgradeEntries = (rawDefinitions) =>
        toIndexedArray(rawDefinitions ?? [])
            .map((rawDefinition, index) => {
                const definition = toIndexedArray(rawDefinition ?? []);
                const rawName = String(definition[0] ?? "").trim();
                if (!rawName) return null;

                return {
                    index,
                    rawName,
                    name: cleanName(rawName, `Minehead ${index}`),
                    bonus: bonusText(definition[5]),
                    maxLevel: realMax(definition[1]),
                };
            })
            .filter(Boolean);

    const reconcileUpgradeRows = () => {
        reconcileRows(upgradeEntries.val.map((entry) => entry.rawName).join("|"), () =>
            upgradeEntries.val.map((entry) =>
                MineheadUpgradeRow({
                    entry,
                    doublers,
                    pictures,
                    levelState: getOrCreateState(upgradeStates, entry.index),
                })
            )
        );
    };

    const load = async () =>
        run(async () => {
            upgradeEntries.val = buildUpgradeEntries(await readCList("MineheadUPG"));
            await pictures.load(upgradeEntries.val.map((entry) => String(entry.index)));
            reconcileUpgradeRows();

            const [rawStats, rawLevels] = await Promise.all([
                gga(MINEHEAD_STATS_PATH),
                gga(MINEHEAD_UPGRADES_PATH),
                doublers.load(),
            ]);
            const stats = toIndexedArray(rawStats ?? []);
            const levels = toIndexedArray(rawLevels ?? []);

            for (const stat of MINEHEAD_STATS) {
                statStates.get(stat.id).val =
                    stat.mode === "currency" ? Number(stats[stat.index] ?? 0) : toInt(stats[stat.index], { min: 0 });
            }

            for (const entry of upgradeEntries.val) {
                getOrCreateState(upgradeStates, entry.index).val = toInt(levels[entry.index], { min: 0 });
            }
        });

    load();

    return PersistentAccountListPage({
        rootClass: "tab-container scroll-container",
        title: "Minehead",
        description: "Minehead's stats, its upgrade levels and which upgrades are doubled.",
        actions: RefreshButton({ onRefresh: load, disabled: () => loading.val }),
        state: { loading, error },
        loadingText: "Reading Minehead",
        errorTitle: "Couldn't read Minehead",
        initialWrapperClass: "account-list",
        body: div(
            { class: "account-list account-list--tabbed" },
            ListPanel({
                className: "field-columns",
                setAll: { word: (n) => (n === 1 ? "line" : "lines"), placeholder: "Value" },
                body: [
                    AccountSection({
                        title: "Stats",
                        body: MINEHEAD_STATS.map((stat) =>
                            MineheadStatRow({ stat, valueState: statStates.get(stat.id) })
                        ),
                    }),
                    AccountSection({
                        title: "Upgrades",
                        note: () => `${doublers.selected.val.length} of ${doublers.capacity.val} doubled`,
                        body: upgradeListNode,
                    }),
                ],
            })
        ),
    });
};

// Its lines, for the menu's search.
const lines = async () =>
    linesOf(await readCList("MineheadUPG"), (upgrade) => [cleanName(upgrade[0]), bonusText(upgrade[5])]);

export default definePage({
    id: "w7.minehead",
    world: 7,
    system: "Minehead",
    description: "Minehead stats and upgrade levels, and which upgrades are doubled.",
    keywords: ["Mine Head"],
    lines,
    component: MineheadTab,
});

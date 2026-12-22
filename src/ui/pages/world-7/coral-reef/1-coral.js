import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { gga, readCList, readComputed } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { ClampedLevelRow } from "../../../components/views/account/ClampedLevelRow.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { RowTitles } from "../../../components/views/account/components/AccountRow.js";
import { rowPictures } from "../../../components/views/account/components/GamePicture.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import { ListPanel } from "../../../components/views/account/tabShared.js";
import {
    bonusText,
    createStaticRowReconciler,
    getOrCreateState,
    toInt,
} from "../../../components/views/account/accountShared.js";

const { div } = van.tags;

const CORAL_LEVELS_PATH = "Spelunk[13]";
// The game letters its pictures of the corals Number2Letter[26 + index], from "z", and ends a grown one's in 1.
const CORAL_FIELDS = [
    { index: 0, name: "Brain Coral", picture: "z1" },
    { index: 1, name: "Carnation Coral", picture: "A1" },
    { index: 2, name: "Anemone Coral", picture: "B1" },
    { index: 3, name: "Pillar Coral", picture: "C1" },
    { index: 4, name: "Paragorgia Coral", picture: "D1" },
];

const CoralRow = ({ entry, levelState, pictures }) =>
    ClampedLevelRow({
        valueState: levelState,
        writePath: `${CORAL_LEVELS_PATH}[${entry.index}]`,
        max: entry.maxLevel,
        integerMode: "round",
        renderInfo: () => [pictures.of(entry.picture), RowTitles({ bonus: entry.bonus, name: entry.name })],
        rowClass: pictures.rowClass,
        maxAction: true,
    });

const CoralTab = () => {
    const { loading, error, run } = useAccountLoad({ label: "Coral Reef" });
    const entriesState = van.state([]);
    const levelStates = new Map();
    const pictures = rowPictures({ kind: "reef", box: 48, size: 40 });
    const listNode = div();
    const reconcileRows = createStaticRowReconciler(listNode);

    const buildEntries = (rawDefinitions, pillarUpgradeOwned) => {
        const definitions = toIndexedArray(rawDefinitions ?? []);

        return CORAL_FIELDS.map((field) => {
            const definition = toIndexedArray(definitions[field.index] ?? []);
            const baseMax = toInt(definition[1], { min: 0 });

            return {
                ...field,
                bonus: bonusText(definition[0]),
                // The game updates this definition only when opening its coral menu.
                maxLevel: field.index === 3 && Number(pillarUpgradeOwned) === 1 && baseMax === 12 ? 15 : baseMax,
            };
        });
    };

    const reconcileCoralRows = () => {
        reconcileRows(entriesState.val.map((entry) => `${entry.index}:${entry.maxLevel}`).join("|"), () =>
            entriesState.val.map((entry) =>
                CoralRow({
                    entry,
                    pictures,
                    levelState: getOrCreateState(levelStates, entry.index),
                })
            )
        );
    };

    const load = async () =>
        run(async () => {
            const [definitions, pillarUpgradeOwned] = await Promise.all([
                readCList("CoralReef"),
                readComputed("menagerie", "UnlockOwned", [9, 0]),
                pictures.load(CORAL_FIELDS.map((field) => field.picture)),
            ]);
            entriesState.val = buildEntries(definitions, pillarUpgradeOwned);
            reconcileCoralRows();

            const levels = toIndexedArray((await gga(CORAL_LEVELS_PATH)) ?? []);
            for (const entry of entriesState.val) {
                getOrCreateState(levelStates, entry.index).val = toInt(levels[entry.index], { min: 0 });
            }
        });

    load();

    return PersistentAccountListPage({
        rootClass: "tab-container scroll-container",
        title: "Coral",
        description: "Coral levels. Menagerie upgrades raise their max.",
        actions: RefreshButton({ onRefresh: load, disabled: () => loading.val }),
        state: { loading, error },
        loadingText: "Reading the coral reef",
        errorTitle: "Couldn't read the coral reef",
        initialWrapperClass: "account-list",
        body: div({ class: "account-list account-list--tabbed" }, ListPanel({ body: listNode })),
    });
};

// Its lines, for the menu's search.
const lines = async () => {
    const corals = toIndexedArray((await readCList("CoralReef")) ?? []);
    return CORAL_FIELDS.map(({ index, name }) => [name, bonusText(toIndexedArray(corals[index] ?? [])[0])]);
};

export default definePage({
    id: "w7.coralreef.coral",
    world: 7,
    system: "Coral Reef",
    tab: "Coral",
    description: "Coral Reef levels, with max levels that include Menagerie upgrades.",
    keywords: ["Coral", "Reef"],
    lines,
    component: CoralTab,
});

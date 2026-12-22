/**
 * W4 - Cooking › Tables
 *
 * Data source:
 *   gga.Cooking[k][6..8] - kitchen k's Speed, Fire and Luck upgrade levels
 *
 * One kitchen per line, its three levels in the table's columns, like Refinery.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { gga } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { ValueTableHead, ValueTableRow } from "../../../components/views/account/EditableFieldsRow.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { rowPictures } from "../../../components/views/account/components/GamePicture.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import { ListPanel } from "../../../components/views/account/tabShared.js";
import { createStaticRowReconciler, toInt } from "../../../components/views/account/accountShared.js";

const { div, span } = van.tags;

const FIELDS = [
    { key: "speed", label: "Speed", index: 6 },
    { key: "fire", label: "Fire", index: 7 },
    { key: "luck", label: "Luck", index: 8 },
];
// The columns Set all can set, picked in the tray.
const COLUMNS = FIELDS.map((field) => ({ value: field.key, label: field.label }));

// A kitchen's three levels as the game holds them.
const kitchenValues = (raw) => {
    const kitchen = toIndexedArray(raw ?? []);
    return Object.fromEntries(FIELDS.map((field) => [field.key, toInt(kitchen[field.index], { min: 0 })]));
};

// What a kitchen cooks: a meal's number while the game has it cooking (its state is 2), "" otherwise.
const mealOf = (raw) => {
    const [state, meal] = toIndexedArray(raw ?? []);
    return Number(state) === 2 && Number(meal) >= 0 ? String(meal) : "";
};

const TablesTab = () => {
    const { loading, error, run } = useAccountLoad({ label: "Cooking tables" });
    const states = [];
    const column = van.state(FIELDS[0].key);
    // The meal each kitchen cooks, as the game draws it at that kitchen; "" while it cooks none.
    const meals = [];
    const pictures = rowPictures({ kind: "meal", box: 56, size: 40 });
    const listNode = div();
    const reconcileRows = createStaticRowReconciler(listNode);

    const load = async () =>
        run(async () => {
            const rawKitchens = toIndexedArray((await gga("Cooking")) ?? []);
            const kitchens = rawKitchens.map(kitchenValues);
            const cooked = rawKitchens.map(mealOf);
            await pictures.load(cooked.filter(Boolean));
            while (states.length < kitchens.length) {
                states.push(Object.fromEntries(FIELDS.map((field) => [field.key, van.state(0)])));
                meals.push(van.state(""));
            }
            reconcileRows(String(kitchens.length), () =>
                kitchens.map((_, k) => {
                    const name = `Kitchen ${k + 1}`;
                    return ValueTableRow({
                        name,
                        info: [pictures.of(() => meals[k].val), span({ class: "account-row__name" }, name)],
                        fields: FIELDS.map((field) => ({
                            key: field.key,
                            label: field.label,
                            valueState: states[k][field.key],
                            paths: [`Cooking[${k}][${field.index}]`],
                        })),
                        read: async () => kitchenValues(await gga(`Cooking[${k}]`)),
                        setAll: column,
                    });
                })
            );
            cooked.forEach((meal, k) => (meals[k].val = meal));
            kitchens.forEach((values, k) => FIELDS.forEach((field) => (states[k][field.key].val = values[field.key])));
        });

    load();

    return PersistentAccountListPage({
        rootClass: "tab-container scroll-container kitchen-tables-tab",
        title: "Tables",
        automation: { page: "automation.cooking", tab: "kitchens" },
        description: "Each kitchen's Speed, Fire and Luck levels.",
        actions: RefreshButton({ onRefresh: load, disabled: () => loading.val }),
        state: { loading, error },
        loadingText: "Reading the kitchens",
        errorTitle: "Couldn't read the kitchens",
        initialWrapperClass: "account-list",
        body: div(
            { class: "account-list account-list--tabbed" },
            ListPanel({
                body: [ValueTableHead({ name: "Kitchen", columns: FIELDS.map((field) => field.label) }), listNode],
                setAll: { word: (n) => `kitchen${n === 1 ? "" : "s"}`, columns: COLUMNS, column },
            })
        ),
    });
};

export default definePage({
    id: "w4.cooking.tables",
    world: 4,
    system: "Cooking",
    tab: "Tables",
    description: "Kitchen table upgrade levels: speed, fire and luck.",
    keywords: ["Kitchens"],
    component: TablesTab,
});

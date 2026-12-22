/**
 * World 1 > Ore Munchers (game v145): one tab per muncher, its rank and its five foods' levels, for free.
 *
 * Game data:
 *   Research[19][2m]     muncher m's rank (no cap); [2m+1] its EXP, which this page never changes
 *   Research[20][5m+k]   food k's level (no cap)
 *   readComputed("oreMunch", "foods")  each food's name, its line with the bonus filled in as the muncher menu
 *                        writes it (`_customBlock_OreMunch("UpgBonus", m, k)`), and the rank that unlocks it
 *                        ("RankREQ_forBonus": food 2 at rank 5, food 3 at 15, food 4 at 25), and the ore it eats,
 *                        whose picture the menu shows beside it
 *
 * Set all sets the open tab's food levels only (Lumi, 2026-12-13): the rank row isn't one of its lines.
 */
import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { gga, readComputed } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { ClampedLevelRow } from "../../../components/views/account/ClampedLevelRow.js";
import { EditableNumberRow } from "../../../components/views/account/EditableNumberRow.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { rowPictures } from "../../../components/views/account/components/GamePicture.js";
import { AccountSection } from "../../../components/views/account/components/AccountSection.js";
import { RowTitles } from "../../../components/views/account/components/AccountRow.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import { TabbedList } from "../../../components/views/account/tabShared.js";
import { resolveNumberInput, toInt, writeVerified } from "../../../components/views/account/accountShared.js";

const { div, span } = van.tags;

// The game draws each muncher's name as a picture over its menu ("Sparkie" over "Ore Muncher", OM_NameA0.png and on), so
// the names are written here; a tab is the first word, its full name a search word.
const MUNCHERS = ["Sparkie", "Lunarite", "Vampirium", "Evermere", "Bauble", "Topazium", "Behemoure"];
const FOODS = 5;
const TABS = MUNCHERS.map((label, m) => ({ id: `muncher-${m}`, label, keywords: [`${label} Ore Muncher`] }));

const rankPath = (m) => `Research[19][${2 * m}]`;
const foodPath = (m, k) => `Research[20][${5 * m + k}]`;

// A muncher as it stands in the mine: OreMunchA to OreMunchG.
const muncherPicture = (m) => `OreMunch${"ABCDEFG"[m]}`;

const RankRow = ({ rank, m, pictures }) =>
    EditableNumberRow({
        valueState: rank,
        normalize: (raw) => resolveNumberInput(raw, { min: 0, fallback: null, strict: true }),
        write: (next) => writeVerified(rankPath(m), next),
        adjustInput: (raw, delta, current) => Math.max(0, resolveNumberInput(raw, { fallback: current ?? 0 }) + delta),
        renderInfo: () => [pictures.of(muncherPicture(m)), span({ class: "account-row__name" }, "Rank")],
        rowClass: pictures.rowClass,
        // No `setAll`: Set all never changes a rank.
    });

const FoodRow = ({ food, rank, m, k, onSaved, pictures }) =>
    ClampedLevelRow({
        valueState: food.level,
        writePath: foodPath(m, k),
        max: null,
        integerMode: "round",
        // Its own write, so the bonus is read again after each save (Set all's too).
        write: async (next) => {
            const saved = await writeVerified(foodPath(m, k), next);
            onSaved();
            return saved;
        },
        renderInfo: () => [
            pictures.of(() => food.ore.val),
            RowTitles({
                bonus: () => food.text.val,
                name: () => food.name.val,
                note: () => (rank.val < food.rank.val ? `Rank ${food.rank.val}` : ""),
            }),
        ],
        rowClass: pictures.rowClass,
    });

const OreMunchersPage = () => {
    const { loading, error, run } = useAccountLoad({ label: "Ore Munchers" });
    const munchers = MUNCHERS.map(() => ({
        rank: van.state(0),
        foods: Array.from({ length: FOODS }, () => ({
            name: van.state(""),
            text: van.state(""),
            rank: van.state(0),
            ore: van.state(""),
            level: van.state(0),
        })),
    }));

    // The newest read wins: saves close together each read the bonuses again, and an older answer can arrive last.
    let foodsRead = 0;
    const readFoods = async () => {
        const read = ++foodsRead;
        const all = toIndexedArray(await readComputed("oreMunch", "foods"));
        if (read !== foodsRead) return;
        munchers.forEach(({ foods }, m) =>
            foods.forEach((food, k) => {
                const line = all[m]?.[k];
                food.name.val = line?.name ?? "";
                food.text.val = line?.text ?? "";
                food.rank.val = Number(line?.rank ?? 0);
                food.ore.val = line?.ore ?? "";
            })
        );
    };
    // ponytail: a bonus that can't be read again after a save keeps its old line; Refresh reads it.
    const afterSave = () => readFoods().catch(() => {});

    // The open tab's pictures: its muncher and the ores its foods are.
    const activeTab = van.state(TABS[0].id);
    const muncherPictures = rowPictures({ kind: "town" });
    const orePictures = rowPictures({ kind: "item" });
    const showPictures = (tabId) => {
        const m = TABS.findIndex((tab) => tab.id === tabId);
        // rawVal: a tab's opening runs this, and must not run again when a load changes it.
        const ores = munchers[m].foods.map((food) => food.ore.rawVal).filter(Boolean);
        return Promise.all([muncherPictures.load([muncherPicture(m)]), orePictures.load(ores)]);
    };

    const load = () =>
        run(async () => {
            const [rawRanks, rawLevels] = await Promise.all([gga("Research[19]"), gga("Research[20]"), readFoods()]);
            const ranks = toIndexedArray(rawRanks ?? []);
            const levels = toIndexedArray(rawLevels ?? []);
            munchers.forEach(({ rank, foods }, m) => {
                rank.val = toInt(ranks[2 * m], { min: 0 });
                foods.forEach((food, k) => (food.level.val = toInt(levels[5 * m + k], { min: 0 })));
            });
            await showPictures(activeTab.val);
        });

    load();

    return PersistentAccountListPage({
        rootClass: "tab-container scroll-container",
        title: "Ore Munchers",
        description: "Each muncher's rank and its foods' levels.",
        actions: RefreshButton({ onRefresh: load, disabled: () => loading.val }),
        state: { loading, error },
        loadingText: "Reading the Ore Munchers",
        errorTitle: "Couldn't read the Ore Munchers",
        initialWrapperClass: "account-list",
        body: div(
            { class: "account-list account-list--tabbed" },
            TabbedList({
                name: "Ore Munchers",
                page: "w1.oremunchers",
                activeId: activeTab,
                onTab: showPictures,
                wrap: true,
                tabs: TABS.map((tab, m) => ({
                    ...tab,
                    content: [
                        AccountSection({
                            title: "Muncher",
                            body: RankRow({ rank: munchers[m].rank, m, pictures: muncherPictures }),
                        }),
                        AccountSection({
                            title: "Foods",
                            body: munchers[m].foods.map((food, k) =>
                                FoodRow({
                                    food,
                                    rank: munchers[m].rank,
                                    m,
                                    k,
                                    onSaved: afterSave,
                                    pictures: orePictures,
                                })
                            ),
                        }),
                    ],
                })),
                setAll: { word: (n) => (n === 1 ? "food" : "foods") },
            })
        ),
    });
};

// Its lines, for the menu's search.
const lines = async () =>
    toIndexedArray(await readComputed("oreMunch", "foods")).flatMap((foods) =>
        foods.map(({ name, text }) => [name, text])
    );

export default definePage({
    id: "w1.oremunchers",
    world: 1,
    system: "Ore Munchers",
    description: "Each Ore Muncher's rank and food levels.",
    keywords: ["Muncher", "Feed", "Foods"],
    tabs: TABS,
    lines,
    component: OreMunchersPage,
});

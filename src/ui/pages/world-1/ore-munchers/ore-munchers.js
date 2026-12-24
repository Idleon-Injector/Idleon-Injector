/**
 * World 1 > Ore Munchers (game v145): each muncher's rank and its five foods' levels, for free.
 *
 * Game data:
 *   Research[19][2m]     muncher m's rank (no cap); [2m+1] its EXP, which this page never changes
 *   Research[20][5m+k]   food k's level (no cap)
 *   readComputed("oreMunch", "foods")  each food's name, its line with the bonus filled in as the muncher menu
 *                        writes it (`_customBlock_OreMunch("UpgBonus", m, k)`), and the rank that unlocks it
 *                        ("RankREQ_forBonus": food 2 at rank 5, food 3 at 15, food 4 at 25), and the ore it eats,
 *                        whose picture the menu shows beside it
 *
 * A line per muncher: itself as it stands in the mine, then its foods as the ores they are (PressPage). With nothing
 * pressed, Set all sets the foods' levels only (Lumi, 2026-12-13): a rank isn't one of them.
 */
import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { shownBySearch } from "../../../menu/pageSearch.js";
import { gga, readComputed } from "../../../services/api.js";
import { art, loadArt } from "../../../services/gamePictures.js";
import { toIndexedArray } from "../../../utils/index.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import {
    ACCOUNT,
    pictureIn,
    PressSide,
    PressTile,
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
    SetAllLevels,
    useFailures,
    useTiles,
} from "../../../components/views/account/components/PressParts.js";
import { runBulkSet, toInt, useWriteStatus, writeVerified } from "../../../components/views/account/accountShared.js";

const { div } = van.tags;

// The game draws each muncher's name as a picture over its menu ("Sparkie" over "Ore Muncher", OM_NameA0.png and on), so
// the names are written here.
const MUNCHERS = ["Sparkie", "Lunarite", "Vampirium", "Evermere", "Bauble", "Topazium", "Behemoure"];
const FOODS = 5;

const rankPath = (m) => `Research[19][${2 * m}]`;
const foodPath = (m, k) => `Research[20][${5 * m + k}]`;

// A muncher as it stands in the mine: OreMunchA to OreMunchG.
const muncherPicture = (m) => `OreMunch${"ABCDEFG"[m]}`;
const MUNCHER_BOX = [100, 80];
// As high as a muncher, so the names of a line start together.
const ORE_BOX = [72, 80];
const foodWord = (n) => `food${n === 1 ? "" : "s"}`;

const OreMunchersPage = () => {
    const { loading, error, run } = useAccountLoad({ label: "Ore Munchers" });
    const bulk = useWriteStatus();
    const pictures = van.state(true);
    const press = usePress({ whose: ACCOUNT });
    const failures = useFailures(press);
    const tiles = useTiles(press);
    const munchers = MUNCHERS.map((name, m) => ({ id: `muncher-${m}`, m, name, rank: van.state(0) }));
    const foods = munchers.flatMap((muncher) =>
        Array.from({ length: FOODS }, (_, k) => {
            const level = van.state(0);
            return {
                id: `food-${muncher.m}-${k}`,
                muncher,
                path: foodPath(muncher.m, k),
                name: van.state(""),
                text: van.state(""),
                rank: van.state(0),
                ore: van.state(""),
                level,
                // One line each and kept, so a question can tell whether its foods changed while it was open.
                line: { valueState: level, max: null, min: 0 },
            };
        })
    );
    const locked = ({ muncher, rank }) => muncher.rank.val < rank.val;

    // The newest read wins: saves close together each read the bonuses again, and an older answer can arrive last.
    let foodsRead = 0;
    const readFoods = async () => {
        const read = ++foodsRead;
        const all = toIndexedArray(await readComputed("oreMunch", "foods")).flatMap((each) =>
            Array.from({ length: FOODS }, (_, k) => each?.[k])
        );
        if (read !== foodsRead) return;
        foods.forEach((food, i) => {
            food.name.val = all[i]?.name || `Food ${(i % FOODS) + 1}`;
            food.text.val = all[i]?.text ?? "";
            food.rank.val = Number(all[i]?.rank ?? 0);
            food.ore.val = all[i]?.ore ?? "";
        });
    };
    // ponytail: a bonus that can't be read again after a save keeps its old line; Refresh reads it.
    const afterSave = () => readFoods().catch(() => {});
    const write = (path) => async (next) => {
        const saved = await writeVerified(path, next);
        afterSave();
        return saved;
    };

    // ---- The tiles, a line per muncher ----
    const muncherTile = ({ id, m, name, rank }) => {
        const tile = PressTile({
            press,
            id,
            name,
            note: () => `Rank ${rank.val.toLocaleString("en-US")}`,
            art: () => pictureIn(`town:${muncherPicture(m)}`, MUNCHER_BOX, 1),
            search: "Ore Muncher",
            failed: () => failures.on(id),
        });
        tile.classList.add("munch-line__muncher");
        tile.style.setProperty("--art-w", MUNCHER_BOX[0]);
        tile.style.setProperty("--art-h", MUNCHER_BOX[1]);
        return tile;
    };
    const foodTile = (food) =>
        PressTile({
            press,
            id: food.id,
            name: food.name.val,
            note: () =>
                locked(food) ? `From rank ${food.rank.val}` : `Level ${food.level.val.toLocaleString("en-US")}`,
            art: () => pictureIn(`item:${food.ore.val}`, ORE_BOX, 1),
            search: food.text.val,
            failed: () => failures.on(food.id),
            bare: () => locked(food),
        });
    const host = div({ class: "munchers-list" });
    const make = () =>
        host.replaceChildren(
            ...munchers.map((muncher) =>
                BoxGrid(
                    { box: ORE_BOX, className: "account-section munch-line" },
                    muncherTile(muncher),
                    ...foods.filter((food) => food.muncher === muncher).map(foodTile)
                )
            )
        );

    // ---- A pressed one ----
    const detail = (id) => {
        const muncher = munchers.find((each) => each.id === id);
        if (muncher)
            return PressLevel({
                valueState: muncher.rank,
                write: write(rankPath(muncher.m)),
                max: Infinity,
                failure: failures.of(id),
                art: BigPicture(press, `town:${muncherPicture(muncher.m)}`),
                name: muncher.name,
                word: "Rank",
                lines: ["A higher rank opens more of its foods."],
            });
        const food = foods.find((each) => each.id === id);
        return PressLevel({
            valueState: food.level,
            write: write(food.path),
            max: Infinity,
            failure: failures.of(id),
            art: BigPicture(press, () => `item:${food.ore.val}`),
            name: food.name.val,
            lines: [
                () => food.text.val,
                () => `${food.muncher.name}${locked(food) ? `, from rank ${food.rank.val}` : ""}`,
            ],
        });
    };

    // ---- Nothing pressed: every food, or the ones the top bar's search shows ----
    const shown = () => foods.filter(({ id }) => shownBySearch(press.tiles.get(id)?.node));
    const rest = PressRest({
        press,
        things: shown,
        word: foodWord,
        picture: ({ ore }) => `item:${ore.val}`,
        // One ore each: a muncher's first foods all eat the same one.
        stack: () => shown().filter(({ ore }, i, all) => all.findIndex((other) => other.ore.val === ore.val) === i),
        where: () => `of ${new Set(shown().map(({ muncher }) => muncher)).size} munchers`,
        busy: () => bulk.status.val === "loading",
        fieldWord: "Level",
        tools: (ask) => [
            SetAllLevels({
                press,
                ask,
                bulk,
                lines: () => shown().map(({ line }) => line),
                word: foodWord,
                disabled: () => loading.val || Boolean(error.val) || !shown().length,
                write: (plan) =>
                    runBulkSet({
                        entries: plan,
                        getTargetValue: ({ value }) => value,
                        getValueState: ({ line }) => line.valueState,
                        getPath: ({ line }) => foods.find((food) => food.line === line).path,
                    }).finally(afterSave),
                onDone: (result, all) => {
                    if (result?.ok)
                        for (const line of all) failures.of(foods.find((food) => food.line === line).id).val = "";
                },
            }),
        ],
    });

    // ---- Reading ----
    const load = () =>
        run(async () => {
            const [rawRanks, rawLevels] = await Promise.all([gga("Research[19]"), gga("Research[20]"), readFoods()]);
            const ranks = toIndexedArray(rawRanks ?? []);
            const levels = toIndexedArray(rawLevels ?? []);
            for (const { m, rank } of munchers) rank.val = toInt(ranks[2 * m], { min: 0 });
            foods.forEach(({ level }, i) => (level.val = toInt(levels[i], { min: 0 })));
            // After the numbers are in, so a save that lands while the game draws isn't written over by the older read.
            await Promise.all([
                loadArt(
                    "town",
                    munchers.map(({ m }) => muncherPicture(m))
                ),
                loadArt("item", [...new Set(foods.map(({ ore }) => ore.val).filter(Boolean))]),
            ]);
            pictures.val = foods.some(({ ore }) => art.get(`item:${ore.val}`));
            tiles({
                key: foods.map(({ name, ore }) => [name.val, ore.val]),
                side,
                ids: [...munchers, ...foods].map(({ id }) => id),
                make,
            });
        });
    // Only the player's own Refresh takes back what failed: a refused undo reads the page too, and its reason stays.
    const refresh = () => {
        failures.clear();
        return load();
    };

    const list = PressList({
        line: PressAllLine(press, () => `Change all ${shown().length} ${foodWord(shown().length)}`),
        body: host,
    });
    const side = PressSide({ press, list, name: "Ore Muncher", rest, detail });
    load();

    return PressFrame({
        title: "Ore Munchers",
        description: "Each muncher's rank and its foods' levels.",
        reads: "the Ore Munchers",
        load: refresh,
        busy: () => bulk.status.val === "loading",
        state: { loading, error },
        pictures,
        className: "munchers-page",
        list,
        side,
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
    keywords: ["Muncher", "Feed", "Foods", ...MUNCHERS.map((name) => `${name} Ore Muncher`)],
    lines,
    component: OreMunchersPage,
});

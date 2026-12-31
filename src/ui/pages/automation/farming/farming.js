/**
 * Automation › Farming: every crop grown up to the top GMO goal, then the picked one on every plot. The farm's field as the
 * game lays it out, nine plots to a line and plot 1 at the bottom left; a press leaves a plot out or takes it back in.
 *
 * Its second tab has the Exotic Market's upgrades: the switched-on ones are bought while they are on offer, each up to its
 * stop-at. The game's own market has the same marks on its cards (src/cheats/hooks/exoticMarket.js).
 *
 * Reads readComputed("automation", "farming") (each plot's crop and growth, the Instagrows, what the account can grow, the
 * Exotic Market) and saves cheatConfig.automation.farmingSkipPlots, farmingFinalCrop, farmingInstagrow, farmingBeanHarvest
 * and farmingExotic.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { readComputed } from "../../../services/api.js";
import { setIfChanged } from "../../../utils/index.js";
import { formatTimeLeft } from "../../../utils/numberFormat.js";
import {
    cleanName,
    getOrCreateState,
    joinClasses,
    normalCase,
    useWriteStatus,
} from "../../../components/views/account/accountShared.js";
import { useSaid } from "../../../components/inPlace.js";
import { saveFailureReason } from "../../../components/views/account/autoSave.js";
import {
    AutomationStats,
    createAutomationPicks,
    createAutomationSetting,
    useAutomationTab,
    usePicksBulk,
} from "../../../components/views/account/automation.js";
import {
    AutomationPress,
    GroupPart,
    SettingSwitch,
    heldText,
    pickThings,
    useAutomationPress,
} from "../../../components/views/account/automationPress.js";
import { GamePicture, loadPictures } from "../../../components/views/account/components/GamePicture.js";
import { PickInPlace } from "../../../components/views/account/components/PickInPlace.js";
import { layersIn, notSaved } from "../../../components/views/account/components/PressPage.js";
import { RIPE } from "../../../components/views/account/farmBeds.js";
import { cropsOf, readSeeds } from "../../../components/views/account/farmCrops.js";

const { div, p, span } = van.tags;

const CHEAT = "automation farming";
const WIDTH = 9; // plots to a line of the farm
const PLANT = [86, 78]; // a plant's picture, px of the game
const HANGING = [
    [14, 26],
    [46, 22],
    [30, 10],
]; // where a ripe one's crops hang on it, 20 px each
const MEDAL = 6; // the Medal seed: not by Farming level
const WEEK = 7 * 24 * 3600 * 1000; // ms
const NONE = "-1"; // no crop picked: the plots stay as they are

const FarmingAutomationTab = () => {
    const stats = van.state(null); // { instagrows, level, medalSeeds }
    const seeds = van.state([]);
    const crops = van.state([]); // every crop of the game, see cropsOf
    const plots = new Map(); // plot number -> state of { seed, crop, grown }
    const cropPictures = van.state(false);
    const page = useAutomationPress();
    const grid = page.group("plots", { field: true, box: [116, 105] });
    const body = div(grid.node);
    const exotics = new Map(); // MarketExoticInfo row -> state of its read
    const exoticGrids = [page.group("exotic-offered"), page.group("exotic")];
    const exoticShut = van.state(""); // why the market has nothing to show
    // The buy the farm is growing a crop for.
    const nextBuyText = (next) => {
        if (!next) return "";
        const due =
            next.wait === null ? "measuring how fast it grows" : `buys in about ${formatTimeLeft(next.wait / 3600)}`;
        if (next.nextWeek) {
            const name = normalCase(exotics.get(String(next.id)).val.name);
            return `This week's buys are done. Growing ${cropName(next.crop)} for ${name}, on offer next week`;
        }
        const upgrade = normalCase(exotics.get(String(next.id)).val.name);
        const gain = next.levels > 0 ? `+${heldText(next.levels)} levels now` : "waiting for a harvest";
        return `Growing ${cropName(next.crop)} for ${upgrade}: ${gain}, ${due}`;
    };
    const exoticBody = div(
        p(
            { class: "press-switch__note" },
            "Farming grows crops for the upgrades you switch on. A paid buy uses all of that crop."
        ),
        p({ class: "press-switch__note", hidden: () => !exoticShut.val }, () => exoticShut.val),
        p({ class: "press-switch__note", hidden: () => !stats.val?.next }, () => nextBuyText(stats.val?.next)),
        ...["On offer this week", "Coming back, the soonest first"].map((title, i) =>
            GroupPart({ title, hidden: () => !exoticGrids[i].ids.val.length }, exoticGrids[i].node)
        )
    );
    const activeId = van.state("plots");

    // ---- The plots: in, or left out ----
    const isOut = (number) => [skip.get().value.val ?? []].flat().map(Number).includes(number);
    const failure = van.state({}); // plot number -> why its last press wasn't saved
    const pressSaid = useSaid(); // the same in the page's own line
    // As the picks of the other automations, for Enable all and Disable all: every save sends the whole list.
    const picks = {
        get: (number) => ({ on: { val: !isOut(number) }, row: page.press.tiles.get(`plots/${number}`)?.node }),
        setAll: async (numbers, on, onLate) => {
            const others = [skip.get().value.rawVal ?? []].flat().filter((number) => !numbers.includes(Number(number)));
            try {
                await skip.set(null, on ? others : [...others, ...numbers].sort((a, b) => a - b), onLate);
                failure.val = {};
                pressSaid.clear();
            } catch (error) {
                if (!error.fileOnly)
                    failure.val = {
                        ...failure.val,
                        ...Object.fromEntries(numbers.map((number) => [number, saveFailureReason(error)])),
                    };
                throw error;
            }
        },
        fileBehind: () => skip.fileBehind(),
    };
    const pressing = useWriteStatus();
    const cropName = (id) => crops.val.find((crop) => crop.id === id)?.name ?? "";
    const plotThing = (number) => {
        const now = plots.get(number);
        const growth = () => {
            const { crop, grown } = now.val;
            if (crop === null) return "Empty";
            return grown >= 1 ? "Ripe" : `${Math.floor(grown * 100)}%`;
        };
        const plant = () => {
            const { seed, grown } = now.val;
            return `farm-plant:${seed < 0 ? 0 : 6 * seed + 1 + Math.floor(grown * RIPE)}`;
        };
        return {
            id: number,
            name: `Plot ${number}`,
            picture: plant,
            draw: ([width, height]) => {
                const { crop, grown } = now.val;
                const crops = grown >= 1 ? HANGING.map(([x, y]) => [`crop:${crop}`, x, y]) : [];
                const fit = Math.min(width / PLANT[0], height / PLANT[1]);
                return layersIn([[plant(), 0, 0], ...crops], PLANT, [width, height], fit < 1 ? fit : null);
            },
            note: (width) => span(isOut(number) ? (width < 60 ? "Out" : "Left out") : growth()),
            search: () => cropName(now.val.crop),
            bare: () => isOut(number),
            trouble: { says: () => notSaved(failure.val[number] ?? "") },
            onPress: () =>
                void pressing.run(() => picks.setAll([number], isOut(number), tab.waiting.onLate), {
                    onError: (error) => pressSaid.say("failed", `Plot ${number}: ${saveFailureReason(error)}`),
                }),
            onTile: (node) => {
                const at = number - 1;
                node.style.gridArea = `${lines() - Math.floor(at / WIDTH)} / ${(at % WIDTH) + 1}`;
            },
        };
    };
    const lines = () => Math.ceil(plots.size / WIDTH);

    const tab = useAutomationTab({
        label: "Farming automation",
        cheats: [CHEAT],
        shownIn: [body, exoticBody],
        read: async (automation) => {
            const [{ plots: rows, exotic, ...rest }, read] = await Promise.all([
                readComputed("automation", "farming"),
                crops.val.length ? null : readSeeds(),
            ]);
            if (read) {
                seeds.val = read;
                crops.val = cropsOf(read);
            }
            rows.forEach((row, i) => setIfChanged(getOrCreateState(plots, i + 1, row), row));
            // Publishing the plan immediately renders its upgrade name, even on the first read.
            for (const upgrade of exotic?.upgrades ?? [])
                setIfChanged(getOrCreateState(exotics, String(upgrade.id), upgrade), upgrade);
            setIfChanged(stats, {
                ...rest,
                buys: exotic ? exotic.allowed - exotic.used : null,
                weekStart: exotic?.weekStart,
                next: exotic?.next ?? null,
            });
            // Undefined where the game side has no Exotic Market buying (null: the account hasn't opened the market).
            if (exotic !== undefined) picksExotic.sync(automation.farmingExotic);
            skip.sync(automation.farmingSkipPlots);
            finalCrop.sync(automation.farmingFinalCrop);
            instagrow.sync(automation.farmingInstagrow);
            beans.sync(automation.farmingBeanHarvest);
            // As the farm stands: its top line first, for the keys too.
            const numbers = rows.map((_, i) => i + 1);
            const line = (number) => Math.floor((number - 1) / WIDTH);
            const things = numbers.sort((a, b) => line(b) - line(a) || a - b).map(plotThing);
            await page.ready([...new Set(things.map(({ picture }) => picture()))]);
            grid.show(things);
            if (exotic) exoticShut.val = "";
            else
                exoticShut.val =
                    exotic === null
                        ? "The Exotic Market isn't open yet"
                        : "This version can't buy from the Exotic Market yet";
            const market = (exotic?.upgrades ?? []).sort(
                (a, b) => (a.weeks ?? Infinity) - (b.weeks ?? Infinity) || a.id - b.id
            );
            await page.ready(market.map(({ crop }) => `crop:${crop}`));
            exoticGrids.forEach((group, i) =>
                group.show(market.filter(({ offered }) => offered === (i === 0)).map(exoticThing))
            );
            // After the first read, a strip at a time: the plots' own crops and the picked one, then the pick's.
            if (read)
                void loadPictures(
                    "crop",
                    [
                        ...new Set(
                            [
                                ...rows.map(({ crop }) => crop),
                                automation.farmingFinalCrop,
                                ...crops.val.map(({ id }) => id),
                            ]
                                .filter((id) => id >= 0 && id !== null)
                                .map(String)
                        ),
                    ],
                    cropPictures
                );
        },
    });
    const { afterSave } = tab;
    const picksExotic = createAutomationPicks("farmingExotic", {
        entry: tab.entries[0],
        afterSave,
        editedInGame: true,
    });
    const upgrades = pickThings({ picks: picksExotic, tab });
    // When an upgrade is next on offer: its date, with the year where that is another one, or its month there on a tile.
    const nextAt = ({ weeks }, onTile) => {
        const at = new Date(stats.val.weekStart + weeks * WEEK);
        const otherYear = at.getFullYear() !== new Date().getFullYear() && (!onTile || weeks > 26);
        return at.toLocaleDateString([], {
            month: "short",
            ...(onTile && otherYear ? {} : { day: "numeric" }),
            ...(otherYear ? { year: "numeric" } : {}),
        });
    };
    const nextText = (upgrade) => {
        const { offered, weeks } = upgrade;
        const when =
            weeks === null ? "not for years" : `${nextAt(upgrade)}, in ${weeks} ${weeks === 1 ? "week" : "weeks"}`;
        return offered ? `On offer now, then again ${when}` : `Next on offer ${when}`;
    };
    const exoticThing = ({ id, name, crop }) => {
        const state = exotics.get(String(id));
        return upgrades.thing({
            id: String(id),
            name: normalCase(name),
            picture: `crop:${crop}`,
            level: () => state.val.level,
            offNote: () =>
                state.val.offered ? "On offer" : state.val.weeks === null ? "Off" : `Next ${nextAt(state.val, true)}`,
            bonus: () => cleanName(state.val.bonus),
            facts: [
                () => `Level ${state.val.level.toLocaleString("en-US")}`,
                () => `${heldText(state.val.crops)} ${cropName(crop)}`,
                () => nextText(state.val),
            ],
            waits: () => {
                const { stopAt } = picksExotic.get(String(id));
                if (stopAt.val !== null && state.val.level >= stopAt.val) return "At its stop level.";
                return state.val.offered ? "" : "Bought in a week it is on offer.";
            },
        });
    };
    const exoticBulk = usePicksBulk({
        targets: () => [[upgrades.picks, exoticGrids.flatMap(({ ids }) => ids.val)]],
        words: ["upgrade", "upgrades"],
        waiting: tab.waiting,
        loading: () => tab.loading.val,
    });
    const skip = createAutomationSetting("farmingSkipPlots", { afterSave });
    const finalCrop = createAutomationSetting("farmingFinalCrop", { afterSave });
    const instagrow = createAutomationSetting("farmingInstagrow", { afterSave });
    const beans = createAutomationSetting("farmingBeanHarvest", { afterSave });

    const bulk = usePicksBulk({
        targets: () => [[picks, grid.ids.val]],
        words: ["plot", "plots"],
        waiting: tab.waiting,
        loading: () => tab.loading.val,
        retry: "Press Save again.",
    });

    // ---- The crop for when every crop has the goal ----
    const CropLine = () => {
        const { value } = finalCrop.get();
        const reason = van.state("");
        const saving = useWriteStatus();
        const picked = () => {
            const id = value.val === null || value.val === "" ? NONE : String(value.val);
            return crops.val.some((crop) => String(crop.id) === id) ? id : NONE;
        };
        const nameNow = () => (picked() === NONE ? "Nothing" : cropName(Number(picked())));
        const cropArt = (id, box, size) =>
            GamePicture({ kind: "crop", name: id, shown: cropPictures, box, size, keepsRoom: true });
        const needs = (seed) => {
            if (seed === MEDAL) return stats.val.medalSeeds ? "" : "Needs Medal seeds";
            const { level } = seeds.val[seed];
            return stats.val.level < level ? `Needs Farming level ${level}` : "";
        };
        const pick = PickInPlace({
            name: "Crop to grow after that",
            search: true,
            limit: Infinity,
            lazy: true,
            placeholder: "Search crops",
            label: nameNow,
            opener: () =>
                span(
                    { class: "auto-crop__now" },
                    picked() === NONE ? null : cropArt(picked(), 28, 24),
                    span(nameNow())
                ),
            options: () => [
                {
                    id: NONE,
                    label: "Nothing",
                    note: "Leaves the plots as they are",
                    art: () => cropArt(NONE, 28, 24), // keeps its room
                },
                ...crops.val.map((crop) => ({
                    id: String(crop.id),
                    label: crop.name,
                    note: needs(crop.seed),
                    group: seeds.val[crop.seed].name,
                    art: () => cropArt(String(crop.id), 28, 24),
                })),
            ],
            picked,
            onPick: async (id) => {
                reason.val = "";
                const { error } = (await saving.run(() => finalCrop.set(null, Number(id), tab.waiting.onLate))) ?? {};
                if (error) reason.val = saveFailureReason(error);
            },
            openerClass: "press-pick-opener",
            panelClass: "press-items pick-in-place--pictures",
        });
        const row = div(
            { class: "auto-crop" },
            div({ class: "press-pick-line" }, span({ class: "press-field__word" }, "Then grow"), pick.opener),
            pick.panel,
            p(
                {
                    class: () => joinClasses("press-switch__note", reason.val && "is-failed"),
                    role: "status",
                    hidden: pick.isOpen, // the list's round corner would show its first letter
                },
                () => reason.val || "On every plot, once every crop has the goal"
            )
        );
        row.setAttribute("data-change-label", "Farming · Then grow");
        return row;
    };

    tab.load();

    return AutomationPress({
        page,
        title: "Farming",
        description:
            "Grows every crop you have to your best GMO upgrade's goal, then the crop you pick. Press a plot to leave it out. Buys the Exotic Market upgrades you switch on.",
        total: AutomationStats(() => {
            if (!stats.val) return [];
            if (activeId.val === "plots") return [[heldText(stats.val.instagrows), "Instagrows"]];
            return stats.val.buys === null ? [] : [[heldText(stats.val.buys), "buys left"]];
        }),
        what: "the farm",
        name: "Plot",
        views: [
            {
                id: "plots",
                tab,
                bulk: {
                    ...bulk,
                    said: {
                        get val() {
                            return pressSaid.said.val ?? bulk.said.val;
                        },
                    },
                },
                word: (n) => (n === 1 ? "plot" : "plots"),
                where: () => `${grid.things().filter((plot) => !plot.bare()).length} in use`,
                things: grid.things,
                settings: [
                    CropLine(),
                    SettingSwitch({
                        setting: instagrow,
                        word: "Use Instagrows",
                        thing: "Farming",
                        note: "Only on Medal crops, in one column of plots",
                    }),
                    SettingSwitch({
                        setting: beans,
                        word: "Harvest the picked crop",
                        thing: "Farming",
                        note: "For magic beans, when it gives the most",
                    }),
                ],
                resave: skip.resave,
            },
            {
                id: "exotic",
                tab,
                bulk: exoticBulk,
                word: (n) => (n === 1 ? "upgrade" : "upgrades"),
                things: () => exoticGrids.flatMap((group) => group.things()),
                resave: picksExotic.resave,
            },
        ],
        tabs: [
            { id: "plots", label: "Plots", body },
            { id: "exotic", label: "Exotic Market", body: exoticBody },
        ],
        activeId,
        state: { loading: tab.loading, error: tab.error },
        load: tab.load,
        busy: () => tab.loading.val || exoticBulk.busy(),
        clear: () => {
            upgrades.clear();
            failure.val = {};
            pressSaid.clear();
        },
    });
};

export default definePage({
    id: "automation.farming",
    world: "automation",
    system: "Farming",
    tabs: [
        { id: "plots", label: "Plots" },
        { id: "exotic", label: "Exotic Market" },
    ],
    description: "Crops harvested and planted by themselves up to your GMO goal, then the crop you pick on every plot.",
    keywords: [
        "Farm",
        "Crops",
        "Plots",
        "Harvest",
        "Plant",
        "GMO",
        "Instagrow",
        "Medal crops",
        "Magic beans",
        "Evolution",
        "Exotic Market",
        "Stop at",
    ],
    component: FarmingAutomationTab,
});

/**
 * Automation › Farming: every crop grown up to the top GMO goal, then the picked one on every plot. The farm's field as the
 * game lays it out, nine plots to a line and plot 1 at the bottom left; a press leaves a plot out or takes it back in.
 *
 * Reads readComputed("automation", "farming") (each plot's crop and growth, the Instagrows, what the account can grow) and
 * saves cheatConfig.automation.farmingSkipPlots, farmingFinalCrop, farmingInstagrow and farmingBeanHarvest.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { readComputed } from "../../../services/api.js";
import { setIfChanged } from "../../../utils/index.js";
import { getOrCreateState, joinClasses, useWriteStatus } from "../../../components/views/account/accountShared.js";
import { useSaid } from "../../../components/inPlace.js";
import { saveFailureReason } from "../../../components/views/account/autoSave.js";
import {
    AutomationStats,
    createAutomationSetting,
    useAutomationTab,
    usePicksBulk,
} from "../../../components/views/account/automation.js";
import {
    AutomationPress,
    SettingSwitch,
    heldText,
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
        shownIn: [body],
        read: async (automation) => {
            const [{ plots: rows, ...rest }, read] = await Promise.all([
                readComputed("automation", "farming"),
                crops.val.length ? null : readSeeds(),
            ]);
            if (read) {
                seeds.val = read;
                crops.val = cropsOf(read);
            }
            rows.forEach((row, i) => setIfChanged(getOrCreateState(plots, i + 1, row), row));
            setIfChanged(stats, rest);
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
    const skip = createAutomationSetting("farmingSkipPlots", { afterSave });
    const finalCrop = createAutomationSetting("farmingFinalCrop", { afterSave });
    const instagrow = createAutomationSetting("farmingInstagrow", { afterSave });
    const beans = createAutomationSetting("farmingBeanHarvest", { afterSave });

    const bulk = usePicksBulk({
        targets: () => [[picks, grid.ids.val]],
        done: (on, total) => on === total,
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
            "Grows every crop you have to your best GMO upgrade's goal, then the crop you pick. Press a plot to leave it out.",
        total: AutomationStats(() => (stats.val ? [[heldText(stats.val.instagrows), "Instagrows"]] : [])),
        what: "the farm",
        name: "Plot",
        views: [
            {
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
        ],
        body,
        state: { loading: tab.loading, error: tab.error },
        load: tab.load,
        busy: () => tab.loading.val,
        clear: () => {
            failure.val = {};
            pressSaid.clear();
        },
    });
};

export default definePage({
    id: "automation.farming",
    world: "automation",
    system: "Farming",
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
    ],
    component: FarmingAutomationTab,
});

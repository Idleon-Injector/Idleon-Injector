/**
 * Automation › Critter Traps: the traps automation's switch and how many done traps it waits for, then one line per
 * character: its done and placed traps, and when its next one is done. The automation claims every character's done
 * traps with whoever is in play, the Trapper Drone's way; there is nothing to pick per character.
 *
 * Reads readComputed("automation", "traps") ({ characters: [{ name, done, placed, next }] }, next in seconds or null)
 * and saves cheatConfig.automation.trapsMinReady.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { readComputed } from "../../../services/api.js";
import { formatTimeLeft } from "../../../utils/numberFormat.js";
import { setIfChanged } from "../../../utils/index.js";
import { Said } from "../../../components/inPlace.js";
import { createStaticRowReconciler, getOrCreateState } from "../../../components/views/account/accountShared.js";
import {
    AutomationPage,
    AutomationStats,
    SettingRow,
    ValuesRow,
    automationColumns,
    createAutomationSetting,
    useAutomationTab,
} from "../../../components/views/account/automation.js";
import { ValueTableHead } from "../../../components/views/account/EditableFieldsRow.js";
import { AccountSection } from "../../../components/views/account/components/AccountSection.js";

const { div } = van.tags;

const CHEAT = "automation traps";
const DESCRIPTION = "Claims done traps with whoever is in play.";
const NEXT = "Next done";
const COLUMNS = automationColumns({ values: ["Done", "Placed", { name: NEXT, width: "9.5rem" }], stopAt: null });

const nextText = ({ placed, next }) => {
    if (!placed) return "None placed";
    return next === null ? "All done" : `In ${formatTimeLeft(next / 3600)}`;
};

const TrapsAutomationTab = () => {
    const characters = new Map(); // name -> state of its traps as the game last read them
    const totals = van.state(null);
    const listNode = div();
    const reconcile = createStaticRowReconciler(listNode);

    const CharacterRow = (name) => {
        const traps = getOrCreateState(characters, name, null);
        return ValuesRow({
            name,
            values: [
                { name: "Done", text: () => traps.val?.done ?? "" },
                { name: "Placed", text: () => traps.val?.placed ?? "" },
                { name: NEXT, quiet: true, text: () => (traps.val ? nextText(traps.val) : "") },
            ],
        });
    };

    const tab = useAutomationTab({
        label: "Critter Traps automation",
        cheats: [CHEAT],
        switchColumn: COLUMNS.on,
        read: async (automation) => {
            const data = await readComputed("automation", "traps");
            minReady.sync(automation.trapsMinReady);
            for (const traps of data.characters) setIfChanged(getOrCreateState(characters, traps.name, null), traps);
            reconcile(data.characters.map(({ name }) => name).join("|"), () =>
                data.characters.map(({ name }) => CharacterRow(name))
            );
            const sum = (key) => data.characters.reduce((total, traps) => total + traps[key], 0);
            totals.val = { done: sum("done"), placed: sum("placed") };
        },
    });
    const minReady = createAutomationSetting("trapsMinReady", { afterSave: tab.afterSave });

    tab.load();

    return AutomationPage({
        title: "Critter Traps",
        page: "automation.traps",
        description: DESCRIPTION,
        total: AutomationStats(() => (totals.val ? [[`${totals.val.done} / ${totals.val.placed}`, "done"]] : [])),
        columns: COLUMNS,
        state: { loading: tab.loading, error: tab.error },
        load: tab.load,
        busy: () => tab.loading.val,
        notices: Said({ said: tab.waiting.over(van.state(null)), className: "said--line" }),
        what: "the traps",
        body: [
            AccountSection({
                title: "Settings",
                body: [
                    tab.switches,
                    SettingRow({
                        setting: minReady,
                        name: "Claim at",
                        title: "Done traps",
                        min: 1,
                        max: 100,
                        detail: "Waits until this many traps are done, across all characters.",
                        column: 2,
                    }),
                ],
            }),
            // The characters have no switch of their own, so the head leaves the On column unnamed.
            ValueTableHead({
                name: "Character",
                columns: [
                    ...COLUMNS.names.slice(0, 3).map((label) => ({ label, column: "number" })),
                    { label: "", column: "switch" },
                ],
            }),
            listNode,
        ],
    });
};

export default definePage({
    id: "automation.traps",
    world: "automation",
    system: "Critter Traps",
    description: "Done critter traps of every character claimed with whoever is in play, the Trapper Drone's way.",
    keywords: ["Critter Traps", "Traps", "Trapping", "Critters", "Trapper Drone", "Eagle Eye", "Claim"],
    component: TrapsAutomationTab,
});

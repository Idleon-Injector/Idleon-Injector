/**
 * Automation › Critter Traps: the traps automation's switch and how many done traps it waits for, and every character
 * with its done and placed traps, and when its next one is done. The automation claims every character's done traps with
 * whoever is in play, the Trapper Drone's way; there is nothing to pick per character.
 *
 * Reads readComputed("automation", "traps") ({ characters: [{ name, done, placed, next }] }, next in seconds or null)
 * and saves cheatConfig.automation.trapsMinReady.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { readComputed } from "../../../services/api.js";
import { formatTimeLeft } from "../../../utils/numberFormat.js";
import { setIfChanged } from "../../../utils/index.js";
import { getOrCreateState } from "../../../components/views/account/accountShared.js";
import {
    AutomationStats,
    createAutomationSetting,
    useAutomationTab,
} from "../../../components/views/account/automation.js";
import {
    AutomationPress,
    SettingField,
    factThing,
    useAutomationPress,
} from "../../../components/views/account/automationPress.js";
import { FIGURE, readClasses } from "../../../components/views/account/components/CharacterSelector.js";

const { div, span } = van.tags;

const CHEAT = "automation traps";
const DESCRIPTION = "Claims done traps with whoever is in play.";

const TrapsAutomationTab = () => {
    const characters = new Map(); // name -> state of its traps as the game last read them
    const classes = van.state({}); // name -> its class, for its picture
    const page = useAutomationPress();
    const grid = page.group("characters");
    const body = div(grid.node);

    const characterThing = ({ name }) => {
        const now = () => characters.get(name).val;
        const nextText = () => {
            const { placed, next } = now();
            if (!placed) return "";
            return next === null ? "All done" : `Next one in ${formatTimeLeft(next / 3600)}`;
        };
        return factThing({
            tab,
            id: name,
            name,
            picture: () => `class:${classes.val[name]?.number ?? FIGURE}`,
            note: () => span(now().placed ? `${now().done} of ${now().placed} done` : "No traps"),
            bare: () => !now().placed,
            facts: [
                () => classes.val[name]?.label ?? "",
                () => (now().placed ? `${now().done} of ${now().placed} traps done` : "No traps placed"),
                nextText,
            ],
        });
    };

    const tab = useAutomationTab({
        label: "Critter Traps automation",
        cheats: [CHEAT],
        shownIn: [body],
        read: async (automation) => {
            const data = await readComputed("automation", "traps");
            const names = data.characters.map(({ name }) => name);
            // ponytail: a class is only the picture; without it everyone has the plain figure.
            if (names.some((name) => !classes.val[name])) classes.val = await readClasses(names).catch(() => ({}));
            await page.ready(names.map((name) => `class:${classes.val[name]?.number ?? FIGURE}`));
            minReady.sync(automation.trapsMinReady);
            for (const traps of data.characters) setIfChanged(getOrCreateState(characters, traps.name, null), traps);
            grid.show(data.characters.map(characterThing));
        },
    });
    const minReady = createAutomationSetting("trapsMinReady", { afterSave: tab.afterSave });
    const sum = (key) => grid.things().reduce((total, { id }) => total + characters.get(id).val[key], 0);

    tab.load();

    return AutomationPress({
        page,
        title: "Critter Traps",
        description: DESCRIPTION,
        total: AutomationStats(() => (grid.ids.val.length ? [[`${sum("done")} / ${sum("placed")}`, "done"]] : [])),
        what: "the traps",
        name: "Character",
        views: [
            {
                tab,
                word: (n) => (n === 1 ? "character" : "characters"),
                where: () => `${sum("placed")} traps`,
                things: grid.things,
                settings: [
                    SettingField({
                        setting: minReady,
                        word: "Claim at",
                        thing: "Critter Traps",
                        min: 1,
                        max: 100,
                        note: "Waits until this many traps are done, across all characters",
                    }),
                ],
            },
        ],
        body,
        state: { loading: tab.loading, error: tab.error },
        load: tab.load,
        busy: () => tab.loading.val,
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

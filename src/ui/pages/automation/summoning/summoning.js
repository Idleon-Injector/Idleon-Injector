/**
 * Automation › Summoning: which summoning board upgrades the summoning automation buys, in a part per essence colour,
 * each with a stop-at level and "Save for it". Over them stand the eight essences (what is left, what the automation is
 * doing with it, its saving %) and Summoning Autoplay ("automation summonplay"), another automation, with its own switch
 * and how it plays: Endless, where it places units, and bleeding.
 *
 * Reads readComputed("automation", "summoning") ({ waiting, essences, upgrades }) and saves
 * cheatConfig.automation.summoning (one { id, on, stopAt, save } per upgrade) and
 * cheatConfig.automation.summoningSaving (one % per colour, in the order below), and
 * cheatConfig.automation.summonPlayEndless and summonPlayBleed (true or false) and summonPlayPlacement (PLACEMENTS).
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { readComputed } from "../../../services/api.js";
import { formatNumber } from "../../../utils/numberFormat.js";
import { setIfChanged } from "../../../utils/index.js";
import { cleanName, getOrCreateState } from "../../../components/views/account/accountShared.js";
import {
    createAutomationPicks,
    createAutomationSetting,
    useAutomationTab,
    usePicksBulk,
} from "../../../components/views/account/automation.js";
import {
    AutomationPress,
    GroupPart,
    SettingPick,
    SettingSwitch,
    automationThing,
    costText,
    currencyThing,
    doingLine,
    pickThings,
    useAutomationPress,
} from "../../../components/views/account/automationPress.js";

const { div } = van.tags;

const CHEAT = "automation summoning";
const PLAY_CHEAT = "automation summonplay";
// The game's essence colours in Summon[2] order, which is also the order of summoningSaving.
const ESSENCES = ["white", "green", "yellow", "blue", "purple", "red", "cyan", "teal"];
const title = (colour) => `${colour[0].toUpperCase()}${colour.slice(1)}`;
// Where Autoplay places its units; Gambit is always played "On enemies".
const PLACEMENTS = [
    { value: "smart", label: "On enemies" },
    { value: "board", label: "Every row" },
    { value: "top", label: "Top row" },
    { value: "bottom", label: "Bottom row" },
];
// Autoplay's switches: the setting, its name, and the line under it.
const PLAY_SWITCHES = [
    ["summonPlayEndless", "Keep playing Endless", "The next wave after a win, the same one after a loss"],
    ["summonPlayBleed", "Let enemies hit first", "Your base goes down to 1 HP, so Seeing Red raises the damage"],
];
const word = (n) => (n === 1 ? "summoning upgrade" : "summoning upgrades");

const lockedText = ({ lockedBy: { parent, lore } = {} }) =>
    lore ? "Unlocks once Spelunking's Lore Boss 5 is beaten" : `Unlocks once ${cleanName(parent ?? "")} has a level`;

const SummoningAutomationTab = () => {
    const waiting = van.state(null);
    const upgrades = new Map(); // id -> state of the game's upgrade entry
    const essences = ESSENCES.map(() => van.state({ owned: 0, goal: null }));
    const page = useAutomationPress();
    const top = page.group("top", { small: true });
    const grids = ESSENCES.map((colour) => page.group(colour));
    const bought = () => grids.flatMap((grid) => grid.things());

    const body = div();

    const tab = useAutomationTab({
        label: "Summoning automation",
        cheats: [CHEAT, PLAY_CHEAT],
        apart: [PLAY_CHEAT],
        shownIn: [body],
        read: async (automation) => {
            const data = await readComputed("automation", "summoning");
            await page.ready([
                ...ESSENCES.map((_, i) => `essence:${i + 1}`),
                "summon-unit:7",
                ...data.upgrades.map(({ id }) => `summon-upgrade:${id}`),
            ]);
            picks.sync(automation.summoning);
            saving.sync(automation.summoningSaving);
            placement.sync(automation.summonPlayPlacement);
            for (const [key, setting] of switches) setting.sync(automation[key]);
            // The things read these states as they are made, so they hold the game's entries first.
            for (const upgrade of data.upgrades)
                setIfChanged(getOrCreateState(upgrades, String(upgrade.id), {}), {
                    ...upgrade,
                    max: upgrade.max || null,
                });
            data.essences.forEach((essence, i) => setIfChanged(essences[i], essence));
            setIfChanged(waiting, data.waiting);
            top.show([...ESSENCES.map(essenceThing), autoplay()]);
            grids.forEach((grid, i) => grid.show(data.upgrades.filter(({ colour }) => colour === i).map(upgradeThing)));
        },
    });
    const [automation, play] = tab.entries;
    // Switching an upgrade on switches Summoning on too (now and at start), in the same save. What each colour saves
    // for changes with every pick, so the tab reads the game again after every save.
    const picks = createAutomationPicks("summoning", { cheat: CHEAT, entry: automation, afterSave: tab.afterSave });
    const saving = createAutomationSetting("summoningSaving", { afterSave: tab.afterSave });
    const placement = createAutomationSetting("summonPlayPlacement", { afterSave: tab.afterSave });
    const switches = new Map(
        PLAY_SWITCHES.map(([key]) => [key, createAutomationSetting(key, { afterSave: tab.afterSave })])
    );
    const things = pickThings({ picks, tab, save: true });

    // What colour i is doing while the automation runs: paused, nothing on, saving for its goal, or buying.
    const statusLine = (i) => {
        const { goal } = essences[i].val;
        return doingLine({
            entry: automation,
            waiting: waiting.val,
            on: grids[i].ids.val.some((id) => picks.get(id).on.val),
            goal: goal && { name: cleanName(upgrades.get(String(goal.id))?.val.name ?? ""), cost: goal.cost },
        });
    };

    const essenceThing = (colour, i) =>
        currencyThing({
            tab,
            id: colour,
            name: title(colour),
            label: `${title(colour)} essence`,
            search: "essence saving %",
            picture: `essence:${i + 1}`,
            owned: () => formatNumber(essences[i].val.owned),
            doing: () => statusLine(i),
            setting: saving,
            index: i,
        });
    const autoplay = () =>
        automationThing({
            entry: play,
            onSwitched: tab.readSwitches,
            name: "Autoplay",
            search: "Summoning Autoplay Endless Seeing Red units",
            lines: () => [
                SettingPick({ setting: placement, word: "Places units", thing: "Autoplay", options: PLACEMENTS }),
                ...PLAY_SWITCHES.map(([key, name, note]) =>
                    SettingSwitch({ setting: switches.get(key), word: name, thing: "Autoplay", note })
                ),
            ],
        });
    const upgradeThing = ({ id, name, colour }) =>
        things.upgrade({
            id: String(id),
            name: cleanName(name),
            picture: `summon-upgrade:${id}`,
            state: getOrCreateState(upgrades, String(id), {}),
            bonus: ({ bonus }) => cleanName(bonus ?? ""),
            price: (cost) => `${costText(cost)} ${ESSENCES[colour]} essence`,
            locked: lockedText,
            more: [() => upgrades.get(String(id)).val.note ?? ""],
        });

    body.append(
        top.node,
        ...ESSENCES.map((colour, i) =>
            GroupPart(
                {
                    title: `${title(colour)} essence`,
                    note: () => statusLine(i),
                    hidden: () => !grids[i].ids.val.length,
                },
                grids[i].node
            )
        )
    );

    const bulk = usePicksBulk({
        targets: () => [[things.picks, bought().map(({ id }) => id)]],
        // With every upgrade on it still has work while Summoning is off now or at start: switching it on.
        done: (on, total) => on === total && Boolean(automation.val?.on) && tab.atStart(CHEAT),
        words: ["summoning upgrade", "summoning upgrades"],
        waiting: tab.waiting,
        loading: () => tab.loading.val,
    });

    tab.load();

    return AutomationPress({
        page,
        title: "Summoning",
        description: "Buys switched-on upgrades with essence, each colour on its own. Pauses while the board is open.",
        what: "summoning",
        name: "Summoning upgrade",
        views: [{ tab, bulk, word, things: bought, resave: picks.resave }],
        body,
        state: { loading: tab.loading, error: tab.error },
        load: tab.load,
        busy: bulk.busy,
        clear: things.clear,
    });
};

export default definePage({
    id: "automation.summoning",
    world: "automation",
    system: "Summoning",
    description: "Summoning upgrades bought with essence by the summoning automation, each colour on its own.",
    keywords: [
        "Autobuy",
        "Auto buy",
        "Summoning Upgrades",
        "Familiar",
        "Stop at",
        "Save for it",
        "Priority",
        "Summoning Autoplay",
        "Autoplay",
        "Endless",
        "Bleed",
        "Seeing Red",
        "Placement",
    ],
    component: SummoningAutomationTab,
});

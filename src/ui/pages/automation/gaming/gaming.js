/**
 * Automation › Gaming: which Gaming upgrades the gaming automation buys with bits, by the shared rule ("Save for it",
 * saving %), each up to its stop-at, and whether it harvests a full garden and digs while Gaming is open. Over them
 * stands the Gaming Loop ("automation gamingloop"), another automation, which presses Harvest All, the shovel, the
 * squirrel and the sprinkler in turn while the garden is open, with how long it pauses between presses.
 *
 * Reads readComputed("automation", "gaming") (bits, every upgrade with its level, next cost and lock) and saves
 * cheatConfig.automation.gaming, one { id, on, stopAt, save } per upgrade, gamingSaving, gamingAutoHarvest,
 * gamingAutoDig, and gamingLoopDelayMin and gamingLoopDelayMax (ms).
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { readComputed } from "../../../services/api.js";
import { setIfChanged } from "../../../utils/index.js";
import { getOrCreateState } from "../../../components/views/account/accountShared.js";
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
    SavingField,
    SettingField,
    SettingSwitch,
    automationPicture,
    automationThing,
    costText,
    heldText,
    pickThings,
    useAutomationPress,
} from "../../../components/views/account/automationPress.js";

const { div } = van.tags;

const CHEAT = "automation gaming";
const LOOP_CHEAT = "automation gamingloop";
const WORDS = ["Gaming upgrade", "Gaming upgrades"];

const SWITCHES = [
    ["gamingAutoHarvest", "Harvest a full garden", "Skips plant types you locked"],
    ["gamingAutoDig", "Dig with the shovel", "Once it's ready"],
];

// The Gaming Loop's pause after a press, in ms. A longest below the shortest counts as the shortest.
const PAUSES = [
    ["gamingLoopDelayMin", "Shortest pause", "Milliseconds after a press"],
    ["gamingLoopDelayMax", "Longest pause", "Milliseconds, now and then up to 1.5 s more"],
];

// An upgrade's picture: the import's own (the seashell's first frame), the fertilizer's, or the mutation's.
const pictureOf = (id) => {
    const [, kind, n] = /^(\D+)(\d*)$/.exec(id);
    return kind === "import" ? `import:${n === "3" ? "3_0" : n}` : `garden:${kind === "mutation" ? kind : n}`;
};
const isImport = ({ id }) => id.startsWith("import");

const GamingAutomationTab = () => {
    const bits = van.state(null);
    const upgrades = new Map(); // id -> state of the game's row
    const page = useAutomationPress();
    const top = page.group("top", { small: true, nine: true });
    const garden = page.group("garden", { nine: true, box: [106, 76] });
    const imports = page.group("imports", { nine: true });
    const bought = () => [...garden.things(), ...imports.things()];
    const body = div(
        top.node,
        GroupPart({ title: "Garden", hidden: () => !garden.ids.val.length }, garden.node),
        GroupPart({ title: "Imports", hidden: () => !imports.ids.val.length }, imports.node)
    );

    const tab = useAutomationTab({
        label: "Gaming automation",
        cheats: [CHEAT, LOOP_CHEAT],
        apart: [LOOP_CHEAT],
        shownIn: [body],
        read: async (automation) => {
            const data = await readComputed("automation", "gaming");
            await page.ready([automationPicture(LOOP_CHEAT), ...data.upgrades.map(({ id }) => pictureOf(id))]);
            picks.sync(automation.gaming);
            saving.sync(automation.gamingSaving);
            for (const [key, setting] of [...pauses, ...switches]) setting.sync(automation[key]);
            bits.val = data.bits;
            for (const upgrade of data.upgrades)
                setIfChanged(getOrCreateState(upgrades, upgrade.id, {}), {
                    ...upgrade,
                    max: upgrade.maxed ? upgrade.level : null,
                });
            top.show([gamingLoop()]);
            garden.show(data.upgrades.filter((upgrade) => !isImport(upgrade)).map(upgradeThing));
            imports.show(data.upgrades.filter(isImport).map(upgradeThing));
        },
    });
    const [automation, loop] = tab.entries;
    // Switching an upgrade on switches Gaming on too (now and at start), in the same save; after every save the tab
    // reads the game again.
    const picks = createAutomationPicks("gaming", { cheat: CHEAT, entry: automation, afterSave: tab.afterSave });
    const settingOf = ([key]) => [key, createAutomationSetting(key, { afterSave: tab.afterSave })];
    const saving = createAutomationSetting("gamingSaving", { afterSave: tab.afterSave });
    const switches = new Map(SWITCHES.map(settingOf));
    const pauses = new Map(PAUSES.map(settingOf));
    const things = pickThings({ picks, tab, save: true });

    const upgradeThing = ({ id, name }) =>
        things.upgrade({
            id,
            name,
            picture: pictureOf(id),
            scale: id === "mutation" ? 3 : null, // a small file, drawn as big as the others
            whole: !isImport({ id }), // the garden's wide signs
            state: upgrades.get(id),
            price: (cost) => `${costText(cost)} bits`,
        });
    const gamingLoop = () =>
        automationThing({
            entry: loop,
            onSwitched: tab.readSwitches,
            search: "sprinkler squirrel shovel nuggets pause delay",
            lines: () =>
                PAUSES.map(([key, word, note]) =>
                    SettingField({ setting: pauses.get(key), word, thing: "Gaming Loop", note, max: 60_000 })
                ),
        });

    const bulk = usePicksBulk({
        targets: () => [[things.picks, bought().map(({ id }) => id)]],
        // With every upgrade on it still has work while Gaming is off now or at start: switching it on.
        done: (on, total) => on === total && Boolean(automation.val?.on) && tab.atStart(CHEAT),
        words: WORDS,
        waiting: tab.waiting,
        loading: () => tab.loading.val,
    });

    tab.load();

    return AutomationPress({
        page,
        title: "Gaming",
        description: "Buys switched-on upgrades with bits. While Gaming is open, it also harvests and digs.",
        total: AutomationStats(() => (bits.val === null ? [] : [[heldText(bits.val), "bits"]])),
        what: "Gaming upgrades",
        name: "Gaming upgrade",
        views: [
            {
                tab,
                bulk,
                word: (n) => WORDS[n === 1 ? 0 : 1],
                things: bought,
                settings: [
                    SavingField({ setting: saving, thing: "Gaming" }),
                    ...SWITCHES.map(([key, word, note]) =>
                        SettingSwitch({ setting: switches.get(key), word, thing: "Gaming", note })
                    ),
                ],
                resave: picks.resave,
            },
        ],
        body,
        state: { loading: tab.loading, error: tab.error },
        load: tab.load,
        busy: bulk.busy,
        clear: things.clear,
    });
};

export default definePage({
    id: "automation.gaming",
    world: "automation",
    system: "Gaming",
    description: "Gaming upgrades bought with bits, each up to its stop-at; harvesting, digging and the Gaming Loop.",
    keywords: [
        "Autobuy",
        "Auto buy",
        "Bits",
        "Fertilizer",
        "Mutation",
        "Imports",
        "Harvest",
        "Dig",
        "Gaming Loop",
        "Sprinkler",
        "Squirrel",
        "Shovel",
        "Nuggets",
        "Pause",
        "Delay",
        "Stop at",
        "Save for it",
    ],
    component: GamingAutomationTab,
});

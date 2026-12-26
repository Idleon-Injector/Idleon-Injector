/**
 * Automation › Outposts: the Royal Guardian's depots collect every resource node in turn, and each outpost's points go
 * into the switched-on upgrades, "Save for it" ones first, each up to its stop-at.
 *
 * Reads readComputed("automation", "outposts") (the points left, each world's nodes and each upgrade's levels) and saves
 * cheatConfig.automation.outposts: { id: "collect", on } and per upgrade { id: "0" to "2", on, stopAt, save }.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { readComputed } from "../../../services/api.js";
import { setIfChanged } from "../../../utils/index.js";
import { cleanName, getOrCreateState } from "../../../components/views/account/accountShared.js";
import {
    AutomationStats,
    createAutomationPicks,
    useAutomationTab,
} from "../../../components/views/account/automation.js";
import {
    AutomationPress,
    heldText,
    pickThings,
    useAutomationPress,
} from "../../../components/views/account/automationPress.js";

const { div, span } = van.tags;

const CHEAT = "automation outposts";
const NODES = "royal:0"; // the first resource, World 1's wheat
const UPGRADES = [
    { picture: "armory:28", bonus: "Opens unit slots, then adds to what it collects." },
    { picture: "armory:74", bonus: "Collects more and reaches further." },
    { picture: "armory:57", bonus: "Its units give more Rank EXP." },
];
const WORLDS = 8;

const plural = (n, one) => `${n.toLocaleString("en-US")} ${one}${n === 1 ? "" : "s"}`;

const OutpostsAutomationTab = () => {
    const stats = van.state(null);
    const upgrades = new Map(); // id -> state of the game's upgrade
    const page = useAutomationPress();
    const grid = page.group("outposts");
    const body = div(grid.node);

    const worldLine = (w) => () => {
        const world = stats.val?.worlds.find((each) => each.world === w + 1);
        if (!world) return "";
        const away = world.outOfReach ? `, ${world.outOfReach} out of reach` : "";
        return `World ${w + 1}: ${world.empty} of ${plural(world.nodes, "node")} empty${away}`;
    };
    const nodesThing = () => ({
        ...things.thing({
            id: "collect",
            name: "Resource nodes",
            verb: "Collect them",
            picture: NODES,
            bonus: "Your depots move to the nodes with the least collected.",
            facts: [
                () => (stats.val?.collectTool ? `Unlocks with the Armory's ${stats.val.collectTool}` : ""),
                ...Array.from({ length: WORLDS }, (_, w) => worldLine(w)),
            ],
            note: () => span("On"),
            stopAt: null,
            save: false,
        }),
        scale: 2, // a small file, drawn on its tile as big as the others
    });
    const upgradeThing = ({ id, name }) => {
        const state = upgrades.get(String(id));
        const levels = () => {
            const [low, high] = state.val.levels;
            return low === high ? `${low}` : `${low} to ${high}`;
        };
        return things.thing({
            id: String(id),
            name: cleanName(name),
            ...UPGRADES[id],
            facts: [
                () => `Level ${levels()} across your outposts`,
                () =>
                    state.val.unlocks
                        ? `Unlocks with the Armory's ${state.val.unlocks}`
                        : `Next level ${plural(state.val.cost, "point")}`,
            ],
            note: () => span(`Lv ${levels()}`),
            shut: () => Boolean(state.val.unlocks),
        });
    };

    const tab = useAutomationTab({
        label: "Outposts automation",
        cheats: [CHEAT],
        shownIn: [body],
        read: async (automation) => {
            const data = await readComputed("automation", "outposts");
            await page.ready([NODES, ...UPGRADES.map(({ picture }) => picture)]);
            picks.sync(automation.outposts);
            const { upgrades: rows, ...rest } = data;
            setIfChanged(stats, rest);
            for (const row of rows) setIfChanged(getOrCreateState(upgrades, String(row.id), row), row);
            grid.show([nodesThing(), ...rows.map(upgradeThing)]);
        },
    });
    const [automation] = tab.entries;
    // Switching one on switches Outposts on too (now and at start), in the same save; after every save the page reads the
    // game again.
    const picks = createAutomationPicks("outposts", {
        cheat: CHEAT,
        entry: automation,
        afterSave: tab.afterSave,
        item: "one of these",
    });
    const things = pickThings({ picks, tab, verb: "Spend points on it", save: true });

    tab.load();

    return AutomationPress({
        page,
        title: "Outposts",
        description: "Collects every resource node in turn and spends your outposts' points.",
        total: AutomationStats(() =>
            stats.val === null
                ? []
                : [
                      [heldText(stats.val.outposts), "outposts"],
                      [heldText(stats.val.points), "points left"],
                  ]
        ),
        what: "the outposts",
        name: "Outposts",
        views: [{ tab, title: "Outposts", things: grid.things, resave: picks.resave }],
        body,
        state: { loading: tab.loading, error: tab.error },
        load: tab.load,
        busy: () => tab.loading.val,
        clear: things.clear,
    });
};

export default definePage({
    id: "automation.outposts",
    world: "automation",
    system: "Outposts",
    description: "Resource nodes collected by themselves, and outpost points spent, for the Royal Guardian.",
    keywords: [
        "Royal Guardian",
        "Resource nodes",
        "Depots",
        "Harvest",
        "Outpost points",
        "Barracks",
        "Logistics",
        "Education",
    ],
    component: OutpostsAutomationTab,
});

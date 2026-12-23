/**
 * Automation › Alchemy: which alchemy bubbles the bubble automation raises, with the game's own upgrade, the one
 * furthest behind first. A row's stop-at wins: the bubble goes to that level. Without one, bubbles that have a max rise
 * to one page-wide target % of it, and the others to one page-wide level (empty: not raised). A row pays with its
 * materials, or with particles once the particle buy is open for it. No "Save for it" and no saving.
 *
 * One tab per cauldron (Power, Quicc, High-IQ, Kazam), as World 2 › Alchemy has. The settings and the tray above the
 * tabs cover every cauldron: Enable all, Disable all and All to act on every bubble the top bar's search shows.
 *
 * Reads readComputed("automation", "bubbles") (each cauldron's bubbles with level, % of max, costs and particle
 * option) and saves cheatConfig.automation.bubbles (one { id: "cauldron:bubble", on, stopAt, pay } per bubble, pay
 * left out for materials), cheatConfig.automation.bubblesTarget and bubblesLinearLevel (null: none).
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { readComputed } from "../../../services/api.js";
import { formatNumber } from "../../../utils/numberFormat.js";
import { setIfChanged } from "../../../utils/index.js";
import { Said } from "../../../components/inPlace.js";
import { cleanName, getOrCreateState } from "../../../components/views/account/accountShared.js";
import {
    AutomationPage,
    AutomationStats,
    PickRow,
    SettingRow,
    automationColumns,
    createAutomationPicks,
    createAutomationSetting,
    useAutomationTab,
    usePicksBulk,
} from "../../../components/views/account/automation.js";
import { AccountSection } from "../../../components/views/account/components/AccountSection.js";
import { rowsInSlices } from "../../../components/views/account/rowSlices.js";

const { div, span } = van.tags;

const CHEAT = "automation bubbles";
// The game's four cauldrons, in its order (the read's cauldrons).
const CAULDRONS = [
    { id: "power", label: "Power" },
    { id: "quicc", label: "Quicc" },
    { id: "high-iq", label: "High-IQ" },
    { id: "kazam", label: "Kazam" },
];
const PAY = {
    field: "pay",
    title: "Pay with",
    options: [
        { value: null, label: "Materials" },
        { value: "particles", label: "Particles" },
    ],
};
const COLUMNS = automationColumns({ values: ["Level", "% of max"], selects: [PAY], stopAt: "Stop at level" });

// A row's next cost: every slot, or the particle buy on a Particles row.
const costText = (bubble, pay) => {
    if (pay === "particles") {
        if (bubble.particle.waiting) return bubble.particle.waiting;
        const liquids = bubble.costs.filter(({ liquid }) => liquid);
        return `Next level ${[
            `${formatNumber(bubble.particle.cost)} particles`,
            "1 charge",
            ...liquids.map(({ cost, name }) => `${formatNumber(cost)} ${name}`),
        ].join(", ")}`;
    }
    const short = bubble.costs.filter((slot) => slot.short).map(({ name }) => cleanName(name));
    const costs = bubble.costs.map(({ cost, name }) => `${formatNumber(cost)} ${cleanName(name)}`).join(", ");
    return `Next level ${costs}${short.length ? ` · not enough ${short.join(", ")}` : ""}`;
};

const BubblesAutomationPage = () => {
    const ids = van.state([]);
    const bubbles = new Map(); // "cauldron:bubble" -> state of what the game read
    const particles = van.state(null);
    const panes = CAULDRONS.map(() => div());
    const activeId = van.state(CAULDRONS[0].id);
    const rowsOf = rowsInSlices(activeId);
    const reconcilers = panes.map((pane, i) => rowsOf(CAULDRONS[i].id, pane));

    const BubbleRow = ({ id, name }) => {
        const item = picks.get(id);
        const pay = picks.field(id, "pay");
        const bubble = getOrCreateState(bubbles, id, {});
        return PickRow({
            picks,
            id,
            name,
            stopAtTitle: "Stop at level",
            selects: [PAY],
            values: [
                { name: "Level", text: () => formatNumber(bubble.val.level ?? 0) },
                {
                    name: "% of max",
                    quiet: true,
                    text: () => {
                        const { percent = null } = bubble.val;
                        return percent === null ? "No max" : `${(Math.floor(10 * percent) / 10).toFixed(1)}%`;
                    },
                },
            ],
            bonus: () => cleanName(bubble.val.bonus ?? ""),
            detail: [
                span(() => {
                    if (!bubble.val.costs) return "";
                    if (!(bubble.val.level > 0)) return "Not discovered yet; it can be switched on ahead";
                    if (bubble.val.percent === null && item.stopAt.val === null && level.get().value.val === null)
                        return "No max level: set a stop-at or the Level above";
                    return costText(bubble.val, pay.val);
                }),
            ],
        });
    };

    const tab = useAutomationTab({
        label: "Bubble automation",
        cheats: [CHEAT],
        switchColumn: COLUMNS.on,
        read: async (automation) => {
            const data = await readComputed("automation", "bubbles");
            picks.sync(automation.bubbles);
            target.sync(automation.bubblesTarget);
            level.sync(automation.bubblesLinearLevel);
            setIfChanged(particles, data.atoms ? { owned: data.particles, charges: data.charges } : null);
            const all = data.cauldrons.flatMap((cauldron) => cauldron.bubbles);
            for (const bubble of all) setIfChanged(getOrCreateState(bubbles, bubble.id, {}), bubble);
            data.cauldrons.forEach(({ bubbles: list }, i) =>
                reconcilers[i](list.map(({ id }) => id).join("|"), () =>
                    list.map(
                        ({ id, name }) =>
                            () =>
                                BubbleRow({ id, name: cleanName(name) })
                    )
                )
            );
            setIfChanged(
                ids,
                all.map(({ id }) => id)
            );
        },
    });
    const [automation] = tab.entries;
    // Switching a bubble on switches Bubbles on too (now and at start), in the same save; after every save the tab
    // reads the game again.
    const picks = createAutomationPicks("bubbles", {
        cheat: CHEAT,
        entry: automation,
        afterSave: tab.afterSave,
        item: "a bubble",
    });
    const target = createAutomationSetting("bubblesTarget", { afterSave: tab.afterSave });
    const level = createAutomationSetting("bubblesLinearLevel", { afterSave: tab.afterSave });

    const bulk = usePicksBulk({
        targets: () => [[picks, ids.val]],
        // With every bubble on it still has work while Bubbles is off now or at start: switching it on.
        done: (on, total) => on === total && Boolean(automation.val?.on) && tab.atStart(CHEAT),
        words: ["bubble", "bubbles"],
        // All to Materials | Particles: what every shown bubble pays with.
        selects: [PAY],
        waiting: tab.waiting,
        loading: () => tab.loading.val,
    });
    const busy = () => tab.loading.val || bulk.busy();

    tab.load();

    return AutomationPage({
        title: "Alchemy",
        page: "automation.alchemy",
        description: "Raises switched-on bubbles. Pauses while alchemy is open or you hold Bargain Tags.",
        total: AutomationStats(() =>
            particles.val
                ? [
                      [formatNumber(particles.val.owned), "particles"],
                      [formatNumber(particles.val.charges), "charges"],
                  ]
                : []
        ),
        columns: COLUMNS,
        bulk,
        state: { loading: tab.loading, error: tab.error },
        load: tab.load,
        busy,
        notices: Said({ said: tab.waiting.over(bulk.said), className: "said--line" }),
        what: "bubbles",
        body: [
            AccountSection({
                title: "Settings",
                body: [
                    tab.switches,
                    SettingRow({
                        setting: target,
                        name: "Target",
                        title: "% of max",
                        mode: "float",
                        max: 99.9,
                        detail: "Bubbles with a max rise to this %. A stop-at wins.",
                        column: COLUMNS.stopAt,
                    }),
                    SettingRow({
                        setting: level,
                        name: "Level",
                        title: "Level",
                        max: Infinity,
                        empty: "None",
                        detail: "Bubbles without a max rise to this level. A stop-at wins.",
                        column: COLUMNS.stopAt,
                    }),
                ],
            }),
        ],
        activeId,
        tabs: CAULDRONS.map(({ id, label }, i) => ({
            id,
            label,
            columns: COLUMNS,
            body: [COLUMNS.head("Bubble"), panes[i]],
        })),
    });
};

export default definePage({
    id: "automation.alchemy",
    world: "automation",
    system: "Alchemy",
    description: "Alchemy bubbles raised with their own materials or particles, to a target % of their max or a level.",
    keywords: ["Bubbles", "Autobuy", "Auto buy", "Auto upgrade", "Alchemy", "Particles", "Stop at", "Level"],
    tabs: CAULDRONS,
    component: BubblesAutomationPage,
});

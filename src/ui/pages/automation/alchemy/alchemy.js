/**
 * Automation › Alchemy: which alchemy bubbles the bubble automation raises, with the game's own upgrade, the one
 * furthest behind first. A bubble's stop-at wins: it goes to that level. Without one, bubbles that have a max rise
 * to one page-wide target % of it, and the others to one page-wide level (empty: not raised). A bubble pays with its
 * materials, or with particles once the particle buy is open for it. No "Save for it" and no saving.
 *
 * One tab per cauldron (Power, Quicc, High-IQ, Kazam), as World 2 › Alchemy has. The right side covers every cauldron:
 * Enable all, Disable all and All to act on every bubble the top bar's search shows.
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
import { cleanName, getOrCreateState, normalCase } from "../../../components/views/account/accountShared.js";
import {
    AutomationStats,
    createAutomationPicks,
    createAutomationSetting,
    useAutomationTab,
    usePicksBulk,
} from "../../../components/views/account/automation.js";
import {
    AutomationPress,
    SettingField,
    levelNote,
    pickThings,
    useAutomationPress,
} from "../../../components/views/account/automationPress.js";

const { div } = van.tags;

const CHEAT = "automation bubbles";
// The game's four cauldrons, in its order (the read's cauldrons), each with the letter of its bubbles' pictures.
const CAULDRONS = [
    { id: "power", label: "Power", letter: "O" },
    { id: "quicc", label: "Quicc", letter: "G" },
    { id: "high-iq", label: "High-IQ", letter: "P" },
    { id: "kazam", label: "Kazam", letter: "Y" },
];
const PAY = {
    field: "pay",
    title: "Pay with",
    options: [
        { value: null, label: "Materials" },
        { value: "particles", label: "Particles" },
    ],
};
const WORDS = ["bubble", "bubbles"];
const percentText = (percent) => `${(Math.floor(10 * percent) / 10).toFixed(1).replace(/\.0$/, "")}%`;

// A bubble's next cost: every slot, or the particle buy where it pays with particles.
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
    return `Next level ${bubble.costs.map(({ cost, name }) => `${formatNumber(cost)} ${cleanName(name)}`).join(", ")}`;
};
const shortText = (bubble, pay) => {
    const short =
        pay === "particles" ? [] : bubble.costs.filter((slot) => slot.short).map(({ name }) => cleanName(name));
    return short.length ? `Not enough ${short.join(", ")}` : "";
};

const BubblesAutomationPage = () => {
    const bubbles = new Map(); // "cauldron:bubble" -> state of what the game read
    const particles = van.state(null);
    const activeId = van.state(CAULDRONS[0].id);
    const page = useAutomationPress();
    const grids = CAULDRONS.map(({ id }) => page.group(id));
    const bodies = grids.map(({ node }) => div(node));

    const pictureOf = (id) => {
        const [cauldron, bubble] = id.split(":");
        return `bubble:${CAULDRONS[cauldron].letter}${bubble}`;
    };

    const tab = useAutomationTab({
        label: "Bubble automation",
        cheats: [CHEAT],
        shownIn: bodies,
        read: async (automation) => {
            const data = await readComputed("automation", "bubbles");
            const all = data.cauldrons.flatMap((cauldron) => cauldron.bubbles);
            await page.ready(all.map(({ id }) => pictureOf(id)));
            picks.sync(automation.bubbles);
            target.sync(automation.bubblesTarget);
            level.sync(automation.bubblesLinearLevel);
            setIfChanged(particles, data.atoms ? { owned: data.particles, charges: data.charges } : null);
            for (const bubble of all) setIfChanged(getOrCreateState(bubbles, bubble.id, {}), bubble);
            data.cauldrons.forEach(({ bubbles: list }, i) => grids[i].show(list.map(bubbleThing)));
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
    const things = pickThings({ picks, tab, verb: "Raise it", selects: [PAY] });

    const bubbleThing = ({ id, name }) => {
        const state = bubbles.get(id);
        const { stopAt } = picks.get(id);
        const pay = picks.field(id, "pay");
        const now = () => state.val;
        const shut = () => !(now().level > 0);
        // Where it stops: its own level, else the page's % of its max, else the page's level.
        const byPercent = () => stopAt.val === null && now().percent !== null;
        const end = () => stopAt.val ?? (byPercent() ? target : level).get().value.val;
        const at = () => (byPercent() ? now().percent : now().level);
        return things.thing({
            id,
            name: normalCase(name),
            picture: pictureOf(id),
            shut,
            note: (width) => levelNote(at(), { stopAt: end(), width, ...(byPercent() && { text: percentText }) }),
            bonus: () => cleanName(now().bonus ?? ""),
            facts: [
                () => {
                    if (shut()) return "Not discovered yet";
                    const { percent } = now();
                    return `Level ${formatNumber(now().level)}${percent === null ? "" : `, ${percentText(percent)} of its max`}`;
                },
                () => (shut() ? "" : costText(now(), pay.val)),
                () => (shut() ? "" : shortText(now(), pay.val)),
            ],
            // Without a stop-at of its own, the page's.
            placeholder: () => {
                const { val } = (now().percent === null ? level : target).get().value;
                if (now().percent !== null) return `Up to ${val}%`;
                return val === null ? "Not raised" : `Up to ${formatNumber(val)}`;
            },
            waits: () => {
                if (shut()) return "Raised once it is discovered.";
                if (end() === null) return "It has no max: set a level here, or one for all of them.";
                return at() >= end() ? "Where it stops." : "";
            },
            search: `${now().bonus ?? ""} ${now()
                .costs.map((slot) => slot.name)
                .join(" ")}`,
        });
    };

    const bulk = usePicksBulk({
        targets: () => [[things.picks, page.all().map(({ id }) => id)]],
        // With every bubble on it still has work while Bubbles is off now or at start: switching it on.
        done: (on, total) => on === total && Boolean(automation.val?.on) && tab.atStart(CHEAT),
        words: WORDS,
        // All to Materials | Particles: what every shown bubble pays with.
        selects: [PAY],
        waiting: tab.waiting,
        loading: () => tab.loading.val,
    });

    tab.load();

    return AutomationPress({
        page,
        title: "Alchemy",
        id: "automation.alchemy",
        description: "Raises switched-on bubbles. Pauses while alchemy is open or you hold Bargain Tags.",
        total: AutomationStats(() =>
            particles.val
                ? [
                      [formatNumber(particles.val.owned), "particles"],
                      [formatNumber(particles.val.charges), "charges"],
                  ]
                : []
        ),
        what: "bubbles",
        name: "Bubble",
        views: [
            {
                tab,
                bulk,
                word: (n) => WORDS[n === 1 ? 0 : 1],
                things: page.all,
                settings: [
                    SettingField({
                        setting: target,
                        word: "% of max",
                        thing: "Bubbles",
                        mode: "float",
                        max: 99.9,
                        note: "Bubbles with a max rise to this %",
                    }),
                    SettingField({
                        setting: level,
                        word: "Level",
                        thing: "Bubbles",
                        max: Infinity,
                        empty: "None",
                        note: "Bubbles without a max rise to this level",
                    }),
                ],
                resave: picks.resave,
            },
        ],
        tabs: CAULDRONS.map(({ id, label }, i) => ({ id, label, body: bodies[i] })),
        activeId,
        state: { loading: tab.loading, error: tab.error },
        load: tab.load,
        busy: bulk.busy,
        clear: things.clear,
    });
};

export default definePage({
    id: "automation.alchemy",
    world: "automation",
    system: "Alchemy",
    description: "Alchemy bubbles raised with their own materials or particles, to a target % of their max or a level.",
    keywords: ["Bubbles", "Autobuy", "Auto buy", "Auto upgrade", "Alchemy", "Particles", "Stop at", "Level"],
    tabs: CAULDRONS.map(({ id, label }) => ({ id, label })),
    component: BubblesAutomationPage,
});

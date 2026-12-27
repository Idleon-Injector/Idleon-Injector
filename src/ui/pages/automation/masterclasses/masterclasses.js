/**
 * Automation › Masterclasses: which upgrades the Grimoire, Compass, Tesseract and Royal Armory automations buy, one tab
 * each. In a tab stand the class's currencies (bones, dust, tachyons, royal resources: what is left and what the
 * automation is doing with it), then its upgrades, bought with their currency by the shared rule ("Save for it", the
 * tab's saving %), up to each stop-at. The Royal Armory tab also rolls switched-on Royal Statues with parchments, the
 * lowest level first.
 *
 * Reads readComputed("automation", tab) (the currencies, what each saves for, every upgrade; the Armory's statues and
 * parchments too) and saves cheatConfig.automation[tab] and [tab + "Saving"], and statues, each a plain list like Shops.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { readComputed } from "../../../services/api.js";
import { formatNumber } from "../../../utils/numberFormat.js";
import { setIfChanged } from "../../../utils/index.js";
import { cleanName, getOrCreateState, normalCase } from "../../../components/views/account/accountShared.js";
import {
    AutomationRow,
    AutomationStats,
    createAutomationPicks,
    createAutomationSetting,
    inTurn,
    useAutomationTab,
    usePicksBulk,
} from "../../../components/views/account/automation.js";
import {
    AutomationPress,
    GroupPart,
    SavingField,
    costText,
    currencyThing,
    doingLine,
    heldText,
    levelNote,
    pickThings,
    useAutomationPress,
} from "../../../components/views/account/automationPress.js";
import { readCompassPictures } from "../../../components/views/account/masterclassParts.js";

const { div } = van.tags;

const capital = (word) => word[0].toUpperCase() + word.slice(1);
const upgradeName = (name) => cleanName(name, "", { stripMarker: true });

// One tab per masterclass: `unit` is how a cost names its currency ("15 femur"), `title` its full name, `picture` its
// kind of picture, `grouped` whether its upgrades stand by currency (the Armory has too many).
const TABS = [
    {
        id: "grimoire",
        label: "Grimoire",
        cheat: "automation grimoire",
        words: ["Grimoire upgrade", "Grimoire upgrades"],
        picture: "bone",
        title: capital,
        grouped: true,
    },
    {
        id: "compass",
        label: "Compass",
        cheat: "automation compass",
        words: ["Compass upgrade", "Compass upgrades"],
        picture: "dust",
        title: capital,
        grouped: true,
        hidden: "Not shown in the Compass yet",
        pictureNames: readCompassPictures,
    },
    {
        id: "tesseract",
        label: "Tesseract",
        cheat: "automation tesseract",
        words: ["Tesseract upgrade", "Tesseract upgrades"],
        picture: "tachyon",
        // A cost says just the colour, to fit a phone; the currency itself says tachyons.
        title: (name) => `${capital(name)} tachyons`,
        grouped: true,
    },
    {
        id: "armory",
        label: "Royal Armory",
        cheat: "automation armory",
        words: ["upgrade or statue", "upgrades and statues"],
        picture: "royal",
        title: (name) => name,
    },
];

const MasterclassesPage = () => {
    const activeTab = van.state(TABS[0].id);
    const page = useAutomationPress();
    // Each tab shows its own automation's switch, made once the first read found it.
    const bodies = TABS.map(() => div());
    const tab = useAutomationTab({
        label: "Masterclass automation",
        cheats: TABS.map(({ cheat }) => cheat),
        shownIn: bodies,
        // The game works out every upgrade's cost and bonus for a tab's read, so after the first one only the open tab
        // is read; another one is read when it opens.
        read: async (saved) => {
            const reads = await Promise.all(
                TABS.map(({ id }) => (id === activeTab.val || !seen.has(id) ? readComputed("automation", id) : null))
            );
            const keys = await Promise.all(parts.map((part, i) => (reads[i] ? part.pictures(reads[i]) : [])));
            await page.ready(
                [activeTab.val, ...TABS.map(({ id }) => id)].flatMap(
                    (id) => keys[TABS.findIndex((spec) => spec.id === id)]
                )
            );
            parts.forEach((part, i) => {
                part.sync(saved);
                if (!reads[i]) return;
                part.show(reads[i]);
                seen.add(TABS[i].id);
            });
        },
    });
    const seen = new Set(); // the tabs shown once
    let opened = activeTab.val;
    van.derive(() => {
        const id = activeTab.val;
        if (id === opened) return;
        opened = id;
        if (seen.has(id)) void inTurn(() => tab.afterSave());
    });
    const parts = TABS.map((spec, i) => useMasterclass({ spec, page, tab, entry: tab.entries[i], body: bodies[i] }));
    const open = () => parts[TABS.findIndex(({ id }) => id === activeTab.val)];

    tab.load();

    return AutomationPress({
        page,
        title: "Masterclasses",
        id: "automation.masterclasses",
        description: "Buys switched-on upgrades with each class's own currency, each currency on its own.",
        total: AutomationStats(() => open().stats()),
        what: "the masterclasses",
        name: "Upgrade",
        views: parts.map(({ view }) => view),
        tabs: TABS.map(({ id, label }, i) => ({ id, label, body: bodies[i] })),
        activeId: activeTab,
        state: { loading: tab.loading, error: tab.error },
        load: tab.load,
        busy: () => parts.some(({ view }) => view.bulk.busy()),
        clear: () => parts.forEach(({ clear }) => clear()),
    });
};

/**
 * One masterclass's tab: its automation, a tile per currency, the saving %, then its upgrades (and on the Royal Armory,
 * its statues). `sync(saved)` takes what the config holds, `show(data)` a read of the game.
 */
const useMasterclass = ({ spec, page, tab, entry, body }) => {
    // The Armory's resources have a number, the others the name they drop by ("0_x1").
    const currencyPicture = (n) => `${spec.picture}:${n}${spec.grouped ? "_x1" : ""}`;
    let pictureOf = (id) => `${spec.id}:${id}`;
    const upgrades = new Map(); // id -> state of the upgrade as the game last read it
    const names = new Map(); // id -> the upgrade's name, for the "Saving for" lines
    const currencies = van.state([]); // [{ name, owned, goal }]
    const top = page.group(`${spec.id}-currencies`, { small: true });
    const grids = new Map(); // currency ("" for all of them) -> its upgrades' grid
    const upgradesNode = div();
    const { choosing } = page.press;
    let resources = []; // the currencies' tiles as the last read made them
    // The Armory has 27 resources: only the ones it buys with stand there. While the player chooses they stay as they
    // are, over the upgrades: one more would push those away under the pointer.
    const showTop = () => {
        if (!choosing.rawVal) top.show(spec.grouped ? resources : resources.filter(({ id }) => onWith(id)));
    };
    van.derive(() => choosing.val || void Promise.resolve().then(showTop));
    const bought = () => [...grids.values()].flatMap((grid) => grid.things());
    const tabOfIts = { ...tab, entries: [entry], switches: div() };

    // Switching an upgrade on switches the automation on too (now and at start), in the same save; after every save
    // the page reads the game again, so the currency lines follow.
    const picks = createAutomationPicks(spec.id, { cheat: spec.cheat, entry, afterSave: tab.afterSave });
    const saving = createAutomationSetting(`${spec.id}Saving`, { afterSave: tab.afterSave });
    const things = pickThings({ picks, tab: tabOfIts, save: true });
    const statues = spec.id === "armory" ? useStatues({ page, tab: tabOfIts, entry }) : null;

    const onWith = (name) => bought().some(({ id }) => upgrades.get(id)?.val.currency === name && picks.get(id).on.val);
    // What a currency is doing.
    const statusLine = (name) => {
        const goal = currencies.val.find((currency) => currency.name === name)?.goal;
        return doingLine({
            entry,
            on: onWith(name),
            goal: goal && { name: names.get(String(goal.id)), cost: goal.cost },
        });
    };

    const upgradeThing = ({ id, currency }) =>
        things.upgrade({
            id: String(id),
            name: names.get(String(id)),
            picture: pictureOf(id),
            state: upgrades.get(String(id)),
            price: (cost) => `${costText(cost)} ${currency}`,
            locked: ({ unlockAt }) =>
                unlockAt === undefined ? spec.hidden : `Unlocks at ${formatNumber(unlockAt)} total levels`,
        });
    const currencyThings = (list) =>
        list.map(({ name }, n) =>
            currencyThing({
                tab: tabOfIts,
                id: name,
                name: capital(name),
                label: spec.title(name),
                picture: currencyPicture(n),
                owned: () => heldText(currencies.val.find((currency) => currency.name === name)?.owned ?? 0),
                doing: () => statusLine(name),
            })
        );
    const gridOf = (currency) => {
        if (!grids.has(currency)) {
            const grid = page.group(`${spec.id}-${currency}`);
            grids.set(currency, grid);
            upgradesNode.append(
                GroupPart(
                    {
                        title: currency ? spec.title(currency) : "Upgrades",
                        note: currency ? () => statusLine(currency) : null,
                        hidden: () => !grid.ids.val.length,
                    },
                    grid.node
                )
            );
        }
        return grids.get(currency);
    };
    body.append(top.node, ...(statues ? [statues.node] : []), upgradesNode);

    const bulk = usePicksBulk({
        targets: () => [
            // In the game's order, as its list is saved.
            [things.picks, bought().length ? [...upgrades.keys()] : []],
            ...(statues ? [[statues.picks, statues.grid.ids.val]] : []),
        ],
        // With every row on it still has work while the automation is off now or at start: switching it on.
        done: (on, total) => on === total && Boolean(entry.val?.on) && tab.atStart(spec.cheat),
        words: spec.words,
        waiting: tab.waiting,
        loading: () => tab.loading.val,
    });

    return {
        view: {
            id: spec.id,
            tab: tabOfIts,
            bulk,
            word: (n) => spec.words[n === 1 ? 0 : 1],
            things: () => [...bought(), ...(statues ? statues.grid.things() : [])],
            settings: [SavingField({ setting: saving, thing: spec.label })],
            resave: picks.resave,
        },
        clear: () => {
            things.clear();
            statues?.clear();
        },
        // The currencies stand over the upgrades; beside the title only what has no tile.
        stats: () => (statues ? statues.stats() : []),
        pictures: async (data) => {
            if (spec.pictureNames) {
                const nameOf = await spec.pictureNames();
                pictureOf = (id) => {
                    const name = nameOf(id);
                    return name ? `${spec.id}:${name}` : "";
                };
            }
            return [
                ...data.currencies.map((_, n) => currencyPicture(n)),
                ...(statues ? data.statues.map(({ id }) => `royal-statue:${id}`) : []),
                ...data.upgrades.map(({ id }) => pictureOf(id)),
            ];
        },
        sync: (saved) => {
            picks.sync(saved[spec.id]);
            saving.sync(saved[`${spec.id}Saving`]);
            statues?.picks.sync(saved.statues);
        },
        show: (data) => {
            for (const upgrade of data.upgrades) {
                names.set(String(upgrade.id), upgradeName(upgrade.name));
                setIfChanged(getOrCreateState(upgrades, String(upgrade.id), {}), {
                    ...upgrade,
                    unlocked: upgrade.open !== false,
                });
            }
            setIfChanged(currencies, data.currencies);
            if (!tabOfIts.switches.firstChild) tabOfIts.switches.append(AutomationRow({ entry, onSwitched: tab.load }));
            const of = (currency) => data.upgrades.filter((upgrade) => !spec.grouped || upgrade.currency === currency);
            for (const currency of spec.grouped ? data.currencies.map(({ name }) => name) : [""])
                gridOf(currency).show(of(currency).map(upgradeThing));
            statues?.show(data);
            resources = currencyThings(data.currencies);
            showTop();
        },
    };
};

/** The Royal Statues, rolled with parchments: a tile per statue, with its level, odds and stop-at. */
const useStatues = ({ page, tab, entry }) => {
    const statues = new Map(); // id -> state of the statue as the game last read it
    const parchments = van.state(0);
    const grid = page.group("statues");
    const picks = createAutomationPicks("statues", {
        cheat: "automation armory",
        entry,
        afterSave: tab.afterSave,
        item: "a statue",
    });
    const things = pickThings({ picks, tab, verb: "Roll it" });
    const rolls = page.held(() => grid.things().some(({ bare }) => !bare()));

    const statueThing = ({ id, line }) => {
        const now = () => statues.get(String(id)).val;
        const { stopAt } = picks.get(String(id));
        const locked = () => !(now().level > 0);
        return things.thing({
            id: String(id),
            name: normalCase(line.replace(/^.*千/, "")),
            picture: `royal-statue:${id}`,
            facts: [
                () => (locked() ? "Not unlocked yet" : `Level ${now().level}`),
                () => (now().odds ? `Next level 1 in ${formatNumber(Math.round(1 / now().odds))}` : ""),
            ],
            note: (width) => levelNote(now().level, { stopAt: stopAt.val, width }),
            shut: locked,
        });
    };

    return {
        picks: things.picks,
        clear: things.clear,
        grid,
        stats: () => (rolls() ? [[heldText(parchments.val), "parchments"]] : []),
        node: GroupPart({ title: "Royal Statues", hidden: () => !grid.ids.val.length }, grid.node),
        show: (data) => {
            parchments.val = data.parchments;
            for (const statue of data.statues) setIfChanged(getOrCreateState(statues, String(statue.id), {}), statue);
            grid.show(data.statues.map(statueThing));
        },
    };
};

export default definePage({
    id: "automation.masterclasses",
    world: "automation",
    system: "Masterclasses",
    description: "Grimoire, Compass, Tesseract and Royal Armory upgrades bought with their own currencies.",
    keywords: [
        "Grimoire",
        "Compass",
        "Tesseract",
        "Royal Armory",
        "Royal Statues",
        "Deathbringer",
        "Death Bringer",
        "Wind Walker",
        "Arcane Cultist",
        "Royal Guardian",
        "Bones",
        "Dust",
        "Tachyons",
        "Parchment",
        "Autobuy",
        "Auto buy",
        "Masterclass",
        "Stop at",
        "Save for it",
    ],
    component: MasterclassesPage,
});

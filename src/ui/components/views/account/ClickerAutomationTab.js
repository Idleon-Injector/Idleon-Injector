/**
 * A clicker's tab on Automation › Clickers (Orion, Poppy): its upgrades as pictures, each with what it does (the game's own
 * line), its level, next cost, a stop-at level, "Save for it" and a switch; with none pressed its switch and how much it
 * may spend while saving. Locked upgrades say what unlocks them and can be switched on ahead.
 *
 * Reads readComputed("automation", key) ({ money, rate, upgrades }) and saves cheatConfig.automation[list] and
 * cheatConfig.automation[`${list}Saving`], `list` being the tab's id, plus the group's key for its second one (Poppy's
 * "poppyTarpit").
 */

import van from "../../../vendor/van-1.6.0.js";
import { readComputed } from "../../../services/api.js";
import { formatNumber } from "../../../utils/numberFormat.js";
import { cleanName, getOrCreateState } from "./accountShared.js";
import {
    SAVING_DETAIL,
    createAutomationPicks,
    createAutomationSetting,
    useAutomationTab,
    usePicksBulk,
} from "./automation.js";
import { GroupPart, SavingField, pickThings } from "./automationPress.js";

const { div } = van.tags;

// One list of upgrades: `key` is what the game reads it by, `list` the setting that holds its picks, `cheat` the tab's
// automation, `currency` names what it pays with and `art` starts its pictures' names ("Orion").
const ClickerGroup = ({ page, key, list, cheat, currency, art, lockedText, tab }) => {
    const entry = tab.entries[0];
    // Switching an upgrade on switches the automation on too (now and at start), in the same save.
    const picks = createAutomationPicks(list, { cheat, entry, afterSave: tab.afterSave });
    const saving = createAutomationSetting(`${list}Saving`, { afterSave: tab.afterSave });
    const things = pickThings({ picks, tab, save: true });
    const data = van.state(null); // the game's read: { money, rate, upgrades }
    const upgrades = new Map(); // id -> state of the game's upgrade
    const grid = page.group(key);

    const apply = (read, automation) => {
        picks.sync(automation[list]);
        saving.sync(automation[`${list}Saving`]);
        for (const upgrade of read.upgrades) getOrCreateState(upgrades, upgrade.id, {}).val = upgrade;
        grid.show(
            read.upgrades.map(({ id, name }) =>
                things.upgrade({
                    id: String(id),
                    // As on the clicker's own page: the game writes some small ("tasty Fishbait").
                    name: cleanName(name).replace(/(^|\s)(?!(?:from|of|the)\b)[a-z]/g, (start) => start.toUpperCase()),
                    picture: `clicker:${art}${id}`,
                    state: upgrades.get(id),
                    price: (cost) => `${formatNumber(Math.ceil(cost))} ${currency}`,
                    locked: lockedText,
                })
            )
        );
        data.val = read;
    };

    return { key, currency, art, picks, things, saving, data, apply, grid };
};

/**
 * One clicker's tab for the Clickers page: `groups` are its lists of upgrades, as { key, name, currency, art,
 * lockedText(upgrade) }, all bought by the one automation "automation <id>"; `words` names one and many of their upgrades. Enable
 * all and Disable all cover every upgrade on the tab; Disable all asks first. Returns the tab ({ id, label, body }) with
 * its `view` (AutomationPress) and what the page shows of it: `stats()` beside the title, `description`, `state`, `load`,
 * `busy` and `clear`.
 */
export const useClickerAutomation = ({ page, id, label, description, words, groups: specs }) => {
    const groups = [];
    const cheat = `automation ${id}`;
    const body = div();
    const tab = useAutomationTab({
        label: `${label} automation`,
        cheats: [cheat],
        shownIn: [body],
        read: async (automation) => {
            const data = await Promise.all(groups.map(({ key }) => readComputed("automation", key)));
            await page.ready(
                groups.flatMap(({ art }, i) => data[i].upgrades.map((upgrade) => `clicker:${art}${upgrade.id}`))
            );
            groups.forEach((group, i) => group.apply(data[i], automation));
        },
    });
    const [automation] = tab.entries;
    for (const spec of specs) {
        const list = spec.key === id ? id : id + spec.key[0].toUpperCase() + spec.key.slice(1);
        groups.push(ClickerGroup({ ...spec, page, list, cheat, tab }));
    }
    const bulk = usePicksBulk({
        targets: () => groups.map(({ things, grid }) => [things.picks, grid.ids.val]),
        // With every upgrade on it still has work while the automation is off now or at start: switching it on.
        done: (on, total) => on === total && Boolean(automation.val?.on) && tab.atStart(cheat),
        words,
        waiting: tab.waiting,
        loading: () => tab.loading.val,
        retry: "It's lost at the next start.",
    });
    const several = groups.length > 1;
    van.add(
        body,
        ...groups.map(({ grid }, i) => (several ? GroupPart({ title: specs[i].name }, grid.node) : grid.node))
    );

    tab.load();

    return {
        id,
        label,
        description,
        body,
        view: {
            id,
            tab,
            bulk,
            word: (n) => words[n === 1 ? 0 : 1],
            things: () => groups.flatMap(({ grid }) => grid.things()),
            settings: groups.map(({ saving }, i) =>
                // The two lists' fields share one line of words, under the last.
                SavingField({
                    setting: saving,
                    thing: label,
                    ...(several && {
                        of: specs[i].name,
                        note: i ? `While saving: ${SAVING_DETAIL.toLowerCase()}` : "",
                    }),
                })
            ),
            resave: groups[0].picks.resave,
        },
        stats: () =>
            groups.flatMap(({ data, currency }) =>
                data.val
                    ? [
                          [formatNumber(data.val.money), currency],
                          ...(data.val.rate === null ? [] : [[formatNumber(data.val.rate), "per second"]]),
                      ]
                    : []
            ),
        state: { loading: tab.loading, error: tab.error },
        load: tab.load,
        busy: bulk.busy,
        clear: () => groups.forEach(({ things }) => things.clear()),
    };
};

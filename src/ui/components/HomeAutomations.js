/**
 * Home's automations: every one that is on, big, in the menu's own order: its picture, its name, its switch at the end of
 * its column, and under the name what it last did and when, or in grey what it does. One that waits says so in that same
 * line; only one that fails now is red. The name and the picture lead to its page. One switched off here stays in its
 * place until the player leaves Home, so it's easily switched on again. The title says how many start with the game: a
 * switch turns one on now and at every start, and Pinned's Autostart can take one out again.
 */

import van from "../vendor/van-1.6.0.js";
import store from "../state/store.js";
import { VIEWS } from "../state/constants.js";
import { autostarts } from "../menu/autostart.js";
import { AUTOMATIONS, aboutOf, inMenuOrder } from "../menu/automations.js";
import { AutomationPicture } from "./PagePicture.js";
import { Said, useSaid } from "./inPlace.js";
import { ago } from "../utils/numberFormat.js";
import { buildNodes } from "./views/account/accountShared.js";
import { StateSwitch } from "./views/account/components/StateSwitch.js";
import {
    inTurn,
    readAutomations,
    readWhileRunning,
    switchAutomation,
    useStillWaiting,
} from "./views/account/automation.js";

const { button, div, p, section, span } = van.tags;

/** The width of an automation's picture, in px. */
const PICTURE = 75;

/** What an entry says under its name, when that was, and whether it is off, did something, waits or fails now. */
const lineOf = ({ cheat, on, failed, waiting, did }) => {
    if (on && failed) return { text: `Problem: ${failed}`, kind: "failed" };
    if (on && waiting) return { text: waiting.replace(/\.$/, ""), kind: "waiting" };
    // Its words stay together on their line ("5 min ago").
    if (on && did?.length) return { text: did[0].what, when: ago(did[0].time).replace(/ /g, "\u00a0"), kind: "did" };
    return { text: aboutOf(cheat).does, kind: on ? "" : "off" };
};

/**
 * @param {object} opts
 * @param {Function} opts.load reads Home's config again (a switch here changes the startup list)
 * @param {{val: boolean}} opts.settled set once the game has answered or failed to: how much room they take is known
 */
export const HomeAutomations = ({ load, settled }) => {
    const shown = new Map(); // cheat -> { entry: its state, node, says: what its switch said }
    const kept = new Set(); // switched off here
    const grid = div({ class: "home-grid" });
    const count = van.state(null); // how many are on; null until the game was read
    const canStart = van.state([]); // the cheats of those that can start by themselves (Sushi Auto Play can't)
    const atStart = van.derive(() => canStart.val.filter(autostarts).length);
    const rows = van.state(0);
    const failed = van.state(false);

    const Entry = (entry, { said, say, clear }) => {
        const { cheat, label, startup } = entry.val;
        const late = useStillWaiting();
        const answer = late.over(said);
        // Each by itself: a read that says the same again draws nothing.
        const kind = van.derive(() => lineOf(entry.val).kind);
        const text = van.derive(() => lineOf(entry.val).text);
        const when = van.derive(() => lineOf(entry.val).when ?? "");
        // A switch's failure gives way once the game has something newer to say than the read after the switch had.
        const news = () => [entry.val.on, entry.val.failed, entry.val.waiting, entry.val.did?.[0]?.time].join();
        let known = null; // null while a switch waits for its answer
        van.derive(() => {
            if (news() !== known && known !== null) clear();
        });
        const flip = async (on) => {
            clear();
            known = null;
            if (!on) kept.add(cheat);
            try {
                await switchAutomation(cheat, on, late.onLate, startup);
            } catch (error) {
                say("failed", error.message);
            }
            // What the game holds now, whatever the switch did.
            await inTurn(read).catch(() => {});
            known = news();
            load();
            return { ok: entry.val.on === on };
        };
        return div(
            {
                class: () =>
                    `home-auto${kind.val && ` is-${kind.val}`}${answer.val && answer.val.kind !== "done" ? " is-said" : ""}`,
                "data-automation": cheat,
            },
            AutomationPicture(cheat, PICTURE),
            button(
                {
                    type: "button",
                    class: "home-auto__name",
                    onclick: () => {
                        const { page, tab = null } = aboutOf(cheat);
                        store.openMenu({ world: "automation", page: `automation.${page}`, tab });
                    },
                },
                label
            ),
            StateSwitch({ checked: () => entry.val.on, words: ["", ""], name: label, ownStatus: true, onFlip: flip }),
            // Not a live region: it follows the game every few seconds. What the switch says stands in its place.
            div(
                { class: "home-auto__line" },
                span({ class: "home-auto__text" }, text),
                span({ class: "home-auto__when" }, when)
            ),
            Said({ said: answer, className: "home-auto__said", kinds: ["failed", "waiting"] })
        );
    };

    const show = (list) => {
        for (const [cheat, { node }] of shown)
            if (!list.some((automation) => automation.cheat === cheat)) {
                node.remove();
                shown.delete(cheat);
            }
        list.forEach((automation, i) => {
            const known = shown.get(automation.cheat);
            if (known) known.entry.val = automation;
            else {
                const entry = van.state(automation);
                const says = useSaid();
                const [node] = buildNodes(() => Entry(entry, says)); // what it follows ends with it
                shown.set(automation.cheat, { entry, node, says });
            }
            const { node } = shown.get(automation.cheat);
            if (grid.children[i] !== node) grid.insertBefore(node, grid.children[i] ?? null);
        });
        const running = list.filter(({ on }) => on);
        canStart.val = running.filter(({ startup }) => startup).map(({ cheat }) => cheat);
        count.val = running.length;
        rows.val = list.length;
    };
    const read = async () => {
        try {
            show(inMenuOrder(await readAutomations()).filter(({ cheat, on }) => on || kept.has(cheat)));
            failed.val = false;
        } catch {
            failed.val = true;
        }
        settled.val = true;
    };
    // Without a game nothing runs: what it did last isn't news any more.
    van.derive(() => {
        if (failed.val && !store.app.heartbeat) show([]);
    });
    // The ones that run, as the game's cheat states have them and as Home last read them: read again when one was switched
    // elsewhere, not for every cheat.
    const running = van.derive(() =>
        store
            .getActiveCheats()
            .filter((cheat) => AUTOMATIONS[cheat] || cheat.startsWith("automation "))
            .sort()
            .join()
    );
    const isNews = () =>
        running.rawVal !==
        [...shown.values()]
            .map(({ entry }) => entry.rawVal)
            .filter(({ on }) => on)
            .map(({ cheat }) => cheat)
            .sort()
            .join();
    // One read at a time; news that came during it is looked at once more after it.
    let reading = false;
    let news = false;
    const readOnce = async () => {
        news = reading;
        if (reading) return;
        reading = true;
        await inTurn(read).catch(() => {});
        reading = false;
        if (news && isNews()) readOnce();
    };
    let here = false;
    van.derive(() => {
        void running.val;
        void store.app.heartbeat;
        const wasHere = here;
        here = store.app.activeTab === VIEWS.HOME.id;
        // Without a game too: only a read that fails says there is none.
        if (here) return void ((!wasHere || failed.rawVal || !store.app.heartbeat || isNews()) && readOnce());
        for (const { says } of shown.values()) says.clear();
        if (!kept.size) return;
        kept.clear();
        show([...shown.values()].map(({ entry }) => entry.rawVal).filter(({ on }) => on));
    });

    const summary = () => {
        const [on, starts] = [count.val, atStart.val];
        if (!on) return "";
        if (!starts) return `${on} on`;
        return `${on} on, ${starts < on ? `${starts} ` : ""}${starts === 1 ? "starts" : "start"} with the game`;
    };
    const all = section(
        { class: "home-automations", "aria-label": "Automations" },
        div(
            { class: "account-section__header" },
            span({ class: "account-section__title" }, "Automations"),
            span({ class: "account-section__meta" }, summary)
        ),
        grid,
        div(
            { class: "home-list__empty", hidden: () => !failed.val, role: "status" },
            p(() =>
                store.app.heartbeat ? "Couldn't read the automations. Still trying." : "Not connected to the game."
            )
        ),
        div(
            { class: "home-list__empty", hidden: () => failed.val || count.val === null || rows.val > 0 },
            p("No automation is on yet."),
            button(
                {
                    type: "button",
                    class: "btn-quiet btn-sm",
                    onclick: () => store.openMenu({ world: "automation", page: "automation.overview" }),
                },
                "Open Automation"
            )
        )
    );
    readWhileRunning({
        nodes: [all],
        running: () => failed.val || rows.val > 0,
        busy: () => false,
        read,
    });
    return all;
};

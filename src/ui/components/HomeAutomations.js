/**
 * Home's automations: the ones that run, each its picture, its name and what it last did in one line. A press opens a
 * card at the entry: its switch, the last three things it did, what is switched on in it, and the way to its page.
 * One that waits says so in that same line, as grey as the rest; only one that fails now is red. One switched off in its
 * card stays until the player leaves Home, so it's easily switched on again.
 */

import van from "../vendor/van-1.6.0.js";
import store from "../state/store.js";
import { VIEWS } from "../state/constants.js";
import { aboutOf } from "../menu/automations.js";
import { AutomationPicture } from "./PagePicture.js";
import { Said, useSaid } from "./inPlace.js";
import { ago } from "./views/copyShared.js";
import { StateSwitch } from "./views/account/components/StateSwitch.js";
import {
    inTurn,
    readAutomations,
    readWhileRunning,
    switchAutomation,
    useStillWaiting,
} from "./views/account/automation.js";
import { buildNodes } from "./views/account/accountShared.js";

const { button, div, h3, li, p, section, span, ul } = van.tags;

const some = (n, word) => `${n} ${word}${n === 1 ? "" : word.endsWith("ch") ? "es" : "s"}`;

/** What is in it, or "" while the game or the config can't say. */
const insideOf = ({ cheat, picks }, settings) => {
    if (!settings) return "";
    const { inside, also, lists = [cheat.split(" ")[1]] } = aboutOf(cheat);
    if (inside) return inside(settings);
    if (!picks?.length) return "";
    const saved = lists.flatMap((key) => settings[key] ?? []).filter((entry) => entry.on && entry.save).length;
    return [
        ...picks.map(({ what, on, total }) => `${on} of ${some(total, what)}`),
        saved && `saving for ${saved}`,
        ...(also?.(settings) ?? []),
    ]
        .filter(Boolean)
        .join(", ");
};

const inWords = ({ what, time }) => `${what}, ${ago(time)}`;
/** The entry's line, and whether it is off, fails now or waits. */
const lineOf = ({ cheat, on, failed, waiting, did }) => {
    if (!on) return { text: "Off", kind: "off" };
    if (failed) return { text: `Problem: ${failed}`, kind: "failed" };
    if (waiting) return { text: waiting.replace(/\.$/, ""), kind: "waiting" };
    return { text: did?.length ? inWords(did[0]) : aboutOf(cheat).does, kind: "" };
};

/** An entry's card; its words follow the game's reads. */
const Card = ({ entry, settings, said, flip, openPage }) => {
    const { cheat, label } = entry.val;
    const stands = () => {
        const { text, kind } = lineOf(entry.val);
        return ["waiting", "failed"].includes(kind) ? { text, kind } : null;
    };
    const did = (i) => entry.val.did?.[i];
    const inside = () => insideOf(entry.val, settings());
    return div(
        { class: "home-card", role: "dialog", "aria-label": label, tabindex: "-1" },
        div(
            { class: "home-card__head" },
            AutomationPicture(cheat),
            h3(label),
            StateSwitch({ checked: () => entry.val.on, words: ["", ""], name: label, ownStatus: true, onFlip: flip })
        ),
        Said({ said, className: "said--line", kinds: ["failed", "waiting"] }),
        p(
            {
                class: () => `home-card__stands${stands()?.kind === "failed" ? " is-failed" : ""}`,
                hidden: () => !stands(),
            },
            () => stands()?.text ?? ""
        ),
        div({ class: "home-card__word" }, "What it did"),
        ul(
            li(() => (did(0) ? inWords(did(0)) : "Nothing yet")),
            ...[1, 2].map((i) => li({ hidden: () => !did(i) }, () => (did(i) ? inWords(did(i)) : "")))
        ),
        div({ class: "home-card__word", hidden: () => !inside() }, "What's in it"),
        p({ hidden: () => !inside() }, inside),
        button(
            { type: "button", class: "btn-quiet btn-sm", onclick: openPage },
            aboutOf(cheat).change ?? "Open Automation"
        )
    );
};

/**
 * @param {object} opts
 * @param {{val: object}} opts.config Home's read of the config, for what is switched on in each
 * @param {Function} opts.load reads it again (a switch here changes the startup list)
 */
export const HomeAutomations = ({ config, load }) => {
    const shown = new Map(); // cheat -> { entry: its state, node }
    const kept = new Set(); // switched off in its card
    const grid = div({ class: "home-autos" });
    const count = van.state(null); // null until the game was read
    const failed = van.state(false);
    const settings = () => config.val?.cheatConfig?.automation;

    const openCheat = van.state(null);
    let card = null;
    const nodeOf = (cheat) => shown.get(cheat)?.node;
    const close = (focus = false) => {
        if (!card) return;
        const node = nodeOf(openCheat.val);
        card.remove();
        card = null;
        openCheat.val = null;
        document.removeEventListener("pointerdown", onOutside, true);
        document.removeEventListener("focusin", onOutside, true);
        document.removeEventListener("keydown", onKey, true);
        window.removeEventListener("resize", onResize);
        if (focus) node?.focus({ preventScroll: true });
    };
    // A press or the keyboard went somewhere else.
    const onOutside = (e) => {
        if (!card.contains(e.target) && !nodeOf(openCheat.val)?.contains(e.target)) close();
    };
    const onKey = (e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        close(true);
    };
    const onResize = () => close();
    // Under its entry; over it when there's no room under it; in a window too low for either, as high as it fits.
    const place = (node) => {
        const at = node.getBoundingClientRect();
        const from = all.getBoundingClientRect();
        const { offsetWidth: width, offsetHeight: height } = card;
        const [gap, edge] = [8, 12];
        const highest = Math.max(edge, all.parentElement.getBoundingClientRect().top); // the page's top stands over it
        const under = at.bottom + gap;
        const over = at.top - gap - height;
        const lowest = window.innerHeight - edge - height;
        const fits = under <= lowest || over >= highest;
        const top = under <= lowest ? under : fits ? over : Math.max(highest, lowest);
        if (!fits) card.className += " is-over";
        const left = Math.max(edge, Math.min(at.left, window.innerWidth - edge - width, from.right - width));
        card.style.top = `${top - from.top}px`;
        card.style.left = `${left - from.left}px`;
    };
    const press = (entry) => {
        const { cheat, startup } = entry.val;
        const again = openCheat.val === cheat;
        close(again);
        if (again) return;
        openCheat.val = cheat;
        const { said, say, clear } = useSaid();
        const late = useStillWaiting();
        const flip = async (on) => {
            clear();
            if (!on) kept.add(cheat);
            try {
                await switchAutomation(cheat, on, late.onLate, startup);
            } catch (error) {
                say("failed", error.message);
            }
            // What the game holds now, whatever the switch did.
            await inTurn(read).catch(() => {});
            load();
            return { ok: entry.val.on === on };
        };
        const openPage = () => {
            close();
            const { page, tab = null } = aboutOf(cheat);
            store.openMenu({ world: "automation", page: `automation.${page}`, tab });
        };
        [card] = buildNodes(() => Card({ entry, settings, said: late.over(said), flip, openPage }));
        all.append(card);
        place(nodeOf(cheat));
        card.focus({ preventScroll: true });
        document.addEventListener("pointerdown", onOutside, true);
        document.addEventListener("focusin", onOutside, true);
        document.addEventListener("keydown", onKey, true);
        window.addEventListener("resize", onResize);
    };

    const Entry = (entry) => {
        const { cheat, label } = entry.val;
        const line = van.derive(() => lineOf(entry.val));
        return button(
            {
                type: "button",
                class: () =>
                    `home-auto${line.val.kind && ` is-${line.val.kind}`}${openCheat.val === cheat ? " is-open" : ""}`,
                "aria-haspopup": "dialog",
                "aria-expanded": () => String(openCheat.val === cheat),
                onclick: () => press(entry),
            },
            AutomationPicture(cheat),
            span(
                { class: "home-auto__words" },
                span({ class: "home-auto__name" }, label),
                // Not a live region: it follows the game every few seconds.
                span({ class: "home-auto__line" }, () => line.val.text)
            )
        );
    };

    const show = (list) => {
        for (const [cheat, { node }] of shown)
            if (!list.some((automation) => automation.cheat === cheat)) {
                if (openCheat.val === cheat) close();
                node.remove();
                shown.delete(cheat);
            }
        list.forEach((automation, i) => {
            const known = shown.get(automation.cheat);
            if (known) known.entry.val = automation;
            else {
                const entry = van.state(automation);
                const [node] = buildNodes(() => Entry(entry));
                shown.set(automation.cheat, { entry, node });
            }
            const { node } = shown.get(automation.cheat);
            if (grid.children[i] !== node) grid.insertBefore(node, grid.children[i] ?? null);
        });
        count.val = list.length;
    };
    const read = async () => {
        try {
            show((await readAutomations()).filter(({ cheat, on }) => on || kept.has(cheat)));
            failed.val = false;
        } catch {
            failed.val = true;
        }
    };
    // Without a game nothing runs: what it did last isn't news any more.
    van.derive(() => {
        if (failed.val && !store.app.heartbeat) show([]);
    });
    van.derive(() => {
        void store.data.activeCheatStates; // one switched on or off elsewhere
        void store.app.heartbeat;
        if (store.app.activeTab === VIEWS.HOME.id) return void inTurn(read);
        kept.clear();
        close();
    });

    const all = section(
        { class: "home-automations", "aria-label": "Automations" },
        div({ class: "account-section__header" }, span({ class: "account-section__title" }, "Automations")),
        grid,
        div(
            { class: "home-list__empty", hidden: () => !failed.val, role: "status" },
            p(() =>
                store.app.heartbeat ? "Couldn't read the automations. Still trying." : "Not connected to the game."
            )
        ),
        div(
            { class: "home-list__empty", hidden: () => failed.val || count.val !== 0 },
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
        running: () => failed.val || count.val > 0,
        busy: () => false,
        read,
    });
    return all;
};

/**
 * Home's automations: the ones that run, each its picture, its name and what it last did in one line. A press opens a
 * card at the entry: its switch, the last three things it did, what is switched on in it, and the way to its page.
 * One that waits says so in that same line, as grey as the rest; only one that fails now is red. One switched off in its
 * card stays until the player leaves Home, so it's easily switched on again.
 */

import van from "../vendor/van-1.6.0.js";
import store from "../state/store.js";
import { VIEWS } from "../state/constants.js";
import { PagePicture } from "./PagePicture.js";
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

const { button, div, h3, li, p, section, span, ul } = van.tags;

const some = (n, word) => `${n} ${word}${n === 1 ? "" : word.endsWith("ch") ? "es" : "s"}`;
const entryOf = (settings, key, id) => (settings[key] ?? []).find((entry) => entry.id === id);
const isSwitchedOn = (settings, key, id) => entryOf(settings, key, id)?.on ?? false;
const COGS = { build: "build rate", flaggy: "flaggy rate", exp: "construction EXP" };
const BUYS = "Buys the upgrades you picked";
const CHANGE_BUYS = "Change what it buys";

/**
 * Each automation by its cheat:
 * - `place`: the place whose picture it wears, `size` points wide; `drawing`: the line icon of one the game has no
 *   picture for.
 * - `page` and `tab`: where the card's button goes (Automation › page), and `change`: what the button says.
 * - `does`: its line until it has done something.
 * - `inside(settings)`: what is in it, from cheatConfig.automation, for one whose list of switches doesn't say it;
 *   `lists`: the settings that hold its switches' "Save for it", its own name's without.
 */
export const AUTOMATIONS = {
    "automation bubbles": {
        place: "Alchemy",
        page: "alchemy",
        change: "Change what it raises",
        does: "Raises the bubbles you picked",
    },
    "automation vault": { place: "Upgrade Vault", page: "vault", change: CHANGE_BUYS, does: BUYS },
    "automation orion": { place: "Orion", page: "clickers", tab: "orion", change: CHANGE_BUYS, does: BUYS },
    "automation poppy": { place: "Poppy", page: "clickers", tab: "poppy", change: CHANGE_BUYS, does: BUYS },
    "automation tarpit": {
        place: "Tar Pit",
        drawing: "Clickers",
        page: "clickers",
        tab: "poppy",
        change: CHANGE_BUYS,
        does: BUYS,
    },
    "automation bubba": { place: "Bubba", page: "clickers", tab: "bubba", change: CHANGE_BUYS, does: BUYS },
    "automation resfund": {
        place: "Resource Fund",
        page: "resfund",
        change: "See what it buys",
        does: "Buys what your ores pay for",
        inside: () => "Every upgrade your ores pay for",
    },
    "automation shops": {
        place: "Shops",
        page: "shops",
        change: CHANGE_BUYS,
        does: "Buys the shop items you picked",
    },
    "automation gemshop": {
        place: "Gem shop",
        page: "gemshop",
        change: CHANGE_BUYS,
        does: "Buys the items you picked",
    },
    "automation sneaking": { place: "Sneaking", page: "sneaking", change: CHANGE_BUYS, does: BUYS },
    "automation summoning": { place: "Summoning", page: "summoning", change: CHANGE_BUYS, does: BUYS },
    "automation summonplay": {
        place: "Summoning",
        page: "summoning",
        change: "Change how it plays",
        does: "Plays the battle you open",
        inside: ({ summonPlayEndless }) => (summonPlayEndless ? "Keeps playing Endless" : "Plays the battle you open"),
    },
    "automation grimoire": {
        place: "Grimoire",
        page: "masterclasses",
        tab: "grimoire",
        change: CHANGE_BUYS,
        does: BUYS,
    },
    "automation compass": {
        place: "Compass",
        page: "masterclasses",
        tab: "compass",
        change: CHANGE_BUYS,
        does: BUYS,
    },
    "automation tesseract": {
        place: "Tesseract",
        page: "masterclasses",
        tab: "tesseract",
        change: CHANGE_BUYS,
        does: BUYS,
    },
    "automation armory": {
        place: "Royal Armory",
        page: "masterclasses",
        tab: "armory",
        change: CHANGE_BUYS,
        does: "Buys upgrades and rolls statues",
        lists: ["armory", "statues"],
    },
    "automation fountain": { place: "Fountain", page: "fountain", change: CHANGE_BUYS, does: BUYS },
    "automation gaming": {
        place: "Gaming",
        page: "gaming",
        change: CHANGE_BUYS,
        does: BUYS,
        also: ({ gamingAutoHarvest, gamingAutoDig }) => [gamingAutoHarvest && "harvests", gamingAutoDig && "digs"],
    },
    "automation gamingloop": {
        place: "Gaming",
        page: "gaming",
        change: "Change what it does",
        does: "Harvests and digs while the garden is open",
        inside: () => "Harvest All, shovel, squirrel, sprinkler",
    },
    "automation construction": {
        place: "Construction",
        page: "construction",
        tab: "buildings",
        change: "Change what it builds",
        does: "Levels the buildings you picked",
    },
    "automation cogs": {
        place: "Cogs",
        page: "construction",
        tab: "cogs",
        change: "Change the rate",
        does: "Keeps your cogs at their best",
        inside: ({ cogsRate }) => `Cogs arranged for ${COGS[cogsRate] ?? COGS.build}`,
    },
    "automation cooking": {
        place: "Cooking",
        page: "cooking",
        change: "Change what it levels",
        does: "Levels the kitchens and meals you picked",
        lists: ["kitchens", "meals"],
    },
    "automation refinery": {
        place: "Refinery",
        page: "refinery",
        change: "Change which salts",
        does: "Ranks up the salts you picked",
    },
    "automation dailygifts": {
        place: "Daily Gifts",
        page: "dailygifts",
        change: "Change what it opens",
        does: "Claims the daily gift and opens boxes",
        inside: (settings) =>
            [
                isSwitchedOn(settings, "dailygifts", "claim") && "Claims the daily gift",
                isSwitchedOn(settings, "dailygifts", "open") && "Opens your gift boxes",
            ]
                .filter(Boolean)
                .join(". ") || "Nothing is switched on",
    },
    "automation pets": {
        place: "Pets",
        size: 46, // his picture is small: this draws it as large as the others
        page: "pets",
        change: "Change what it pulls",
        does: "Pulls the free pet once a day",
        inside: (settings) =>
            isSwitchedOn(settings, "pets", "daily") ? "The free pet, once a day" : "Nothing is switched on",
    },
    "automation traps": {
        place: "Critter Traps",
        page: "traps",
        change: "Change when it claims",
        does: "Claims done traps, all characters",
        inside: ({ trapsMinReady }) => {
            const ready = Math.max(1, Number(trapsMinReady) || 1);
            return ready === 1 ? "Every done trap, all characters" : `Once ${ready} traps are done, all characters`;
        },
    },
    "w7 sushitools": {
        place: "Sushi Station",
        page: "sushi",
        change: "Change what it does",
        does: "Plays the Sushi board",
    },
};
// One the table doesn't know yet (new in the game code): the section's own icon and its overview.
const aboutOf = (cheat) =>
    AUTOMATIONS[cheat] ?? { place: "Automation", page: "overview", does: "Hasn't done anything yet" };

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

const Picture = (cheat) => {
    const { place, size = 44, drawing } = aboutOf(cheat);
    return span({ class: "row-art" }, PagePicture(place, size, drawing));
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
            Picture(cheat),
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
        card = Card({
            entry,
            settings,
            said: late.over(said),
            flip,
            openPage: () => {
                close();
                const { page, tab = null } = aboutOf(cheat);
                store.openMenu({ world: "automation", page: `automation.${page}`, tab });
            },
        });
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
            Picture(cheat),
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
                shown.set(automation.cheat, { entry, node: Entry(entry) });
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

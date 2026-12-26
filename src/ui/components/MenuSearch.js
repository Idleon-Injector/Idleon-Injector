/**
 * The menu's one search, in the top bar: the field runs to the page's right edge and never moves. It searches
 * everything: the pages and what stands on them (menu/pageLines.js), the cheats, their settings and Account Options'
 * slots. The answers hang under the field in one list, the best first: each with its page's picture, its name, where it
 * is (a cheat: its command) and what works right there, a cheat's own switch, field or Run (`CheatRow`). Seven lines,
 * then "Show more"; the last line is where to ask. The page behind steps back. Before a word is typed the list is what
 * the player used last (menu/lastUsed.js), then what most look for.
 *
 * "This page only" filters the open page's rows instead (`createPageSearch`).
 *
 * No key waits for the search: the entries are read ahead between other work (`primeSearch`), the answers follow the
 * first pause in typing.
 */

import van from "../vendor/van-1.6.0.js";
import vanX from "../vendor/van-x-0.6.3.js";
import store, { placeNow } from "../state/store.js";
import { IS_ELECTRON, VIEWS } from "../state/constants.js";
import { Icons } from "../assets/icons.js";
import { menuTree } from "../menu/pageRegistry.js";
import { placeEntries, readLines } from "../menu/pageLines.js";
import { idle } from "../services/pagePictures.js";
import { cheatSearchEntries, optionSearchEntries, primeSearch, searchMenu } from "../menu/menuModel.js";
import { createPageSearch } from "../menu/pageSearch.js";
import { lastUsed, remember } from "../menu/lastUsed.js";
import { PAGE_CHEATS } from "../menu/pageCheats.js";
import { VALUE_COMMANDS } from "../menu/valueCommands.js";
import { cheatOf } from "../menu/cheatIndex.js";
import { cheatName } from "../menu/cheatNames.js";
import { cheatPicture } from "../menu/cheatPictures.js";
import { configDescriptions } from "../config/configDescriptions.js";
import { Loader } from "./Loader.js";
import { PagePicture } from "./PagePicture.js";
import { CheatRow } from "./SystemCheats.js";
import { cheatGroups } from "./views/Cheats.js";
import { pageNow, worldNow } from "./views/Pages.js";
import { ASK_LUMBOT_URL } from "./views/Support.js";
import { pickedSlot } from "./views/account/AccountOptionsTab.js";
import { RowTitles } from "./views/account/components/AccountRow.js";

const { a, button, div, input, kbd, label, p, span } = van.tags;

/** Account Options, whose slots are answers too. */
const SLOTS = { id: "account-options", system: "Account Options" };
/** Views outside the menu's pages whose rows "This page only" filters, by tab; each pane carries its id as data-page. */
const VIEW_PAGES = {
    [VIEWS.CHEATS.id]: { id: "cheats", system: "Cheats" },
    [VIEWS.ACCOUNT_OPTIONS.id]: SLOTS,
    [VIEWS.CONFIG.id]: { id: "settings", system: "Settings" },
    [VIEWS.RAW.id]: { id: "raw", system: "Raw settings" },
};
/** How long the search waits for a pause in typing. */
export const MENU_WAIT_MS = 90;
/** How long after the menu and the game are there the pages' own lines are read, so the first search finds them. */
const LINES_WAIT_MS = 2000;
/** The answers shown at first, how many "Show more" adds, and the most one search gives. */
const FIRST = 7;
const MORE = 20;
const MOST = 60;
/** What players ask for most (picked by hand from their questions): cheats by command, places by page and tab. Before a
 *  word is typed it stands under what the player used last, or alone while nothing was used. */
const OFTEN = ["wide autoloot", "multiply drop", "w1.pets", "w1.stamps", "wide mtx", "w5.hole.caverns:fountain"];
/** How much of what the player used last is listed, and how much of OFTEN at least. */
const LAST = 5;
const POPULAR = 3;
/** Places that aren't remembered: both are always in sight, in the sidebar and under the answers. */
const ALWAYS_THERE = ["HOME", "SUPPORT"];
/** Of answers with the same name the first two keep their place; each one after them falls behind this many points. */
const SAME_NAME = 60;
/** A bonus longer than this is a sentence: the line goes by its own name then. */
const SHORT_BONUS = 34;
/** The least width of the answers: a cheat with its field beside its name. */
const LEAST = 440;
const PICTURE = 38;
// An answer's cheat keeps its settings on its page.
const NONE = van.state(null);

const isAutomation = (entry) => /^automation /.test(entry.command ?? "");
/** The page or view a target opens, as placeOpen() names it: a view first, as Settings names its page too. */
const placeOf = ({ page, view }) => view ?? page;
/** Whether an entry is the page or view `id` itself, not something on it (a cheat, a setting, a slot have a kind). */
const isPlace = ({ kind, target }, id) =>
    id && !kind && placeOf(target) === id && !target.tab && !target.part && !target.bonus;
/** A page's picture, as its title has it: a clicker by itself, any other page by its system. */
const pictureOf = (page) => PagePicture(page.system === "Clickers" ? page.tab : page.system, PICTURE, page.system);
/** A cheat's own picture or line icon, a setting of no cheat's the Settings page's. */
const pictureOfCheat = (command) => {
    const { picture, drawing } = cheatPicture(command);
    return PagePicture(picture, PICTURE, drawing);
};

/** A cheat no page or area has a row for (Storage's "bags on"): what it does, and a field when it takes words. */
const ownRow = (command) => {
    const cheat = cheatOf(store.data.cheats, command) ?? { value: command };
    const { label, hint } = cheatName(cheat);
    return { cheat: command, label, ...(cheat.needsParam && { hint: hint ?? "value" }) };
};

const settingAnswer = ({ target, label, note }, { cheatRows }) => ({
    key: `setting:${target.setting}`,
    name: label,
    where: `Setting · ${target.cheat ? (cheatRows.get(target.cheat)?.label ?? target.cheat) : note}`,
    picture: () => (target.cheat ? pictureOfCheat(target.cheat) : PagePicture("Settings", PICTURE)),
    target,
});

const optionAnswer = ({ target, label }) => ({
    key: `option:${label}`,
    name: label,
    // "12 more in Account Options" opens the page searched for the same words.
    where: target.slot === undefined ? "Opens them there" : "Account Options",
    picture: () => PagePicture("Account Options", PICTURE),
    target,
});

const cheatAnswer = ({ target, command: typed }, { cheatRows }) => {
    const command = target.cheat ?? typed;
    const picked = target.fill ?? "";
    const row = cheatRows.get(command) ?? ownRow(command);
    return {
        key: `${command}:${picked}`,
        // The game writes "|" where a long item name breaks.
        name: picked ? VALUE_COMMANDS[command].says(picked.replace(/\|/g, " ")) : row.label,
        where: typed,
        // "Drop Copper" shows the copper.
        picture: () => pictureOfCheat(picked ? typed : command),
        target,
        // A command that takes its value from a list is a place to go to, until the words pick one.
        row: VALUE_COMMANDS[command] && !picked ? null : row,
        picked,
    };
};

/** A page, a tab, a heading; "matched" is the player's word it goes by when its name doesn't say it. */
const placeAnswer = ({ target, label, where, matched }, { pages }) => {
    const page = pages.get(target.page)?.page;
    const about = target.view === "SUPPORT" ? "Something broke? Get help." : where || "Menu";
    return {
        key: [target.page ?? target.view ?? target.world, target.tab, target.part].join(":"),
        // "Overview" alone doesn't say of what.
        name: label === "Overview" ? `${where.split(" › ").pop()} overview` : label,
        where: matched ? `${about} · matches "${matched}"` : about,
        picture: () => (page ? pictureOf(page) : PagePicture(label, PICTURE)),
        target,
    };
};

/** A line of a page: by what it gives ("Drop Rate %"), or by its own name where that is a sentence ("Drops for Days"). */
const lineAnswer = ({ target, label, where }, { pages, here }) => {
    const { page } = pages.get(target.page);
    const byBonus = target.bonus !== "" && target.bonus.length <= SHORT_BONUS && !target.bonus.includes(",");
    const other = byBonus ? label : target.bonus;
    const place = other ? (page.tab ?? page.system) : where;
    return {
        key: [target.page, target.tab, label, target.bonus].join(":"),
        name: byBonus ? target.bonus : label,
        where: [target.page === here ? "On this page" : place, other].filter(Boolean).join(" · "),
        picture: () => pictureOf(page),
        target,
    };
};

/** A search result as its line in the list: { key, name, where, picture, target }, a cheat's also "row" and "picked". */
const answerOf = (entry, menu) => {
    if (entry.kind === "Setting") return settingAnswer(entry, menu);
    if (entry.kind === "Option") return optionAnswer(entry);
    if (entry.kind) return cheatAnswer(entry, menu);
    return entry.target.bonus === undefined ? placeAnswer(entry, menu) : lineAnswer(entry, menu);
};

/** What was found, the best first, each once; ten lines called "Drop Rate" are one answer ten times, so after two they fall behind. */
const inOrder = (found) => {
    const keys = new Set();
    const names = new Map();
    const once = [];
    for (const { answer, score } of found) {
        if (keys.has(answer.key)) continue;
        keys.add(answer.key);
        const name = answer.name.toLowerCase().replace(/[^a-z0-9]+/g, "");
        const before = names.get(name) ?? 0;
        names.set(name, before + 1);
        once.push({ answer, score: score - Math.max(0, before - 1) * SAME_NAME });
    }
    return once.sort((x, y) => y.score - x.score).map(({ answer }) => answer);
};

/** The field (bar), the answers under it (panel) and whether they are open, for the top bar and the page behind. */
export const MenuSearch = () => {
    const query = van.state("");
    // The words the answers are for: "query" once typing pauses.
    const words = van.state("");
    const open = van.state(false);
    const onlyPage = van.state(false);
    const picked = van.state(0);
    const pageSearch = createPageSearch();

    /* ---- What can be found ---- */
    // Walking the ~9,500 cheats waits until the menu has painted, or for the search's first use if that comes sooner.
    // One state for both, so the second of them doesn't walk the list again.
    const wanted = van.state(false);
    const used = van.state(false);
    // ponytail: the Cheats page's own list (loaded at start), so a cheat the game adds is found without a list here.
    const cheatEntries = van.derive(() =>
        wanted.val ? cheatSearchEntries(store.data.cheats, configDescriptions, menuTree.val) : []
    );
    // Account Options' slots by the names the page shows (the slot list it reads too), never by reading the game.
    const optionEntries = van.derive(() => optionSearchEntries(store.data.accountSchema));
    const entries = van.derive(() => [...placeEntries.val, ...cheatEntries.val, ...optionEntries.val]);
    // The newest entries that were read ahead: what a search looks through; null before the first.
    const ready = van.state(null);
    van.derive(() => {
        const list = entries.val;
        const isNewest = () => list === entries.rawVal;
        if (used.val) void primeSearch(list, isNewest).then(() => isNewest() && (ready.val = list));
    });
    van.derive(() => {
        if (!menuTree.val || !store.data.cheats.length) return;
        idle(() => (wanted.val = true));
        setTimeout(readLines, LINES_WAIT_MS);
    });
    const pages = van.derive(
        () =>
            new Map(
                (menuTree.val ?? []).flatMap((world) =>
                    world.systems.flatMap((system) => system.pages.map((page) => [page.id, { world, page }]))
                )
            )
    );
    // Every cheat's row, the one its page or the Cheats area has.
    const cheatRows = van.derive(() => {
        if (!wanted.val) return new Map();
        const rows = [
            ...Object.values(PAGE_CHEATS),
            ...cheatGroups(store.data.cheats).map(([, group]) => group),
        ].flat();
        return new Map(rows.map((row) => [row.cheat, row]));
    });
    // The slot list loads with the search's first use, once; the page then reuses it. A failed load tries again then.
    let optionsLoading = false;
    const loadOptionNames = () => {
        if (optionsLoading || Object.keys(store.data.accountSchema).length) return;
        optionsLoading = true;
        fetch(new URL("../config/optionsAccountSchema.json", import.meta.url).href)
            .then((response) => (response.ok ? response.json() : null))
            .then((schema) => {
                if (schema && !Object.keys(store.data.accountSchema).length)
                    store.data.accountSchema = vanX.noreactive(schema);
            })
            .catch(() => {})
            .finally(() => (optionsLoading = false));
    };
    // The open page (null off the pages). The Cheats area, Account Options and Settings count as one.
    const openPage = van.derive(
        () =>
            VIEW_PAGES[store.app.activeTab] ??
            (store.app.activeTab === VIEWS.PAGES.id && menuTree.val ? (pageNow(worldNow(menuTree.val)) ?? null) : null)
    );

    /** The open page or view, as an answer's target names it. */
    const placeOpen = () => {
        const view = Object.keys(VIEWS).find((name) => VIEWS[name].id === store.app.activeTab);
        return view === "PAGES" ? openPage.rawVal?.id : view;
    };

    const often = (id) => {
        const [page, tab] = id.split(":");
        return (
            placeEntries.val.find(({ target }) => target.page === page && target.tab === tab && !target.part) ??
            cheatEntries.val.find(({ kind, target, command }) => kind !== "Setting" && !target.fill && command === id)
        );
    };
    /** A remembered entry as the menu has it now: null for a cheat or a page that is gone. */
    const stillThere = (entry) => {
        const { target, command } = entry;
        if (entry.kind === "Setting")
            return entries.val.find(({ target: { setting } }) => setting && setting === target.setting);
        if (entry.kind === "Cheat" || entry.kind === "Command")
            return cheatEntries.val.find((now) => now.kind === entry.kind && now.command === command);
        const now = placeNow(target); // its page may have moved since
        return !now.page || pages.val.has(now.page) ? { ...entry, target: now } : null;
    };
    /** Before a word is typed: what was used last, then what players look for most. */
    const suggestions = (menu) => {
        const here = placeOpen();
        const answersOf = (list) =>
            list
                .filter((entry) => entry && !isPlace(entry, here))
                .flatMap((entry) => {
                    try {
                        return { ...answerOf(entry, menu), entry };
                    } catch {
                        return []; // A stored entry that is damaged, or from another version.
                    }
                });
        const last = answersOf(lastUsed().map(stillThere)).slice(0, LAST);
        const popular = answersOf(OFTEN.map(often))
            .filter(({ key }) => !last.some((answer) => answer.key === key))
            .slice(0, Math.max(POPULAR, OFTEN.length - last.length));
        if (last.length) last[0].heading = "Last used";
        if (popular.length) popular[0].heading = "Popular";
        return [...last, ...popular];
    };
    const answersFor = (typed) => {
        const menu = { pages: pages.val, cheatRows: cheatRows.val, here: openPage.val?.id };
        if (!typed) return suggestions(menu);
        // An automation's command has its page in the list already.
        const found = searchMenu(ready.val, typed, (entry) => !isAutomation(entry), MOST);
        return inOrder(found.map((entry) => ({ answer: { ...answerOf(entry, menu), entry }, score: entry.score })));
    };

    /* ---- Opening, closing ---- */
    const show = () => {
        if (open.rawVal) return;
        place();
        open.val = true;
        wanted.val = true;
        used.val = true;
        void readLines();
        loadOptionNames();
        // The list loads at start; if that failed, the search tries again.
        if (!store.data.cheats.length) store.loadCheats();
        drawnFor = null;
        draw();
    };
    const close = () => {
        open.val = false;
        onlyPage.val = false;
        unopened.val = false;
        query.val = "";
        if (isIn(document.activeElement)) document.activeElement.blur();
    };
    // Account Options opens searched for the picked slot, so the search goes on there instead of starting fresh.
    let searchNext = null;
    // What the press on an answer opens: the answer itself is remembered, not its page as well.
    let went = null;
    const go = ({ target, entry }, byKeyboard = false) => {
        close();
        went = target;
        if (entry) remember(entry);
        searchNext = (target.view === "ACCOUNT_OPTIONS" && target.query) || null;
        // A picked slot shows even when Hide AI guesses would hide it.
        if (searchNext) pickedSlot.val = target.slot ?? null;
        store.openMenu({ ...target, focus: byKeyboard });
    };
    const setOnlyPage = (next) => {
        onlyPage.val = next;
        open.val = false;
        if (!next) show();
        field.focus();
    };

    // The page the player opened in the sidebar. A task later: the view changes a moment before the page it holds.
    let opening = 0;
    const rememberOpened = () => {
        const at = placeOpen();
        const bySearch = went && placeOf(went) === at;
        went = null;
        if (!at || bySearch || ALWAYS_THERE.includes(at)) return;
        const entry = placeEntries.rawVal.find((entry) => isPlace(entry, at));
        if (entry) remember(entry);
    };
    // Another place opened (an answer, the sidebar, a number key) starts the search fresh; the page left behind shows all
    // its rows again.
    let was = null;
    van.derive(() => {
        const now = [store.app.menuOpens, store.app.activeTab, openPage.val?.id].join("|");
        if (now === was) return;
        const first = was === null;
        was = now;
        pageSearch.follow(openPage.val?.id ?? "");
        if (first) return;
        clearTimeout(opening);
        opening = setTimeout(rememberOpened);
        open.val = false;
        // The view changes a moment before the page it holds: the words wait for the slots' own.
        const landed = searchNext !== null && openPage.val === SLOTS;
        query.val = landed ? searchNext : "";
        onlyPage.val = landed;
        if (landed) searchNext = null;
    });
    van.derive(() => pageSearch.search(onlyPage.val ? query.val : ""));
    let pause = 0;
    van.derive(() => {
        const text = query.val;
        clearTimeout(pause);
        if (!text.trim()) words.val = "";
        else pause = setTimeout(() => (words.val = text), MENU_WAIT_MS);
    });

    /* ---- The list ---- */
    // Drawn by hand after each change, so a cheat's own states never redraw it. Each line is a binding of its own, so
    // what it listens to goes with it.
    let answers = [];
    let rows = [];
    let shown = FIRST;
    let drawnFor = null;
    const Place = (answer) =>
        div(
            { role: "gridcell" },
            button(
                { type: "button", class: "answer__place", tabindex: "-1" },
                RowTitles({ bonus: answer.name, name: answer.where })
            ),
            span({ class: "answer__go", "aria-hidden": "true" }, Icons.Arrow())
        );
    const Cheat = ({ row, name, where, picked: value }) =>
        div(
            { role: "gridcell" },
            CheatRow(
                { ...row, label: name },
                { openId: NONE, config: NONE, pin: false, answer: { where, picked: value } }
            )
        );
    // A press anywhere on a line goes there, except on a cheat's own controls.
    const Answer = (answer, i) =>
        div(
            {
                id: `menu-answer-${i}`,
                class: () => `answer${picked.val === i ? " is-picked" : ""}`,
                role: "row",
                "aria-selected": () => String(picked.val === i),
                onmousemove: () => picked.rawVal !== i && (picked.val = i),
                onclick: (e) => {
                    if (!e.target.closest(".account-row__controls")) return go(answer, e.detail === 0);
                    // Used right here; Enter on a switch or in a field arrives as a press as well.
                    if (e.target.closest("button, [role=switch]")) remember(answer.entry);
                },
            },
            answer.picture(),
            (answer.row ? Cheat : Place)(answer)
        );

    const unopened = van.state(false);
    const AskDiscord = (kind) =>
        a(
            {
                class: kind,
                href: ASK_LUMBOT_URL,
                target: "_blank",
                onclick: async (e) => {
                    if (!IS_ELECTRON) return;
                    e.preventDefault();
                    unopened.val = false;
                    unopened.val = Boolean(await store.openExternalUrl(ASK_LUMBOT_URL));
                },
            },
            "Ask on Discord"
        );
    const OpenSupport = (kind) =>
        button(
            { type: "button", class: kind, onclick: (e) => go({ target: { view: "SUPPORT" } }, e.detail === 0) },
            "Open Support"
        );
    const Nothing = (typed) =>
        div(
            { class: "answers__nothing" },
            p({ class: "answers__nothing-title" }, `Nothing found for "${typed}".`),
            p("Try one word, like stamps or gems."),
            div({ class: "answers__nothing-do" }, AskDiscord("btn-quiet"), OpenSupport("btn-quiet"))
        );

    const grid = div({ id: "menu-answers", role: "grid", "aria-label": "Answers" });
    const empty = div({ role: "status" });
    const more = button(
        {
            type: "button",
            class: "answers__more",
            // The field keeps the focus, so typing goes on.
            onmousedown: (e) => e.preventDefault(),
            onclick: (e) => {
                const next = shown;
                shown += MORE;
                fill();
                if (e.detail) return;
                picked.val = next;
                field.focus();
            },
        },
        "Show more"
    );
    const scroller = div({ class: "answers__scroll" }, grid, empty, more);
    const foot = div(
        { class: "answers__foot" },
        span("Can't find it?"),
        AskDiscord("answers__help"),
        OpenSupport("answers__help")
    );
    const failed = p({ class: "answers__failed", role: "alert" }, () =>
        unopened.val ? "Couldn't open Discord. Try again." : ""
    );
    const panel = div({ class: "answers", hidden: () => !open.val }, scroller, foot, failed);

    /** Puts the answers' lines in the list; the ones that stand there stay. */
    const fill = () => {
        for (const answer of answers.slice(rows.length, shown)) {
            const i = rows.length;
            if (answer.heading)
                van.add(grid, div({ role: "row" }, p({ class: "answers__heading", role: "gridcell" }, answer.heading)));
            van.add(grid, () => (rows[i] = Answer(answer, i)));
        }
        more.hidden = answers.length <= shown;
    };
    const draw = (typed = words.rawVal.trim(), found = answersFor(typed)) => {
        const isNew = typed !== drawnFor;
        // More was read meanwhile: a line the player is using keeps its place, and so do the same answers.
        const same = found.length === answers.length && found.every(({ key }, i) => key === answers[i].key);
        if (!isNew && (same || grid.contains(document.activeElement))) return;
        drawnFor = typed;
        answers = found;
        rows = [];
        shown = typed ? FIRST : found.length;
        picked.val = 0;
        scroller.scrollTop = 0;
        grid.replaceChildren();
        fill();
        const loading = !answers.length && !menuTree.rawVal;
        empty.replaceChildren(
            ...(loading ? [Loader({ text: "Loading the menu" })] : answers.length ? [] : [Nothing(typed)])
        );
        foot.hidden = !answers.length;
    };
    // Not read ahead yet: what stands there stays until it is.
    const canSearch = (typed) => open.rawVal && (!typed || ready.rawVal !== null);
    let queued = false;
    van.derive(() => {
        void [open.val, words.val, ready.val, menuTree.val, cheatEntries.val];
        if (queued) return;
        queued = true;
        // The search and the list are a task each, so a key pressed meanwhile waits for one of them at most, and
        // neither runs for words the player is typing on.
        const isTyped = (typed) => canSearch(typed) && typed === query.rawVal.trim();
        setTimeout(() => {
            queued = false;
            const typed = words.rawVal.trim();
            if (!isTyped(typed)) return;
            const found = answersFor(typed);
            setTimeout(() => isTyped(typed) && draw(typed, found));
        });
    });

    /* ---- Keys ---- */
    const pick = (i) => {
        picked.val = (i + rows.length) % rows.length;
        rows[picked.rawVal].scrollIntoView({ block: "nearest" });
    };
    /** Enter on a cheat uses it: its field takes the typing, its switch flips, its Run waits for one more Enter. */
    const useCheat = (row) => {
        const flip = row.querySelector('[role="switch"]');
        const amount = row.querySelector(".value-fields__amount, .system-cheats__value");
        if (flip && !amount) flip.click();
        else (amount ?? row.querySelector(".system-cheats__run"))?.focus();
    };
    /** The answers for what is typed now, not for the words before the pause. */
    const catchUp = () => {
        if (words.rawVal === query.rawVal && drawnFor === query.rawVal.trim()) return;
        clearTimeout(pause);
        words.val = query.rawVal;
        if (canSearch(query.rawVal.trim())) draw();
    };
    const onkeydown = (e) => {
        if (onlyPage.rawVal || e.isComposing || e.keyCode === 229) return;
        const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
        if (!step && (e.key !== "Enter" || e.repeat)) return;
        e.preventDefault();
        const wasOpen = open.rawVal;
        show();
        catchUp();
        if (!rows.length || drawnFor !== query.rawVal.trim()) return;
        if (step) return wasOpen && pick(picked.rawVal + step);
        const answer = answers[picked.rawVal];
        if (answer.row) useCheat(rows[picked.rawVal]);
        else go(answer, true);
    };

    const field = input({
        type: "text",
        class: "menu-search-input",
        placeholder: () =>
            onlyPage.val ? `Search ${openPage.val?.tab ?? openPage.val?.system ?? "this page"}` : "Search everything",
        autocomplete: "off",
        spellcheck: "false",
        role: "combobox",
        "aria-label": () => (onlyPage.val ? "Search this page" : "Search everything"),
        "aria-haspopup": "grid",
        "aria-autocomplete": "list",
        "aria-controls": "menu-answers",
        "aria-expanded": () => String(open.val),
        "aria-activedescendant": () => (open.val ? `menu-answer-${picked.val}` : ""),
        value: query,
        oninput: (e) => {
            query.val = e.target.value;
            if (!onlyPage.rawVal) show();
        },
        onfocus: () => {
            pageSearch.prime();
            if (!onlyPage.rawVal) show();
        },
        onkeydown,
    });

    const wrapper = div(
        {
            class: () =>
                `search-wrapper${open.val || onlyPage.val ? " is-used" : ""}${pageSearch.hasRows.val ? " has-page" : ""}`,
        },
        span({ class: "search-icon" }, Icons.Search()),
        field,
        kbd({ class: "menu-bar__kbd" }, "Ctrl K"),
        div(
            { class: "search-tools" },
            label(
                { class: () => `key-checkbox search-here${onlyPage.val ? " checked" : ""}` },
                input({
                    type: "checkbox",
                    checked: () => onlyPage.val,
                    onchange: (e) => setOnlyPage(e.target.checked),
                }),
                span({ class: "key-checkbox-label" }, "This page", span({ class: "search-here__only" }, " only"))
            ),
            button(
                { type: "button", class: "search-close", "aria-label": "Close the search", onclick: close },
                Icons.Close()
            )
        )
    );
    const bar = div({ class: "control-bar menu-bar" }, wrapper);
    const isIn = (node) => wrapper.contains(node) || panel.contains(node);

    // Escape leaves from anywhere in the search; so does a press outside it, or the focus going there.
    document.addEventListener("keydown", (e) => {
        if (e.key !== "Escape" || e.defaultPrevented || !(open.rawVal || (onlyPage.rawVal && isIn(e.target)))) return;
        e.preventDefault();
        close();
    });
    for (const leaving of ["pointerdown", "focusin"])
        document.addEventListener(leaving, (e) => open.rawVal && !isIn(e.target) && close());

    // The answers hang from the field, as wide as it is; under a narrow one they reach further left, never past the bar.
    // Measured is only what CSS can't say, again whenever the window, the bar or the field changes size.
    const place = () => {
        const room = panel.closest(".viewport")?.getBoundingClientRect();
        if (!room) return;
        const at = panel.parentElement.getBoundingClientRect();
        const own = wrapper.getBoundingClientRect();
        const width = Math.min(at.width, Math.max(own.width, LEAST));
        // A phone's keyboard covers the page's lower part.
        const { offsetTop, height } = window.visualViewport;
        const places = {
            room: Math.min(room.bottom, offsetTop + height) - own.bottom,
            "panel-top": own.bottom - at.top,
            "panel-left": Math.max(0, own.right - at.left - width),
            "panel-width": width,
        };
        for (const [name, value] of Object.entries(places)) panel.style.setProperty(`--${name}`, `${value}px`);
    };
    const watcher = new ResizeObserver(place);
    watcher.observe(wrapper);
    window.addEventListener("resize", place);
    window.visualViewport.addEventListener("resize", place);

    return { bar, panel, open };
};

/**
 * The change log's WebUI side (#31): which user action a save belongs to, and what it changed.
 *
 * writeVerified / writeManyVerified call startChange() before writing (it reads the old values and who is in play).
 * The entries go to the server's log (/api/changes) with the write itself, so a save whose answer gets lost is in it
 * too, and it outlives a WebUI reload. finishChange() follows once the game read the new values back. An action is one field save, one button press, or the writes after one click or key
 * on anything else; Undo puts back all of an action's values at once.
 */
import van from "../vendor/van-1.6.0.js";
import vanX from "../vendor/van-x-0.6.3.js";
import { VIEWS } from "../state/constants.js";
import { AREAS, pageTitle } from "../menu/menuModel.js";
import { menuTree } from "../menu/pageRegistry.js";
import { readGgaMany } from "./api.js";
import { labelWith, optionAt, saysOf, thingsAt, turnOf } from "./changeWords.js";

/**
 * Where the character in play has a PlayerDATABASE field live, when that isn't the top-level key of the same name. From
 * the game's own code that saves and loads a character. The rest of such a key is the account's: the card levels
 * (Cards[0]), the family obols (ObolEquippedOrder[1]).
 */
export const SAVED_TO_LIVE = {
    CardEquip: "Cards[2]",
    CSetEq: "Cards[3]",
    ObolEquippedMap: "ObolEquippedMap[0]",
    ObolEquippedOrder: "ObolEquippedOrder[0]",
    PldTraps: "PlacedTraps",
    PostOfficeInfo: "PostOfficeInfo[3]",
    Prayers: "PrayersActive",
};
const SAVED_PATH = /^PlayerDATABASE\.h\[([^\]]+)\]\.h\.([^.[]+)(.*)$/;

/** `PlayerDATABASE.h[name].h.Field…` -> { name, field, rest }, else null. */
export const parseSavedPath = (path) => {
    const match = SAVED_PATH.exec(path);
    return match ? { name: match[1], field: match[2], rest: match[3] } : null;
};
const rootKey = (path) => /^[^.[]*/.exec(path)[0];
const SPLIT_KEYS = new Set(Object.values(SAVED_TO_LIVE).map(rootKey));

/** Where a live path is in a character's PlayerDATABASE entry, `Cards[2][5]` as `CardEquip[5]`; null: the account's. */
export const savedPlaceOf = (path) => {
    for (const [field, live] of Object.entries(SAVED_TO_LIVE))
        if (path.startsWith(live) && /^([.[]|$)/.test(path.slice(live.length))) return field + path.slice(live.length);
    return SPLIT_KEYS.has(rootKey(path)) ? null : path;
};

// Top-level save keys that are the active character's own data (true) or the account's (false), learned once
// per key by asking whether the active character's PlayerDATABASE entry has the same field.
const perCharacterKey = new Map();
/** True when a top-level path is the active character's live copy of a PlayerDATABASE field. */
export const isLiveCharacterPath = async (path, active) => {
    const place = savedPlaceOf(path);
    if (place === null) return false;
    const key = rootKey(place);
    if (SAVED_TO_LIVE[key]) return true;
    if (!perCharacterKey.has(key)) {
        const [read] = await readGgaMany([`PlayerDATABASE.h[${active}].h.${key}`]);
        // No answer is not "the account's": this save gets no Undo (startChange), and the next one asks again.
        if (!read?.ok) throw new Error(`can't read ${active}'s saved ${key}`);
        perCharacterKey.set(key, read.value !== undefined && read.value !== null);
    }
    return perCharacterKey.get(key);
};

// The menu's state (store.app), from startChangeLog; pages load without the app in tests.
let app = null;

/**
 * Where the player is: the view, the page id (Pages view) and the name History shows. `menu` is the state it reads:
 * the binding this is called in follows it.
 */
export const currentPlace = (menu = app) => {
    if (!menu) return { view: "", page: "", name: "" };
    const view = menu.activeTab;
    if (view !== VIEWS.PAGES.id) {
        const tab = AREAS.flatMap((area) => area.tabs || [area]).find((entry) => VIEWS[entry.view].id === view);
        return { view, page: "", name: tab ? tab.label : "" };
    }
    const world = (menuTree.val || []).find((entry) => entry.id === menu.menuWorld);
    const systems = world ? world.systems : [];
    const pages = systems.flatMap((system) => system.pages);
    const page = pages.find((entry) => entry.id === menu.menuPage) || pages[0];
    if (!page) return { view, page: "", name: "" };
    const system = systems.find((entry) => entry.pages.includes(page));
    const title = pageTitle(page, system);
    return { view, page: page.id, name: title === system.name ? title : `${system.name} · ${title}` };
};

/**
 * currentPlace for a row as it is made. A page can draw its rows in a binding, and one that follows the menu would draw
 * them all again, drafts gone, each time another page opens.
 */
export const placeMadeOn = () => currentPlace(vanX.raw(app));

let actionCount = 0;
// Set while a deferred write runs as if asked for now (captureGesture): the page it was asked for on.
let keptPlace = null;
const newAction = (label, kind, anchor = null) => {
    const place = keptPlace ?? currentPlace();
    return {
        id: `${Date.now().toString(36)}-${++actionCount}`,
        // As the log keeps it, with what the press turned from and to while that is still its own (`turn`).
        get label() {
            return labelWith(String(label || "").trim(), this.turn);
        },
        page: place.name,
        place,
        // Offers Undo beside its button: the server looks at what it breaks in the save, however few values it is.
        get big() {
            return this.kind !== "row" && !undoesItself(this.anchor);
        },
        kind,
        // The control that made it: a bulk action's Undo all sits beside it.
        anchor,
        // What that control read before and after ("Off", "On"), for a switch or a pick.
        turn: anchor && (anchor === gesture.target || optionAt(gesture.target)) ? gesture.turn : null,
        // The page's things, and the one whose right side was pressed.
        things: gesture.things,
        thing: gesture.thing,
        // Values logged, and values the game took (logged or not: a log that fails doesn't undo a save).
        entries: 0,
        landed: 0,
    };
};

/** The newest action that saved something outside a field row ({ action }): Undo all is offered beside its control. */
export const lastBulkAction = van.state(null);
/** Goes up whenever the log changes (a save, an undo), or a fix or a backup changed the save beside it, so the History page knows to read it again. */
export const changesVersion = van.state(0);
/** Goes up when a save is logged (not an undo, which asks its pages to reload): a page load that saw it go up reads again. */
export let savesLogged = 0;

let current = null;
const open = new Set();
let gesture = { count: 0, label: "", target: null, turn: null, things: null, thing: null };
let gestureAction = null;

/** The words that name what a click or key landed on: its row's name, the button pressed, or a field's label. */
export const labelOf = (node) => {
    if (!node || typeof node.closest !== "function") return "";
    const clean = (text) =>
        String(text || "")
            .replace(/\s+/g, " ")
            .trim();
    const row = node.closest(".account-row, .account-inline-field, [data-change-label]");
    const rowName = clean(
        row?.getAttribute("data-change-label") ||
            row?.querySelector(".account-row__name, .account-inline-field__head > :first-child")?.textContent
    );
    const control = node.closest("button");
    // A pick out of a list: what is picked, and the option where nothing was picked before it ("All to: Gold").
    const option = optionAt(node);
    if (option) return `${rowName || option.pick}${turnOf(node) ? "" : `: ${option.name}`}`.slice(0, 80);
    const controlName =
        control && !control.classList.contains("number-input-btn")
            ? clean(
                  control.getAttribute("aria-label") ||
                      // A picture's button holds its level and state too: only its name says what it is.
                      (control.querySelector?.(".press-tile__name, .press-choice__name") ?? control).textContent
              )
            : "";
    const fieldName = rowName || controlName ? "" : clean(node.getAttribute("aria-label"));
    // A button or a field that doesn't say of what: the pressed thing's.
    const thing = rowName ? "" : clean(thingsAt(node)?.open()?.name);
    const isSaid = !thing || `${controlName}${fieldName}`.includes(thing);
    const own = control && row === control ? "" : controlName;
    return [isSaid ? rowName : thing, own, fieldName].filter(Boolean).join(" · ").slice(0, 80);
};

// Writes that no field or button claimed (a page's own button, say) group by the click or key that led to them.
const noteGesture = (target, key) => {
    // A switch is one control whether its words, its track or its checkbox took the click or key.
    const control =
        typeof target?.closest === "function"
            ? target.closest(".toggle-switch") || target.closest("button, select, label, input")
            : null;
    const things = thingsAt(target);
    gesture = {
        count: gesture.count + 1,
        label: labelOf(target),
        target: control || target,
        turn: turnOf(control ?? target, key),
        things,
        thing: things?.open() ?? null,
    };
};

/** The control the newest click or key landed on (a switch, a button, a field). */
export const gestureTarget = () => gesture.target;

/**
 * A switch, a row's toggle (Omni Jade, 2×), a field's − / +, a step picker (a tier) or a pick from a list (a dropdown,
 * a pick in place, a picture on the right of a page of pictures) undoes itself: flipping again, pressing the other one or picking the old one puts it back. Its save
 * offers no row Undo; History still has it with its own Undo (Lumi, #81). A row with a switch and fields follows the
 * control that saved it.
 */
export const undoesItself = (control) =>
    Boolean(
        control?.closest?.(
            ".toggle-switch, .row-toggle, .number-input-btn, .step-picker, .press-choices:not(.is-for-all) button, select, .pick-in-place"
        )
    );

/**
 * Keep what asked for a write, for a write that runs later (one waiting its turn): `inGesture(fn)` runs `fn` as if
 * then were now. Its save joins the action that asked for it (a bulk button's), or is named after, and offers Undo
 * beside, the control that was clicked; and it's logged on the page it was asked for on, even if the player has
 * moved on since.
 */
export const captureGesture = () => {
    const kept = gesture;
    const keptAction = current;
    // Inside another kept write (a switch's next flip queued again), keep the place that one kept.
    const place = keptPlace ?? (app ? currentPlace() : null);
    return (fn) => {
        const now = { gesture, current, keptPlace };
        gesture = kept;
        if (keptAction && open.has(keptAction)) current = keptAction;
        keptPlace = place;
        try {
            return fn();
        } finally {
            ({ gesture, current, keptPlace } = now);
        }
    };
};

/** The app starts the log: where saves are made (its menu state), and the clicks and keys that make them. */
export const startChangeLog = (appState, root) => {
    app = appState;
    root.addEventListener("pointerdown", (e) => noteGesture(e.target), true);
    root.addEventListener(
        "keydown",
        (e) => {
            // A step picker's arrow keys pick too; the picker is the control, as the step isn't picked yet.
            const picker = /^(Arrow|Home$|End$)/.test(e.key) ? e.target?.closest?.(".step-picker") : null;
            if (picker) noteGesture(picker, e.key);
            else if (e.key === "Enter" || e.key === " ") noteGesture(e.target);
        },
        true
    );
};

/**
 * Run `fn(action)` as one user action: every save it makes, now or after its awaits, is grouped under it.
 * Inside another action it joins that one. `kind` "row" means a field row offers the undo; "bulk" means the toast.
 */
export const withAction = ({ label = "", kind = "bulk", anchor = null } = {}, fn) => {
    // A row save joining a click's action (Max) keeps it open until the save ends, even when the click's handler
    // didn't wait for it: a save that reads the game before it writes (Library, Prayers) still logs under it (#290).
    if (current) {
        const joined = current;
        if (kind === "row") joined.kind = "row";
        if (!open.has(joined)) return fn(joined);
        joined.holds++;
        return keepOpen(joined, () => fn(joined));
    }
    // A pick's control is its opener, which says what it had; the option pressed says what it got.
    const picked = anchor && optionAt(gesture.target);
    const action = newAction((!picked && label) || gesture.label, kind, anchor || gesture.target);
    open.add(action);
    action.over = new Promise((resolve) => (action.end = resolve));
    action.holds = 1;
    current = action;
    try {
        return keepOpen(action, () => fn(action));
    } finally {
        current = null;
    }
};

// Runs `fn`; once its result settles the action lets go of one hold, and closes when none is left.
const keepOpen = (action, fn) => {
    // A bulk action's Undo all is offered once all of its writes landed, so it puts back all of them.
    const done = () => {
        if (--action.holds > 0) return;
        open.delete(action);
        action.end();
        if (action.kind !== "row" && action.entries > 0) lastBulkAction.val = { action };
    };
    let result;
    try {
        result = fn();
    } catch (error) {
        done();
        throw error;
    }
    Promise.resolve(result).then(done, done);
    return result;
};

/** Refresh waits no longer than this for the page's saves: one the game never answers doesn't hold it. */
export const turnLimit = { waitMs: 3000 };
const isHere = (place) => {
    const here = currentPlace();
    return place.view === here.view && place.page === here.page;
};
const atMost = async (promise, ms) => {
    let timer;
    await Promise.race([promise, new Promise((resolve) => (timer = setTimeout(resolve, ms)))]);
    clearTimeout(timer);
};

/**
 * Null when nothing saves on the open page, else a promise for when its saves ended. Only for what the player presses
 * (Refresh): pages load inside their own saves, and such a load would wait for itself.
 */
export const savesOver = () => {
    const running = () => [...open].filter((action) => isHere(action.place));
    if (!running().length) return null;
    const end = performance.now() + turnLimit.waitMs;
    return (async () => {
        let left;
        // A save that waited its turn behind another starts when that one ends.
        while (running().length && (left = end - performance.now()) > 0)
            await atMost(Promise.all(running().map((action) => action.over)), left);
    })();
};

/**
 * Let go of the action whose code is running: a write that waits its turn opens its own when it starts (its kept
 * click still names it), so the action doesn't stay open meanwhile and split another save's writes from each other.
 */
export const releaseAction = () => {
    if (current) open.delete(current);
};

/*
 * The action a save belongs to: the one whose code is running, else the only one still waiting on the game.
 * ponytail: two actions waiting at once (a quick tab through two fields whose pages read before writing) can't be
 * told apart without async context (not in Chromium 87); the save then gets its own action, so its row shows no Undo
 * but History still lists it.
 */
const actionForWrite = () => {
    if (current) return current;
    if (open.size === 1) return [...open][0];
    // Not named after the newest click: that click may be another control's (a pick made while this save waited).
    if (open.size > 1) return newAction("", "bulk");
    if (!gestureAction || gestureAction.gesture !== gesture.count) {
        gestureAction = newAction(gesture.label, "bulk", gesture.target);
        gestureAction.gesture = gesture.count;
    }
    return gestureAction;
};

/**
 * Before a write: claim its action (synchronously, while the caller's code is still running) and read the old
 * values and who is in play. Resolves to what the write and finishChange need; never rejects, as a log can't stop a save.
 * `abouts`: what each write says of its value, for History ({ says, thing }: tellPath's `about`, or a press page's thing).
 */
export const startChange = (rawPaths, values = [], abouts = []) => {
    const action = actionForWrite();
    const paths = rawPaths.map((path) => String(path).replace(/^gga\./, ""));
    return (async () => {
        try {
            const reads = await readGgaMany([...paths, "UserInfo[0]"]);
            const activeRead = reads[paths.length];
            const active = activeRead?.ok && typeof activeRead.value === "string" ? activeRead.value : null;
            // A page that writes both copies of the character in play leaves out the one that has the value already.
            // The saved one may still have what an Undo took back, until the game saves: the old value is the live one.
            const savedCopies = paths.flatMap((path, index) => {
                const saved = parseSavedPath(path);
                return saved && saved.name === active ? [{ index, saved }] : [];
            });
            if (savedCopies.length) {
                const lives = await readGgaMany([
                    ...savedCopies.map(({ saved }) => (SAVED_TO_LIVE[saved.field] ?? saved.field) + saved.rest),
                    "UserInfo[0]",
                ]);
                const still = lives.pop()?.value === active;
                savedCopies.forEach(({ index }, i) => {
                    // Another character came into play in between: these are that one's, and the old value is unknown.
                    if (!still) reads[index] = { ok: false };
                    // Only the saved copy has some fields: those keep their own.
                    else if (lives[i]?.ok && lives[i].value !== undefined) reads[index] = lives[i];
                });
            }
            const entries = [];
            for (const [index, path] of paths.entries()) {
                const read = reads[index];
                const saved = parseSavedPath(path);
                const live = !saved && active !== null && (await isLiveCharacterPath(path, active));
                // Without who is in play, a top-level key may be a character's (Money): its old value is kept as
                // unknown, so no Undo puts it back on whoever is in play then.
                const owned = Boolean(saved) || active !== null;
                const { says: own, thing } = abouts[index] ?? {};
                const before = read?.ok ? read.value : undefined;
                const says = saysOf(
                    path,
                    {
                        turn: (paths.length === 1 && action.turn) || (action.turns?.get(thing) ?? null),
                        before: before ?? abouts[index]?.missing,
                        after: values[index],
                    },
                    { picture: action.thing?.picture, ...action.things?.of(thing), ...own }
                );
                entries.push({
                    path,
                    slot: saved ? `${saved.field}${saved.rest}` : (live && savedPlaceOf(path)) || path,
                    hasBefore: Boolean(owned && read?.ok && read.value !== undefined),
                    before: read?.ok ? read.value : undefined,
                    // Read, but the game has nothing there: a write can say what that counts as (`missing`).
                    absent: Boolean(owned && read?.ok && read.value === undefined),
                    character: saved ? saved.name : live ? active : null,
                    live,
                    ...(says && { says }),
                });
            }
            return { action, entries };
        } catch (error) {
            console.warn("[changes] Could not read the old values; Undo won't be offered for this save.", error);
            return {
                action,
                entries: paths.map((path) => ({ path, hasBefore: false, character: null, live: false })),
                // The injector itself didn't answer, so a write after this that can't get there either never left.
                unreachable: !error.status && !error.timedOut,
            };
        }
    })();
};

/** What the running action turns each of the page's things from and to: a Map of ids to [from, to] (All to's steps). */
export const tellTurns = (turns) => {
    if (current) current.turns = turns;
};

// `count` more of the action's values are in the log.
const countLogged = (action, count) => {
    action.entries += count;
    // An action still running is offered when it ends (withAction); one made by a click or key, as it logs.
    if (action.kind !== "row" && !open.has(action)) lastBulkAction.val = { action };
    changesVersion.val++;
    savesLogged++;
};

/**
 * After the game answered: `landed` of the change's values are in the log since the write; the server took out those
 * the game refused or kept differently. An open History reads it again either way.
 */
export const finishChange = ({ action }, landed) => {
    action.landed += landed;
    if (landed) countLogged(action, landed);
    else changesVersion.val++;
};

/** The newest save nobody knows the end of: the action a page's "It may have saved." is about. */
export let lastUnsure = null;
/**
 * The action the newest Undo put back (`{ id, done: true }`), or may have (`done: false`): what a page still says about
 * it ("It may have saved.") is over, and Undo says how that went.
 */
export const lastUndone = van.state(null);

/** After a write nobody knows the end of (`error`): it stays in the log, and its page reads what the game holds now. */
export const keepUnsure = ({ action, entries }, error) => {
    lastUnsure = error.action = action.id;
    action.unsure = true;
    countLogged(action, entries.length);
    // With no way to reach the injector there is nothing to read; the page keeps what it shows.
    if (!error.unreachable) reloadPlace.val = { ...action.place, unsure: true };
};

/**
 * Places whose shown values an undo changed: their page re-reads the game (Pages and the area views listen).
 * `unsure`: no undo, but a save nobody knows the end of; the page that made it says so itself. `after`: how the undone
 * action's stat update went (as ggaMany's), when it has one.
 */
export const reloadPlace = van.state(null);

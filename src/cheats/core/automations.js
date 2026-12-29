/**
 * Automations
 *
 * An automation is work that repeats while its toggle cheat is on, like Sushi Auto Play. Declare it with
 * defineAutomation() in a file in src/cheats/automations/; the build picks up every file there (see
 * rollup.config.mjs), so a new automation is just a new file. Copy automations/_example.js to start.
 *
 * The core owns the loop: it starts one timer per automation when its cheat turns on and clears it when the cheat
 * turns off, reports a tick that throws without stopping it or any other automation, and shows each running
 * automation in the active-cheats list. A mod never runs a timer of its own.
 *
 * It also keeps the last three things each automation did, for this account and until the game is closed: an automation
 * calls logDone() once the game has taken what it did, never for a try the game refused.
 */

import { gga } from "./globals.js";
import { cheatState, tellCheatNews } from "./state.js";

const KEPT = 3;
const SECOND = 1000;
const APART = 30; // ms, about two frames
// Long work (see spec.tick) runs this many milliseconds at a time, with a pause for the game to draw its next frame.
const SLICE = 5;
const PAUSE = 15;
const automations = [];
let running = null; // the automation whose tick, start or stop runs now: logDone() writes for it
const doing = new Map(); // what it did in this go, by its words
let account; // whose log it is: the name of the account's first character

/**
 * Declare an automation.
 *
 * @param {object} spec
 * @param {string} spec.id - The feature it belongs to, e.g. "w7.sushi"; errors are reported under it.
 * @param {string} spec.cheat - The cheat that turns it on and off, e.g. "wide autoboss". When that cheat is a toggle,
 *   the automation follows it (a group's "all on" included). A command with its own answer calls
 *   switchAutomation() instead.
 * @param {string} [spec.label] - Its name on the Automation overview, which lists only the automations with a label.
 * @param {string} [spec.whenOff] - What its overview row says after "Off.", when it can only start in some places.
 * @param {boolean} [spec.startup=true] - false when it can't start at launch: its overview switch then leaves the
 *   startup cheats out.
 * @param {number} spec.interval - Milliseconds between ticks.
 * @param {Function} spec.tick - One step of work. Work long enough to hold up a frame goes in a generator it returns, with
 *   a `yield` at least every millisecond: the core runs it in slices, and the ticks start again once it's done. The game
 *   goes on between two slices, so what the work read may have changed. Switched off, it ends at its last `yield`.
 * @param {Function} spec.status - What the menu shows while it runs.
 * @param {Function} spec.waiting - Why it can't go on by itself now ("Waiting for the vault to close"), or null. Waiting
 *   is normal, not an error.
 * @param {Function} spec.picks - How much is switched on in it: one { what, on, total } per list of switches (countOn in
 *   helpers/automation/engine.js), [] when it has none.
 * @param {Function} [spec.failed] - Why it gave up, or null, for one that remembers a failure itself. A tick that throws
 *   needs none.
 * @param {Function} [spec.start] - Runs when it turns on, before the first tick. Throw to refuse; return the message.
 * @param {Function} [spec.stop] - Runs when it turns off; return the message.
 */
export function defineAutomation(spec) {
    automations.push({ ...spec, timer: null, work: null, error: null, tickFailed: null, did: [] });
}

// A name as the game writes it, for a line: "Bettah_Tools" and "ROID_RAGIN" as "Bettah Tools" and "Roid Ragin".
export function inWords(name) {
    const words = String(name)
        .replace(/(_\(#\))?_?製.*$/, "")
        .replace(/[$_|]+/g, " ")
        .trim();
    if (!/[A-Z]{2}/.test(words) || words !== words.toUpperCase()) return words;
    return words.replace(/\S+/g, (word) =>
        /^(I{1,3}|IV|VI{0,3}|IX|EXP)$/.test(word) ? word : word[0] + word.slice(1).toLowerCase()
    );
}

const capital = (words) => words.charAt(0).toUpperCase() + words.slice(1);

/**
 * Notes something the running automation has done, for the last three it keeps. Call it only once the game has taken it.
 * What one go (a tick) does to the same thing is one line, with the level it ends at or the amounts added up.
 *
 * @param {string} verb - "Bought"
 * @param {string} thing - What, as the game names it ("Bettah_Tools") or in words ("9 traps").
 * @param {object} [how]
 * @param {number} [how.to] - The level it is at now: "Bought Bettah Tools to 48".
 * @param {number} [how.count=1] - How many: "Bought 40 Peanut".
 * @param {string} [how.many] - What more than two different ones in one go are called together: "Bought 5 upgrades". Each is
 *   then a name of the game's, which starts with a capital in its line ("fishy|discount" too).
 */
export function logDone(verb, thing, { to, count = 1, many } = {}) {
    if (!running) return; // a page's button that shares the code: not the automation's doing
    const key = `${verb} ${thing}`;
    const before = doing.get(key)?.count ?? 0;
    doing.delete(key); // the latest goes last
    doing.set(key, { verb, thing: many ? capital(inWords(thing)) : inWords(thing), to, count: before + count, many });
}

const amount = (n) => Number(n).toLocaleString("en-US");
const line = ({ verb, thing, to, count }) => {
    if (to !== undefined) return `${verb} ${thing} to ${amount(to)}`;
    // "Bought 8x 2 Hour Lantern"
    return count > 1 ? `${verb} ${amount(count)}${/^\d/.test(thing) ? "x" : ""} ${thing}` : `${verb} ${thing}`;
};

// Signing in as someone else doesn't reload the game's page, so another account's log goes here.
function checkAccount() {
    const now = gga?.GetPlayersUsernames?.[0];
    if (now === account) return;
    account = now;
    for (const automation of automations) automation.did = [];
}

/** Runs one of the automation's functions, and keeps what it did even when it then throws. */
function run(automation, fn) {
    running = automation;
    try {
        return fn();
    } finally {
        running = null;
        if (doing.size) {
            checkAccount();
            const all = [...doing.values()];
            doing.clear();
            const lines = all.map((one) => {
                const alike = one.many ? all.filter(({ verb, many }) => verb === one.verb && many === one.many) : [];
                return alike.length > 2 ? `${one.verb} ${alike.length} ${one.many}` : line(one);
            });
            const time = Date.now();
            const latest = [...new Set(lines)].reverse().map((what) => ({ what, time }));
            automation.did = [...latest, ...automation.did].slice(0, KEPT);
            // It works again, so an older error is over. One that this same go throws is set after this.
            automation.error = null;
        }
    }
}

function tick(automation) {
    if (automation.work) return; // the last one still goes on
    attempt(automation, () => {
        const work = automation.tick();
        if (typeof work?.next === "function") automation.work = work;
    });
    if (automation.work) goOn(automation, automation.work);
}

/** Runs the next slice of a tick's work, unless the automation was switched off since the last one. */
function goOn(automation, work) {
    if (automation.work !== work) return;
    attempt(automation, () => {
        const end = performance.now() + SLICE;
        // A hidden page draws nothing to hold up, and its timers fire once a second or less: then all of it at once.
        do if (work.next().done) return void (automation.work = null);
        while (document.hidden || performance.now() < end);
    });
    if (automation.work) setTimeout(goOn, PAUSE, automation, work);
}

function attempt(automation, fn) {
    try {
        run(automation, fn);
        automation.tickFailed = null;
    } catch (error) {
        automation.work = null;
        automation.error = automation.tickFailed = error?.message || String(error);
        console.error(`Automation ${automation.id} failed:`, error);
    }
}

/**
 * How long an automation waits before its loop starts, so that it doesn't tick in the same frame as another. Those
 * switched on together (every one of the startup cheats) would otherwise share a frame every second for as long as the
 * game runs. Their intervals are whole seconds, so a place in the second, once free, stays free. The fast ones (under a
 * second) can't have a place of their own and start at once.
 */
function startDelay({ interval }, now) {
    if (interval < SECOND) return 0;
    const taken = automations.filter((other) => other.timer !== null && other.interval >= SECOND);
    let best = { delay: 0, gap: -1 }; // without a place APART from all others, the one furthest from them
    for (let delay = 0; delay < SECOND && best.gap < APART; delay += 10) {
        const gaps = taken.map((other) => Math.abs(((now + delay) % SECOND) - other.place));
        const gap = Math.min(APART, ...gaps.map((ms) => Math.min(ms, SECOND - ms)));
        if (gap > best.gap) best = { delay, gap };
    }
    return best.delay;
}

/**
 * Starts the loop at its place in the second. A busy game (loading, building the menu) fires every start it held up at
 * once, and loops started then would tick together for good: a late one waits for its place to come round again. Only a
 * few times, since a hidden page's timers are always late. Switching off clears the wait like the loop: timeouts and
 * intervals share their ids.
 */
function startLoop(automation) {
    const start = (now) => {
        automation.place = now % SECOND;
        automation.timer = setInterval(() => tick(automation), automation.interval);
    };
    const wait = (due, tries) => {
        automation.timer = setTimeout(
            () => {
                const now = Math.round(performance.now());
                const late = now - due;
                if (late <= APART / 2 || tries === 1) start(now);
                else wait(due + Math.ceil(late / SECOND) * SECOND, tries - 1);
            },
            due - Math.round(performance.now())
        );
    };
    const now = Math.round(performance.now());
    const delay = startDelay(automation, now);
    if (!delay) return start(now);
    automation.place = (now + delay) % SECOND;
    wait(now + delay, 5);
}

/**
 * Tells the injector that an automation went on or off, wherever that was done: a button in the game, a page, a
 * command. It hears the game's console (src/modules/game/cheatInjection.js), with the menu on or off, and sends the
 * new lists to the console window and every open menu.
 */
const tellSwitched = ({ id, timer }) => {
    console.log("[Automations] switched", id, timer === null ? "off" : "on");
    tellCheatNews();
};

/**
 * Turn an automation on or off, or flip it when `on` is undefined.
 * @returns {{ok: boolean, message: string}}
 */
export function switchAutomation(id, on) {
    const automation = automations.find((candidate) => candidate.id === id);
    const isOn = automation.timer !== null;
    on ??= !isOn;
    if (on === isOn) return { ok: true, message: `${id} is already ${on ? "on" : "off"}.` };
    try {
        if (!on) {
            clearInterval(automation.timer);
            automation.timer = automation.work = null;
            tellSwitched(automation);
            return { ok: true, message: run(automation, () => automation.stop?.()) ?? `Stopped ${id}.` };
        }
        const message = run(automation, () => automation.start?.()) ?? `Started ${id}.`;
        automation.error = automation.tickFailed = null;
        startLoop(automation);
        tellSwitched(automation);
        return { ok: true, message };
    } catch (error) {
        return { ok: false, message: error?.message || String(error) };
    }
}

/**
 * Start or stop the automations whose cheat is a toggle so they match it. runCheat calls this after every cheat.
 * @returns {{ok: false, message: string} | undefined} Why an automation refused to start; its toggle is turned back off.
 */
export function followToggles() {
    let refused;
    for (const automation of automations) {
        const words = automation.cheat.split(" ");
        const name = words.pop();
        const parent = words.reduce((obj, key) => obj?.[key], cheatState);
        if (typeof parent?.[name] !== "boolean" || parent[name] === (automation.timer !== null)) continue;
        const result = switchAutomation(automation.id, parent[name]);
        if (result.ok) continue;
        parent[name] = false;
        refused ??= result;
    }
    return refused;
}

/** The cheat states with every automation's on/off at its cheat, so the active-cheats list shows running ones. */
export function withAutomations(states) {
    const view = { ...states };
    for (const automation of automations) {
        const words = automation.cheat.split(" ");
        const name = words.pop();
        let parent = view;
        for (const key of words) parent = parent[key] = { ...parent[key] };
        parent[name] = automation.timer !== null;
    }
    return view;
}

// What a part of the list says, or null when the game isn't there to ask.
function ask(part) {
    try {
        return part?.() ?? null;
    } catch {
        return null;
    }
}

/**
 * Every automation, with its status while it runs and the last error a tick threw. Also: the last three things it did,
 * newest first; why it is waiting (normal) or has failed (now, while `error` stays until it does something again or is
 * switched on again), both null otherwise; and how much is switched on in it, null until the game can say.
 * @returns {{id: string, cheat: string, label?: string, whenOff?: string, startup: boolean, on: boolean,
 *   error: string|null, status: any, did: {what: string, time: number}[], waiting: string|null, failed: string|null,
 *   picks: {what: string, on: number, total: number}[]|null}[]}
 */
export function getAutomations() {
    checkAccount();
    return automations.map((automation) => {
        const on = automation.timer !== null;
        let status = null;
        try {
            if (on) status = automation.status();
        } catch (error) {
            status = `Status failed: ${error?.message || error}`;
        }
        const { id, cheat, label, whenOff, startup = true, error, did } = automation;
        const waiting = on ? ask(automation.waiting) : null;
        const failed = on ? (automation.tickFailed ?? ask(automation.failed)) : null;
        return {
            id,
            cheat,
            label,
            whenOff,
            startup,
            on,
            error,
            status,
            did,
            waiting,
            failed,
            picks: ask(automation.picks),
        };
    });
}

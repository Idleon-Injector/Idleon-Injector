/**
 * Jelly auto-play: plays the Jelly Operator's operations as a player clicks through them, with the layout that is in
 * the dish. While there are operations left it opens the menu (MenuType2 108) once no other menu has been open for a
 * few seconds, and for each operation:
 * - plans it (helpers/jellyPlan.js): the upgrades to buy first and the fever, for the fewest operations to a win;
 * - buys those with Bloodcells on the Upgrade tab, picks the fever, and presses Start. Only switched-on upgrades are
 *   bought, each up to its stop-at: cheatConfig.automation.jelly, one { id: "18", on, stopAt } per upgrade;
 * - presses Steroid right away, and once out of time uses Revival Shots on the cores the planner keeps them for, the
 *   strongest first.
 * With none left it closes the menu it opened. The daily reset brings more.
 *
 * Every press runs the menu's own click handler (ActorEvents_741 _event_15) with autoplay's mouse, so the game takes the
 * Bloodcells and the operation itself; the real mouse is untouched.
 *
 * The menu a player opened is theirs: it waits until that is closed. Closing autoplay's menu pauses it for a minute; an
 * operation cut off that way goes on when it opens again.
 *
 * _GenINFO: [212] the tab (0 Jelly, 1 Upgrade), [215] the first upgrade shown and [217] the last it can be, [221] 1
 * while an operation is on, [222] seconds left, [223] dead slots, [237] 1 once the steroid is used, [239] revives left.
 */

import { logDone } from "../../core/automations.js";
import { cList, events, gga } from "../../core/globals.js";
import { cheatConfig, cheatState } from "../../core/state.js";
import { jellyState } from "../jelly.js";
import { cellsOf, coresToRevive, planOperations } from "../jellyPlan.js";
import { countOn, inMap, notate } from "./engine.js";
import { withMouse } from "./summoningAutoplay.js";

export const TICK = 150; // ms

const MENU = 108;
const ATTACKS_BAR = 6; // MenuType: the attack bar, which no menu needs closed
const QUIET = 5000; // ms without a menu before it opens its own
const CLOSED_BY_PLAYER = 60000; // ms it stays away after the player closes it
const SETTLE = 1500; // ms the menu and a finished operation's animations take before the next press
const BETWEEN = 4000;
const BUYS_A_TICK = 10;

const screen = () => gga.PixelHelperActor[27].behaviors.getBehavior("ActorEvents_741");
const operationsLeft = () => Number(gga.Research[7][10]);
const boss = () => Number(gga.Research[7][9]);
const blood = () => Number(gga.Research[7][11]);
const levelOf = (id) => Number(gga.Research[17][id]);

let phase; // "waiting" (for its turn to open), "opening", "planning", "buying", "starting" or "playing"
let mine; // the open menu is autoplay's
let menuType; // the MenuType to put back on closing
let readyAt; // no press before this time
let plan; // the operation about to start: { buy, fever, wins }
let resume; // the planner's next step
let revive; // the cores to revive in this operation, the strongest first; null until worked out
let run = 0; // tells a plan begun before a restart or a closed menu from the current one
let before; // { boss, blood, operations } as the operation started
let tally; // { played, won, blood }
let finished; // the last obstruction is beaten: winning again costs nothing, so it would go on for ever
let note;

const press = (s, x, y) => withMouse(x, y, () => events(741).prototype._event_15.call(s));
const tab = (s, n) => Number(s._GenINFO[212]) !== n && press(s, 915, 33 + 47 * n);
const later = (ms) => (readyAt = Date.now() + ms);

export function startJelly() {
    run++;
    plan = resume = revive = before = note = null;
    finished = false;
    menuType = 0;
    tally = { played: 0, won: 0, blood: 0 };
    // Switched on with the menu open: it plays there.
    mine = inMap() && gga.MenuType2 === MENU;
    phase = mine ? "opening" : "waiting";
    readyAt = 0;
}

export function stopJelly() {
    run++;
    resume = null;
}

const nothingToPlay = () => {
    if (finished) return "Every obstruction is beaten";
    if (operationsLeft() < 1) return "Out of operations until the daily reset";
    if (!gga.Research[14].some((type) => Number(type) >= 0)) return "Put cells in the dish first";
    return null;
};

function close() {
    gga.MenuType2 = 0;
    gga.MenuType = menuType;
    mine = false;
    phase = "waiting";
    later(QUIET);
}

/** The game's state with only what the player lets it buy: a switched-off upgrade is shut, a stop-at is its max. */
function plannable() {
    const settings = new Map(cheatConfig.automation.jelly.map((entry) => [String(entry.id), entry]));
    const state = jellyState();
    const upgrades = state.upgrades.map((upgrade) => {
        const { on = false, stopAt = null } = settings.get(String(upgrade.id)) ?? {};
        const max = stopAt === null ? upgrade.max : Math.min(upgrade.max ?? Infinity, Math.floor(stopAt));
        return { ...upgrade, open: upgrade.open && on, max };
    });
    return { ...state, upgrades };
}

/** Plans in steps, one a tick, so no frame waits for the whole of it. */
function startPlanning() {
    const own = ++run;
    phase = "planning";
    const state = plannable();
    const pause = () => new Promise((next) => (resume = next));
    planOperations(state, cellsOf(state), { pause }).then(
        ({ steps, wins }) => {
            if (own !== run) return;
            const [{ buy, fever }] = steps;
            const order = state.upgrades.map(({ id }) => id);
            plan = {
                fever,
                buy: buy.map(({ id, to }) => ({ id, to, place: order.indexOf(id) })),
                wins: wins ? steps.length : null,
            };
            phase = "buying";
        },
        (error) => {
            if (own !== run) return;
            console.error("Jelly auto-play couldn't plan:", error);
            note = `Couldn't plan: ${error.message}`;
            phase = "opening";
            later(CLOSED_BY_PLAYER);
        }
    );
}

function buy(s) {
    const G = s._GenINFO;
    for (let i = 0; i < BUYS_A_TICK; i++) {
        const next = plan.buy[0];
        if (!next) {
            tab(s, 0);
            phase = "starting";
            later(SETTLE);
            return;
        }
        const level = levelOf(next.id);
        if (level < next.to) {
            tab(s, 1);
            // The very same button spends an Op Doubler in this mode.
            if (Number(G[244]) === 1) {
                note = "Turn off Op Doubler mode to resume buying with Bloodcells";
                return;
            }
            const top = Math.min(next.place, Number(G[217]));
            G[215] = top; // scrolled to it, for this press; the menu works its scroll out again every frame
            press(s, 778, 88 + 67 * (next.place - top));
        }
        // Bought up to the plan, or the game refused it: on to the next.
        if (level >= next.to || levelOf(next.id) === level) plan.buy.shift();
    }
}

function start(s) {
    const fever = Number(gga.Research[7][13]);
    if (plan.fever >= 0 && fever !== plan.fever) {
        press(s, fever > plan.fever ? 885 : 948, 242);
        if (Number(gga.Research[7][13]) !== fever) return; // one step a tick
    }
    before = { boss: boss(), blood: blood(), operations: operationsLeft() };
    press(s, 500, 442);
    if (Number(s._GenINFO[221]) !== 1) {
        note = "The game didn't start the operation; trying again in a minute";
        phase = "opening";
        later(CLOSED_BY_PLAYER);
        return;
    }
    phase = "playing";
}

function play(s) {
    const G = s._GenINFO;
    if (Number(G[221]) === 1) {
        if (Number(G[237]) === 0) press(s, 915, 355);
        if (Number(G[222]) < 0 && Number(G[239]) > 0) {
            revive ??= coresToRevive(jellyState());
            const core = revive.find((slot) => Number(G[223][slot]) === 1);
            if (core !== undefined) press(s, 188 + 37 * (core % 18), 79 + 37 * Math.floor(core / 18));
        }
        return;
    }
    revive = null;
    if (before) {
        // The last obstruction stays up when it is beaten: there the operation given back is the sign. Anywhere else more
        // operations than before only mean that the daily reset came while it played.
        const last = before.boss >= cList.Research[45].length - 1;
        const won = boss() > before.boss || (last && operationsLeft() >= before.operations);
        tally.played++;
        if (won) tally.won++;
        tally.blood += Math.max(0, blood() - before.blood);
        finished = won && boss() === before.boss;
        logDone(won ? "Beat" : "Played", won ? "an obstruction" : "an operation");
        before = null;
    }
    phase = "opening";
    later(BETWEEN);
}

export function runJelly() {
    if (!inMap()) {
        if (mine) startAgain();
        return;
    }
    const open = gga.MenuType2 === MENU;
    if (mine && !open) {
        // The player closed it or opened another menu.
        startAgain();
        later(CLOSED_BY_PLAYER);
        return;
    }
    if (!mine) {
        const free = gga.MenuType2 === 0 && [0, ATTACKS_BAR].includes(gga.MenuType);
        if (!free) {
            readyAt = Math.max(readyAt, Date.now() + QUIET);
            return;
        }
        if (Date.now() < readyAt || nothingToPlay()) return;
        menuType = gga.MenuType;
        gga.MenuType = 0;
        gga.MenuType2 = MENU;
        mine = true;
        phase = "opening";
        later(SETTLE);
        return;
    }

    const s = screen();
    if (phase === "planning") {
        const next = resume;
        resume = null;
        next?.();
        return;
    }
    if (phase === "playing") return play(s);
    if (Date.now() < readyAt || s._UIinventory17On[87] !== 1) return;
    note = null;
    if (phase === "opening") {
        if (Number(s._GenINFO[221]) === 1) phase = "playing";
        else if (nothingToPlay()) close();
        else startPlanning();
    } else if (phase === "buying") buy(s);
    else if (phase === "starting") start(s);
}

function startAgain() {
    run++;
    plan = resume = null;
    mine = false;
    phase = "waiting";
}

const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function jellyWaiting() {
    if (!inMap()) return "Waiting for a character to be in game";
    if (mine) return note;
    const why = nothingToPlay();
    if (why) return why;
    if (gga.MenuType2 === MENU) return "Paused while you have the Jelly Operator open";
    if (gga.MenuType2 !== 0 || ![0, ATTACKS_BAR].includes(gga.MenuType)) return "Waiting for your menu to close";
    return null;
}

export function jellyStatus() {
    const done = tally.played
        ? `; ${tally.won} won of ${tally.played} played, ${notate(tally.blood)} Bloodcells earned`
        : "";
    const wait = jellyWaiting();
    if (wait) return inMap() && !mine && wait === nothingToPlay() ? wait + done : wait;
    if (!mine) {
        return `Opens the Jelly Operator in ${Math.max(0, Math.ceil((readyAt - Date.now()) / 1000))}s`;
    }
    if (phase === "playing") return `Playing, ${count(operationsLeft(), "operation")} left${done}`;
    if (phase === "planning") return "Planning the next operation";
    if (phase === "buying") return "Buying upgrades";
    if (phase === "starting")
        return plan.wins ? `Starting; ${count(plan.wins, "operation")} to a win` : "Starting; earning Bloodcells";
    return `Getting the next operation ready${done}`;
}

// The Rift Guy's upgrade is a joke: its max is 0, and the game never gives it a level.
const buyable = ({ max }) => max !== 0;

export const jellyPicks = () => {
    const ids = cList.Research[44]
        .map(Number)
        .filter((id) => cList.JellyUPG[id] && Number(cList.JellyUPG[id][1]) !== 0);
    return [countOn("upgrade", ids, cheatConfig.automation.jelly)];
};

/** For Automation > Jelly Operator: the status, what there is to spend and every upgrade in the shelf's order. */
export function getAutomationJelly() {
    const { blood: bloodcells, operations, upgrades } = jellyState();
    const jelly = (name, place) => Number(events(189)._customBlock_JellyOperation(name, place, 0));
    return {
        status: cheatState.automation.jelly ? jellyStatus() : "Off",
        blood: bloodcells,
        operations,
        upgrades: upgrades
            .map((upgrade, place) => {
                const prior = upgrades[place - 1];
                // The game sells one only after the one before it on the shelf has a level.
                const after = prior && prior.level < 1 && upgrade.level < 1 ? prior.name : null;
                return {
                    id: upgrade.id,
                    name: upgrade.name,
                    text: String(cList.JellyUPG[upgrade.id][5] ?? ""),
                    each: upgrade.each,
                    level: upgrade.level,
                    max: upgrade.max,
                    cost: upgrade.cost,
                    unlocked: upgrade.open && !after,
                    unlockAt: upgrade.open ? { after } : { research: jelly("UpgLvREQ", place) },
                };
            })
            .filter(buyable),
    };
}

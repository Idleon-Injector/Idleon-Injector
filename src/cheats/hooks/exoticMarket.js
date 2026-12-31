/**
 * ActorEvents_623 hooks: marks and level goals on the Exotic Market's cards
 *
 * Over each card's crop, a box to mark its upgrade for the Farming automation, which then buys it by itself
 * (helpers/automation/exotic.js), and once marked its level goal. A press on the goal types a new one: Enter or a press
 * anywhere else keeps it, Escape doesn't, and an empty one is no limit. Marking an upgrade asks for its goal at once.
 * Marks never start the automation: while Farming is off, the goals say so. Beside them, in how many weeks the upgrade is
 * on offer again after this one.
 *
 * The marks are cheatConfig.automation.farmingExotic, as the injector's own page saves them. The injector hears of a
 * change here through the console line below and writes it to the config file (src/modules/game/cheatInjection.js).
 *
 * Early hooks: the market's actor exists before setup. _event_7 draws the market each frame, _event_5 is its click.
 */

import { behavior, gga } from "../core/globals.js";
import { defineHook } from "../core/hooks.js";
import { cheatConfig, cheatState } from "../core/state.js";
import { levelOf, pickOf, weeksUntil } from "../helpers/automation/exotic.js";
import { comma } from "../helpers/automation/engine.js";
import { hovered } from "../helpers/gameButton.js";

const CLASS = "scripts.ActorEvents_623";
const SLOTS = 8;
const [TOP, HEIGHT] = [247, 16];
const MARK = { x: 94, width: 16 };
const GOAL = { x: 113, width: 86 };
const NEXT = { x: 202, width: 73 };
const FONT = 472;
const DIGITS = 9;
const TICK = [[3, 7], [5, 9], [7, 7], [9, 5], [11, 3]]; // prettier-ignore

// The Steam game is in a frame of the page this runs in, and the keys go to the one with the focus.
const pages = () => [document, ...[...document.querySelectorAll("#app iframe")].map((frame) => frame.contentDocument)];
const listen = (on) => {
    for (const page of pages().filter(Boolean))
        for (const type of ["keydown", "keyup", "keypress"])
            page.defaultView[on ? "addEventListener" : "removeEventListener"](type, onKey, true);
};

let typing = null; // the goal being typed: { row, text, fresh }; fresh: the next digit replaces the text

const marketOpen = (screen) =>
    gga !== null &&
    screen.wrapper.enabled &&
    gga.MenuType2 === 55 &&
    screen._UIinventory14On[30] === 1 &&
    screen._GenINFO[57] === 3 &&
    screen._GenINFO[182] === 0; // 1: the list of every upgrade
const place = (slot) => ({ dx: 196 * (slot % 4), y: TOP + 155 * Math.floor(slot / 4) });
const over = (box, slot) => hovered(box.x + place(slot).dx, place(slot).y, box.width, HEIGHT);

/** Saves a change to an upgrade's mark, for the automation now and for the injector to write to its file. */
function save(row, change) {
    const picks = cheatConfig.automation.farmingExotic;
    const next = { id: String(row), ...pickOf(row), ...change };
    if (next.stopAt === null) delete next.stopAt;
    cheatConfig.automation.farmingExotic = [...picks.filter(({ id }) => Number(id) !== row), next];
    console.log("[Cheats] setting", "farmingExotic", JSON.stringify(cheatConfig.automation.farmingExotic));
}

function stopTyping(keep) {
    if (!typing) return;
    const { row, text } = typing;
    typing = null;
    listen(false);
    if (keep) save(row, { stopAt: Number(text) || null });
}

/** The keys while a goal is typed. None reaches the game, where digits and letters are shortcuts. */
function onKey(event) {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.type === "keyup" || event.type === "keypress") return;
    if (event.key === "Enter" || event.key === "Tab") return stopTyping(true);
    if (event.key === "Escape") return stopTyping(false);
    if (event.key === "Backspace") typing.text = typing.fresh ? "" : typing.text.slice(0, -1);
    else if (/^\d$/.test(event.key)) typing.text = ((typing.fresh ? "" : typing.text) + event.key).slice(0, DIGITS);
    else return;
    typing.fresh = false;
}

function type(row) {
    typing = { row, text: String(pickOf(row).stopAt ?? ""), fresh: true };
    listen(true);
}

function goalText(row) {
    if (typing?.row === row) {
        const shown = typing.text && comma(Number(typing.text));
        return typing.fresh || Date.now() % 1000 < 500 ? `${shown}_` : shown;
    }
    const goal = pickOf(row).stopAt;
    const text = goal ? `To ${comma(goal)}` : "No limit";
    // It takes turns with the goal: both don't fit.
    return cheatState.automation.farming !== true && Date.now() % 4000 < 1500 ? "Farming off" : text;
}

function box(g, x, y, width, edge) {
    g.fillColor = edge;
    g.fillRect(x, y, width, HEIGHT);
    g.fillColor = 0x1b2524;
    g.fillRect(x + 1, y + 1, width - 2, HEIGHT - 2);
}

defineHook({ id: "w6.exoticmarket", early: CLASS, method: "_event_7" }, function (base, g) {
    if (!marketOpen(this)) {
        stopTyping(true);
        return base;
    }
    const [alpha, colour] = [g.alpha, g.fillColor];
    g.setFont(behavior.getFont(FONT));
    g.alpha = 1;
    for (let slot = 0; slot < SLOTS; slot++) {
        const row = Number(this._GenINFO[181][slot]);
        const { dx, y } = place(slot);
        const marked = pickOf(row)?.on === true;
        const weeks = weeksUntil(row);
        if (weeks !== null) {
            box(g, NEXT.x + dx, y, NEXT.width, 0x5d6b67);
            g.drawString(`Next ${weeks}w`, NEXT.x + dx + 5, y + 2);
        }
        box(g, MARK.x + dx, y, MARK.width, marked || over(MARK, slot) ? 0xa5cf6a : 0xffffff);
        if (!marked) {
            g.drawString("Auto buy", GOAL.x + dx, y + 2);
            continue;
        }
        g.fillColor = 0xa5cf6a;
        for (const [px, py] of TICK) g.fillRect(MARK.x + dx + px, y + py, 2, 3);
        const own = typing?.row === row;
        box(g, GOAL.x + dx, y, GOAL.width, own ? 0xffffff : over(GOAL, slot) ? 0xa5cf6a : 0x5d6b67);
        g.drawString(goalText(row), GOAL.x + dx + 5, y + 2);
    }
    [g.alpha, g.fillColor] = [alpha, colour];
    return base;
});

defineHook({ id: "w6.exoticmarket", early: CLASS, method: "_event_5" }, function (base) {
    stopTyping(true); // a press anywhere keeps what was typed
    if (!marketOpen(this)) return base;
    for (let slot = 0; slot < SLOTS; slot++) {
        const row = Number(this._GenINFO[181][slot]);
        const pick = pickOf(row);
        if (over(MARK, slot)) {
            // Its goal starts at the next full thousand.
            const stopAt = pick?.stopAt ?? (Math.floor(levelOf(row) / 1000) + 1) * 1000;
            save(row, pick?.on ? { on: false } : { on: true, stopAt });
            if (!pick?.on) type(row);
        } else if (pick?.on && over(GOAL, slot)) type(row);
    }
    return base;
});

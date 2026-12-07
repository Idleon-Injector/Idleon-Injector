/**
 * W5 Hole, the Fountain cavern: switched-on upgrades of its three waters are bought with the Fountain's coins, each
 * coin saving and buying on its own by the shared rule (masterclass.js), and every full coin stack is claimed. The
 * water bars fill and turn into coins by themselves; a coin lands on a stack, and once every stack is full new coins
 * are only partly kept, so a full stack is claimed and a partial one is left to grow (a bigger stack pays more per
 * coin). It waits while the Fountain is on screen (the character is in its cavern), so nothing changes under the
 * player's cursor and its stacks never show coins that are gone.
 *
 * Upgrade id = 20 * water + n is cList.HoleFountUPG[water][n]: [0] name, [1] the upgrade that unlocks it, [3] its coin
 * (Holes[9][30 + coin]), [7] its line. Its level is Holes[31][water][n]. Stack s is Holes[29][s] (a coin per entry),
 * Holes[34][s] its royal crown, Holes[30][coin] the lucky coins. Both buttons sit inline in the cavern's events
 * (_customEvent_CavernStuffz3 "Y" and "e"), so their steps are copied here, minus the art they draw.
 * Settings: cheatConfig.automation.fountain, one { id, on, stopAt, save } per upgrade, and fountainSaving.
 */

import { behavior, cList, events, gga } from "../../core/globals.js";
import { cheatConfig } from "../../core/state.js";
import { inMap } from "./engine.js";
import { bonusPart, masterclass } from "./masterclass.js";

const FOUNTAIN = 15; // the Fountain's cavern (Holes[0][character] while the character is in it)
const HOLE_MAP = 216;
const PER_WATER = 20;
const COINS = ["bronze", "silver", "gold", "dollar", "credit", "treasury", "moolah", "shilling", "greane"];

const holes = (...args) => events(579)._customBlock_Holes(...args);
const holes2 = (...args) => events(579)._customBlock_Holes2(...args);
const split = (id) => [Math.floor(id / PER_WATER), id % PER_WATER];
const row = (id) => cList.HoleFountUPG[Math.floor(id / PER_WATER)][id % PER_WATER];
const level = (id) => Number(gga.Holes[31][Math.floor(id / PER_WATER)][id % PER_WATER]);
const cost = (id) => holes2("Cost_FountainUPG", ...split(id));
// What is held of resource i; the Fountain's coins (30 on) aren't in an account's list until the game first adds some,
// and the game reads a missing one as 0.
const held = (i) => Number(gga.Holes[9][i] ?? 0);

let bought = 0; // levels bought since the automation turned on
let claimed = 0; // full stacks claimed since then

// The Fountain is cavern 15, owned once the explorer villager has opened 16 caverns.
const unlocked = () => holes("CavernsOwned", 0, 0) > FOUNTAIN;

/**
 * The upgrades the Fountain lets a click buy: its water is one the Change Water button reaches, and the game's own
 * unlock (its parent upgrade at level 10, or 1 for two of them).
 */
function open(id) {
    const [water, n] = split(id);
    return (
        unlocked() && water <= holes2("Fountain_WatersOwned", 0, 0) && holes2("Fountain_UpgUnlocked", water, n) === 1
    );
}

function paused() {
    if (!unlocked()) return "The Fountain isn't unlocked yet";
    const character = gga.GetPlayersUsernames.indexOf(gga.UserInfo[0]);
    if (gga.CurrentMap === HOLE_MAP && Number(gga.Holes[0][character]) === FOUNTAIN)
        return "Paused while the Fountain is open";
    return null;
}

/** The buy button: the same check, the coins, the level, and the game's recount of the cached bonuses. */
function buy(id) {
    const [water, n] = split(id);
    const coin = 30 + Number(row(id)[3]);
    const price = cost(id);
    if (!(open(id) && held(coin) >= price)) return false;
    gga.Holes[9][coin] = held(coin) - price;
    gga.Holes[31][water][n] = Math.round(level(id) + 1);
    holes2("Fountain_BonTOT", -1, 0);
    bought++;
    return true;
}

/**
 * A click on stack s: each coin pays its value, more per coin the taller the stack and again if the stack is royal,
 * and may turn up a lucky coin of its type; then the stack and its crown are gone.
 */
function claim(s) {
    const stack = gga.Holes[29][s].map(Number);
    const tall = 1 + (stack.length * holes("B_UPG", 95, 10)) / 100;
    const royal = Number(gga.Holes[34][s]) >= 1;
    for (const coin of stack) {
        const value = holes2("Fount_CurrencyTotValue", coin, 0) * tall;
        gga.Holes[9][30 + coin] = held(30 + coin) + value;
        if (royal)
            gga.Holes[9][30 + coin] = held(30 + coin) + Math.max(1, holes2("Fount_RoyalMulti", 0, 0) - 1) * value;
        if (behavior.randomFloat() < holes2("Fount_LuckyCoinChance", coin, 0))
            gga.Holes[30][coin] = Math.round(Number(gga.Holes[30][coin]) + 1);
    }
    gga.Holes[34][s] = 0;
    gga.Holes[29][s] = [];
    claimed++;
}

/** The stacks the Fountain has, and how many coins fill one. */
const stacks = () => ({ spaces: holes2("SpacesOwned", 0, 0), size: holes2("MaxStackSize", 0, 0) });

// A line of the game's with its { or } filled in, kept short: sentences that need the Fountain's other numbers ($, #,
// ^) are left out, and so are the later ones without a number (Yellow Water's "Tap the Change Water button..."), so a
// row whose only number is one of those shows its first plain sentence.
function bonus(id) {
    const line = String(row(id)[7]);
    const part = line.split("_@_").find((piece) => /[{}]/.test(piece)) ?? line.split("_@_")[0];
    const plain = part
        .split(/(?<=[.!])_/)
        .filter((sentence, i) => !/[$#^]/.test(sentence) && (i === 0 || /[{}]/.test(sentence)))
        .join("_");
    return /[{}]/.test(plain) ? bonusPart(plain, holes2("Fountain_BonTOT", ...split(id))) : plain.replace(/_/g, " ");
}

/** What keeps a locked upgrade locked: the cavern, the water (its unlock upgrade) or its parent upgrade's level. */
function lock(id) {
    const [water, n] = split(id);
    if (!unlocked()) return { cavern: true };
    if (water > holes2("Fountain_WatersOwned", 0, 0)) return { name: cList.HoleFountUPG[water - 1][0][0], level: 1 };
    const parent = Number(row(id)[1]);
    return { name: cList.HoleFountUPG[water][parent][0], level: water === 0 && (n === 14 || n === 2) ? 1 : 10 };
}

export const fountain = masterclass({
    key: "fountain",
    currencies: COINS,
    upgrades: () => cList.HoleFountUPG.flatMap((list, water) => list.map((_, n) => PER_WATER * water + n)),
    name: (id) => row(id)[0],
    level,
    // The Fountain sets no max level; a stop-at is the only limit.
    max: () => Infinity,
    cost,
    currency: (id) => Number(row(id)[3]),
    owned: (coin) => held(30 + coin),
    open,
    buy,
    bonus,
    paused,
    extra: (id) => ({ water: Math.floor(id / PER_WATER), ...(open(id) ? {} : { lock: lock(id) }) }),
});

export const startFountain = () => {
    bought = 0;
    claimed = 0;
};

/** One tick: claim every full stack, then buy with what that brought. */
export function runFountain() {
    if (!inMap() || paused()) return;
    const { spaces, size } = stacks();
    for (let s = 0; s < spaces; s++) if (gga.Holes[29][s].length >= size) claim(s);
    fountain.run();
}

export function fountainStatus() {
    if (!inMap()) return "Waiting for a character to be in game";
    const reason = paused();
    if (reason) return reason;
    const on = cheatConfig.automation.fountain.filter((entry) => entry.on).length;
    const buying = on ? `Buying ${on === 1 ? "1 upgrade" : `${on} upgrades`}` : "No upgrade is switched on";
    const done = [
        bought && (bought === 1 ? "1 level bought" : `${bought} levels bought`),
        claimed && (claimed === 1 ? "1 full stack claimed" : `${claimed} full stacks claimed`),
    ].filter(Boolean);
    return done.length ? `${buying}; ${done.join(", ")} since it started` : buying;
}

/** For Automation › Fountain: why it waits, the coins (held, what each saves for), the stacks and every upgrade. */
export function getAutomationFountain() {
    const { spaces, size } = stacks();
    return {
        waiting: paused(),
        ...fountain.read(),
        stacks: {
            full: gga.Holes[29].slice(0, spaces).filter((stack) => stack.length >= size).length,
            spaces,
            size,
        },
    };
}

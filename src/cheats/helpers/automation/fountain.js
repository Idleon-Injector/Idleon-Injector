/**
 * W5 Hole, the Fountain cavern: switched-on upgrades of its three waters are bought with the Fountain's coins, each
 * coin saving and buying on its own by the shared rule (masterclass.js) with its own saving %, and every full coin
 * stack is claimed. The water bars fill and turn into coins by themselves; a coin lands on a stack, and once every
 * stack is full new coins are only partly kept, so a full stack is claimed and a partial one is left to grow (a bigger
 * stack pays more per coin). It waits while the Fountain's menu is open, so nothing changes under the player's cursor.
 *
 * Upgrade id = 20 * water + n is cList.HoleFountUPG[water][n]: [0] name, [1] the upgrade that unlocks it, [3] its coin
 * (Holes[9][30 + coin]), [7] its line. Its level is Holes[31][water][n]. Stack s is Holes[29][s] (a coin per entry),
 * Holes[34][s] its royal crown, Holes[30][coin] the lucky coins. Both buttons sit inline in the cavern's events
 * (_customEvent_CavernStuffz3 "Y" and "e"). In the Fountain's cavern a stack is claimed through "e", so its coins leave
 * the screen as a click's do; elsewhere, and for buys, their steps are copied here, minus the art they draw.
 * Settings: cheatConfig.automation.fountain, one { id, on, stopAt, save } per upgrade, and fountainSaving, one % per
 * coin.
 */

import { logDone } from "../../core/automations.js";
import { behavior, cList, events, gga } from "../../core/globals.js";
import { cheatConfig } from "../../core/state.js";
import { inMap } from "./engine.js";
import { masterclass } from "./masterclass.js";

const FOUNTAIN = 15; // the Fountain's cavern (Holes[0][character] while the character is in it)
const HOLE_MAP = 216;
const CAVERN_MENU = 69; // MenuType2 while a cavern's menu is open
const EXTRA_SPACE = 10;
const PER_WATER = 20;
const COINS = ["bronze", "silver", "gold", "dollar", "credit", "treasury", "moolah", "shilling", "greane"];

const holes = (...args) => events(579)._customBlock_Holes(...args);
const holes2 = (...args) => events(579)._customBlock_Holes2(...args);
// The cavern menus' behavior; its events read _TRIGGEREDtext ("e3": stack 3's click, "d": draw the stacks).
const cavern = (text) => {
    const menu = gga.PixelHelperActor[25].behaviors.getBehavior("ActorEvents_670");
    menu._TRIGGEREDtext = text;
    menu._customEvent_CavernStuffz3();
};
const split = (id) => [Math.floor(id / PER_WATER), id % PER_WATER];
const row = (id) => cList.HoleFountUPG[Math.floor(id / PER_WATER)][id % PER_WATER];
const level = (id) => Number(gga.Holes[31][Math.floor(id / PER_WATER)][id % PER_WATER]);
const cost = (id) => holes2("Cost_FountainUPG", ...split(id));
// What is held of resource i; the Fountain's coins (30 on) aren't in an account's list until the game first adds some,
// and the game reads a missing one as 0.
const held = (i) => Number(gga.Holes[9][i] ?? 0);

let bought = 0; // levels bought since the automation turned on
let claimed = 0; // full stacks claimed since then
let losing = []; // the coins whose full stacks are left, last tick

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

// The character stands in the Fountain's cavern, where its stacks are drawn.
const inFountain = () =>
    gga.CurrentMap === HOLE_MAP && Number(gga.Holes[0][gga.GetPlayersUsernames.indexOf(gga.UserInfo[0])]) === FOUNTAIN;

function paused() {
    if (!unlocked()) return "The Fountain isn't unlocked yet";
    if (inFountain() && gga.MenuType2 === CAVERN_MENU) return "Paused while the Fountain is open";
    return null;
}

/**
 * The buy button: the same check, the coins, the level, and the game's recount of the cached bonuses. Extra Space draws
 * its new stack on the Hole's map, as the button does.
 */
function buy(id) {
    const [water, n] = split(id);
    const coin = 30 + Number(row(id)[3]);
    const price = cost(id);
    if (!(open(id) && held(coin) >= price)) return false;
    gga.Holes[9][coin] = held(coin) - price;
    gga.Holes[31][water][n] = Math.round(level(id) + 1);
    holes2("Fountain_BonTOT", -1, 0);
    if (id === EXTRA_SPACE && gga.CurrentMap === HOLE_MAP) cavern("d");
    bought++;
    return true;
}

/**
 * A click on stack s: each coin pays its value, more per coin the taller the stack and again if the stack is royal,
 * and may turn up a lucky coin of its type; then the stack and its crown are gone.
 * @returns {boolean} whether it was claimed: a click in the cavern can be refused
 */
function claim(s) {
    claimed++;
    if (inFountain()) {
        cavern(`e${s}`);
        return gga.Holes[29][s].length === 0;
    }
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
    return true;
}

/** The stacks the Fountain has, and how many coins fill one. */
const stacks = () => ({ spaces: holes2("SpacesOwned", 0, 0), size: holes2("MaxStackSize", 0, 0) });

// The game's number styles: CommaNotation, NotateNumber ("Big", "MultiplierInfo") and TimerDisplay (seconds).
const commaGame = (n) => events(189)._customBlock_CommaNotation(n);
const notateGame = (n, style) => events(124)._customBlock_NotateNumber(n, style);
const timer = (seconds) => events(266)._customBlock_TimerDisplay(seconds);
const big = (n) => (n < 1e6 ? commaGame(n) : notateGame(n, "Big"));
const round2 = (n) => String(Math.round(100 * n) / 100);
const multi = () => holes2("Fount_CurrencyALLmulti", 0, 0);
const base = (coin) => big(holes2("Fount_CurrencyBaseValue", coin, 0));
const fill = () => holes2("FountainBar_REQ", 0, 0);
const speed = () => holes2("FountainBar_Speed", 0, 0);
const active = () => Math.max(1, holes2("FountainBar_ActiveSpdMulti", 0, 0));
const capacity = () => String(Math.round(holes2("MaxCoinz", 0, 0)));
// Mythril (Holes[9][3]) or Sharp Notes (Holes[9][16]) to the POW 10, times the upgrade's bonus.
const perPow = (resource, id) =>
    round2(
        1 +
            (events(124)._customBlock_getLOG(Number(gga.Holes[9][resource])) *
                holes2("Fountain_BonTOT", ...split(id))) /
                100
    );

// The $, # and ^ of a row's line, as the Fountain's menu fills them in (by id = 20 * water + upgrade).
const NUMBERS = {
    2: () => ({
        $: base(0),
        "^": multi() > 1e3 ? `${notateGame(multi(), "Big")}x` : `${round2(multi())}x`,
    }),
    3: () => ({ $: base(1) }),
    4: () => ({ $: base(2) }),
    8: () => ({ $: String(Math.round(1e4 * holes2("Fount_CurrencyKEEP", 0, 0)) / 100) }),
    9: () => ({
        "#": timer(Math.max(0, fill()) / speed()),
        $: timer(Math.max(0, fill() - Number(gga.Holes[33][0] ?? 0)) / (speed() * active())),
    }),
    10: () => ({ $: String(Math.round(holes2("SpacesOwned", 0, 0))), "#": capacity() }),
    11: () => ({ $: String(Math.round(holes2("MaxStackSize", 0, 0))), "#": capacity() }),
    12: () => ({ $: round2(holes2("FountainBar_ActiveSpdMulti", 0, 0)) }),
    19: () => ({ $: perPow(3, 19) }),
    22: () => ({ $: base(3) }),
    23: () => ({ $: base(4) }),
    24: () => ({ $: base(5) }),
    28: () => ({ $: commaGame(1 / holes2("Fount_RoyalChance", 0, 0)) }),
    29: () => ({ $: round2(holes2("Fount_RoyalMulti", 0, 0)) }),
    30: () => ({ $: commaGame(holes2("Fount_MarblePerFill", 0, 0)) }),
    39: () => ({ $: perPow(16, 39) }),
    ...Object.fromEntries(
        [42, 43, 44].map((id) => [id, () => ({ $: base(id - 36), "^": `${notateGame(multi() ** 0.5, "Big")}x` })])
    ),
    48: () => ({
        $: commaGame(1 / (Math.max(0.001, holes2("Fount_LuckyCoinChance", 0, 0)) / 0.25 ** Number(gga.Holes[30][0]))),
    }),
    49: () => ({ $: commaGame(holes2("Fount_LuckyCoinValuePER", 0, 0)) }),
    51: () => {
        const ducks = holes2("Fount_DuckMulti", 0, 0);
        return { $: ducks < 1e3 ? notateGame(ducks, "MultiplierInfo").split("#").join("") : commaGame(ducks) };
    },
    52: () => ({ $: commaGame(1 / holes2("Fount_DuckChance", 0, 0)) }),
};

// The game's text: _ is a space, and its font draws 鉢 as a square root (Green Water's coins get the root of the
// total currency multi).
const words = (text) => text.replace(/_/g, " ").split("鉢").join("√");

/**
 * A row's line with the game's numbers in: { its bonus, } the multiplier it makes, then its $, # and ^. The menu shows
 * the line's parts (split by @) one under another; here they make one line: the first part, then each part with a
 * number ("Your total Currency multi:" with the number after it). A part whose number this version doesn't know is
 * left out.
 */
function bonus(id) {
    const value = holes2("Fountain_BonTOT", ...split(id));
    const numbers = {
        "{": commaGame(value),
        "}": notateGame(1 + value / 100, "MultiplierInfo")
            .split("#")
            .join(""),
        ...NUMBERS[id]?.(),
    };
    const parts = [];
    for (const part of String(row(id)[7]).split("_@_")) {
        if (parts.length && /:_*$/.test(parts[parts.length - 1])) parts[parts.length - 1] += `_${part}`;
        else parts.push(part);
    }
    const lines = parts
        .filter((part, i) => i === 0 || /[{}$#^]/.test(part))
        .map((part) => Object.keys(numbers).reduce((text, mark) => text.split(mark).join(numbers[mark]), part))
        .filter((part) => !/[{}$#^]/.test(part))
        .map((part) => words(part).trim())
        .filter(Boolean);
    // Water Bender's menu adds how often the Fountain fills while the character stands in its cavern.
    if (id === 12 && active() > 1)
        lines.push(words(`While you're active here, the fountain fills every ${timer(fill() / (speed() * active()))}`));
    return lines.map((line, i) => (i < lines.length - 1 && !/[.!?)]$/.test(line) ? `${line}.` : line)).join(" ");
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
    open: () => open,
    buy,
    bonus,
    paused,
    extra: (id) => ({ water: Math.floor(id / PER_WATER), ...(open(id) ? {} : { lock: lock(id) }) }),
});

export const startFountain = () => {
    bought = 0;
    claimed = 0;
    losing = [];
};

/**
 * One tick: claim every full stack, then buy with what that brought. A stack with a coin worth less than 0 is left: a
 * coin's value is 1 + its LUCKY coins (Holes[30], -1 until the first) times the LUCKY bonus, so once Skilluck takes that
 * bonus past 100%, a coin with no LUCKY coin yet is worth less than 0 and claiming it takes those coins away.
 */
export function runFountain() {
    if (!inMap() || paused()) return;
    const { spaces, size } = stacks();
    const left = new Set();
    let taken = 0;
    for (let s = 0; s < spaces; s++) {
        if (gga.Holes[29][s].length < size) continue;
        const below = gga.Holes[29][s].filter((coin) => holes2("Fount_CurrencyTotValue", Number(coin), 0) < 0);
        if (below.length) below.forEach((coin) => left.add(COINS[coin]));
        else if (claim(s)) taken++;
    }
    if (taken) logDone("Claimed", taken === 1 ? "1 full stack" : `${taken} full stacks`);
    losing = [...left];
    fountain.run();
}

// With no upgrade switched on it still claims.
export const fountainWaiting = () => (inMap() ? paused() : "Waiting for a character to be in game");

export function fountainStatus() {
    const reason = fountainWaiting();
    if (reason) return reason;
    const on = cheatConfig.automation.fountain.filter((entry) => entry.on).length;
    const buying = on ? `Buying ${on === 1 ? "1 upgrade" : `${on} upgrades`}` : "No upgrade is switched on";
    const done = [
        bought && (bought === 1 ? "1 level bought" : `${bought} levels bought`),
        claimed && (claimed === 1 ? "1 full stack claimed" : `${claimed} full stacks claimed`),
    ].filter(Boolean);
    const status = done.length ? `${buying}; ${done.join(", ")} since it started` : buying;
    return losing.length
        ? `${status}. Full ${losing.join(" and ")} stacks are left: worth less than 0 until a LUCKY one`
        : status;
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

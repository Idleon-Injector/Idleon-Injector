/**
 * W6 Summoning autoplay: while the summoning battle screens are open (on the summoning map, or the Gambit cavern),
 * plays the battle you pick the way a player clicks through it. It never opens the screens and never chooses an
 * opponent.
 *
 * - Pick an opponent on the opponent screen (MenuType2 61); autoplay takes it from the battle screen (MenuType2 59).
 *   After a win it stops on the opponent screen. With cheatConfig.automation.summonPlayEndless on, Endless goes on
 *   while there are attempts (the hearts): the next wave after a win, the same one again after a loss. (A start takes
 *   an attempt and a win gives it back. The game shuts the screens to the map after the Endless reward; autoplay opens
 *   the opponents again, as the summon table does.)
 * - Battle screen, from the battle state _GenINFO[114]:
 *   -1 idle: presses Start once on arriving from the opponent screen (or on being switched on), while there is an
 *      attempt left (Summon[3][0]; with none Start would open the gem shop). After a loss it only retries an
 *      Endless wave that goes on (above): otherwise press Start yourself, and autoplay plays that fight too.
 *   0 fighting: holds the mouse down on the field (hooks/summoningAutoplay.js, through the game's own hold-to-place
 *      check in _event_11: a unit every 8 frames while a card is ready). The game picks the card (the leftmost one
 *      mana pays for); autoplay picks where, from holdSpot below.
 *   2 to 2.8: clicks the chest open; 6: clicks the reward away, back to the opponent screen.
 *
 * Where to hold: a unit walks right along the y it is placed at and fights any enemy it touches; enemies walk left
 * along their own y. The first unit of each card also spikes every enemy within 100 px of the mouse (x unclamped), so
 * the hold sits on an enemy: the one nearest the base when it is close (defence), else the biggest cluster, nearer
 * ones first. The battle's rules change that:
 * - Endless (_GenINFO[146] 9) has a modifier per wave (SummonEnemies[11][wave % 40], names in SummonEnemies[12];
 *   _GenINFO[174] is the wave): Glass Cannon (1 HP bases) always defends the nearest enemy; Fair Play (hurting the
 *   opponent hurts your units in that lane) keeps placements off lanes your units hold. Offsides (scoring kills your
 *   units past midfield) needs nothing: holding back doesn't score any faster, it only banks mana.
 * - Gambit (_GenINFO[146] 10, fought in the Gambit cavern, map 216, whose battle screen opens straight away and whose
 *   Start takes no attempt; ActorEvents_670 _GenINFO[188] is the challenge) is survival against an unkillable base: it
 *   only places against enemies, never into an empty field. Horsey (1 HP base) always defends the nearest. Card costs
 *   climb with the time survived (_customBlock_Summoning "UnitCost") while mana income stays flat, so outside Bishop
 *   it keeps a standing army (20 attackers and 3 an enemy) and places beyond that only for an enemy past x 600 with
 *   fewer than 3 attackers ahead of it in its lane, or while mana is at 100x the ready card's cost or more: each of
 *   those placements is a Hundredaire stack (unit damage), so that mana is spare.
 * - Bishop (a Gambit) turns scoring around: a unit of yours that reaches the far side costs your base 1 HP. Units that
 *   win their lane walk over unless enemies hold them up, so it only places for an enemy with none of your attackers
 *   ahead of it in its lane (28 px of y), only when that lane holds, from the enemy on, at least as many enemies as
 *   the ready card has units (_GenINFO[115][i][1], up to 8; and 2), and only while your attackers plus the card's
 *   units don't outnumber the enemies. Otherwise the enemy walks in, for the same 1 HP. Guardios (unit type 6:
 *   midfield, 0 damage, never move) aren't attackers. With 25 or more enemies on the field it places as in the other
 *   Gambits: units there are held up fighting rather than walking over.
 *   Strong units walk over by themselves, so while the next card isn't normal slimes it presses the game's Re-Draw (the
 *   summoning upgrade: a fight's first are free, then each costs more mana). Without the upgrade, or the mana for it and
 *   a card after it, it plays the card by the rules above.
 *
 * That is "smart" (cheatConfig.automation.summonPlayPlacement). The other placements, outside Gambit, only pick the row:
 * "board" each row in turn, "top" or "bottom" always that one. The game spawns units by the base wherever the mouse is,
 * so its x still goes to the enemies the spike reaches from that row; and with the base about to fall, the enemy
 * nearest it comes first.
 *
 * Bleeding (cheatConfig.automation.summonPlayBleed): the Seeing Red upgrade (SummonUPG 47) multiplies unit damage by
 * 1 + bonus% x the base HP lost (_GenINFO[124] max less _GenINFO[123] now), and a unit's damage is fixed when it is
 * placed. So each fight first places only along the top edge of the lanes, by the base, letting the enemies below walk
 * in (1 HP each). Spikes reach 100 px, so they miss those. It stops once the HP left, less the enemies already close to
 * the base, is down to 1 (half the base in Gambit, where HP is survival time), or after 60 s, as Castle's narrow lanes
 * let no enemy through. Then it plays as above with every unit (and spike) at the full bonus. Losing only comes from
 * 0 HP; fights have no timer. Not in Bishop, where HP is what's short, with a 1 HP base (Glass Cannon, Horsey), or
 * without the upgrade.
 */

import { logDone } from "../../core/automations.js";
import { events, gga } from "../../core/globals.js";
import { cheatConfig, cheatState } from "../../core/state.js";
import { inMap } from "./engine.js";
import { ESSENCES } from "./summoning.js";

export const TICK = 150; // ms

const SUMMONING_MAP = 250;
const GAMBIT_MAP = 216; // the Gambit cavern: the same battle screen
const OPPONENTS = 61;
const BATTLE = 59;
const ENDLESS = 9;
const GAMBIT = 10;
const FIELD_WIDTH = 960;
const ROWS = 11; // rows of 29 px the battle screen has room for; _GenINFO[144] takes some off the top and bottom
const SPIKE = 100; // px around the mouse that a card's first unit spikes
const DANGER_X = 250; // an enemy this close to the base is defended first

// Endless modifiers (SummonEnemies[12] order) and Gambit challenges (ActorEvents_670 _GenINFO[188]).
const GLASS_CANNON = 2;
const FAIR_PLAY = 5;
const GAMBITS = ["King", "Horsey", "Bishop", "Queen", "Castle", "Noob"];
const HORSEY = 1;
const BISHOP = 2;
const LANE = 28; // px of y within which a unit and an enemy share a lane
const GUARDIO = 6; // unit type that holds midfield and does no damage
const BISHOP_LANE_MIN = 2; // enemies in an open lane worth a unit
const BISHOP_PILE_UP = 25; // enemies on the field at which Bishop places freely
const GAMBIT_KEEP = 0.5; // share of the base a Gambit bleed keeps
const GAMBIT_ARMY = 20; // Gambit attackers kept up regardless, plus 3 an enemy
const GAMBIT_PRESS_X = 600; // a Gambit enemy nearer the base than this is placed against, unless guarded
const HUNDREDAIRE = 100; // mana over the card's cost for a Hundredaire stack
const GAMBIT_GUARDS = 3; // attackers ahead of a pressing enemy in its lane that are enough for it
const SEEING_RED = 47; // SummonUPG index: +bonus% unit damage per base HP lost
const RE_DRAW = 24; // SummonUPG index: the Re-Draw button, and how many a fight are free
const SLIME = 0; // unit type of the normal slime

const screen = () => gga.PixelHelperActor[24].behaviors.getBehavior("ActorEvents_623");
const attempts = () => Number(gga.Summon[3][0]);
const inGambitCavern = () => gga.CurrentMap === GAMBIT_MAP;
/** On a map whose summoning battle screen autoplay plays. */
export const onBattleMap = () => gga.CurrentMap === SUMMONING_MAP || inGambitCavern();

let lost = 0;
let lastState = null;
let fight = null; // the fight going on, for the log: { mode, name }
let note = null; // why it is waiting, for the status line
let armed = false; // Start may be pressed: set on opening the battle (from the opponent screen, or the Gambit cavern's), cleared by a press or a loss
let lastMenu = null; // MenuType2 last tick, to see the battle screen open
let again = false; // an Endless win was collected: pick Endless again for the next wave
let turn = 0; // placements so far, for the row in turn
let lastPlaced = 0; // this hand's placements last frame
let closedAt = null; // when the screens were seen closed; the game closes them after the Endless reward
const REOPEN_AFTER = 1500; // ms: the reward's own timers finish first
const GIVE_UP_AFTER = 6000; // ms closed (something else open, say) before the Endless pick is over
let bleeding = null; // this fight: null until decided, then true while bleeding for Seeing Red, false once done
let bledSince = 0; // when the bleed started
const BLEED_FOR = 60000; // ms: a bleed that enemies don't get through by then (narrow Castle lanes) is over

/** The mouse autoplay has the game read, { x, y, down }, or null for the real one (hooks/summoningAutoplay.js). */
export let mouse = null;

/** Runs fn with the game reading the mouse at (x, y), in game pixels, and down if `down`. The real mouse is untouched. */
export function withMouse(x, y, fn, down = null) {
    const before = mouse;
    mouse = { x, y, down };
    try {
        return fn();
    } finally {
        mouse = before;
    }
}

/** The battle's rules: { mode, modifier, name } (modifier is the Endless modifier or Gambit challenge, else null). */
function rules(G) {
    const mode = Number(G[146]);
    if (mode === ENDLESS) {
        const enemies = gga.CustomLists.h.SummonEnemies;
        const modifier = Number(enemies[11][Number(G[174]) % 40]);
        const name = String(enemies[12][modifier] ?? "").split("|")[0];
        return { mode, modifier, name: name.replace(/_/g, " ") };
    }
    if (mode === GAMBIT) {
        const challenge = Number(gga.PixelHelperActor[25].behaviors.getBehavior("ActorEvents_670")._GenINFO[188]);
        return { mode, modifier: challenge, name: `Gambit ${GAMBITS[challenge] ?? challenge}` };
    }
    return { mode, modifier: null, name: null };
}

/** The fight as the player counts it: "White 6", "Endless wave 214", "Gambit King"; else the opponent's own name. */
function fightNow(G) {
    const mode = Number(G[146]);
    if (mode === ENDLESS) return { mode, name: `Endless wave ${Number(G[174]) + 1}` };
    if (mode === GAMBIT) return { mode, name: rules(G).name };
    // _GenINFO[143][colour] is how many of the colour's opponents are beaten; the next one is fought.
    const colour = ESSENCES[mode];
    if (colour) return { mode, name: `${colour[0].toUpperCase()}${colour.slice(1)} ${Number(G[143][mode]) + 1}` };
    return { mode, name: String(gga.CustomLists.h.SummonEnemies[4][Number(G[132])]) };
}

const alive = (units) => (units || []).filter((unit) => Number(unit[1]) > 0);
const at = (unit) => [Number(unit[5]), Number(unit[6])];

/**
 * "board" placement: the middle of the row in turn, a row further with each placement. _GenINFO[164] counts them, but
 * from 0 again with every new hand, so the turn is kept here.
 */
function rowInTurn(G) {
    const placed = Number(G[164]);
    if (placed > lastPlaced) turn += placed - lastPlaced;
    lastPlaced = placed;
    const [top, bottom] = G[144].map(Number);
    const rows = Math.max(1, ROWS - top - bottom);
    return 25 + 29 * (top + (turn % rows)) + 14;
}

/** The card a placement plays: the leftmost one mana pays for. */
const readyCard = (G) => G[115].slice(0, Number(G[116])).find((card) => Number(card[4]) === 1);

/** Bishop: the next card isn't normal slimes, and mana pays for the game's Re-Draw and a card of that price after it. */
function wantsRedraw(G) {
    const { mode, modifier } = rules(G);
    const card = readyCard(G);
    if (mode !== GAMBIT || modifier !== BISHOP || !card || Number(card[0]) === SLIME) return false;
    if (!(events(579)._customBlock_Summoning("SummUpgBonus", RE_DRAW, 0) >= 1)) return false;
    return Number(G[117]) >= events(579)._customBlock_Summoning("RerollCost", 0, 0) + Number(card[2]);
}

/**
 * Where to hold the mouse this frame, or null to let go. Only while autoplay is on and a fight is running on the
 * battle screen. The y is kept inside the lanes (_GenINFO[144] holds their top and bottom margins), where the game's
 * hold check needs the mouse.
 */
export function holdSpot(s) {
    if (cheatState.automation?.summonplay !== true || gga.MenuType2 !== BATTLE) return null;
    const G = s._GenINFO;
    if (Number(G[114]) !== 0 || !onBattleMap()) return null;
    const [top, bottom] = G[144].map(Number);
    const minY = 20 + 29 * top + 1;
    const maxY = 344 - 29 * bottom - 1;
    const inLanes = (x, y) => [Math.max(0, Math.min(FIELD_WIDTH, x)), Math.max(minY, Math.min(maxY, y))];
    const { mode, modifier } = rules(G);
    const enemies = alive(G[121]).map(at);
    const mine = alive(G[120]).map(at);
    const attackers = alive(G[120])
        .filter((unit) => Number(unit[0]) !== GUARDIO && Number(unit[2]) > 0)
        .map(at);

    const hp = Number(G[123]);
    const ready = readyCard(G);
    // Hundredaire: a placement with 100x the card's cost in mana stacks unit damage, so that much is spare.
    const rich = Boolean(ready) && Number(G[117]) >= HUNDREDAIRE * Number(ready[2]);
    const bishop = mode === GAMBIT && modifier === BISHOP;
    if (wantsRedraw(G)) return null; // battle() presses Re-Draw
    bleeding ??=
        !bishop &&
        cheatConfig.automation?.summonPlayBleed === true &&
        hp > 1 &&
        events(579)._customBlock_Summoning("SummUpgBonus", SEEING_RED, 0) > 0;
    const threats = enemies.filter(([x]) => x < DANGER_X).length;
    const floor = mode === GAMBIT ? Math.ceil(Number(G[124]) * GAMBIT_KEEP) : 1;
    if (bleeding && !bledSince) bledSince = Date.now();
    if (bleeding && (hp - threats <= floor || Date.now() - bledSince > BLEED_FOR)) bleeding = false;

    const nearestOf = (spots) => spots.reduce((a, b) => (b[0] < a[0] ? b : a));
    // Bishop: the open enemy (no attacker of yours ahead in its lane) whose lane, from it on, holds the most
    // enemies, at least the ready card's units (and 2), nearest the base first; null while there is none.
    const meet = () => {
        const size = ready ? Number(ready[1]) : 1;
        if (attackers.length + size > enemies.length) return null;
        const open = enemies.filter(([ex, ey]) => !attackers.some(([x, y]) => x < ex && Math.abs(y - ey) < LANE));
        const laneOf = ([ex, ey]) => enemies.filter(([x, y]) => x >= ex && Math.abs(y - ey) < LANE).length;
        const best = open
            .map((enemy) => ({ enemy, count: laneOf(enemy) }))
            .filter(({ count }) => count >= Math.max(BISHOP_LANE_MIN, size))
            .sort((a, b) => b.count - a.count || a.enemy[0] - b.enemy[0])[0];
        return best ? inLanes(...best.enemy) : null;
    };
    if (bleeding) return mode === GAMBIT && !enemies.length ? null : inLanes(60, minY);

    // Biggest cluster within spike reach first, then the nearer the base.
    const score = ([x, y]) => enemies.filter(([ex, ey]) => Math.hypot(ex - x, ey - y) < SPIKE).length * FIELD_WIDTH - x;
    const byScore = (spots) =>
        spots
            .map((spot) => ({ spot, points: score(spot) }))
            .sort((a, b) => b.points - a.points)
            .map(({ spot }) => spot);

    // Gambit keeps its own rules: its costs climb with every card, and Bishop punishes units that get across.
    const placement = mode === GAMBIT ? "smart" : cheatConfig.automation.summonPlayPlacement;
    if (placement !== "smart") {
        // The base can't take the enemies about to cross: they come first, wherever units go otherwise.
        if (threats && hp - threats <= 1) return inLanes(...nearestOf(enemies));
        const y = placement === "top" ? minY : placement === "bottom" ? maxY : rowInTurn(G);
        // The mouse's x only moves the spike, so it goes where that hits the most enemies from this row.
        const [x] = byScore(enemies.map(([ex]) => [ex, y]))[0] ?? [60];
        return inLanes(x, y);
    }

    if (!enemies.length) return mode === GAMBIT ? null : inLanes(60, (minY + maxY) / 2);
    if (bishop && enemies.length < BISHOP_PILE_UP) return meet();

    const nearest = nearestOf(enemies);
    // Gambit: card costs climb with the time survived while mana income doesn't, so beyond a standing army it only
    // places for an enemy past the middle that fewer than 3 of your attackers are ahead of, in its lane.
    if (mode === GAMBIT) {
        const guards = ([ex, ey]) => attackers.filter(([x, y]) => x < ex && Math.abs(y - ey) < LANE).length;
        const pressing = enemies.filter((enemy) => enemy[0] < GAMBIT_PRESS_X && guards(enemy) < GAMBIT_GUARDS);
        if (pressing.length) return inLanes(...nearestOf(pressing));
        if (!rich && attackers.length >= GAMBIT_ARMY + 3 * enemies.length) return null;
    }
    const defending = nearest[0] < DANGER_X;
    const mustDefend =
        defending || (mode === ENDLESS && modifier === GLASS_CANNON) || (mode === GAMBIT && modifier === HORSEY);
    if (mustDefend) return inLanes(nearest[0], nearest[1]);

    let ranked = byScore(enemies);
    // Fair Play: hurting the opponent hurts your units within 28 px of y of the scorer, so keep lanes apart.
    if (mode === ENDLESS && modifier === FAIR_PLAY) {
        const crowded = ([, y]) => mine.some(([, my]) => Math.abs(my - y) < 30);
        const open = ranked.filter((spot) => !crowded(spot));
        if (open.length) ranked = open;
    }
    return inLanes(ranked[0][0], ranked[0][1]);
}

/** Opponent screen: only after an Endless win, picks Endless again (one click a tick; the second starts it). */
function opponents(s) {
    armed = true;
    if (!again || s._UIinventory14On[77] !== 1) return;
    if (attempts() <= 0) {
        note = "Out of attempts for today";
        again = false;
        return;
    }
    withMouse(730, 28, () => events(623).prototype._event_5.call(s)); // by its class, so the game update watch sees it
    if (gga.MenuType2 === BATTLE) again = false;
}

/** Endless only goes on by itself: normal opponents get hard fast, so each one is the player's pick. */
const goesOn = (s) => Number(s._GenINFO[146]) === ENDLESS && cheatConfig.automation.summonPlayEndless === true;

function battle(s) {
    if (s._UIinventory14On[63] !== 1) return;
    const state = Number(s._GenINFO[114]);
    if (state === 0) {
        fight = fightNow(s._GenINFO);
        if (wantsRedraw(s._GenINFO)) withMouse(80, 457, () => s._event_12());
    }
    if (state !== lastState) {
        if (state === 2 && lastState === 0) {
            logDone("Won", fight.name);
        }
        if (state === 1 && lastState === 0) {
            lost++;
            // A Gambit's base can't be beaten: every one ends this way.
            logDone(fight.mode === GAMBIT ? "Played" : "Lost", fight.name);
            armed = goesOn(s);
        }
        lastState = state;
    }
    if (state === -1) {
        bleeding = null; // decided afresh when the next fight starts
        bledSince = 0;
        if (!armed) {
            note = lost ? "Lost: press Start to try again" : "Press Start to play";
            return;
        }
        if (!inGambitCavern() && attempts() <= 0) {
            note = "Out of attempts for today";
            return;
        }
        withMouse(427, 32, () => s._event_12());
        armed = false;
        return;
    }
    // The chest takes a click each 0.1 up to 2.8; the reward screen takes one to close.
    if (state > 2 && state < 2.8) withMouse(480, 200, () => s._event_12());
    if (state === 6) {
        again = goesOn(s);
        withMouse(480, 200, () => s._event_12());
    }
}

export function startSummoningAutoplay() {
    lost = 0;
    lastState = null;
    note = null;
    armed = true; // switched on with a battle picked: it may start it
    lastMenu = null;
    again = false;
    closedAt = null;
    bleeding = null;
    bledSince = 0;
}

export function runSummoningAutoplay() {
    note = null;
    if (!inMap() || !onBattleMap()) return;
    const s = screen();
    if (!s) return;
    // The Gambit cavern opens its battle screen with no opponent screen first: opening it is the pick.
    if (gga.MenuType2 === BATTLE && lastMenu !== BATTLE && lastMenu !== OPPONENTS && lastMenu !== null) armed = true;
    lastMenu = gga.MenuType2;
    if (gga.MenuType2 === OPPONENTS || gga.MenuType2 === BATTLE) {
        closedAt = null;
        if (gga.MenuType2 === OPPONENTS) opponents(s);
        else battle(s);
        return;
    }
    // Closed: after the Endless reward the game shuts the screens to the map. With the Endless pick pending, it opens
    // the opponents again as the summon table does (MenuType2 61), but only with no other menu open (both 0; MenuType is
    // the inventory's, which can't be closed under a fight).
    closedAt ??= Date.now();
    const closedFor = Date.now() - closedAt;
    if (!again) return;
    if (closedFor > GIVE_UP_AFTER) again = false;
    else if (closedFor > REOPEN_AFTER && gga.MenuType === 0 && gga.MenuType2 === 0) gga.MenuType2 = OPPONENTS;
}

export function summoningAutoplayWaiting() {
    if (!inMap() || !onBattleMap() || ![OPPONENTS, BATTLE].includes(gga.MenuType2))
        return "Waiting for you to open a battle";
    if (note) return note;
    return gga.MenuType2 === OPPONENTS && !again ? "Pick an opponent to play" : null;
}

export function summoningAutoplayStatus() {
    const wait = summoningAutoplayWaiting();
    if (wait) return wait;
    const G = screen()._GenINFO;
    const { name } = rules(G);
    if (gga.MenuType2 === BATTLE && Number(G[114]) === 0 && bleeding)
        return `Bleeding for Seeing Red: base at ${G[123]} of ${G[124]} HP`;
    const left = inGambitCavern() ? "" : `, ${attempts()} attempt${attempts() === 1 ? "" : "s"} left`;
    return `Playing${name ? ` (${name})` : ""}${left}`;
}

/**
 * Critter Traps by Eagle Eye: while a Hunter, Beast Master or Wind Walker who knows Eagle Eye is in play, it casts Eagle Eye once enough traps
 * are done, then claims every done trap of every character from the trap menu the cast opens, as clicking each trap
 * there does. A claimed trap stays placed and starts again; its critters drop at the player.
 *
 * The cast only opens the menu: talent 310 sets MenuType2 to 32, and ActorEvents_481 (PixelHelperActor[8]) draws it.
 * Each trap is claimed by that menu's "g" + (8 × character + slot) click, at the menu's rates (at least 50% of the
 * critters and 40% of the exp a trap holds). Setting: cheatConfig.automation.trapsMinReady.
 */

import { events, gga } from "../../core/globals.js";
import { cheatConfig, cheatState } from "../../core/state.js";
import { inMap } from "./engine.js";

// Eagle Eye is a Hunter talent, so the classes after it have it too: Hunter, Beast Master, Wind Walker (ClassNames).
const EAGLE_EYE_CLASSES = [21, 25, 29];
const EAGLE_EYE = 310; // TalentIconNames[310]
const TRAP_MENU = 32;
// Seconds the menu gets to open after the cast; it opens on the next frame, so missing it means the cast didn't land.
const OPEN_TICKS = 3;
const DEAD = 7; // PlayerMoveMaps[0] state the game sets with the death animation

let claimed = 0;
let missed = 0;
let pending = null; // { name, ticks } from the cast until its menu opens

const trapMenu = () => gga.PixelHelperActor[8].behaviors.getBehavior("ActorEvents_481");
const minReady = () => Math.max(1, Number(cheatConfig.automation.trapsMinReady) || 1);

// A trap is done once its time ([2]) reaches its length ([6]); the game claims nothing of 50 s or less, empty slots included.
const done = (trap) => Number(trap[6]) > 50 && Number(trap[2]) >= Number(trap[6]);

/** Every character's eight trap slots, in the menu's order: character i's slot s is "g" + (8i + s). */
function traps() {
    const active = gga.UserInfo[0];
    return gga.GetPlayersUsernames.flatMap((name) => {
        // The game keeps the character in play's traps live and the others' in their save.
        const slots = name === active ? gga.PlacedTraps : gga.PlayerDATABASE.h[name].h.PldTraps;
        return slots.slice(0, 8);
    });
}

/** Why nothing can be cast or claimed now, or null. */
function blocker() {
    if (!inMap()) return "Waiting for a character to be in game";
    if (!EAGLE_EYE_CLASSES.includes(Number(gga.CharacterClass)))
        return "Waiting for a Hunter, Beast Master or Wind Walker in play";
    if (!(Number(gga.SkillLevels[EAGLE_EYE]) > 0)) return "Waiting for this character to learn Eagle Eye";
    // The skill bar casts Eagle Eye nowhere in a dungeon.
    if (events(345)._customBlock_Dungon() !== -1) return "Paused in a dungeon";
    const name = gga.UserInfo[0];
    if (Number(gga.PlayerMoveMaps[0].h[name]) === DEAD) return "Paused while the character is dead";
    // A claim drops the critters at the player; without one the game fails mid-claim, after the trap was reset.
    if (!gga.OtherPlayers.h[name]?.behaviors.getBehavior("ActorEvents_20"))
        return "Waiting for a character to be in game";
    return null;
}

/**
 * What a cast waits for, or null: what the game's skill keys check, besides the loadout. They cast with no menu open
 * but the attack bar (MenuType 6, the Q key), with no attack running, off cooldown and with the mana.
 */
function castWait() {
    if ((gga.MenuType !== 0 && gga.MenuType !== 6) || gga.MenuType2 !== 0) return "a closed menu";
    if (gga.AttackSelected !== -1 || Number(gga.AttackQueue) !== 0) return "the current attack";
    if (Number(gga.AttackCooldowns.h[EAGLE_EYE]) > 0) return "Eagle Eye's cooldown";
    // The game takes manaCost times the Holes MPcostboost when it casts, without checking the mana again.
    const cost = events(579)._customBlock_Holes("MPcostboost", 0, 0) * Number(gga.AttackMoveGET.h.EAGLE_EYE.h.manaCost);
    if (Number(gga.PlayerMP) < cost) return "mana";
    return null;
}

function claim(menu) {
    const previous = menu._TRIGGEREDtext;
    let count = 0;
    try {
        traps().forEach((trap, n) => {
            if (!done(trap)) return;
            // 1 is the menu's delete mode, where the same click throws the trap away. The Trapper Drone's remove
            // button turns it on just after opening the menu, so it is cleared before every claim.
            menu._GenINFO[52] = 0;
            menu._TRIGGEREDtext = `g${n}`;
            menu._customEvent_anotherThing();
            count++;
        });
    } finally {
        menu._TRIGGEREDtext = previous;
    }
    return count;
}

// A cast that never opened its menu: take it back if the game hasn't, and close a menu it opened late.
function giveUp() {
    if (gga.AttackSelected === EAGLE_EYE) gga.AttackSelected = -1;
    if (gga.MenuType2 === TRAP_MENU) gga.MenuType2 = 0;
    pending = null;
}

export const startTraps = () => {
    claimed = missed = 0;
    pending = null;
};

export function stopTraps() {
    if (pending) giveUp();
}

export function runTraps() {
    const name = gga.UserInfo[0];
    if (pending) {
        // Only the menu this automation's own cast opened is used, for the character that cast it.
        if (pending.name !== name) return void (pending = null);
        const menu = trapMenu();
        if (!blocker() && gga.MenuType2 === TRAP_MENU && menu._UIinventoryOn9[44] === 1) {
            // ponytail: a trap the player is collecting on its map right now (the game waits a second before
            // resetting it) can be claimed here too and pay twice.
            claimed += claim(menu);
            gga.MenuType2 = 0;
            pending = null;
        } else if (++pending.ticks >= OPEN_TICKS) {
            missed++;
            giveUp();
        }
        return;
    }
    if (blocker() || traps().filter(done).length < minReady() || castWait()) return;
    gga.AttackSelected = EAGLE_EYE;
    pending = { name, ticks: 0 };
}

export function trapsStatus() {
    const reason = blocker();
    if (reason) return reason;
    const ready = traps().filter(done).length;
    const parts = [
        pending
            ? "Casting Eagle Eye"
            : ready < minReady()
              ? `${ready} of ${minReady()} traps done`
              : `${ready} traps done; waiting for ${castWait() ?? "the next second"} to cast Eagle Eye`,
    ];
    if (!cheatState.wide.autoloot) parts.push("critters drop at the player (wide autoloot is off)");
    if (claimed) parts.push(claimed === 1 ? "1 trap claimed" : `${claimed} traps claimed`);
    if (missed) parts.push(missed === 1 ? "1 cast missed" : `${missed} casts missed`);
    return parts.join("; ");
}

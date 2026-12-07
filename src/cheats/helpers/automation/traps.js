/**
 * Critter Traps the Trapper Drone's way: with whoever is in play, once enough traps are done, it opens the trap menu
 * as the drone's collect button does (MenuType2 32, delete mode _GenINFO[52] off), then claims every done trap of every
 * character there, as clicking each trap does, and closes it. A claimed trap stays placed and starts again; its
 * critters drop at the player.
 *
 * A player opens that menu only with the Trapper Drone built (TowerInfo[6]) or by casting Eagle Eye (talent 310), so
 * it needs one of them: the drone, or a character who knows Eagle Eye. The menu checks no map, class or quest, and its
 * claim already uses the best Eagle Eye on the account (_customBlock_TrappingStuffs), so a cast would give no more.
 * ActorEvents_481 (PixelHelperActor[8]) draws the menu; each trap is its "g" + (8 × character + slot) click. Setting:
 * cheatConfig.automation.trapsMinReady.
 */

import { events, gga } from "../../core/globals.js";
import { cheatConfig, cheatState } from "../../core/state.js";
import { inMap } from "./engine.js";

const EAGLE_EYE = 310; // TalentIconNames[310]
const TRAP_MENU = 32;
// Seconds the menu gets to draw; it draws on the next frame, so missing it means the game didn't open it.
const OPEN_TICKS = 3;
const DEAD = 7; // PlayerMoveMaps[0] state the game sets with the death animation

let claimed = 0;
let missed = 0;
let pending = null; // { name, ticks } from opening the menu until it is drawn

const trapMenu = () => gga.PixelHelperActor[8].behaviors.getBehavior("ActorEvents_481");
const minReady = () => Math.max(1, Number(cheatConfig.automation.trapsMinReady) || 1);

// A trap is done once its time ([2]) reaches its length ([6]); the game claims nothing of 50 s or less, empty slots included.
const done = (trap) => Number(trap[6]) > 50 && Number(trap[2]) >= Number(trap[6]);

// The game keeps the character in play's traps and talents live, and the others' in their save.
const saveOf = (name) => (name === gga.UserInfo[0] ? null : gga.PlayerDATABASE.h[name].h);
const trapsOf = (name) => (saveOf(name)?.PldTraps ?? gga.PlacedTraps).slice(0, 8);

/** Every character's eight trap slots, in the menu's order: character i's slot s is "g" + (8i + s). */
const traps = () => gga.GetPlayersUsernames.flatMap(trapsOf);

const canClaim = () =>
    Number(gga.TowerInfo[6]) >= 1 ||
    gga.GetPlayersUsernames.some((name) => Number((saveOf(name) ?? gga).SkillLevels[EAGLE_EYE]) > 0);

/** Why nothing can be claimed now, or null. */
function blocker() {
    if (!inMap()) return "Waiting for a character to be in game";
    if (!canClaim()) return "Waiting for the Trapper Drone or Eagle Eye";
    // Neither the drone nor Eagle Eye is in reach in a dungeon.
    if (events(345)._customBlock_Dungon() !== -1) return "Paused in a dungeon";
    const name = gga.UserInfo[0];
    if (Number(gga.PlayerMoveMaps[0].h[name]) === DEAD) return "Paused while the character is dead";
    // A claim drops the critters at the player; without one the game fails mid-claim, after the trap was reset.
    if (!gga.OtherPlayers.h[name]?.behaviors.getBehavior("ActorEvents_20"))
        return "Waiting for a character to be in game";
    return null;
}

// The drone opens its menu with no other open but the attack bar (MenuType 6, the Q key).
const menuOpen = () => (gga.MenuType !== 0 && gga.MenuType !== 6) || gga.MenuType2 !== 0;

function claim(menu) {
    const previous = menu._TRIGGEREDtext;
    let count = 0;
    try {
        traps().forEach((trap, n) => {
            if (!done(trap)) return;
            // 1 is the menu's delete mode, where the same click throws the trap away. The drone's remove button turns
            // it on just after opening the menu, so it is cleared before every claim.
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

// Close the menu this automation opened, if it is still the one open.
function close() {
    if (gga.MenuType2 === TRAP_MENU) gga.MenuType2 = 0;
    pending = null;
}

export const startTraps = () => {
    claimed = missed = 0;
    pending = null;
};

export function stopTraps() {
    if (pending) close();
}

export function runTraps() {
    const name = gga.UserInfo[0];
    if (pending) {
        // Only the menu this automation opened is used, for the character that opened it.
        if (pending.name !== name || blocker()) return close();
        if (gga.MenuType2 === TRAP_MENU && trapMenu()._UIinventoryOn9[44] === 1) {
            // ponytail: a trap the player is collecting on its map right now (the game waits a second before
            // resetting it) can be claimed here too and pay twice.
            claimed += claim(trapMenu());
            close();
        } else if (++pending.ticks >= OPEN_TICKS) {
            missed++;
            close();
        }
        return;
    }
    if (blocker() || traps().filter(done).length < minReady() || menuOpen()) return;
    gga.MenuType2 = TRAP_MENU;
    trapMenu()._GenINFO[52] = 0;
    pending = { name, ticks: 0 };
}

export function trapsStatus() {
    const reason = blocker();
    if (reason) return reason;
    const ready = traps().filter(done).length;
    const due = ready >= minReady();
    const parts = [
        pending
            ? "Claiming"
            : !due
              ? `${ready} of ${minReady()} done`
              : menuOpen()
                ? `${ready} done · waiting for a closed menu`
                : `${ready} done`,
    ];
    if (claimed) parts.push(`${claimed} claimed`);
    if (missed) parts.push(missed === 1 ? "1 try failed" : `${missed} tries failed`);
    // Only while it matters: a claim is due and its critters would drop at the player.
    if (!cheatState.wide.autoloot && due) parts.push("critters drop at the player (autoloot off)");
    return parts.join(" · ");
}

/** What the Critter Traps page shows: every character's done and placed traps, and when its next one is done. */
export const getAutomationTraps = () => {
    // A trap's time goes up by 1 a second; with "w3 trapping" on, by its speed (hooks/trapping.js).
    const speed = cheatState.w3.trapping ? Number(cheatConfig.w3.trapping(1)) : 1;
    return {
        status: cheatState.automation.traps ? trapsStatus() : "Off",
        characters: gga.GetPlayersUsernames.map((name) => {
            const placed = trapsOf(name).filter((trap) => Number(trap[0]) !== -1);
            const running = placed.filter((trap) => !done(trap)).map((trap) => Number(trap[6]) - Number(trap[2]));
            return {
                name,
                done: placed.filter(done).length,
                placed: placed.length,
                // Seconds until its next trap is done, or null with none running.
                next: running.length ? Math.max(0, Math.min(...running)) / speed : null,
            };
        }),
    };
};

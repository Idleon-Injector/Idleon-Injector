/**
 * Critter Traps: with whoever is in play, once enough traps are done, it claims every done trap of every character as
 * the trap menu's click on each does, without opening the menu. A claimed trap stays placed and starts again; its
 * exp goes to its owner and its critters drop at the player.
 *
 * A player claims there only with the Trapper Drone built (TowerInfo[6]) or by casting Eagle Eye (talent 310), so it
 * needs one of them: the drone, or a character who knows Eagle Eye. The claim checks no map, class or quest, and
 * already uses the best Eagle Eye on the account (_customBlock_TrappingStuffs), so a cast would give no more.
 * ActorEvents_481 (PixelHelperActor[8]) holds the trap menu's click: "g" + (8 × character + slot) claims a trap, and
 * its claim reads nothing of the menu being open (checked on the test game 2026-12-07: the same exp and critters as a
 * claim in the open menu, also with Items or the anvil open, which stay as they were). Setting:
 * cheatConfig.automation.trapsMinReady.
 */

import { logDone } from "../../core/automations.js";
import { events, gga } from "../../core/globals.js";
import { cheatConfig, cheatState } from "../../core/state.js";
import { inMap } from "./engine.js";

const EAGLE_EYE = 310; // TalentIconNames[310]
const DEAD = 7; // PlayerMoveMaps[0] state the game sets with the death animation

let claimed = 0;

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
export function blocker() {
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

function claim(menu) {
    const { _TRIGGEREDtext: text } = menu;
    // 1 is the menu's delete mode, where the same click throws the trap away. The drone's remove button turns it on
    // and only its collect button turns it off, so it may still be on with the menu closed: off for each claim, then
    // as it was, so a menu the player has open keeps its mode.
    const deleteMode = menu._GenINFO[52];
    let count = 0;
    const clicked = [];
    try {
        traps().forEach((trap, n) => {
            if (!done(trap)) return;
            clicked.push(n);
            menu._GenINFO[52] = 0;
            menu._TRIGGEREDtext = `g${n}`;
            menu._customEvent_anotherThing();
            count++;
        });
    } finally {
        menu._TRIGGEREDtext = text;
        menu._GenINFO[52] = deleteMode;
        // A claimed trap starts again: one still done wasn't taken.
        const now = traps();
        const taken = clicked.filter((n) => !done(now[n])).length;
        if (taken) logDone("Claimed", taken === 1 ? "1 trap" : `${taken} traps`);
    }
    return count;
}

export const startTraps = () => {
    claimed = 0;
};

export function runTraps() {
    if (blocker() || traps().filter(done).length < minReady()) return;
    // ponytail: a trap the player is collecting on its map right now (the game waits a second before resetting it)
    // can be claimed here too and pay twice.
    claimed += claim(trapMenu());
}

export function trapsStatus() {
    const reason = blocker();
    if (reason) return reason;
    const ready = traps().filter(done).length;
    const due = ready >= minReady();
    const parts = [due ? `${ready} done` : `${ready} of ${minReady()} done`];
    if (claimed) parts.push(`${claimed} claimed`);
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

/**
 * W1 Pets: pulls the daily free pet with the game's own firebase.freeCompanionBox and the gates its button checks
 * (ActorEvents_577's pet menu).
 *
 * Daily pull: free once getFreeCompanionRemainingTime is 0 (-1 is "pet data not loaded"), from the box picked on the
 * page: the current set (series 4) or Legacy (series 0), whatever the game's own pet menu has picked. Only with room
 * in pet storage (fewer pets than max(120, getStorage())), never in the pet room (map 41, where the pet menu lives),
 * and only with a character in game. Never while the game's pet lists show the companion cheat's pets
 * (w1.companion.showInGame): the game's own pull is blocked then too. Storage and new pets are counted from the
 * real list.
 * Settings: cheatConfig.automation.pets, { id: "daily", on, box }; box "legacy" is Legacy. Other entries (an old
 * { id: "wish" }) are ignored.
 */

import { logDone } from "../../core/automations.js";
import { cList, firebase, gga, monsterDefs } from "../../core/globals.js";
import { cheatConfig } from "../../core/state.js";
import { getOwnedCompanions, showsCheatPets } from "../companionTiers.js";
import { countOn, inMap } from "./engine.js";

const PET_ROOM = 41;
const HOUR = 3600e3;

// The time the game's buttons pass to the timers.
const now = () => 1000 * Number(gga.TimeAway.h.GlobalTime);
const pets = () => getOwnedCompanions();
const room = () => pets().length < Math.max(120, Number(firebase.getStorage()));
const petName = (id) => monsterDefs[cList.CompanionDB[id][0]].h.Name.replace(/_/g, " ");
const minutes = (ms) => Math.ceil(ms / 60e3);
const duration = (ms) => (ms >= HOUR ? `${Math.floor(minutes(ms) / 60)}h ${minutes(ms) % 60}m` : `${minutes(ms)}m`);
const setting = (id) => cheatConfig.automation.pets.find((entry) => String(entry.id) === id);
const switchedOn = (id) => Boolean(setting(id)?.on);

// A pull is sent once per ready window: the game's timer still reads 0 until the server answers, so a request waits
// for its timer to move on before another can go. All of this is kept across off/on, so switching it can't send a
// second request or lose the answer to one.
let sent = false;
let pending = null; // { count, time }: the one request whose pet hasn't shown up in the list yet
let last = null; // { id, time }: the last pet pulled

/**
 * The game fills DNSM.CompanionBon and CompanionLVz only when ActorEvents_577 starts (each map change), so a pet pulled
 * by hand gives its bonus once the player leaves the pet room. Away from that room, the new pet's row is filled in the
 * way that start fills it.
 */
function addBonus(entry) {
    const [id, , , , plus] = String(entry).split(",");
    const { CompanionBon: bonus, CompanionLVz: levels } = gga.DNSM.h;
    const level = Math.max(Number(levels.h[id]) || 0, Number(plus) || 0);
    // A kind already owned changes only when this one is Pets+ and the owned ones weren't.
    if (Object.prototype.hasOwnProperty.call(bonus.h, id) && level === Number(levels.h[id])) return;
    levels.h[id] = level;
    bonus.h[id] = Number(cList.CompanionDB[id][level === 1 ? 11 : 2]);
}

function notePulled() {
    const list = pets();
    // The server answers within seconds; one it drops holds the next pull a minute at most.
    if (pending && now() - pending.time > 60e3) pending = null;
    if (!pending || list.length <= pending.count) return;
    const entry = list[list.length - 1];
    last = { id: Number(String(entry).split(",")[0]), time: pending.time };
    pending = null;
    logDone("Pulled", "the free pet");
    // Away from a map (character select) the tables wait for the next map, which fills them from the list.
    if (inMap()) addBonus(entry);
}

function send(series) {
    pending = { count: pets().length, time: now() };
    sent = true;
    firebase.freeCompanionBox(series);
}

export function runPets() {
    if (firebase.getFreeCompanionRemainingTime(now()) > 0) sent = false;
    notePulled();
    // One request at a time: the next one counts storage with this one's pet in it.
    if (!inMap() || gga.CurrentMap === PET_ROOM || pending || !room() || showsCheatPets()) return;
    if (switchedOn("daily") && !sent && firebase.getFreeCompanionRemainingTime(now()) === 0)
        send(setting("daily").box === "legacy" ? 0 : 4);
}

function blocker() {
    if (!switchedOn("daily")) return "Free pet switched off.";
    if (showsCheatPets()) return "Off while the game shows the cheat's pets.";
    const left = firebase.getFreeCompanionRemainingTime(now());
    if (left < 0) return "Waiting for a character to be in game";
    return left > 0 || room() ? null : "Pet storage is full.";
}

export const petsWaiting = () => {
    const wait = blocker();
    if (wait || firebase.getFreeCompanionRemainingTime(now()) > 0) return wait;
    if (!inMap()) return "Waiting for a character to be in game";
    return gga.CurrentMap === PET_ROOM ? "Waiting for you to leave the pet room" : null;
};

export const petsPicks = () => [countOn("switch", ["daily"], cheatConfig.automation.pets)];

export function petsStatus() {
    if (last && now() - last.time < HOUR)
        return `Pulled ${petName(last.id)} ${Math.floor((now() - last.time) / 60e3)}m ago.`;
    const wait = blocker();
    if (wait) return wait;
    const left = firebase.getFreeCompanionRemainingTime(now());
    return left > 0 ? `Next free pull in ${duration(left)}.` : "Free pull ready.";
}

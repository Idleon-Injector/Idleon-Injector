/**
 * W1 Pets: pulls the daily free pet, and makes the free event wish during an event, with the game's own
 * firebase.freeCompanionBox and the gates its buttons check (ActorEvents_577's pet menu, ActorEvents_670's wish menu).
 *
 * Daily pull: free once getFreeCompanionRemainingTime is 0 (-1 is "pet data not loaded"), from the box picked on the
 * page: the current set (series 4) or Legacy (series 0), whatever the game's own pet menu has picked.
 * Event wish: series 5, while the game's event is on, getFreeCompanionRemainingTimeDaily is 0 and the wish guarantee
 * (getCompanionGuarantee(501)) isn't at 80, where the game's free wish button stops.
 * Both: only with room in pet storage (fewer pets than max(120, getStorage())), never in the pet room (map 41, where
 * the pet menu lives) or the wish menu (MenuType2 74), and only with a character in game.
 * Never while the game's pet lists show the companion cheat's pets (w1.companion.showInGame): the game's own pull
 * is blocked then too. Storage and new pets are counted from the real list.
 * Settings: cheatConfig.automation.pets, { id: "daily", on, box } and { id: "wish", on }; box "legacy" is Legacy.
 */

import { cList, events, firebase, gga, monsterDefs } from "../../core/globals.js";
import { cheatConfig } from "../../core/state.js";
import { getOwnedCompanions, showsCheatPets } from "../companionTiers.js";
import { inMap } from "./engine.js";

const PET_ROOM = 41;
const WISH_MENU = 74;
const HOUR = 3600e3;

// The time the game's buttons pass to the timers.
const now = () => 1000 * Number(gga.TimeAway.h.GlobalTime);
const pets = () => getOwnedCompanions();
const room = () => pets().length < Math.max(120, Number(firebase.getStorage()));
const menuOpen = () => gga.CurrentMap === PET_ROOM || gga.MenuType2 === WISH_MENU;
const petName = (id) => monsterDefs[cList.CompanionDB[id][0]].h.Name.replace(/_/g, " ");
const minutes = (ms) => Math.ceil(ms / 60e3);
const duration = (ms) => (ms >= HOUR ? `${Math.floor(minutes(ms) / 60)}h ${minutes(ms) % 60}m` : `${minutes(ms)}m`);
const setting = (id) => cheatConfig.automation.pets.find((entry) => String(entry.id) === id);
const switchedOn = (id) => Boolean(setting(id)?.on);

const wishReady = () =>
    events(345)._customBlock_eventStatus() === "On" &&
    firebase.getFreeCompanionRemainingTimeDaily(now()) === 0 &&
    Number(firebase.getCompanionGuarantee(501)) !== 80;

// A pull is sent once per ready window: the game's timer still reads 0 until the server answers, so a request waits
// for its timer to move on before another can go. All of this is kept across off/on, so switching it can't send a
// second request or lose the answer to one.
const sent = { daily: false, wish: false };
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
    // A wish can give no pet; the server answers within seconds.
    if (pending && now() - pending.time > 60e3) pending = null;
    if (!pending || list.length <= pending.count) return;
    const entry = list[list.length - 1];
    last = { id: Number(String(entry).split(",")[0]), time: pending.time };
    pending = null;
    // Away from a map (character select) the tables wait for the next map, which fills them from the list.
    if (inMap()) addBonus(entry);
}

function send(series, kind) {
    pending = { count: pets().length, time: now() };
    sent[kind] = true;
    firebase.freeCompanionBox(series);
}

export function runPets() {
    if (firebase.getFreeCompanionRemainingTime(now()) > 0) sent.daily = false;
    if (firebase.getFreeCompanionRemainingTimeDaily(now()) > 0) sent.wish = false;
    notePulled();
    // One request at a time: the next one counts storage with this one's pet in it.
    if (!inMap() || menuOpen() || pending || !room() || showsCheatPets()) return;
    if (switchedOn("daily") && !sent.daily && firebase.getFreeCompanionRemainingTime(now()) === 0)
        send(setting("daily").box === "legacy" ? 0 : 4, "daily");
    else if (switchedOn("wish") && !sent.wish && wishReady()) send(5, "wish");
}

export function petsStatus() {
    if (last && now() - last.time < HOUR)
        return `Pulled ${petName(last.id)} ${Math.floor((now() - last.time) / 60e3)}m ago.`;
    if (!switchedOn("daily")) return "Free pet switched off.";
    if (showsCheatPets()) return "Off while the game shows the cheat's pets.";
    const left = firebase.getFreeCompanionRemainingTime(now());
    if (left < 0) return "Waiting for a character to be in game";
    if (left > 0) return `Next free pull in ${duration(left)}.`;
    return room() ? "Free pull ready." : "Pet storage is full.";
}

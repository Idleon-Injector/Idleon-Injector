/**
 * The world maps' places, open or locked for each character, and opening or locking them, for Account > Map.
 *
 * The game keeps portals, not places: KillsLeft2Advance[map][portal] is how many kills that portal still asks for, on
 * the map it stands in, and one below 1 is open (_customBlock_Windwalker "CanWeEnterPortal", N.js 146). So a place is
 * open once a portal that leads to it is, wherever on the map the character can walk. MapDetails[map][0] is what each
 * portal asks for on a new character, and SceneTransitions[map] where they lead: its first row is the way back, the
 * portals come after it.
 *
 * Kills keep counting below 0, and portal 0's number is also Death Note's (what it asks for less what's left), so
 * opening never raises a number and a lock clears those kills. Every load lowers a number past what the portal asks for
 * to it again (_customEvent_LoadAllData), so a lock can't ask for more.
 *
 * The game's cloud save writes this list for the character in play only, so saveOthersPlaces adds the others'.
 */

import { behavior, cList, events, firebase, gga } from "../core/globals.js";
import { characterInPlay } from "./wardrobe/perfect.js";

const WORLD = 50; // maps to a world, its town first
const FIRST_TOWN = 0;
// The sewers' entrance shows on the map once the Rats Nest behind it is open (the map window adds 8 after 15).
const FOLLOWS = { 8: 15 };
// The game puts a map without a dot (a minigame, the tutorial, its stand-ins) far off the map's picture.
const hasDot = (id) => Number(cList.MapDetails[id][2][0]) < 900 && Number(cList.MapDetails[id][2][1]) < 800;

const mapWorld = (id) => Math.floor(id / WORLD);
const plain = (name) => String(name).replace(/_/g, " ");

/**
 * Every place, by map number, as the game's lists have them: `ways` are the portals that lead to it ({ map, portal,
 * need }), its own ones too (Blunder Mountain Core's leads back to itself: open, it keeps the place open). `way` is the
 * shortest way from the first town, as portals. A `door` is a place next to its town no portal closes.
 */
function readPlaces() {
    const { MapDetails, MapName, SceneTransitions } = cList;
    const portals = (map) =>
        SceneTransitions[map].slice(1).map(([, code], portal) => ({
            map,
            portal,
            to: MapName.indexOf(code),
            need: Number(MapDetails[map][0][portal] ?? 0),
        }));
    const led = new Set(MapName.flatMap((_, map) => portals(map).map(({ to }) => to)));
    const doors = (town) =>
        MapName.map((_, map) => map).filter(
            (map) =>
                mapWorld(map) === mapWorld(town) &&
                !led.has(map) &&
                hasDot(map) &&
                SceneTransitions[map][0]?.[1] === MapName[town]
        );

    // From the first town on, nearest first. Tutorial maps and the game's stand-ins are never reached, so aren't places.
    const places = new Map([[FIRST_TOWN, { id: FIRST_TOWN, door: true, way: [], ways: [] }]]);
    for (const { id, way } of places.values()) {
        for (const portal of portals(id)) {
            // Not a map that isn't out, nor a town's portal back to the world before: that one asks for nothing, but only
            // someone who got here already can take it.
            if (portal.to < 0 || mapWorld(portal.to) < mapWorld(id)) continue;
            if (!places.has(portal.to))
                places.set(portal.to, { id: portal.to, door: false, way: [...way, portal], ways: [] });
            places.get(portal.to).ways.push(portal);
        }
        if (id % WORLD) continue;
        for (const door of doors(id)) places.set(door, { id: door, door: true, way, ways: [] });
    }
    return places;
}

/** A character's own list: in play the game's, else the one the game loads when that character is played. */
const killsOf = (name) =>
    name === gga.UserInfo[0] ? gga.KillsLeft2Advance : gga.PlayerDATABASE.h[name].h.KillsLeft2Advance;
// As the game reads one: a portal the list doesn't have counts as 0.
const leftAt = (name, { map, portal }) => Number(killsOf(name)[map]?.[portal] ?? 0);

const characters = () => gga.GetPlayersUsernames.filter((name) => name in gga.PlayerDATABASE.h);

/** How many characters a map's first portal wants to have it open before it lets anyone through, and have; or null. */
function manyOf({ map, portal }) {
    const need = portal === 0 && Number(gga.CustomMaps.h.MapMulticharReq.h[map] ?? 0);
    return need ? { need, have: characters().filter((name) => leftAt(name, { map, portal }) <= 0).length } : null;
}

const isOpen = (name, portal) => {
    const many = manyOf(portal);
    return leftAt(name, portal) < 1 && (!many || many.have >= many.need);
};

function placeOpen(places, place, name) {
    if (place.id in FOLLOWS) return placeOpen(places, places.get(FOLLOWS[place.id]), name);
    return place.door || place.ways.some((portal) => isOpen(name, portal));
}
const stays = ({ id, door, ways }) => (door && !(id in FOLLOWS)) || ways.some(({ need }) => !need);

/** The monster whose Death Note kills this portal counts, or null: portal 0 of the first map the monster is on. */
function notedBy({ map, portal }) {
    const monster = cList.MapAFKtarget[map];
    const counts = portal === 0 && cList.MapAFKtarget.indexOf(monster) === map;
    return counts && cList.DeathNoteMobs.some((mobs) => mobs.includes(monster)) ? monster : null;
}

/** The kills Death Note loses when this portal is locked. */
function clearedBy(name, portal) {
    const left = leftAt(name, portal);
    return left < 1 && notedBy(portal) ? portal.need - Math.ceil(left) : 0;
}

// On a mine or fishing map a portal's number is the skill level it asks for: Lv0's place of the skill.
const SKILLS = { MINING: ["Mining", 1], FISHING: ["Fishing", 4] };
const skillOf = ({ map }) => SKILLS[gga.MonsterDefinitionsGET.h[cList.MapAFKtarget[map]]?.h.AFKtype];

// What the game asks before a town's first portal, to the next world, opens by itself: a talk with someone there or an
// account option. While it holds, the game opens a portal that asks for 1 again in that town (N.js 146, the towns'
// scenes; the third one's in every map).
const talked = (npc, past) => (player) => Number(player.NPCdialogue.h[npc]) > past;
const option = (slot) => () => Number(gga.OptionsListAccount[slot]) === 1;
const TOWN_OPENS = {
    0: talked("Builder_Bird", 1),
    50: talked("Constructor_Crow", 2),
    100: talked("Carpenter_Cardinal", 1.5),
    150: option(119),
    200: option(194),
    250: option(408),
};

/** Whether the game itself opens this portal again after a lock, when the character comes to its map. */
function comesBack(name, portal) {
    const player = name === gga.UserInfo[0] ? gga : gga.PlayerDATABASE.h[name].h;
    const skill = skillOf(portal);
    if (skill) return Number(player.Lv0[skill[1]]) >= portal.need;
    return portal.portal === 0 && portal.map in TOWN_OPENS && TOWN_OPENS[portal.map](player);
}

/**
 * Whether the character in play is in a Void Trial Rerun. For its length the game gives it a new list, every portal
 * locked, and after it opens all that any character has open, so nothing changed in one stays.
 */
const inRerun = () =>
    [4, 5].includes(Number(gga.CharacterClass)) &&
    (Number(events(12)._customBlock_GetBuffBonuses(45, 1)) > 0 || Number(gga.NONdummies[56]) === 1);

/**
 * The form of the character in play that goes by its own portals (the Compass's and the Tesseract's, bought there), or
 * null: until it ends, what's open here doesn't count.
 */
function ownPortals() {
    if (Number(events(579)._customBlock_Windwalker("CompassTempest", 0, 0)) === 1) return "Tempest";
    return Number(events(579)._customBlock_ArcaneType("TesseractArcanist", 0, 0)) === 1 ? "Arcanist" : null;
}

const numbers = (places, world) => [...places.values()].filter(({ id }) => mapWorld(id) === world - 1);

function checkWorld(world) {
    if (!Number.isInteger(world) || cList.MapName[(world - 1) * WORLD] === undefined)
        throw new Error("Say which world, 1 to 7.");
    return world;
}

/**
 * One world's places, for Account > Map. Throws at character select.
 *
 * `at`: where its dot is on the game's map, or null when it has none. `always`: nothing locks it. `follows`: the place
 * it opens and locks with, or null. `portal`: false for a place on the map no portal leads to (a colosseum, a boss's
 * room), which nothing here opens. `skill`: its portal asks for this skill's level, not kills, or null. `many`: how many
 * characters have to have it open before the game lets any of them in, and have, or null. `clearsOf`: the names of the
 * monsters whose Death Note kills a lock clears (they're on the maps before it). For each character: `open`;
 * `left`, what its nearest portal still asks for; `clears`, the Death Note kills a lock takes; `way`, the locked places
 * before it on the shortest way from the first town; `returns`, the game opens it again after a lock (see comesBack).
 * `rerun` and `form` are about the character in play (see inRerun and ownPortals). `undo`: what undoPlaces puts back.
 *
 * @param {number} world - 1 to 7
 */
export function mapPlaces(world) {
    const inPlay = characterInPlay();
    checkWorld(world);
    const all = readPlaces();
    const names = characters();
    const { MapDetails, MapDispName, MapAFKtarget } = cList;
    const about = (id) => {
        const [x, y] = MapDetails[id][2].map(Number);
        const monster = MapAFKtarget[id] === "Nothing" ? null : gga.MonsterDefinitionsGET.h[MapAFKtarget[id]];
        return {
            id,
            name: plain(MapDispName[id]),
            at: hasDot(id) ? { x, y } : null,
            monster: monster ? MapAFKtarget[id] : null,
            monsterName: monster ? plain(monster.h.Name) : null,
        };
    };
    const places = numbers(all, world).map((place) => {
        const { id } = place;
        // One that follows another goes by the portals of that one.
        const { id: led, ways, way } = all.get(FOLLOWS[id] ?? id);
        const entrances = ways.filter(({ map }) => map !== led);
        const forEach = (name) => ({
            open: placeOpen(all, place, name),
            left: entrances.length
                ? Math.max(0, Math.ceil(Math.min(...entrances.map((portal) => leftAt(name, portal)))))
                : 0,
            // Its own only, so a world's add up.
            clears: place.ways.reduce((sum, portal) => sum + clearedBy(name, portal), 0),
            way: way.filter((portal) => portal.to !== led && !isOpen(name, portal)).map(({ to }) => to),
            returns: ways.some((portal) => comesBack(name, portal)),
        });
        return {
            ...about(id),
            portal: true,
            always: stays(place),
            follows: FOLLOWS[id] ?? null,
            skill: (entrances[0] && skillOf(entrances[0])?.[0]) ?? null,
            many: (entrances[0] && manyOf(entrances[0])) ?? null,
            clearsOf: place.ways
                .map(notedBy)
                .filter(Boolean)
                .map((monster) => plain(gga.MonsterDefinitionsGET.h[monster].h.Name)),
            characters: Object.fromEntries(names.map((name) => [name, forEach(name)])),
        };
    });
    const without = cList.MapName.map((_, id) => id)
        .filter((id) => mapWorld(id) === world - 1 && !all.has(id) && hasDot(id))
        .map((id) => ({ ...about(id), portal: false }));
    return {
        inPlay,
        characters: names,
        places: [...places, ...without],
        rerun: inRerun(),
        form: ownPortals(),
        undo: step?.character === inPlay ? { id: step.id, characters: step.characters } : null,
    };
}

// Whose numbers changed since the game's page opened (an undo too), for saveOthersPlaces.
const touched = new Set();
// The last change, for undoPlaces: each number it replaced, exactly. Gone with the game's page.
let step = null;
let lastId = 0;

/** The characters a change is for: the one named, or every one; the one in play when none is. */
function owners(name) {
    const inPlay = characterInPlay();
    const names = name === EVERYONE ? characters() : [name ?? inPlay];
    if (!characters().includes(names[0])) throw new Error(`${name} isn't a character on this account.`);
    if (names.includes(inPlay)) notInRerun();
    return names;
}
function notInRerun() {
    if (inRerun()) throw new Error("Not during a Void Trial Rerun: the game resets its portals after it.");
}
export const EVERYONE = "*";

/**
 * Write one portal's number. The row is replaced, not changed: characters can share one (a load hands every character
 * that lacks a new map the same row), and the others would change with it.
 */
function setLeft(name, map, portal, left) {
    const row = [...(killsOf(name)[map] ?? cList.MapDetails[map][0].map(Number))];
    row[portal] = left;
    killsOf(name)[map] = row;
    touched.add(name);
}

/**
 * Add the changed lists of characters not in play to the cloud save the game is about to send, by its own save entry:
 * without it their change is only in the local save, and gone when the game loads the cloud's (it does unless the local
 * one is newer: another PC, a cleared browser), unless each of them was played first.
 */
export function saveOthersPlaces() {
    for (const name of touched) {
        if (name === gga.UserInfo[0] || !characters().includes(name)) continue;
        firebase.addSaveEntryJsonList(`KLA_${gga.GetPlayersUsernames.indexOf(name)}`, killsOf(name));
    }
}

// A portal's arrow at the screen's edge ([x, y, node, shown, clickable] in the map's _PortalsXY): ours while it's locked.
const ARROW_OFF = -1;

/**
 * On the map the character is on, a portal out of view has an arrow that takes a click straight through it. The game
 * shows one for an open portal and doesn't look again, so after a lock it still lets the character through until they
 * leave the map: it stops taking clicks here, and takes them again once the portal is opened here. Opened by kills
 * instead, the portal itself lets them through and the arrow is back the next time they're on the map.
 */
function syncArrows() {
    const arrows = behavior.getValueForScene(gga.SceneEvents_n, "_PortalsXY") ?? [];
    arrows.slice(1).forEach((arrow, portal) => {
        const isLocked = Number(gga.KillsLeft2Advance[gga.CurrentMap][portal] ?? 0) >= 1;
        if (isLocked && arrow[4] === 1) arrow[4] = ARROW_OFF;
        else if (!isLocked && arrow[4] === ARROW_OFF) arrow[4] = 1;
    });
}

/**
 * Change these portals for these characters, as one step undoPlaces takes back whole.
 *
 * @param {(left: number, portal: object) => number | null} change - the new number, or null to leave it
 * @returns {{ characters: string[], places: number[], changed: number, cleared: number, waiting: object[] }}
 *   `places`: those a portal changed for; `cleared`: the Death Note kills it took; `waiting`: the places among these
 *   the game still lets no one into, for too few characters have them open ({ id, need, have })
 */
function changePortals(names, portals, change) {
    const writes = [];
    let cleared = 0;
    for (const name of names) {
        for (const portal of portals) {
            const next = change(leftAt(name, portal), portal);
            if (next === null) continue;
            writes.push({ name, ...portal, was: killsOf(name)[portal.map]?.[portal.portal], next });
            if (next > 0) cleared += clearedBy(name, portal);
        }
    }
    if (writes.length) {
        lastId = Math.max(Date.now(), lastId + 1);
        step = { id: lastId, character: characterInPlay(), characters: names, writes };
        for (const { name, map, portal, next } of writes) setLeft(name, map, portal, next);
        syncArrows();
    }
    const waiting = portals
        .map((portal) => ({ id: portal.to, ...manyOf(portal) }))
        .filter(({ need, have }) => have < need);
    const places = [...new Set(writes.map(({ to }) => to))];
    return { characters: names, places, changed: writes.length, cleared, waiting };
}

// Already open keeps its number, kills past it included; one that isn't a number (a broken save) opens too. One between 0
// and 1 is open but becomes 0: where a portal wants several characters, the game counts only those at 0 or below.
const opened = (left) => (left <= 0 ? null : 0);
// One that's locked keeps the kills already made for it.
const locked = (left, { need }) => (left < 1 && need > 0 ? need : null);

/** The place of a map number, or an Error. One nothing locks counts only when `onlyWay`, for the way to it. */
function placeAt(places, id, onlyWay = false) {
    const place = places.get(id);
    const name = plain(cList.MapDispName[id] ?? "");
    if (!place) throw new Error(name ? `No portal leads to ${name}.` : "No place has that number.");
    if (id in FOLLOWS) throw new Error(`${name} opens and locks with ${plain(cList.MapDispName[FOLLOWS[id]])}.`);
    if (!onlyWay && stays(place)) throw new Error(`${name} is always open.`);
    return place;
}

/**
 * Open one place, by the portals that lead to it.
 *
 * @param {number} id - its map number
 * @param {string} [character] - who for: the one in play when not given, EVERYONE for all
 */
export function openPlace(id, character) {
    const names = owners(character);
    const entrances = placeAt(readPlaces(), id).ways.filter(({ map }) => map !== id);
    return changePortals(names, entrances, opened);
}

/** Open a place and every locked one before it, on the shortest way from the first town. */
export function openWay(id, character) {
    const names = owners(character);
    return changePortals(names, placeAt(readPlaces(), id, true).way, opened);
}

/** Lock one place: every portal that leads to it asks for its kills again. */
export function lockPlace(id, character) {
    const names = owners(character);
    return changePortals(names, placeAt(readPlaces(), id).ways, locked);
}

/** The portals to a world's places, its town's (in the world before) included. */
const worldPortals = (world) => numbers(readPlaces(), checkWorld(world)).flatMap(({ ways }) => ways);

/** Open every place of a world, its town too. */
export const openWorld = (world, character) => changePortals(owners(character), worldPortals(world), opened);

/** Lock every place of a world a portal can lock, its town too. */
export const lockWorld = (world, character) => changePortals(owners(character), worldPortals(world), locked);

/**
 * Put every number the last change replaced back, exactly. Once, and only while the character that was in play then is
 * again: on another one, or another account, nothing changes.
 *
 * @param {number} [id] - which change (mapPlaces' `undo`): the last when not given
 * @returns {string[]} whose it put back
 */
export function undoPlaces(id = step?.id) {
    if (!step || step.id !== id) throw new Error("Nothing to put back.");
    characterInPlay(step.character);
    if (step.characters.includes(step.character)) notInRerun();
    // Not one deleted since.
    const names = step.characters.filter((name) => characters().includes(name));
    const writes = step.writes.filter(({ name }) => names.includes(name));
    for (const { name, map, portal, was } of writes) setLeft(name, map, portal, was);
    syncArrows();
    step = null;
    return names;
}

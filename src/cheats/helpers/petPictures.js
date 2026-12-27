/**
 * Pet and monster pictures, read from the running game's own sprite (a pet is one of its monsters). Nothing is saved:
 * the server hands each one to the menu.
 */

import { cList, gameContext, monsterDefs } from "../core/globals.js";
import { drawToPng, noPicture, readDrawn } from "./readCanvas.js";

// Each monster's idle frames and the part of them it fills, by monster key, worked out once per game session.
const idleOf = new Map();

// ponytail: resource 2 is the game's "Monster" sprite, which holds every monster's animation (checked 2026-11-23).
const MONSTER_SPRITE = 2;
// The game loads the sprite with the first monster it shows. Loading it here instead stalls the game for about a second
// (character select), so until then there are no pictures and the menu asks again.
const areMonstersLoaded = () => MONSTER_SPRITE in gameContext["com.stencyl.Data"].get().resources.map.h;
const isMonster = (key) => Object.prototype.hasOwnProperty.call(monsterDefs, key);

/** What the menu gets for a monster whose picture can come once the game has loaded its monsters (see isMonsterLate). */
export const MONSTERS_LATE = { again: "monsters" };
/** Whether the game may have a picture of this monster and hasn't loaded its monsters yet. Reads no canvas. */
export const isMonsterLate = (key) => isMonster(key) && !idleOf.has(key) && !areMonstersLoaded();

/**
 * A pet's idle frames (the ones the game's pet menu loops: it jumps back to frame 0 at the monster's MovingFrame) and
 * the box the pet fills across them. A frame also holds room for the death animation, which the picture leaves out.
 * Null for a pet with no picture; undefined while the game hasn't loaded its monsters yet (asked again later).
 */
function readIdle(key) {
    if (!areMonstersLoaded()) return undefined;
    const sprite = gameContext["com.stencyl.Data"].get().resources.get(MONSTER_SPRITE);
    const anim = Object.values(sprite.animations.h).find((entry) => entry.animName === key);
    if (!anim?.frames[0]?.readable) return null;
    const def = monsterDefs[key].h;
    // A pet without a MovingFrame (w5c2) plays up to its death frames.
    const count = Number(def.MovingFrame) || Number(def.DeathFrame) || anim.frames.length;
    const canvases = anim.frames.slice(0, count).map((frame) => frame.image.buffer.__srcCanvas);
    const { width, height } = canvases[0];
    // Every idle frame drawn over one another, read back once: the pixels the pet ever fills.
    const union = readDrawn(width, height, (pen) => canvases.forEach((canvas) => pen.drawImage(canvas, 0, 0)));
    const pixels = new Uint32Array(union.data.buffer, width * 4); // from under its first line
    const bounds = { left: width, top: height, right: 0, bottom: 0 };
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (!(pixels[y * width + x] >>> 24)) continue; // see-through, whatever its colour (see readDrawn)
            if (x < bounds.left) bounds.left = x;
            if (x >= bounds.right) bounds.right = x + 1;
            if (y < bounds.top) bounds.top = y;
            bounds.bottom = y + 1;
        }
    }
    if (bounds.right <= bounds.left) return undefined; // nothing on them now: asked again later
    // `feet`: the point the game grows the pet around (its animation's origin, bottom middle).
    const feet = { x: Number(anim.originX), y: Number(anim.originY) };
    return { canvases, bounds, feet, durations: anim.durations.slice(0, count).map(Number) };
}

/**
 * A pet's idle frames, the box they fill and its feet (see readIdle), read once per game session. Null for a pet with
 * no picture; undefined while the game hasn't loaded its monsters yet.
 *
 * @param {number} id - the pet's index in CompanionDB
 */
export function getPetSprite(id) {
    return monsterSprite(petKey(id));
}

const petKey = (id) => String(cList.CompanionDB[id]?.[0]);
/** isMonsterLate for a pet, by its index in CompanionDB. */
export const isPetLate = (id) => isMonsterLate(petKey(id));

// A monster's idle frames by its key; null for a key the game has no monster for.
function monsterSprite(key) {
    if (!isMonster(key)) return null;
    let pet = idleOf.get(key);
    if (pet === undefined) {
        pet = readIdle(key);
        if (pet !== undefined) idleOf.set(key, pet);
    }
    return pet;
}

/**
 * One pet's picture as a PNG data URL, at the size the game draws it, cut to the pet.
 *
 * `idle` false: frame 0, the pet standing still. `idle` true: its idle frames side by side in one strip, with how long
 * each one shows. Both are cut the same way, so frame 0 of the strip is the still.
 * Null when the game has no picture (pets 93 and 97) or won't hand the canvas over (disposed or unreadable images);
 * MONSTERS_LATE while the game hasn't loaded its monsters.
 * About 1 ms a pet the first time; the menu asks for a few at a time, since all 177 in one go stalls the game a frame.
 *
 * @param {number} id - the pet's index in CompanionDB
 * @param {boolean} [idle]
 * @returns {Promise<{ png: string, width: number, height: number, durations: number[] } | { again: "monsters" } | null>}
 */
export function getPetPicture(id, idle = false) {
    return monsterPicture(() => petKey(id), idle);
}

/**
 * A monster's picture by its key (frogG, mushG), as getPetPicture: the Death Note's mobs.
 *
 * @param {string} key - a key of MonsterDefinitionsGET
 * @param {boolean} [idle]
 * @returns {Promise<{ png: string, width: number, height: number, durations: number[] } | { again: "monsters" } | null>}
 */
export function getMonsterPicture(key, idle = false) {
    return monsterPicture(() => String(key), idle);
}

/**
 * A monster standing still, as a place on its frame 0 (cut as getMonsterPicture cuts it), for a strip of several
 * (getGamePictures). Null for a key without a picture, or while the game hasn't loaded its monsters yet.
 *
 * @param {string} key - a key of MonsterDefinitionsGET
 * @returns {{ source: HTMLCanvasElement, x: number, y: number, width: number, height: number } | null}
 */
export function getMonsterStill(key) {
    const sprite = monsterSprite(key);
    if (!sprite) return null;
    const { left, top, right, bottom } = sprite.bounds;
    return { source: sprite.canvases[0], x: left, y: top, width: right - left, height: bottom - top };
}

async function monsterPicture(keyOf, idle) {
    try {
        const key = keyOf();
        if (isMonsterLate(key)) return MONSTERS_LATE;
        const pet = monsterSprite(key);
        if (!pet) return null;
        const { left, top, right, bottom } = pet.bounds;
        const width = right - left;
        const height = bottom - top;
        const frames = idle ? pet.canvases : pet.canvases.slice(0, 1);
        const png = await drawToPng(width * frames.length, height, (pen) =>
            frames.forEach((canvas, index) =>
                pen.drawImage(canvas, left, top, width, height, index * width, 0, width, height)
            )
        );
        return { png, width, height, durations: pet.durations.slice(0, frames.length) };
    } catch (error) {
        // A canvas the browser won't read back (Steam's file:// page, if it ever taints one) shows the name instead,
        // until it's asked for again.
        return noPicture(error);
    }
}

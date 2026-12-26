/**
 * Actor parts: what an actor never uses isn't made.
 *
 * The game gives every monster, item and scenery piece a picture holder, a hit box and an origin for each animation of
 * its kind, 253 of each for a monster, though it shows one or two. That is a good part of the freeze on a map change and
 * most of the memory an actor takes. Here each set is made, by the game's own addAnim, the first time it is asked for.
 */
import { cheatConfig } from "./state.js";
import { gameContext } from "./globals.js";
import { defineHook } from "./hooks.js";

const MAPS = ["shapeMap", "animationMap", "originMap"];
const MAKE = Symbol("make a part"); // on an actor's maps: makes one of its parts
const shelves = new WeakMap(); // kind of actor -> its shelves, or null when its parts can't wait

// Filling the maps, making them (a class's __class__ is its constructor) and taking the actor apart: these may do more
// than read a part by name. The last goes through the whole map, but only needs what was made.
const OWN_WAY = ["addAnim", "__class__", "destroy"];

/**
 * The actor's methods, if the game still takes parts out of the three maps one by one, by name: a part not made yet
 * would be missing for one that goes through a whole map.
 */
function takenByName(methods) {
    for (const [name, { value }] of Object.entries(Object.getOwnPropertyDescriptors(methods))) {
        if (typeof value !== "function" || OWN_WAY.includes(name)) continue;
        for (const [, next] of String(value).matchAll(/\.(?:shapeMap|animationMap|originMap)\b([^;]{0,3})/g))
            if (!next.startsWith(".h[")) return null;
    }
    return methods;
}

/** For each of the three maps an object that makes a kind's parts when they are read; an actor's maps inherit from it. */
function shelvesOf(kind) {
    if (shelves.has(kind)) return shelves.get(kind);
    const anims = Object.values(kind.animations.h);
    const names = new Set(anims.map((anim) => anim.animName));
    const made = names.size === anims.length ? MAPS.map(() => Object.create(null)) : null;
    for (const anim of made ? anims : [])
        for (const shelf of made)
            Object.defineProperty(shelf, anim.animName, {
                get() {
                    this[MAKE](anim);
                    return this[anim.animName];
                },
                // The part goes on the actor's own map, and is read from there from then on.
                set(value) {
                    const own = { value, writable: true, enumerable: true, configurable: true };
                    Object.defineProperty(this, anim.animName, own);
                },
            });
    shelves.set(kind, made);
    return made;
}

let checked = false;
let gameAlone = false; // a game update changed what addAnim does

/** Make one part as always, to see that addAnim still only fills the maps, and take it out again. */
function check(actor, anim, callOriginal) {
    const before = { ...actor };
    callOriginal();
    const same = Object.keys(actor).every((key) => Object.is(actor[key], before[key]));
    gameAlone = !same || !actor.animationMap.h[anim.animName] || !actor.originMap.h[anim.animName];
    if (gameAlone) console.error("Actor parts: a game update changed them, the game makes all of them at once again");
    else for (const map of MAPS) delete actor[map].h[anim.animName];
    checked = true;
}

// Around: not making a part means leaving the game's addAnim out.
defineHook(
    {
        id: "actorParts",
        target: () => takenByName(gameContext["com.stencyl.models.Actor"].prototype),
        method: "addAnim",
        around: true,
    },
    function (callOriginal, anim) {
        // Mode 0 has real physics bodies, which compare hit boxes; the game's stand-in animation has no kind.
        const canWait = this.physicsMode !== 0 && anim.parent && anim.parent === this.sprite;
        if (gameAlone || !cheatConfig.fastActors || !canWait) return callOriginal();
        if (this.animationMap.h[MAKE]) return;
        const made = shelvesOf(anim.parent);
        if (!made) return callOriginal();
        if (!checked) check(this, anim, callOriginal);
        if (gameAlone) return;
        const make = (part) => {
            callOriginal([part]);
            // One without a hit box stays without: asking for it again must not make the others anew.
            for (const map of MAPS)
                if (!Object.prototype.hasOwnProperty.call(this[map].h, part.animName))
                    Object.defineProperty(this[map].h, part.animName, { value: undefined, writable: true });
        };
        MAPS.forEach((map, i) => {
            this[map].h = Object.defineProperty(Object.create(made[i]), MAKE, { value: make });
        });
    }
);

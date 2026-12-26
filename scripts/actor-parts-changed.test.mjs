// A game update whose addAnim does more than fill the three maps: the game makes all parts again, told once.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadGame } from "./known-bugs/index.mjs";

const { context } = await loadGame({ setupDone: false });
let made = 0;
class Actor {
    constructor(kind) {
        Object.assign(this, { physicsMode: 1, sprite: kind, parts: 0 });
        for (const name of ["animationMap", "shapeMap", "originMap"]) this[name] = { h: Object.create(null) };
        for (const anim of Object.values(kind.animations.h)) this.addAnim(anim);
    }
    addAnim(anim) {
        made++;
        this.parts++;
        for (const name of ["animationMap", "shapeMap", "originMap"]) this[name].h[anim.animName] = { anim };
    }
}
context["com.stencyl.models.Actor"] = Actor;
const { setup } = await importRepo("src/cheats/core/setup.js");
await setup.call(context);
const errors = [];
console.error = (...args) => errors.push(args.join(" "));

test("every part is made, for the first actor too", () => {
    const kind = { animations: { h: {} } };
    for (let i = 0; i < 5; i++) kind.animations.h[i] = { parent: kind, animName: `walk ${i}` };
    for (const actor of [new Actor(kind), new Actor(kind)]) {
        assert.equal(actor.parts, 5);
        for (const name of ["animationMap", "shapeMap", "originMap"])
            assert.equal(Object.keys(actor[name].h).length, 5, name);
    }
    assert.equal(made, 10);
    assert.equal(errors.length, 1);
    assert.match(errors[0], /^Actor parts:/);
});

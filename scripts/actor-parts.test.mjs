// Actors that make their parts when first asked: every actor shows, measures and collides as one with all its parts, and
// an update that changes how the game keeps them makes the injector leave them alone.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { importRepo, loadGame } from "./known-bugs/index.mjs";

const { context, state } = await loadGame({ setupDone: false });
const { cheatConfig } = state;

const made = { pictures: 0, boxes: 0 };
/** The game's string map: a plain object in `h`. */
const map = () => ({ h: Object.create(null) });

// The game's actor, as far as its animations go.
class Actor {
    constructor(kind, physicsMode = 1) {
        this.physicsMode = physicsMode;
        for (const name of ["animationMap", "shapeMap", "originMap"]) this[name] = map();
        this.sprite = kind;
        this.currAnimationName = "";
        for (const anim of Object.values(kind.animations.h)) {
            this.addAnim(anim);
            if (anim.animID === kind.defaultAnimation) this.defaultAnim = anim.animName;
        }
        this.addAnim({ parent: null, animName: "recyclingDefault", width: 1, height: 1, boxes: [] });
        this.switchAnimation(this.defaultAnim);
    }
    addAnim(anim) {
        if (anim.boxes) {
            made.boxes++;
            this.shapeMap.h[anim.animName] = anim.boxes.map((box) => ({ ...box, owner: this }));
        }
        made.pictures++;
        this.animationMap.h[anim.animName] = { model: anim, frame: 0, visible: false };
        this.originMap.h[anim.animName] = { x: anim.width / 2, y: anim.height / 3 };
    }
    switchAnimation(name) {
        const picture = this.animationMap.h[name];
        if (name === this.currAnimationName || !picture) return;
        if (this.currAnimation) this.currAnimation.visible = false;
        this.currAnimationName = name;
        this.currAnimation = picture;
        picture.visible = true;
        this.origin = this.originMap.h[name];
        if (this.shapeMap.h[name]) this.box = this.shapeMap.h[name];
        picture.frame++;
    }
    addAnimation(name, picture) {
        this.animationMap.h[name] = picture;
    }
    destroy() {
        const pictures = this.animationMap.h;
        for (const name of Object.keys(pictures)) pictures[name].visible = false;
        this.animationMap = this.shapeMap = this.originMap = null;
    }
}
// Where the game's classes keep their constructor.
delete Actor.prototype.constructor;
Actor.prototype.__class__ = Actor;
context["com.stencyl.models.Actor"] = Actor;
const { setup } = await importRepo("src/cheats/core/setup.js");
const { hookFailures } = await setup.call(context);

const errors = [];
console.error = (...args) => errors.push(args.join(" "));

/** A kind of actor with `count` animations; every fifth has no hit box, as the game allows. */
function kindOf(count, id = 0) {
    const kind = { defaultAnimation: count >> 1, animations: map() };
    for (let i = 0; i < count; i++) {
        const boxes = i % 5 === 4 ? null : [{ x: i, y: id, width: 10 + i, height: 20 }];
        kind.animations.h[i] = {
            parent: kind,
            animID: i,
            animName: `${id} walks ${i}`,
            width: 30 + i,
            height: 40,
            boxes,
        };
    }
    return kind;
}
const namesOf = (kind) => Object.values(kind.animations.h).map((anim) => anim.animName);
const boxesOf = (actor) => actor.box?.map(({ owner, ...box }) => ({ ...box, own: owner === actor }));
const look = (actor) => ({
    name: actor.currAnimationName,
    picture: actor.currAnimation && { ...actor.currAnimation, model: actor.currAnimation.model.animID },
    origin: actor.origin,
    box: boxesOf(actor),
    defaultAnim: actor.defaultAnim,
});
const asTheGame = (work) => {
    cheatConfig.fastActors = false;
    const result = work();
    cheatConfig.fastActors = true;
    return result;
};

beforeEach(() => {
    cheatConfig.fastActors = true;
    errors.length = 0;
    made.pictures = made.boxes = 0;
});

test("its hook installs", () => {
    assert.deepEqual(
        hookFailures.filter((failure) => failure.startsWith("actorParts")),
        []
    );
});

test("63 kinds, every animation there and back: the same as with all parts made", () => {
    let compared = 0;
    for (let id = 0; id < 63; id++) {
        const kind = kindOf(1 + ((id * 7) % 25), id);
        const own = asTheGame(() => new Actor(kind));
        const ours = new Actor(kind);
        const names = namesOf(kind);
        for (const name of [...names, "no such animation", ...names.toReversed()]) {
            own.switchAnimation(name);
            ours.switchAnimation(name);
            assert.deepEqual(look(ours), look(own), `kind ${id}, ${name}`);
            compared++;
        }
        const pictures = [own.animationMap.h, ours.animationMap.h];
        own.destroy();
        ours.destroy();
        for (const all of pictures) for (const name in all) assert.equal(all[name].visible, false);
    }
    assert.ok(compared > 1339, `${compared} compared`);
    assert.deepEqual(errors, []);
});

test("a monster with 253 animations makes only what it shows, each once", () => {
    const kind = kindOf(253);
    new Actor(kind); // the first of all actors is also the check
    made.pictures = 0;
    const monster = new Actor(kind);
    assert.equal(made.pictures, 2, "the one it starts with and the game's stand-in");
    const [first, , , , withoutBox] = namesOf(kind);
    const picture = monster.animationMap.h[withoutBox];
    assert.equal(monster.shapeMap.h[withoutBox], undefined);
    assert.equal(monster.shapeMap.h[withoutBox], undefined);
    assert.equal(monster.animationMap.h[withoutBox], picture, "asking for a missing hit box makes no new picture");
    assert.notEqual(monster.animationMap.h[first], new Actor(kind).animationMap.h[first], "each actor has its own");
});

test("an animation the game sets by hand stays", () => {
    const kind = kindOf(6);
    const actor = new Actor(kind);
    const own = { model: kind.animations.h[1], frame: 0 };
    actor.addAnimation(namesOf(kind)[1], own);
    assert.equal(actor.animationMap.h[namesOf(kind)[1]], own);
});

test("actors with real physics bodies, and kinds that use a name twice, get all their parts", () => {
    const kind = kindOf(8);
    new Actor(kind, 0);
    assert.equal(made.pictures, 9);
    kind.animations.h[7].animName = kind.animations.h[6].animName;
    const twice = { ...kind };
    for (const anim of Object.values(twice.animations.h)) anim.parent = twice;
    made.pictures = 0;
    new Actor(twice);
    assert.equal(made.pictures, 9);
});

test("a game that goes through a whole map of parts is left alone", async () => {
    const { listHooks } = await importRepo("src/cheats/core/hooks.js");
    const { target } = listHooks().find((hook) => hook.id === "actorParts");
    assert.equal(target(), Actor.prototype);
    Actor.prototype.countParts = function () {
        return Object.keys(this.animationMap.h).length;
    };
    assert.equal(target(), null, "read by name again, through a whole map");
    Actor.prototype.countParts = function () {
        const parts = this.animationMap;
        return Object.keys(parts.h).length;
    };
    assert.equal(target(), null);
    delete Actor.prototype.countParts;
});

// The quest list, sorted by a copy of how the game does it: with our order going in, the same list comes out of far less
// work, whatever quests a character has.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { importRepo, loadGame } from "./known-bugs/index.mjs";

const { context, gga, state } = await loadGame({ setupDone: false });
const { cheatConfig } = state;

// Quest givers by world as in the game's lists 19, 20, 21, 58, 79, 80; the last two are in none of them.
const WORLD_LISTS = [19, 20, 21, 58, 79, 80];
const givers = Array.from(
    { length: 30 },
    (_, i) => `${"QWERTYUIOPASDFGHJKLZXCVBNM"[i % 26]}${"aeiou"[i % 5]}giver${i}`
);
const names = givers.flatMap((giver, i) => Array.from({ length: 1 + (i % 9) }, (_, n) => `${giver}${n + 1}`));
const lists = { RANDOlist: Array.from({ length: 120 }, () => []), SceneNPCquestOrder: names, SceneNPCquestInfo: [] };
givers.slice(0, 28).forEach((giver, i) => lists.RANDOlist[WORLD_LISTS[i % 6]].push(giver));
names.forEach((name) => lists.SceneNPCquestInfo.push([name, name.replace(/\d$/, ""), "0"]));
const letters = ["_", ..."abcdefghijklmnopqrstuvwxyz"];

let compared = 0;
let writesDone = false; // a game that marks a quest while it sorts
class QuestWindow {
    constructor() {
        this.wrapper = { enabled: true };
        this._GeneralINFO = Array.from({ length: 80 }, () => [0, 0, 0, 0, 0, 1]);
    }
    // The game's sort: each quest goes in before the first one that ranks higher, every rank worked out on the spot.
    _event_QuestLISTS() {
        if (!this.wrapper.enabled || this._GeneralINFO[10][5] !== 1) return;
        this._GeneralINFO[10][5] = 0;
        const rank = (name) => {
            const { RANDOlist, SceneNPCquestInfo, SceneNPCquestOrder } = gga.CustomLists.h;
            const giver = SceneNPCquestInfo[SceneNPCquestOrder.indexOf(name)][1];
            const world = WORLD_LISTS.findIndex((list) => RANDOlist[list].includes(giver));
            const at = (i) => gga.Number2Letter.indexOf(name.toLowerCase().charAt(i));
            return 1000 * (at(0) - (world < 0 ? 0 : 800 - 100 * world)) + (2 * at(1) + 0.01 * at(2));
        };
        for (const [slot, value] of [
            [12, 1],
            [11, 0],
        ]) {
            const sorted = [];
            for (const name of Object.keys(gga.QuestComplete.h).filter(
                (quest) => gga.QuestComplete.h[quest] === value
            )) {
                const place = sorted.findIndex((other) => (compared++, rank(name) < rank(other)));
                sorted.splice(place < 0 ? sorted.length : place, 0, name);
            }
            this._GeneralINFO[slot] = sorted;
        }
        if (writesDone) gga.QuestComplete.h[names[0]] = 1;
    }
}
context["scripts.ActorEvents_116"] = QuestWindow;
const { setup } = await importRepo("src/cheats/core/setup.js");
const { hookFailures } = await setup.call(context);

const errors = [];
console.error = (...args) => errors.push(args.join(" "));

/** The list the window makes for these quests, and how often it compared two. */
function sort(quests) {
    gga.QuestComplete = quests;
    compared = 0;
    const page = new QuestWindow();
    page._event_QuestLISTS(10);
    assert.equal(gga.QuestComplete, quests, "the character's quests are the game's own again");
    return { open: page._GeneralINFO[11], done: page._GeneralINFO[12], compared };
}

beforeEach(() => {
    cheatConfig.fastQuestList = true;
    gga.CustomLists = { h: lists };
    gga.Number2Letter = letters;
    writesDone = false;
    errors.length = 0;
});

test("its hook installs", () => {
    assert.deepEqual(
        hookFailures.filter((failure) => failure.startsWith("questList")),
        []
    );
});

test("64 states of a character's quests give the game's own list", () => {
    let seed = 7;
    const random = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    const states = [{}, { [names[5]]: 1 }, Object.fromEntries(names.map((name) => [name, 1]))];
    while (states.length < 64) {
        const mixed = names.toSorted(() => random() - 0.5).map((name) => [name, Math.floor(random() * 3) - 1]);
        states.push(Object.fromEntries(mixed));
    }
    for (const [i, h] of states.entries()) {
        cheatConfig.fastQuestList = false;
        const { compared: before, ...own } = sort({ h });
        cheatConfig.fastQuestList = true;
        const { compared: after, ...ours } = sort({ h });
        assert.deepEqual(ours, own, `state ${i}`);
        if (Object.keys(h).length > 1) assert.ok(after * 4 < before, `${before} compared, now ${after}`);
    }
    assert.deepEqual(errors, []);
});

test("a quest the game marks while it sorts is kept", () => {
    writesDone = true;
    const quests = { h: { [names[0]]: 0, [names[3]]: 1 } };
    sort(quests);
    assert.equal(quests.h[names[0]], 1);
});

// Last: from here on the game sorts alone.
test("when the game's lists changed, the game sorts alone, told once", () => {
    const quests = { h: Object.fromEntries(names.map((name) => [name, 0])) };
    const { open } = sort(quests);
    gga.CustomLists = { h: { ...lists, RANDOlist: Object.assign([...lists.RANDOlist], { 80: undefined }) } };
    assert.throws(() => sort(quests)); // this copy of the game needs the list too
    gga.CustomLists = { h: lists };
    const again = sort(quests);
    assert.deepEqual(again.open, open);
    assert.ok(again.compared > names.length * 10, "sorted by the game alone");
    sort(quests);
    assert.equal(errors.length, 1);
    assert.match(errors[0], /quest list/i);
});

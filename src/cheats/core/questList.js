/**
 * Quest list: the game sorts it in a moment, instead of freezing for it on every map change.
 *
 * On entering a map the game puts every quest in its place by hand, and looks both quests up about 14 times each time it
 * compares two. With a few hundred quests that is a sixth of a second. It is quick when each quest belongs before all
 * the ones already placed, so the quests are handed to it in that order. The game still sorts: the list is its own.
 */
import { cheatConfig } from "./state.js";
import { events, gga } from "./globals.js";
import { defineHook } from "./hooks.js";

// The game's lists of quest givers, one per world, and how far forward each puts its quests.
const WORLDS = [
    [19, 800],
    [20, 700],
    [21, 600],
    [58, 500],
    [79, 400],
    [80, 300],
];

/** The same quests, last in the list first. Quests of equal rank stay in the order they have, as the game keeps them. */
function lastFirst(quests) {
    const { RANDOlist, SceneNPCquestInfo, SceneNPCquestOrder } = gga.CustomLists.h;
    const rows = new Map(SceneNPCquestOrder.map((name, row) => [name, row]).reverse()); // the first row of a name counts
    const letterAt = (name, i) => gga.Number2Letter.indexOf(name.toLowerCase().charAt(i));
    const rank = (name) => {
        const giver = SceneNPCquestInfo[rows.get(name)][1];
        const forward = WORLDS.find(([list]) => RANDOlist[list].includes(giver))?.[1] ?? 0;
        return 1000 * (letterAt(name, 0) - forward) + (2 * letterAt(name, 1) + 0.01 * letterAt(name, 2));
    };
    return Object.fromEntries(
        Object.keys(quests)
            .map((name) => [name, rank(name)])
            .sort((a, b) => b[1] - a[1])
            .map(([name]) => [name, quests[name]])
    );
}

let gameAlone = false; // a game update changed the lists this reads

// Around: the game reads the quests while it sorts, so they have to be in order before it runs.
defineHook(
    { id: "questList", target: () => events(116).prototype, method: "_event_QuestLISTS", around: true },
    function (callOriginal) {
        // Asked for in every step of the game; it only sorts when this mark is set.
        if (this._GeneralINFO?.[10]?.[5] !== 1 || gameAlone || !cheatConfig.fastQuestList) return callOriginal();
        const own = gga.QuestComplete;
        let ordered;
        try {
            ordered = lastFirst(own.h);
        } catch (error) {
            gameAlone = true;
            console.error("Quest list: the game sorts it alone, as without the injector:", error);
            return callOriginal();
        }
        const handed = Object.assign(Object.create(Object.getPrototypeOf(own)), { h: ordered });
        gga.QuestComplete = handed;
        try {
            return callOriginal();
        } finally {
            if (gga.QuestComplete === handed) gga.QuestComplete = own;
            for (const name in ordered) if (ordered[name] !== own.h[name]) own.h[name] = ordered[name];
        }
    }
);

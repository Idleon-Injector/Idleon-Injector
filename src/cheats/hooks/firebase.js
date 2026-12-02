/**
 * FirebaseStorage hooks (the re-apply on character select is in core/hooks.js)
 *
 * - Companion management (delete, swap, set, get)
 * - Party members
 * - Unban (cleanMarkedFiles)
 * - Steam achievements (prevent duplicates)
 * - Save copies: keep each cloud save for the injector (#32)
 */

import { cheatConfig, cheatState } from "../core/state.js";
import { cList, firebase, gga, monsterDefs } from "../core/globals.js";
import { defineHook } from "../core/hooks.js";
import { captureSaveCopy } from "../core/saveCopy.js";

let readingOwned = false;

/** The player's real companion entries, bypassing the W1 Companion spoof. */
export function getOwnedCompanions() {
    readingOwned = true;
    try {
        return firebase.getCompanionInfoMe() || [];
    } finally {
        readingOwned = false;
    }
}

const companionEntryId = (entry) => parseInt(String(entry).split(",")[0]);

// Around: the fake companion list must not delete or reorder the real ones.
defineHook({ id: "w1.companion", target: () => firebase, method: "deleteCompanion", around: true }, (callOriginal) => {
    if (cheatState.w1.companion) return Promise.resolve(1);
    return callOriginal();
});

// Around: the fake companion list must not delete or reorder the real ones.
defineHook(
    { id: "w1.companion", target: () => firebase, method: "swapCompanionOrder", around: true },
    (callOriginal) => {
        if (cheatState.w1.companion) return Promise.resolve(1);
        return callOriginal();
    }
);

// The follower from before the game's pick under the cheat, for the read in the same turn that still expects it (see
// below). It lasts only that turn, so no later read (the injector's, the next frame's) gets it.
let followerBeforePick = null;

// Around: the game passes a place in the fake list, which the server would read as a place in the real one. The pick
// is kept here, as the pet's id, and never sent. The game waits for its server's answer: right after asking it reads
// the follower once more, in the same turn (the pets menu's click, N.js), and then waits for that to change (it says
// "Waiting for server." meanwhile). Here the answer is at once, so a read in that turn gets the follower from before
// and every read after it the pick. Nothing else reads in that turn: the game draws the follower when it makes the
// player's actor, never inside the menu's click.
defineHook(
    { id: "w1.companion", target: () => firebase, method: "setCompanionFollower", around: true },
    (callOriginal, place) => {
        if (!cheatState.w1.companion) return callOriginal();
        const entry = firebase.getCompanionInfoMe()?.[place];
        if (entry === undefined) return;
        followerBeforePick = firebase.getCurrentCompanion();
        cheatConfig.w1.companion.current = String(companionEntryId(entry));
        Promise.resolve().then(() => (followerBeforePick = null));
    }
);

// A configured list names the pets to fake-own, it does not describe the whole
// collection: the player's real companions are merged back in, entries the config
// mentions winning on id. Partial lists must preserve unrelated owned pets.
const mergeWithOwnedCompanions = (entries, owned) => {
    const byId = new Map(owned.map((entry) => [companionEntryId(entry), entry]));
    entries.forEach((entry) => byId.set(companionEntryId(entry), entry));
    return [...byId.values()];
};

defineHook({ id: "w1.companion", target: () => firebase, method: "getCompanionInfoMe" }, (base) => {
    if (!cheatState.w1.companion || readingOwned) return base;
    // Pet-token picks (OptionsListAccount[606]) stay out of the fake list: the game
    // refunds a token whose pet looks owned, which would drop it from the save.
    const tokenIds = gga.OptionsListAccount[606] ? String(gga.OptionsListAccount[606]).split(",") : [];
    const isNotToken = (entry) => !tokenIds.includes(String(companionEntryId(entry)));
    if (!cheatConfig.w1.companion.companions) {
        return Array.from({ length: cList.CompanionDB.length }, (_, index) => `${index},0,0,0,1`).filter(
            (entry) => monsterDefs[cList.CompanionDB[parseInt(entry)][0]]?.h.Name && isNotToken(entry)
        );
    }
    const companions = cheatConfig.w1.companion.companions;
    if (typeof companions === "string") {
        const entries = companions
            .split(",")
            .map((entry) => entry.trim().split(":"))
            .filter(([id]) => /^\d+$/.test(id))
            // Bare IDs retain the legacy Pets+ tier; :0 requests the normal tier.
            .map(([id, tier]) => `${Number(id)},0,0,0,${tier === "0" ? "0" : "1"}`);
        return mergeWithOwnedCompanions(entries.filter(isNotToken), base || []);
    }
    if (Array.isArray(companions)) {
        const entries = companions.map((entry) => {
            if (typeof entry === "number") return `${entry},0,0,0,1`;
            if (typeof entry === "string" && !entry.includes(",")) return `${entry},0,0,0,1`;
            return entry;
        });
        return mergeWithOwnedCompanions(entries.filter(isNotToken), base || []);
    }
    return companions;
});

// Around: the game would ask the server for the real follower, which the fake list replaces. The game finds the
// follower in the list by its whole entry (its pets menu marks it that way), so the pick comes back as that entry.
defineHook(
    { id: "w1.companion", target: () => firebase, method: "getCurrentCompanion", around: true },
    (callOriginal) => {
        if (!cheatState.w1.companion) return callOriginal();
        if (followerBeforePick !== null) {
            const before = followerBeforePick;
            followerBeforePick = null;
            return before;
        }
        const id = Number(cheatConfig.w1.companion.current);
        // A hand-written list in the config may not be an array; then the id is all the game gets, as before.
        const list = firebase.getCompanionInfoMe();
        const entry = Array.isArray(list) ? list.find((listed) => companionEntryId(listed) === id) : undefined;
        return entry ?? cheatConfig.w1.companion.current;
    }
);

// Around: cleaning marked files is what the unban prevents, so it must not run.
defineHook({ id: "unban", target: () => firebase, method: "cleanMarkedFiles", around: true }, (callOriginal) => {
    if (cheatConfig.unban) return;
    return callOriginal();
});

defineHook({ id: "wide.autoparty", target: () => firebase, method: "getPartyMembers" }, (base) => {
    if (!cheatState.wide.autoparty) return base;

    if (Array.isArray(base) && base.length > 0 && base.length < 10) {
        const playersToAdd = 11 - base.length;
        const otherPlayers = gga.OtherPlayers.h;
        const names = Object.keys(otherPlayers).slice(1, playersToAdd);
        for (const name of names) {
            base.push([name, base[0][1], 0]);
        }
    }
    return base;
});

const achieveList = [];

// Around: an achievement sent twice can't be unsent, so repeats must not reach the game.
defineHook({ id: "steamachieve", target: () => firebase, method: "areaCheck", around: true }, (callOriginal, id) => {
    if (!cheatConfig.steamachieve) return;
    if (achieveList.includes(id)) return;
    achieveList.push(id);
    return callOriginal();
});

// After the game has sent its save to the cloud, keep a copy of it for the injector's server to store.
defineHook({ id: "saveCopies", target: () => firebase, method: "commitSave" }, (base) => {
    captureSaveCopy();
    return base;
});

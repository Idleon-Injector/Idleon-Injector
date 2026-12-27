/**
 * FirebaseStorage hooks (the re-apply on character select is in core/hooks.js)
 *
 * - Companion follower (set, get), and the cheat's pets in the game's lists (showInGame: list, delete, swap)
 * - Party members
 * - Unban (cleanMarkedFiles)
 * - Steam achievements (prevent duplicates)
 * - Save copies: keep each cloud save for the injector (#32)
 * - Cloud save watch: when each save began
 * - What was changed of characters not in play goes into the cloud save
 */

import { cheatConfig, cheatState } from "../core/state.js";
import { cList, firebase, gga } from "../core/globals.js";
import { defineHook } from "../core/hooks.js";
import { cloudSaveBegun } from "../core/cloudSave.js";
import { saveOtherCharacters } from "../core/otherCharacters.js";
import { captureSaveCopy } from "../core/saveCopy.js";
import { cheatTier, showsCheatPets } from "../helpers/companionTiers.js";
import { saveOthersPlaces } from "../helpers/mapPlaces.js";

// W1 companions: the game's pet lists stay the player's own (the cheat's bonuses come through events579.js), unless
// w1.companion.showInGame puts the cheat's pets in them (below). The pet that follows is whichever was picked last: the
// player's own, or the injector's pick (w1 follower, the Pets page), kept in cheatConfig.w1.companion.current
// ("" = none) and shown only while the cheat is on.

// showInGame: the cheat's pets at their tiers, the player's other pets kept. The game builds its bonus tables from this
// list, and the bonus readers in events579.js answer the same values, so nothing counts twice.
defineHook({ id: "w1.companion", target: () => firebase, method: "getCompanionInfoMe" }, (base) => {
    if (!showsCheatPets()) return base;
    const byId = new Map((base || []).map((entry) => [parseInt(String(entry)), entry]));
    cList.CompanionDB.forEach((_, id) => {
        const tier = cheatTier(id);
        if (tier !== null) byId.set(id, `${id},0,0,0,${tier}`);
    });
    return [...byId.values()];
});

// Around: the shown list isn't the real one, so deleting or reordering by its places must not reach the server.
defineHook({ id: "w1.companion", target: () => firebase, method: "deleteCompanion", around: true }, (callOriginal) =>
    showsCheatPets() ? Promise.resolve(1) : callOriginal()
);

// Around: the shown list isn't the real one, so deleting or reordering by its places must not reach the server.
defineHook(
    { id: "w1.companion", target: () => firebase, method: "swapCompanionOrder", around: true },
    (callOriginal) => (showsCheatPets() ? Promise.resolve(1) : callOriginal())
);

// The follower the pets menu showed before a pick of the follower it doesn't show, for its read in the same turn.
let shownBeforePick = null;

// A pick in the game (the Dog's MANAGE menu, or the new pet it makes follow) is newer than the injector's. Right after
// asking, the menu reads the follower once more in the same turn and waits until a read differs from that one (N.js).
// Picking the pet that really follows while the injector's shows, the server changes nothing: that one read gets the
// injector's pick, so the next one differs.
defineHook({ id: "w1.companion", target: () => firebase, method: "setCompanionFollower" }, (base, place) => {
    const shown = firebase.getCurrentCompanion();
    cheatConfig.w1.companion.current = "";
    const real = firebase.getCurrentCompanion();
    if (shown !== real && firebase.getCompanionInfoMe()?.[place] === real) {
        shownBeforePick = shown;
        Promise.resolve().then(() => (shownBeforePick = null));
    }
    return base;
});

// Declared after the hook above, so it wraps it. The pick becomes the injector's and is never sent; the menu's read in
// the same turn gets the follower from before, so the next read is the change it waits for.
// Around: while showInGame shows the cheat's pets the place is in that list, which the server would read as a real one.
defineHook(
    { id: "w1.companion", target: () => firebase, method: "setCompanionFollower", around: true },
    (callOriginal, place) => {
        if (!showsCheatPets()) return callOriginal();
        const entry = firebase.getCompanionInfoMe()[place];
        if (entry === undefined) return;
        shownBeforePick = firebase.getCurrentCompanion();
        cheatConfig.w1.companion.current = String(parseInt(String(entry)));
        Promise.resolve().then(() => (shownBeforePick = null));
    }
);

// The injector's pick as the game's entry: the player's own when they have that pet, so the pets menu marks it. While
// showInGame shows the cheat's pets, the real follower comes back as its entry in that list, for the same reason.
defineHook({ id: "w1.companion", target: () => firebase, method: "getCurrentCompanion" }, (base) => {
    if (shownBeforePick !== null) {
        const shown = shownBeforePick;
        shownBeforePick = null;
        return shown;
    }
    if (!cheatState.w1.companion) return base;
    const picked = String(cheatConfig.w1.companion.current ?? "");
    const pickedId = /^\d+$/.test(picked) ? Number(picked) : null;
    if (pickedId === null && !showsCheatPets()) return base;
    const id = pickedId ?? parseInt(String(base));
    const listed = (firebase.getCompanionInfoMe() || []).find((entry) => parseInt(String(entry)) === id);
    if (pickedId === null) return listed ?? base;
    return listed ?? `${id},0,0,0,${cheatTier(id) === 1 ? 1 : 0}`;
});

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

defineHook({ id: "cloudSave", target: () => firebase, method: "commitSave" }, (base) => {
    cloudSaveBegun();
    return base;
});

// Around: commitSave sends the entries added since beginSave, so these have to be added before it runs.
defineHook({ id: "map.places", target: () => firebase, method: "commitSave", around: true }, (callOriginal) => {
    try {
        saveOthersPlaces();
        saveOtherCharacters();
    } catch (error) {
        // The game's own save goes on without them.
        console.error("[save] The other characters' changes weren't added to the cloud save:", error);
    }
    return callOriginal();
});

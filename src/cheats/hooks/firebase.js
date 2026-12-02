/**
 * FirebaseStorage hooks (the re-apply on character select is in core/hooks.js)
 *
 * - Companion follower (set, get)
 * - Party members
 * - Unban (cleanMarkedFiles)
 * - Steam achievements (prevent duplicates)
 * - Save copies: keep each cloud save for the injector (#32)
 */

import { cheatConfig, cheatState } from "../core/state.js";
import { firebase, gga } from "../core/globals.js";
import { defineHook } from "../core/hooks.js";
import { captureSaveCopy } from "../core/saveCopy.js";
import { cheatTier } from "../helpers/companionTiers.js";

// W1 companions: the game's pet lists stay the player's own (the cheat's bonuses come through events579.js). The pet
// that follows is whichever was picked last: the player's own, or the injector's pick (w1 follower, the Pets page),
// kept in cheatConfig.w1.companion.current ("" = none) and shown only while the cheat is on.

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

// The injector's pick as the game's entry: the player's own when they have that pet, so the pets menu marks it.
defineHook({ id: "w1.companion", target: () => firebase, method: "getCurrentCompanion" }, (base) => {
    if (shownBeforePick !== null) {
        const shown = shownBeforePick;
        shownBeforePick = null;
        return shown;
    }
    const picked = String(cheatConfig.w1.companion.current ?? "");
    if (!cheatState.w1.companion || !/^\d+$/.test(picked)) return base;
    const id = Number(picked);
    const owned = (firebase.getCompanionInfoMe() || []).find((entry) => parseInt(String(entry)) === id);
    return owned ?? `${id},0,0,0,${cheatTier(id) === 1 ? 1 : 0}`;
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

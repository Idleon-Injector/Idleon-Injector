import { cList, firebase } from "../core/globals.js";
import { cheatConfig, cheatState } from "../core/state.js";

const entryId = (entry) => parseInt(String(entry).split(",")[0]);

/** The id of the pet that follows the player, as the game draws it (the injector's pick while the cheat is on), or null. */
export function getFollowerId() {
    const entry = firebase.getCurrentCompanion();
    return entry === null || entry === undefined || entry === "" ? null : entryId(entry);
}

/**
 * Make pet `id` follow the player. With the companion cheat on any pet can, and only in the injector: the pick is the
 * injector's (cheatConfig.w1.companion.current), never sent, until a pick in the game replaces it. With it off it must be a pet the player owns, and the game
 * asks its server, the way the Dog's MANAGE menu does; the server's answer comes later, so read the follower back.
 */
export function setFollower(id) {
    if (!Number.isInteger(id) || !cList.CompanionDB[id]) throw new Error("No pet has that id.");
    if (cheatState.w1.companion) {
        cheatConfig.w1.companion.current = String(id);
        return `Pet ${id} follows you while the companion cheat is on.`;
    }
    const place = (firebase.getCompanionInfoMe() || []).findIndex((entry) => entryId(entry) === id);
    if (place < 0) throw new Error("You don't own that pet.");
    firebase.setCompanionFollower(place);
    return `Asked the game to make pet ${id} follow you.`;
}

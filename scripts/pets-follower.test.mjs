// Pets: the Follower line. With the W1 companion cheat on any pet can follow, kept in the config and never sent to the
// game's server; with it off the pick is one of the pets the game owns, and the game asks its server, whose answer the
// page reads back.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";

const fixture = fakeGameData();
const { router, game } = await createFakeApi(fixture);
const { requests } = await loadUi(router);
globalThis.requestAnimationFrame = () => {};
const firebase = game.firebase;
const serverFollower = firebase.setCompanionFollower;

const text = (node) =>
    typeof node === "string" ? node : node?.nodeType === 3 ? node.data : (node?.childNodes ?? []).map(text).join("");
const elements = (node, out = []) => {
    if (node?.nodeType !== 1) return out;
    out.push(node);
    for (const child of node.childNodes) elements(child, out);
    return out;
};
const byClass = (root, name) =>
    elements(root).filter((node) => String(node.attributes.class).split(" ").includes(name));
const one = (root, name) => byClass(root, name)[0];
async function until(check, what, tries = 300) {
    for (let i = 0; i < tries; i++) {
        if (check()) return;
        await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.fail(`timed out waiting for ${what}`);
}

const isHidden = (node) => Boolean(node.hidden ?? node.attributes.hidden);
const isOff = (node) => Boolean(node.disabled ?? node.attributes.disabled);
const followerName = (root) => text(one(root, "follower-picker__name"));
const info = (root) => text(one(root, "character-picker__info"));
const saveState = (root) => text(one(one(root, "follower-picker"), "save-state"));
const options = (root) => byClass(one(root, "follower-picker"), "pick-in-place__option");
const optionNames = (root) => options(root).map((node) => text(one(node, "pick-in-place__option-label")));
// The pets whose row says "Follows you".
const tagged = (root) =>
    byClass(root, "pet-row__follows")
        .filter((node) => !isHidden(node))
        .map((node) => text(one(node.parentNode.parentNode.parentNode.parentNode, "account-row__name")));
const pick = (root, name) =>
    options(root)
        .find((node) => text(node).startsWith(name))
        .listeners.click({});

let root;
const openPage = async (cheatOn, follower = "4,0,0,0,1") => {
    fixture.cheatStates.w1.companion = cheatOn;
    fixture.follower = follower;
    firebase.setCompanionFollower = serverFollower;
    root = (await importRepo("src/ui/pages/world-1/pets/pets.js")).default.component();
    await until(() => followerName(root) && byClass(root, "pet-row").length, "the pets page");
};
const sent = () => {
    const calls = [];
    const original = firebase.setCompanionFollower;
    firebase.setCompanionFollower = (place) => {
        calls.push(place);
        return original(place);
    };
    return calls;
};
const configCurrent = async () => (await (await fetch("/api/config")).json()).cheatConfig.w1.companion.current;

test("cheat on: any pet can be picked; the pick is saved in the config and the game's follower stays", async () => {
    await openPage(true);
    assert.equal(followerName(root), "Glunko Supreme");
    assert.equal(info(root), "Any pet while the companion cheat is on.");
    assert.ok(optionNames(root).length > 50);
    assert.deepEqual(tagged(root), ["Glunko Supreme"]);
    const calls = sent();
    pick(root, "Frog");
    await until(() => saveState(root) === "saved", "the ✓");
    assert.equal(followerName(root), "Frog");
    assert.deepEqual(tagged(root), ["Frog"]);
    assert.equal(await configCurrent(), "10");
    assert.ok(requests.includes("POST /api/config/save"));
    assert.deepEqual(calls, []);
    assert.equal(fixture.follower, "4,0,0,0,1");
});

test("cheat off: only owned pets; the game's server sets the follower and the page reads it back", async () => {
    await openPage(false);
    assert.equal(followerName(root), "Sheepie");
    assert.equal(info(root), "One of your pets. Saved in your game.");
    assert.deepEqual(optionNames(root), ["King Doot", "Rift Slug", "Sheepie", "Bloque"]);
    const calls = sent();
    pick(root, "Bloque");
    await until(() => saveState(root) === "saving…", "saving…");
    await until(() => saveState(root) === "saved", "the ✓");
    assert.deepEqual(calls, [3]);
    assert.equal(fixture.follower, "9,0,0,0,0");
    assert.equal(followerName(root), "Bloque");
    assert.deepEqual(tagged(root), ["Bloque"]);
});

test("picking the pet that already follows asks nothing", async () => {
    await openPage(false);
    const calls = sent();
    pick(root, "Sheepie");
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.deepEqual(calls, []);
    assert.equal(saveState(root), "");
    assert.equal(followerName(root), "Sheepie");
});

test("a server failure is said on the line, trying again is safe, and the next success clears it", async () => {
    await openPage(false);
    firebase.setCompanionFollower = () => {
        throw new Error("fps failed");
    };
    pick(root, "Rift Slug");
    await until(() => saveState(root) === "Couldn't save. Try again.", "the failure");
    assert.equal(followerName(root), "Sheepie");
    assert.equal(fixture.follower, "4,0,0,0,1");
    // Again, still failing: the same words, nothing changed.
    pick(root, "Rift Slug");
    await until(() => saveState(root) === "Couldn't save. Try again.", "the second failure");
    firebase.setCompanionFollower = serverFollower;
    pick(root, "Rift Slug");
    await until(() => saveState(root) === "saved", "the ✓");
    assert.equal(followerName(root), "Rift Slug");
});

test("a server that never answers is said once the page stops reading", async () => {
    await openPage(false);
    firebase.setCompanionFollower = () => {};
    pick(root, "King Doot");
    await until(() => saveState(root) === "The game didn't take it. Try again.", "the timeout", 900);
    assert.equal(followerName(root), "Sheepie");
});

test("a newer pick wins: the older one's late answer and its read are dropped", async () => {
    await openPage(false);
    // The first pick's answer never comes; the second's comes at once.
    let calls = 0;
    firebase.setCompanionFollower = (place) => (++calls === 1 ? undefined : serverFollower(place));
    pick(root, "King Doot");
    await new Promise((resolve) => setTimeout(resolve, 30));
    pick(root, "Bloque");
    await until(() => saveState(root) === "saved", "the newer pick's ✓");
    assert.equal(followerName(root), "Bloque");
    // The older pick stops reading without a failure.
    await new Promise((resolve) => setTimeout(resolve, 400));
    assert.equal(saveState(root) === "saved" || saveState(root) === "", true);
    assert.equal(followerName(root), "Bloque");
});

test("the cheat turned off since the page read it: the pick is checked against the game, not the page", async () => {
    await openPage(true);
    fixture.cheatStates.w1.companion = false;
    pick(root, "Frog");
    await until(() => saveState(root) === "You don't own that pet.", "the refusal");
    assert.equal(info(root), "One of your pets. Saved in your game.");
    assert.equal(followerName(root), "Sheepie");
    assert.equal(fixture.follower, "4,0,0,0,1");
});

test("no owned pet: the line says so and can't be opened; one owned pet is the only choice", async () => {
    const owned = fixture.companions;
    try {
        fixture.companions = [];
        await openPage(false, null);
        assert.equal(followerName(root), "None");
        assert.equal(info(root), "You don't own a pet yet.");
        assert.ok(one(root, "follower-picker").childNodes.length);
        assert.equal(isOff(one(root, "character-picker__opener")), true);
        fixture.companions = ["1,0,0,0,0"];
        await openPage(false, "1,0,0,0,0");
        assert.deepEqual(optionNames(root), ["Rift Slug"]);
        assert.equal(isOff(one(root, "character-picker__opener")), false);
    } finally {
        fixture.companions = owned;
    }
});

test("keyboard: Enter in the search picks the first pet that matches", async () => {
    await openPage(false);
    const field = one(one(root, "follower-picker"), "pick-in-place__search");
    field.value = "blo";
    field.listeners.input({ target: field });
    field.listeners.keydown({ key: "Enter", preventDefault() {}, stopPropagation() {} });
    await until(() => saveState(root) === "saved", "the ✓");
    assert.equal(followerName(root), "Bloque");
});

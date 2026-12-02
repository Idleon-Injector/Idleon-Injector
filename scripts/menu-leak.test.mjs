// A long session must not cost more with each cheat click. VanJS lets go of a derive only when the node of the binding
// that made it leaves the page; one made anywhere else listens for good. Home made its rows in a derive, so every cheat
// turned off and on again left its old row's derives listening to the cheat states (and redone on every broadcast).
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router } = await createFakeApi();
// Nodes count as in the page only under the body, as in a browser.
const { store } = await loadUi(router, { inPage: true });
const { default: vanX } = await importRepo("src/ui/vendor/van-x-0.6.3.js");
const { HomeLists } = await importRepo("src/ui/components/HomeLists.js");
await store.loadCheats();
await store.loadCheatStates();

const settle = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
// VanJS sweeps the listeners of states that didn't change once a second.
const SWEEP = 1100;

test("turning a cheat on and off again leaves no listeners behind", async () => {
    globalThis.document.body.append(HomeLists());
    const states = store.data.activeCheatStates;
    // Off in the fake game: Home's Active adds its row when it goes on and takes the row away when it goes off.
    const on = { ...states, godlike: { ...states.godlike, food: true } };
    const fields = vanX.stateFields(store.data);
    // Derives and bindings that follow each state.
    const listeners = () => ({
        states: fields.activeCheatStates._listeners.length + fields.activeCheatStates._bindings.length,
        cheats: fields.cheats._listeners.length + fields.cheats._bindings.length,
    });
    const cycle = async () => {
        store.data.activeCheatStates = on;
        await settle(10);
        store.data.activeCheatStates = states;
        await settle(10);
    };

    await cycle();
    await settle(SWEEP);
    const first = listeners();
    for (let i = 0; i < 9; i++) await cycle();
    await settle(SWEEP);
    assert.deepEqual(listeners(), first, "ten on/off cycles listen as much as one");
});

// The right side as a sheet (PressPage.js): it comes up under the pointer and takes the focus, so what opened it must not
// press what lies there (review of #697: a held Enter on "Change all" also pressed All on).
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";

const { router } = await createFakeApi(fakeGameData());
await loadUi(router);
const { default: van } = await importRepo("src/ui/vendor/van-1.6.0.js");
const { PressAll, PressSide, usePress } = await importRepo("src/ui/components/views/account/components/PressPage.js");
const { div } = van.tags;

test("a sheet's buttons don't hear the press that opened it", async () => {
    const press = usePress();
    press.sheet.val = true;
    const list = div(PressAll(press, "Change all"));
    const side = PressSide({ press, list, name: "Thing", rest: div(), detail: () => div() });
    van.add(globalThis.document.body, list, side);
    const event = (more) => {
        const heard = { stopped: false, prevented: false };
        return Object.assign(heard, {
            isTrusted: true,
            timeStamp: performance.now(),
            target: side,
            preventDefault: () => (heard.prevented = true),
            stopPropagation: () => (heard.stopped = true),
            ...more,
        });
    };
    const click = (more) => {
        const heard = event(more);
        side.listeners.click(heard);
        return heard.prevented && heard.stopped;
    };
    list.childNodes[0].listeners.click({});
    await until(() => click(), "the sheet to be up");
    assert.equal(click({ isTrusted: false }), false, "a press the page makes itself");
    assert.equal(click({ timeStamp: performance.now() + 400 }), false, "a new press");

    const key = (more) => {
        const heard = event(more);
        side.listeners.keydown(heard);
        return heard.prevented;
    };
    assert.equal(key({ key: "Enter", repeat: true }), true, "still held down");
    assert.equal(key({ key: "Enter", repeat: false }), false, "pressed anew");
    press.sheet.val = false;
    await until(() => !click(), "beside the page nothing comes up");
});

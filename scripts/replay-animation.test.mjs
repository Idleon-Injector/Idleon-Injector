// A one-shot animation played again and again (a tab switch, a ✓) leaves one end handler, not one for each time.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi } from "./known-bugs/index.mjs";

const TinyRouter = (await import("../src/modules/server/tinyRouter.js")).default;
await loadUi(new TinyRouter());
const { default: van } = await importRepo("src/ui/vendor/van-1.6.0.js");
const { replay } = await importRepo("src/ui/components/inPlace.js");

test("replaying an animation that never ends adds no second handler, and its end still clears it", () => {
    const el = van.tags.div();
    const child = van.tags.span();
    for (let i = 0; i < 5; i++) replay(el, "switched");
    // A browser takes the same handler once.
    const [end, ...others] = new Set(el.handlers.animationend);
    assert.deepEqual(others, []);

    end({ target: child, currentTarget: el });
    assert.equal(el.hasAttribute("data-switched"), true, "a child's own animation ended");
    replay(el, "confirmed");
    end({ target: el, currentTarget: el });
    assert.equal(el.hasAttribute("data-switched"), false);
    assert.equal(el.hasAttribute("data-confirmed"), true, "another animation goes on");
    assert.equal(el.handlers.animationend.length, 1);
});

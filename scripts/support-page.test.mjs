// Support (#411) on the fake game: the real page and server. Done when Copy report builds a fresh report and puts it on
// the clipboard (problems first, no names), the button greys while it builds and reads Copied after, a refused copy
// says "Couldn't copy. Try again." beside it, presses while it builds don't start a second report, and "See what's in
// it" opens the exact text, closed by default.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";

const fixture = fakeGameData();
Object.assign(fixture.gga, {
    UserInfo: ["Bobby"],
    GetPlayersUsernames: ["Bobby", "Al_ice"],
    FarmPlot: Array.from({ length: 37 }, () => [0, 0, 0, 0, 0, 0, 0]),
    ItemQuantity: [1, 2.5, 3],
});
fixture.gga.OptionsListAccount[37] = "Cozy Club";
fixture.gga.OptionsListAccount[241] = 144;
fixture.gga.OptionsListAccount[198] = Infinity;
const { router } = await createFakeApi(fixture);
await loadUi(router);
const { Support } = await importRepo("src/ui/components/views/Support.js");

const clipboard = { text: null, refuse: false };
Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
        userAgent: "test",
        clipboard: {
            writeText: async (text) => {
                if (clipboard.refuse) throw new Error("denied");
                clipboard.text = text;
            },
        },
    },
});

const find = (node, test) => (test(node) ? [node] : (node.childNodes ?? []).flatMap((child) => find(child, test)));
const classOf = (node) => String(node.attributes?.class ?? node.className ?? "");
const byClass = (root, name) => find(root, (node) => classOf(node).split(/\s+/).includes(name))[0];
const text = (node) =>
    typeof node === "string" ? node : node.nodeType === 3 ? node.data : (node.childNodes ?? []).map(text).join("");
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

test("Copy report copies a fresh report, problems first and nothing private, and reads Copied in place", async () => {
    const page = Support();
    const copy = byClass(page, "support-copy");
    // The server waits until the test has seen the button grey.
    const real = router.routes.GET.get("/api/support-report");
    let open;
    const gate = new Promise((resolve) => (open = resolve));
    router.get("/api/support-report", async (req, res) => {
        await gate;
        return real(req, res);
    });
    const pressed = copy.listeners.click({ preventDefault() {} });
    await until(() => copy.attributes.disabled === true, "the button to grey");
    assert.equal(copy.attributes["aria-busy"], "true");
    open();
    await pressed;
    router.get("/api/support-report", real);
    await until(() => clipboard.text);
    const lines = clipboard.text.split("\n");
    assert.equal(lines[0], "lumbot help report v1");
    assert.equal(lines[1], "Injector " + lines[1].split(" ")[1] + " · Web · Game version 144 · Character 1 of 2");
    assert.ok(clipboard.text.indexOf("## Problems in the save") < clipboard.text.indexOf("## Red errors"));
    assert.match(clipboard.text, /! FarmPlot has 37 rows \(At most 36\)/);
    assert.match(clipboard.text, /! OptionsListAccount\[198\] is Infinity/);
    assert.match(clipboard.text, /! ItemQuantity\[1\] has a fraction/);
    for (const secret of ["Bobby", "Al_ice", "Cozy Club"]) assert.ok(!clipboard.text.includes(secret), secret);
    assert.ok(clipboard.text.length <= 8000);
    await settle();
    assert.match(classOf(copy), /is-copied/);
    assert.equal(copy.attributes.disabled, false);
});

test("a refused copy says so beside the button, and the next good one clears it", async () => {
    const page = Support();
    const copy = byClass(page, "support-copy");
    clipboard.refuse = true;
    await copy.listeners.click({});
    await settle();
    assert.match(text(byClass(page, "support-said")), /Couldn't copy\. Try again\./);
    assert.doesNotMatch(classOf(copy), /is-copied/);
    clipboard.refuse = false;
    await copy.listeners.click({});
    await settle();
    assert.doesNotMatch(text(byClass(page, "support-said")), /Couldn't copy/);
    assert.match(classOf(copy), /is-copied/);
});

test("presses while the report builds don't start another", async () => {
    const asked = [];
    const real = router.routes.GET.get("/api/support-report");
    router.get("/api/support-report", async (req, res) => {
        asked.push(1);
        return real(req, res);
    });
    const page = Support();
    const copy = byClass(page, "support-copy");
    const first = copy.listeners.click({});
    copy.listeners.click({});
    copy.listeners.click({});
    await first;
    await settle();
    assert.equal(asked.length, 1);
    router.get("/api/support-report", real);
});

test("See what's in it is closed by default and opens the exact text", async () => {
    const page = Support();
    const peek = byClass(page, "support-peek");
    const fold = byClass(page, "support-report");
    assert.equal(peek.attributes["aria-expanded"], "false");
    assert.equal(fold.attributes.hidden, true);
    await peek.listeners.click({});
    await settle();
    assert.equal(peek.attributes["aria-expanded"], "true");
    assert.equal(fold.attributes.hidden, false);
    const shown = text(byClass(page, "support-report__text"));
    assert.match(shown, /^lumbot help report v1\n/);
    await byClass(page, "support-copy").listeners.click({});
    await settle();
    assert.equal(text(byClass(page, "support-report__text")), clipboard.text, "it shows what was copied");
    await peek.listeners.click({});
    await settle();
    assert.equal(fold.attributes.hidden, true);
});

test("a report the server can't make says so at the button", async () => {
    const real = router.routes.GET.get("/api/support-report");
    router.get("/api/support-report", (req, res) => res.status(500).json({ error: "boom" }));
    const page = Support();
    await byClass(page, "support-copy").listeners.click({});
    await settle();
    assert.match(text(byClass(page, "support-said")), /Couldn't make the report\. Try again\./);
    router.get("/api/support-report", real);
});

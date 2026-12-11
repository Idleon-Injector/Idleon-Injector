// The sidebar footer's links in the desktop app, where they open through the injector: each says its own failure.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { importRepo, loadUi } from "./known-bugs/index.mjs";

const require = createRequire(import.meta.url);
const TinyRouter = require("../src/modules/server/tinyRouter");

Object.defineProperty(globalThis, "navigator", { configurable: true, value: { userAgent: "Electron" } });
const router = new TinyRouter();
router.get("/api/config", (req, res) => res.json({ startupCheats: [] }));
const opened = [];
let refuse = () => false;
router.post("/api/open-url", async (req, res) => {
    const { url } = await req.json();
    opened.push(url);
    if (refuse(url)) return res.status(500).json({ error: "Failed to open URL", details: "no browser" });
    res.json({ message: "URL opened successfully" });
});
await loadUi(router);
globalThis.window = { matchMedia: () => ({ matches: false, addEventListener() {} }), addEventListener() {} };
globalThis.document.addEventListener = () => {};
const { Sidebar } = await importRepo("src/ui/components/Sidebar.js");

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const find = (node, test) => (test(node) ? [node] : (node.childNodes ?? []).flatMap((child) => find(child, test)));
const classOf = (node) => String(node.attributes?.class ?? node.className ?? "");
const event = { preventDefault() {}, stopPropagation() {} };

test("Discord opens through the injector beside GitHub, and each link says only its own failure", async (t) => {
    t.mock.method(console, "error", () => {}); // the failed request logs
    const sidebar = Sidebar();
    const link = (name) => find(sidebar, (node) => classOf(node).includes(`system-${name}-link`))[0];
    const label = (name) => link(name).attributes["aria-label"];
    const foot = find(sidebar, (node) => classOf(node).includes("sidebar-foot"))[0];
    assert.deepEqual(
        foot.children.slice(0, 2).map((node) => node.attributes.href),
        ["https://github.com/Idleon-Injector/Idleon-Injector", "https://discord.gg/ySH2Rfk7SN"],
        "Discord sits right of GitHub"
    );
    assert.equal(label("discord"), "Discord");

    refuse = (url) => url.includes("discord");
    await link("discord").listeners.click(event);
    await settle();
    assert.equal(opened.at(-1), "https://discord.gg/ySH2Rfk7SN");
    assert.match(label("discord"), /^Couldn't open Discord: /);
    assert.match(classOf(link("discord")), /is-failed/);
    assert.equal(label("github"), "Official GitHub Repository", "GitHub doesn't take Discord's failure");

    await link("github").listeners.click(event);
    await settle();
    assert.equal(opened.at(-1), "https://github.com/Idleon-Injector/Idleon-Injector");
    assert.match(label("discord"), /^Couldn't open Discord: /, "GitHub opening doesn't clear Discord's failure");

    refuse = () => false;
    await link("discord").listeners.click(event);
    await settle();
    assert.equal(label("discord"), "Discord", "the next open clears it");
    assert.doesNotMatch(classOf(link("discord")), /is-failed/);
});

test("Keys is its key rows alone, and Support is the last line's one word, before the chevron (#411)", () => {
    const foot = find(Sidebar(), (node) => classOf(node).includes("sidebar-foot"))[0];
    const keys = find(foot, (node) => classOf(node).includes("system-keys-button"))[0];
    assert.equal(keys.childNodes.length, 1);
    assert.equal(keys.childNodes[0].nodeName, "svg");
    assert.equal(keys.attributes["aria-label"], "Keys: keyboard shortcuts");
    const names = foot.children.map(
        (node) => classOf(node).match(/system-(?!shortcuts)\w+-(?:link|button)|sidebar-toggle/)?.[0]
    );
    assert.deepEqual(names, [
        "system-github-link",
        "system-discord-link",
        "system-keys-button",
        "system-support-button",
        "sidebar-toggle",
    ]);
    const word = find(foot.children[3], (node) => classOf(node).includes("system-support-button__word"))[0];
    assert.equal(word.childNodes[0].data ?? word.childNodes[0], "Support");
});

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
const { store } = await loadUi(router);
globalThis.window = { matchMedia: () => ({ matches: false, addEventListener() {} }), addEventListener() {} };
globalThis.document.addEventListener = () => {};
const { Sidebar } = await importRepo("src/ui/components/Sidebar.js");

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const find = (node, test) => (test(node) ? [node] : (node.childNodes ?? []).flatMap((child) => find(child, test)));
const classOf = (node) => String(node.attributes?.class ?? node.className ?? "");
const event = { preventDefault() {}, stopPropagation() {} };

test("Discord opens through the injector over GitHub, and each link says only its own failure", async (t) => {
    t.mock.method(console, "error", () => {}); // the failed request logs
    const sidebar = Sidebar();
    const links = find(sidebar, (node) => classOf(node).includes("foot-link"));
    const link = (name) => links[name === "discord" ? 0 : 1];
    const label = (name) => link(name).attributes["aria-label"];
    assert.deepEqual(
        links.map((node) => node.attributes.href),
        ["https://discord.gg/ySH2Rfk7SN", "https://github.com/Idleon-Injector/Idleon-Injector"],
        "Discord stands over GitHub"
    );
    assert.equal(label("discord"), "Discord");

    refuse = (url) => url.includes("discord");
    await link("discord").listeners.click(event);
    await settle();
    assert.equal(opened.at(-1), "https://discord.gg/ySH2Rfk7SN");
    assert.match(label("discord"), /^Couldn't open Discord: /);
    assert.match(classOf(link("discord")), /is-failed/);
    assert.equal(label("github"), "GitHub", "GitHub doesn't take Discord's failure");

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

test("Discord and GitHub stand by name at the bottom, with the fold button after them; Support is an entry of the list", () => {
    const text = (node) => node.data ?? (typeof node === "string" ? node : (node.childNodes ?? []).map(text).join(""));
    const sidebar = Sidebar();
    const foot = find(sidebar, (node) => classOf(node).includes("sidebar-foot"))[0];
    assert.deepEqual(foot.children.map(text), ["Discord", "GitHub", ""]);
    assert.match(classOf(foot.children[2]), /sidebar-toggle/);
    assert.equal(foot.children[2].attributes["aria-label"], "Collapse sidebar");
    const entries = find(sidebar, (node) => classOf(node).includes("menu-nav-btn")).map(text);
    assert.equal(entries.indexOf("Support"), entries.indexOf("History") + 1, "right under History");
});

test("History opens its first page, Game, right away, with Backups and Settings beside it", async () => {
    const text = (node) => node.data ?? (typeof node === "string" ? node : (node.childNodes ?? []).map(text).join(""));
    const sidebar = Sidebar();
    const entries = () => find(sidebar, (node) => classOf(node).includes("menu-nav-btn"));
    store.app.activeTab = "account-tab";
    entries()
        .find((node) => text(node) === "History")
        .listeners.click({});
    await settle();
    assert.equal(store.app.activeTab, "history-tab", "the page is open");
    const names = entries().map(text);
    assert.deepEqual(names.slice(names.indexOf("Game"), names.indexOf("Game") + 3), ["Game", "Backups", "Settings"]);
});

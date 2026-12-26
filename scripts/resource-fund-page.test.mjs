// World 1 › Resource Fund on the fake game: a tab per part the game sells (Mining and Class; Choppin's stand-ins stay
// off), each upgrade the ore it costs with its name and its cost; pressed, its bonus and an Owned switch. A switch owns or
// removes one for free; Own all and Remove all act on the open tab, and Remove all asks first. After every write
// the page has the game count the bonuses again (Stuff2 "ResFund_BonTOT"), and a write the game refuses is said on the
// switch, with the page reading the game again.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { importRepo, loadUi, pressedRow, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";

const fixture = fakeGameData();
const fund = fixture.gga.ResFund;
// Each recount the game is asked for, with the flags it saw then.
const recounts = [];
let recountFails = false;
fixture.computed._customBlock_Stuff2.ResFund_BonTOT = (tab) => {
    if (recountFails) throw new Error("not now");
    recounts.push({ tab, mining: [...fund[0]], cls: [...fund[4]] });
    return 0;
};
const { router } = await createFakeApi(fixture);
// How many of the next write-many calls the game refuses, and how many reads it then doesn't answer.
let refuse = 0;
let failReads = 0;
let failReadsAfterRefusal = 0;
const writeMany = router.routes.POST.get("/api/game/gga/write-many");
router.routes.POST.set("/api/game/gga/write-many", async (req, res) => {
    if (refuse > 0) {
        refuse--;
        failReads = failReadsAfterRefusal;
        return res.status(500).json({ error: "The game is busy" });
    }
    return writeMany(req, res);
});
// A read alone, and the reads of one tick, which go out together and then each alone when that fails.
for (const route of ["/api/game/gga/read", "/api/game/gga/read-many"]) {
    const read = router.routes.POST.get(route);
    router.routes.POST.set(route, async (req, res) => {
        if (failReads > 0) {
            if (route.endsWith("/read")) failReads--;
            return res.status(500).json({ error: "No answer" });
        }
        return read(req, res);
    });
}
await loadUi(router);
globalThis.document.body = globalThis.document.createElement("body");
globalThis.document.body.appendChild = (child) => globalThis.document.body.append(child);

const text = (node) =>
    typeof node === "string" ? node : node?.nodeType === 3 ? node.data : (node?.childNodes ?? []).map(text).join("");
const elements = (node, out = []) => {
    if (node?.nodeType !== 1) return out;
    out.push(node);
    for (const child of node.childNodes) elements(child, out);
    return out;
};
const classes = (node) => String(typeof node.attributes.class === "function" ? "" : node.attributes.class);
const byClass = (root, name) => elements(root).filter((node) => classes(node).split(" ").includes(name));
const settle = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));

const page = (await importRepo("src/ui/pages/world-1/resource-fund/resource-fund.js")).default.component();
const tileNamed = (name) =>
    byClass(page, "press-tile").find((node) => text(byClass(node, "press-tile__name")[0]) === name);
// What an upgrade opens on the right.
const rowNamed = (name) => pressedRow(page, name);
const checkbox = (node) => elements(node).find((entry) => entry.attributes.type === "checkbox");
const owned = (name) => Boolean(checkbox(rowNamed(name)).attributes.checked);
const flip = async (name, on) => {
    await until(() => rowNamed(name), `${name} on the right`);
    await checkbox(rowNamed(name)).listeners.change({ target: { checked: on } });
    await settle();
};
const tab = (label) =>
    elements(page).find((node) => node.attributes.role === "tab" && text(node).trim().startsWith(label));
const openTab = async (label) => {
    tab(label).listeners.click({});
    await settle();
};
// The open tab's tools (the tray shows the open tab's own).
const tool = (label) =>
    elements(page).find(
        (node) => node.nodeName === "button" && text(node).trim() === label && !node.attributes.disabled
    );
const press = async (label) => {
    const button = tool(label);
    await button.listeners.click({ preventDefault() {}, stopPropagation() {}, currentTarget: button });
    await settle();
};
const trayLine = () => text(byClass(page, "tabbed-list__tools-label")[0]);
const ownedCount = () => text(byClass(page, "press-values__where")[0]);

// The UI's timers don't hold the process open, so waiting happens inside the tests.
before(async () => {
    await until(() => tileNamed("Starting Copper Investment") && tool("Own all"), "the page to load");
    await settle();
});

test("tabs are the parts the game sells: Mining and Class, never Choppin's stand-ins", () => {
    const tabs = elements(page).filter((node) => node.attributes.role === "tab");
    assert.deepEqual(
        tabs.map((node) => text(node).trim()),
        ["Mining", "Class"]
    );
    assert.equal(tileNamed("More Ore"), undefined);
});

test("an upgrade says its name and what it costs; pressed, its bonus too", async () => {
    const said = async (name) => {
        await until(() => rowNamed(name), `${name} on the right`);
        return byClass(rowNamed(name), "press-head__line").map(text);
    };
    const name = "Unstoppable Behemoure Billionaire";
    assert.equal(text(byClass(tileNamed(name), "press-tile__note")[0]), "1B Behemoure");
    assert.deepEqual(await said(name), ["+1,000% Mining Efficiency", "Costs 1B Behemoure in the game."]);
    assert.equal((await said("Two Fiddy Iron"))[0], "+1.05x Mining Efficiency");
    assert.equal(text(byClass(tileNamed("Starting Copper Investment"), "press-tile__note")[0]), "10 Copper");
    assert.equal(trayLine(), "All 6 mining upgrades");
    assert.equal(ownedCount(), "3 owned");
});

test("a switch owns one for free, then the game counts the bonuses again", async () => {
    const before = recounts.length;
    await flip("Starting Iron Investment", true);
    assert.equal(fund[0][2], 1);
    assert.ok(owned("Starting Iron Investment"));
    assert.equal(recounts.length, before + 1, "one recount");
    assert.equal(recounts.at(-1).tab, -1);
    assert.equal(recounts.at(-1).mining[2], 1, "after the write");
    await flip("Starting Iron Investment", false);
    assert.equal(fund[0][2], 0);
    assert.equal(recounts.length, before + 2);
});

test("Own all owns the open tab's upgrades only, on one press, with one recount", async () => {
    const before = recounts.length;
    const classBefore = [...fund[4]];
    await press("Own all");
    await until(() => fund[0].every((flag) => flag === 1), "every mining upgrade owned");
    await settle();
    assert.deepEqual(fund[4], classBefore, "Class untouched");
    assert.equal(recounts.length, before + 1);
    assert.equal(ownedCount(), "6 owned");
});

test("Remove all asks first, then removes the open tab's on the answer", async () => {
    await openTab("Class");
    assert.equal(trayLine(), "All 3 class upgrades");
    assert.equal(ownedCount(), "1 owned");
    await press("Remove all");
    assert.equal(trayLine(), "Remove 1 owned upgrade? Its bonus goes, with no refund.");
    assert.equal(fund[4][0], 1, "nothing written yet");
    const yes = byClass(page, "tabbed-list__yes")[0];
    await yes.listeners.click({ preventDefault() {}, currentTarget: yes });
    await until(() => fund[4][0] === 0, "the class upgrade removed");
    assert.ok(
        fund[0].every((flag) => flag === 1),
        "Mining untouched"
    );
    await openTab("Mining");
});

test("a refused write is said on its switch, and the page shows what the game holds", async () => {
    const before = recounts.length;
    refuse = 1;
    await flip("Small Stash of Copper", false);
    await until(() => byClass(rowNamed("Small Stash of Copper"), "is-failed").length, "the error");
    assert.match(text(byClass(rowNamed("Small Stash of Copper"), "press-switch__note")[0]), /\S/, "said on the switch");
    assert.equal(fund[0][1], 1, "the game kept it");
    assert.ok(owned("Small Stash of Copper"), "the switch went back");
    assert.equal(recounts.length, before, "no recount without a write");
    // Safe to try again.
    await flip("Small Stash of Copper", false);
    assert.equal(fund[0][1], 0);
});

test("an undo of Resource Fund flags clears the game's bonus total, so the game counts it again", async () => {
    const { clearCaches } = await importRepo("src/ui/components/views/account/undo.js");
    fixture.gga.DNSM.h.ResFund_TOT = [[5]];
    assert.equal(await clearCaches(["ResFund[0][2]"]), true);
    assert.equal(fixture.gga.DNSM.h.ResFund_TOT, undefined);
});

test("a recount that fails keeps the save and says the bonuses wait for Stamps", async () => {
    recountFails = true;
    try {
        await flip("Grand Iron Deposit", false);
        await until(() => byClass(rowNamed("Grand Iron Deposit"), "is-failed").length, "the line");
        assert.equal(fund[0][4], 0, "saved");
        assert.equal(owned("Grand Iron Deposit"), false);
        assert.equal(
            text(byClass(rowNamed("Grand Iron Deposit"), "press-switch__note")[0]),
            "Saved. Bonuses update when you open Stamps."
        );
    } finally {
        recountFails = false;
    }
});

test("a refused write whose read-back fails too says it may have saved, and the switches wait for a Refresh", async () => {
    // The read before the write answers; the write and the read after it don't.
    const name = "Starting Iron Investment";
    refuse = 1;
    failReadsAfterRefusal = 3;
    try {
        await until(() => rowNamed(name), "it on the right");
        await flip(name, !owned(name));
        await until(() => byClass(rowNamed(name), "is-failed").length, "the error");
        assert.equal(
            text(byClass(rowNamed(name), "press-switch__note")[0]),
            "The game is busy. It may have saved. Refresh."
        );
        assert.ok(checkbox(rowNamed(name)).attributes.disabled, "switches wait for a Refresh");
    } finally {
        failReads = 0;
        failReadsAfterRefusal = 0;
    }
    await tool("Refresh").listeners.click({ preventDefault() {} });
    await until(() => !checkbox(rowNamed(name)).attributes.disabled, "the Refresh");
});

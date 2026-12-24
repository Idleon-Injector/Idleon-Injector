// Automation › Construction › Cogs (#447) on the fake game, with the game's real cogs command and automation: a row per
// rate whose button arranges the board once, the old and new rate with an Undo under them, and the switch that keeps the
// board arranged for the picked rate. Whether Undo is there is the game's answer, never the page's memory.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { automationTabKit } from "./automation-tab-kit.mjs";
import { COG_MATRICES, cogMenu, setCogs } from "./fake-cog-board.mjs";
import { importRepo } from "./known-bugs/index.mjs";

const PAGE = "src/ui/pages/automation/construction/construction.js";
const PAGE_ID = "automation.construction";
const CHEAT = "automation cogs";
const kit = await automationTabKit();
const { gga, fake, text, byClass, status, until, idle, settle } = kit;
const { runCheat } = await importRepo("src/cheats/core/registration.js");
const { updateCheatConfig } = await importRepo("src/cheats/core/state.js");
const { cList } = await importRepo("src/cheats/core/globals.js");
const { steps } = await importRepo("src/ui/components/views/account/automation.js");
const { pageLeft, buildMenuTree, searchEntries } = await importRepo("src/ui/menu/menuModel.js");
const definition = (await importRepo(PAGE)).default;
cList.CogMatrices = COG_MATRICES;
Object.assign(kit.fixture.computed._customBlock_WorkbenchStuff, { CogSlots: () => 20, PlayerConExp: () => 1000 });

// A page on screen follows the game every few seconds (quick here); off screen unless a test says so.
steps.liveMs = 40;
let onScreen = false;
Object.defineProperty(Object.getPrototypeOf(globalThis.document.createElement("div")), "offsetParent", {
    configurable: true,
    get: () => (onScreen ? {} : null),
});

// The cogs command runs for real; `answer` lets a test refuse it, hold it or lose its answer on the way.
let answer;
let commands;
let failReads = 0; // how many of the next reads of the cogs fail
const realFetch = globalThis.fetch;
const respond = (body, ok = true) => ({
    ok,
    status: ok ? 200 : 500,
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => body,
});
globalThis.fetch = async (url, options) => {
    const body = options?.body ? JSON.parse(options.body) : {};
    if (String(url).endsWith("/toggle") && body.action.startsWith("cogs ")) {
        commands.push(body.action);
        return respond(await answer(body.action));
    }
    if (failReads > 0 && body.name === "cogs") {
        failReads--;
        return respond({ error: "the game didn't answer" }, false);
    }
    return realFetch(url, options);
};

/** Spots 0-3 are open: two cogs and a character on them, better cogs on the shelf (108 on). */
const COGS = {
    0: ["Cog1A00", { a: 100, c: 100 }],
    1: ["Cog1B01", { a: 200, c: 10 }],
    2: ["Player_Lumi_Main", { a: 10, c: 10, b: 1000 }],
    108: ["Cog2A01", { a: 5000, c: 1 }],
    109: ["Cog2B01", { a: 1, c: 7000 }],
    110: ["Cog2C01", { a: 1, d: 50 }],
};
const inGame = (on) => (cList.MapName[gga.CurrentMap] = on ? "" : "Elsewhere"); // the fake scene has no name
const unlock = (on) => (gga.TowerInfo[0] = on ? 3 : 0);
beforeEach(async () => {
    const cogs = kit.getAutomations().find(({ cheat }) => cheat === CHEAT);
    if (cogs.on) kit.switchAutomation(cogs.id, false);
    updateCheatConfig({ automation: { cogsRate: "build" } });
    setCogs(gga, COGS, 4);
    const menu = cogMenu(gga, () => 1000);
    menu._TRIGGEREDtext = "m";
    gga.PixelHelperActor[8] = { behaviors: { getBehavior: () => menu } };
    menu._customEvent_WorkbenchStuff2();
    inGame(true);
    unlock(true);
    commands = [];
    answer = (action) => runCheat(action, {});
    failReads = 0;
    onScreen = false;
    await idle();
});

const bound = (node, name) => {
    const value = node?.attributes?.[name];
    return typeof value === "function" ? value() : value;
};
const hidden = (node) => {
    for (let at = node; at; at = at.parentNode) if (bound(at, "hidden") === true) return true;
    return /\bis-away\b/.test(String(bound(node, "class") ?? ""));
};
const press = async (node) => {
    await node.listeners.click({ preventDefault() {}, stopPropagation() {}, detail: 1 });
    await idle();
    await settle(20); // VanJS shows the last changes
};
const quietly = async (task) => {
    const realError = console.error;
    console.error = () => {};
    try {
        return await task();
    } finally {
        console.error = realError;
    }
};
const gate = () => {
    let open;
    const opened = new Promise((resolve) => (open = resolve));
    return { opened, open };
};

// The nodes around `node`, up to the one with this class.
const parentsUpTo = (node, name) => {
    const around = [];
    for (let at = node.parentNode; at; at = at.parentNode) {
        around.push(at);
        if (
            String(bound(at, "class") ?? "")
                .split(" ")
                .includes(name)
        )
            break;
    }
    return around;
};

/** The page on its Cogs tab. */
async function openCogs() {
    const root = definition.component();
    const tab = (label) => byClass(root, "tabbed-list__tab").find((node) => text(node).trim() === label);
    await until(() => kit.row(root, "Cogs"), "the page to load");
    await idle();
    await press(tab("Cogs"));
    // Each rate pressed once: the page keeps what a pressed one shows, its button among it.
    const RATES = ["Build rate", "Flaggy rate", "Construction EXP"];
    const pressed = Object.fromEntries(RATES.map((name) => [name, null]));
    const pressRates = async () => {
        for (const name of RATES) {
            if (!kit.tile(root, name)) continue; // the cogs aren't read or not unlocked
            await press(kit.tile(root, name));
            pressed[name] = byClass(root, "press-side__one").find(
                (node) => text(byClass(node, "press-head__name")[0]) === name
            );
        }
    };
    await pressRates();
    const acts = (node) => byClass(node, "auto-act")[0];
    const buttonIn = (node, label) => node && kit.byTag(acts(node), "button").find((entry) => text(entry) === label);
    const shows = (node) =>
        Boolean(node) && ![node, ...parentsUpTo(node, "auto-act")].some((at) => bound(at, "hidden"));
    const rest = byClass(root, "auto-rest")[1];
    const page = {
        root,
        tab,
        pressRates,
        settings: byClass(rest, "auto-settings")[0],
        grid: () => byClass(byClass(root, "account-page-pane")[1], "press-tile")[0],
        arrange: (name) => buttonIn(pressed[name], "Arrange once"),
        undo: buttonIn(rest, "Undo"),
        refresh: kit.byTag(root, "button").find((node) => text(node).trim() === "Refresh"),
        rate: (name) => kit.note(root, name),
        offers: () => RATES.every((name) => shows(page.arrange(name))),
        hasUndo: () => shows(page.undo),
        // What the newest arrangement came to; "" while there is nothing to say.
        said: () => {
            if (bound(acts(rest), "hidden")) return "";
            const line = byClass(rest, "auto-act__says")[0];
            return `${/is-failed/.test(bound(line, "class")) ? "! " : ""}${text(line)}`;
        },
        why: () => {
            const line = byClass(root, "auto-why")[0];
            return bound(line, "hidden") ? "" : text(line);
        },
        errors: () =>
            byClass(root, "empty-state")
                .filter((node) => !/is-hidden-until-ready/.test(String(bound(node.parentNode, "class"))))
                .map(text),
        switch: () => kit.row(root, "Cogs"),
        pick: (label) => kit.byTag(kit.lineOf(rest, "Arrange for"), "button").find((node) => text(node) === label),
        picked: () => kit.selected(kit.lineOf(rest, "Arrange for")),
    };
    return page;
}
const cogsOn = () => gga.CogOrder.slice(0, 4);

test("each rate arranges once on one press and says the old and new rate, and Undo puts every cog back", async () => {
    for (const [label, goal, best] of [
        ["Build rate", "build", "Cog2A01"],
        ["Flaggy rate", "flaggy", "Cog2B01"],
        ["Construction EXP", "exp", "Cog2C01"],
    ]) {
        const page = await openCogs();
        assert.equal(page.said(), "", "nothing arranged yet, so no line for it");
        assert.ok(!page.hasUndo());
        const [order, before] = [[...gga.CogOrder], page.rate(label)];

        await press(page.arrange(label));
        assert.match(page.said(), new RegExp(`^${label}: \\S+ to \\S+ per hour\\.$`));
        assert.notEqual(page.rate(label), before, "the row shows what the game pays now");
        assert.ok(cogsOn().includes(best), `${label}: the best cog is on the board`);
        assert.ok(page.hasUndo());

        await press(page.undo);
        assert.equal(page.said(), "Every cog is back where it was.");
        assert.deepEqual(gga.CogOrder, order);
        assert.equal(page.rate(label), before);
        assert.ok(!page.hasUndo(), "one Undo per arrangement");
        assert.deepEqual(commands.splice(0), [`cogs ${goal}`, "cogs undo"]);
    }
});

test("no better layout says so, and keeps the Undo of the arrangement before it", async () => {
    const page = await openCogs();
    await press(page.arrange("Build rate"));
    const arranged = [...gga.CogOrder];
    await press(page.arrange("Build rate"));
    assert.match(page.said(), /^Build rate: \S+ per hour, no better layout found\.$/);
    assert.deepEqual(gga.CogOrder, arranged);
    assert.ok(page.hasUndo());
});

test("a refused Undo says why and goes; the next arrangement takes the reason away", async () => {
    const page = await openCogs();
    await press(page.arrange("Build rate"));
    gga.CogOrder[115] = "CogNew"; // the player made a cog
    await quietly(() => press(page.undo));
    assert.equal(page.said(), "! The board changed since.");
    assert.ok(!page.hasUndo());

    await press(page.arrange("Flaggy rate"));
    assert.match(page.said(), /^Flaggy rate: /);
    assert.ok(page.hasUndo());
});

test("a failed arrangement says why, moves nothing and can be tried again", async () => {
    const page = await openCogs();
    const order = [...gga.CogOrder];
    for (const [words, said] of [
        ["Put the cog you're holding down first.", "! Put the cog you're holding down first."],
        ["No character in play.", "! No character in play."],
        ["Couldn't save. Try again.", "! The game didn't answer. Try again."],
    ]) {
        answer = () => ({ ok: false, message: words });
        await quietly(() => press(page.arrange("Build rate")));
        assert.equal(page.said(), said);
        assert.deepEqual(gga.CogOrder, order);
        assert.ok(!page.hasUndo());
    }
    answer = (action) => runCheat(action, {});
    await press(page.arrange("Build rate"));
    assert.match(page.said(), /^Build rate: \S+ to /);
});

test("Undo isn't lost when the read after an arrangement fails: the next read that works shows it", async () => {
    const page = await openCogs();
    failReads = 1;
    await quietly(() => press(page.arrange("Build rate")));
    assert.match(page.said(), /^Build rate: \S+ to /, "the arrangement itself worked");
    assert.equal(page.errors().length, 1, "the read's failure is said");
    // Another press meanwhile doesn't lose it either.
    failReads = 1;
    await quietly(() => press(page.arrange("Build rate")));
    assert.match(page.said(), /no better layout found/);
    await press(page.refresh);
    assert.deepEqual(page.errors(), []);
    assert.ok(page.hasUndo());
    await press(page.undo);
    assert.equal(page.said(), "Every cog is back where it was.");
    assert.ok(!page.hasUndo());
});

test("rapid clicks run one arrangement and one undo, and neither starts while the other runs", async () => {
    const page = await openCogs();
    const arranging = gate();
    answer = (action) => arranging.opened.then(() => runCheat(action, {}));
    for (let i = 0; i < 5; i++) void page.arrange("Build rate").listeners.click({ preventDefault() {} });
    void page.arrange("Flaggy rate").listeners.click({ preventDefault() {} });
    await until(() => commands.length === 1, "the command to reach the game");
    await settle(10);
    assert.equal(page.said(), "Arranging…");
    assert.equal(bound(page.arrange("Flaggy rate"), "aria-disabled"), "true");
    assert.ok(bound(page.refresh, "disabled"), "no Refresh of a board on the move");
    arranging.open();
    await idle();
    await settle(20);
    assert.deepEqual(commands, ["cogs build"]);

    const undoing = gate();
    answer = (action) => undoing.opened.then(() => runCheat(action, {}));
    for (let i = 0; i < 3; i++) void page.undo.listeners.click({ preventDefault() {} });
    await until(() => commands.length === 2, "the undo to reach the game");
    await settle(10);
    assert.equal(page.said(), "Putting the cogs back…");
    void page.arrange("Build rate").listeners.click({ preventDefault() {} }); // not taken
    undoing.open();
    await idle();
    await settle(20);
    assert.deepEqual(commands, ["cogs build", "cogs undo"]);
    assert.equal(page.said(), "Every cog is back where it was.");
});

test("switched on, the page offers no one-time button and no Undo; off again, it does", async () => {
    const page = await openCogs();
    await press(page.arrange("Flaggy rate"));
    assert.ok(page.offers() && page.hasUndo());
    await kit.flip(page.switch(), true);
    await settle(20);
    assert.equal(kit.running(CHEAT), true);
    assert.ok(fake.startup.includes(CHEAT), "now and at every start");
    assert.ok(!page.offers(), "the game would refuse them");
    assert.ok(!page.hasUndo());
    assert.equal(page.said(), "");
    assert.notEqual(status(page.root, "Cogs"), "Off");

    await kit.flip(page.switch(), false);
    await settle(20);
    assert.ok(page.offers());
    assert.equal(status(page.root, "Cogs"), "Off");
});

test("a switch flipped while the cogs are being arranged waits for them", async () => {
    const page = await openCogs();
    const { opened, open } = gate();
    let runningThen;
    answer = async (action) => {
        await opened;
        runningThen = kit.running(CHEAT);
        return runCheat(action, {});
    };
    void page.arrange("Build rate").listeners.click({ preventDefault() {} });
    await until(() => commands.length === 1, "the command to reach the game");
    const flipped = kit.flip(page.switch(), true);
    open();
    await flipped;
    await settle(20);
    assert.equal(runningThen, false, "the command wasn't refused");
    assert.equal(kit.running(CHEAT), true);
    assert.equal(page.said(), "");
});

test("the rate pick saves to the game and the file; a refused one goes back, says why and blocks nothing", async () => {
    const page = await openCogs();
    assert.equal(page.picked(), "Build rate", "the default");
    await press(page.pick("Flaggy rate"));
    assert.equal(page.picked(), "Flaggy rate");
    assert.equal(kit.sent("cogsRate"), "flaggy");
    assert.equal(kit.fileSent("cogsRate"), "flaggy");

    fake.refuseNextUpdates = 1;
    await quietly(() => press(page.pick("Construction EXP")));
    assert.equal(page.picked(), "Flaggy rate", "what the game holds");
    assert.match(text(page.settings), /the game is busy/);
    await press(page.arrange("Build rate"));
    assert.match(page.said(), /^Build rate: \S+ to /, "a refused save doesn't hold the cogs up");

    await press(page.pick("Construction EXP"));
    assert.equal(page.picked(), "Construction EXP");
    assert.doesNotMatch(text(page.settings), /the game is busy/);

    // Two quick picks: the newest stays.
    void page.pick("Build rate").listeners.click({});
    await press(page.pick("Flaggy rate"));
    assert.equal(page.picked(), "Flaggy rate");
    assert.equal(kit.sent("cogsRate"), "flaggy");
});

// Review of #532: the first pick stayed shown until its save ended, so a press back to it did nothing.
test("going back to a rate while the first save runs wins, by pointer and by arrow keys", async () => {
    const page = await openCogs();
    const hold = gate();
    fake.holdUpdates = hold.opened;
    try {
        void page.pick("Flaggy rate").listeners.click({});
        await settle(5);
        void page.pick("Construction EXP").listeners.click({});
        await settle(5);
        assert.equal(page.picked(), "Construction EXP", "the last press shows at once");
        void page.pick("Flaggy rate").listeners.click({});
        await settle(5);
        assert.equal(page.picked(), "Flaggy rate");
    } finally {
        fake.holdUpdates = null;
        hold.open();
    }
    await until(() => kit.fileSent("cogsRate") === "flaggy", "the save");
    await idle();
    await settle(20);
    assert.equal(page.picked(), "Flaggy rate");
    assert.equal(kit.sent("cogsRate"), "flaggy");

    await press(page.pick("Build rate"));
    const again = gate();
    fake.holdUpdates = again.opened;
    const keys = byClass(page.settings, "step-picker")[0].listeners.keydown;
    try {
        for (const key of ["ArrowRight", "ArrowRight", "ArrowLeft"]) {
            keys({ key, preventDefault() {} });
            await settle(5);
        }
    } finally {
        fake.holdUpdates = null;
        again.open();
    }
    await idle();
    await settle(20);
    assert.equal(page.picked(), "Flaggy rate", "Right, Right, Left from the first");
    assert.equal(kit.sent("cogsRate"), "flaggy");
});

const notice = (root) =>
    byClass(root, "said--line")
        .filter((node) => !hidden(node))
        .map(text)
        .join("");

// Review of #532: the picked rate took no press, so a rate the file lacked couldn't be saved again.
test("a rate the file didn't take says so until a press on it saves it, also after a reload", async () => {
    const page = await openCogs();
    const saves = () => kit.saves.length;
    fake.failSave = true;
    try {
        await quietly(() => press(page.pick("Flaggy rate")));
        assert.equal(page.picked(), "Flaggy rate", "the game took it");
        assert.match(text(page.settings), /not saved to the file/i);
        assert.match(notice(page.root), /Not saved to the config file\. It's lost at the next start\./);

        const reloaded = await openCogs();
        assert.match(notice(reloaded.root), /Not saved to the config file/, "after a reload");
        await quietly(() => press(reloaded.pick("Flaggy rate")));
        assert.match(notice(reloaded.root), /Not saved to the config file/, "a retry that fails keeps it");
    } finally {
        fake.failSave = false;
    }
    const before = saves();
    await press(page.pick("Flaggy rate"));
    assert.equal(saves(), before + 1);
    assert.equal(kit.fileSent("cogsRate"), "flaggy");
    assert.equal(notice(page.root), "");
    assert.doesNotMatch(text(page.settings), /not saved/);
    await press(page.pick("Flaggy rate"));
    assert.equal(saves(), before + 1, "saved, a press on the picked rate does nothing");
});

test("a pick that saves doesn't flash the file's notice", async () => {
    const page = await openCogs();
    const hold = gate();
    fake.holdUpdates = hold.opened;
    void page.pick("Flaggy rate").listeners.click({});
    await settle(20);
    const during = notice(page.root);
    fake.holdUpdates = null;
    hold.open();
    await idle();
    assert.equal(during, "");
});

test("a rate typed into the config that isn't one shows as the default, as the game takes it", async () => {
    updateCheatConfig({ automation: { cogsRate: "fastest" } });
    const page = await openCogs();
    assert.equal(page.picked(), "Build rate");
});

test("without cogs or a character the rates give way to why, and come back by themselves", async () => {
    unlock(false);
    const page = await openCogs();
    const list = () => Boolean(page.grid()) && !hidden(page.grid());
    assert.equal(page.why(), "Cogs aren't unlocked yet. Build the 3D Printer first");
    assert.ok(!list());

    inGame(false);
    onScreen = true;
    await until(() => page.why() === "Waiting for a character to be in game", "the reason to change");
    assert.ok(!list());
    inGame(true);
    unlock(true);
    await until(() => list(), "the rates, without a Refresh");
    assert.equal(page.why(), "");
    onScreen = false;

    // While it runs, its switch's line says it, once.
    unlock(false);
    await kit.flip(page.switch(), true);
    await settle(20);
    assert.equal(status(page.root, "Cogs"), "Cogs aren't unlocked yet");
    assert.equal(page.why(), "");
});

test("each tab says its own failures only", async () => {
    failReads = 1;
    const page = await quietly(openCogs);
    const failed = () => page.errors().join();
    assert.match(failed(), /Couldn't read the cogs/);
    const pane = byClass(page.root, "account-page-pane");
    assert.ok(!text(pane[0]).includes("Couldn't read"), "the buildings were read");
    await press(page.refresh);
    assert.equal(failed(), "");
    assert.ok(!hidden(page.grid()));

    // A failed Enable all on Buildings isn't said over the cogs, and a failed arrangement not over the buildings.
    await press(page.tab("Buildings"));
    fake.refuseNextUpdates = 1;
    const enableAll = kit.button(page.root, "Enable all");
    await quietly(() => press(enableAll));
    const notices = () =>
        byClass(page.root, "said--line")
            .filter((node) => !hidden(node))
            .map(text)
            .join();
    assert.match(notices(), /the game is busy/);
    await press(page.tab("Cogs"));
    assert.doesNotMatch(notices(), /the game is busy/);
    assert.equal(page.said(), "");
    await page.pressRates();
    await press(page.arrange("Build rate"));
    assert.match(page.said(), /^Build rate: \S+ to /);
});

test("left while it runs, the page shows the result when opened again; an old result is gone by then", async () => {
    const page = await openCogs();
    const { opened, open } = gate();
    answer = (action) => opened.then(() => runCheat(action, {}));
    void page.arrange("Build rate").listeners.click({ preventDefault() {} });
    await until(() => commands.length === 1, "the command to reach the game");
    pageLeft(PAGE_ID);
    open();
    await idle();
    await settle(20);
    assert.match(page.said(), /^Build rate: \S+ to /);
    assert.ok(page.hasUndo());

    pageLeft(PAGE_ID);
    await settle(20);
    assert.equal(page.said(), "Undo puts every cog back where it was.", "Undo still works, so it stays");
    await press(page.undo);
    pageLeft(PAGE_ID);
    await settle(20);
    assert.equal(page.said(), "");
});

test("from the keyboard, focus goes from Undo to the picked rate when Undo goes", async () => {
    const page = await openCogs();
    await press(page.arrange("Build rate"));
    page.undo.focus();
    await press(page.undo);
    await until(() => globalThis.document.activeElement === page.pick("Build rate"), "focus on the picked rate");
});

test("search finds the tab by what it does and opens the page on it", () => {
    const entries = searchEntries(buildMenuTree([definition]));
    for (const word of ["Cogs", "Cog board", "Arrange cogs", "Flaggy rate"]) {
        const hit = entries.find(({ label, words = [] }) => label === word || words.includes(word));
        assert.deepEqual(hit?.target, { world: "automation", page: PAGE_ID, tab: "cogs" }, word);
    }
});

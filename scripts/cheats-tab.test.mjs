// The Cheats area in the page's own pieces: its nine groups as the shared tabs, each cheat a cheats-panel row with a
// short name and what it does or its command under it, Dangerous last and asking before a command runs, the top bar as its search.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router } = await createFakeApi();
const { store, requests } = await loadUi(router);
globalThis.requestAnimationFrame = () => 0;
// The fake DOM has no CSS.escape; the search hits a test opens use it.
globalThis.CSS ??= { escape: (s) => s };
// A browser's field always holds text; the fake DOM's has none until it's set.
Object.getPrototypeOf(globalThis.document.createElement("input")).value = "";
await store.loadCheats();

const { Cheats } = await importRepo("src/ui/components/views/Cheats.js");
const { CHEAT_NAMES, cheatName } = await importRepo("src/ui/menu/cheatNames.js");
const { CATEGORY_ORDER } = await importRepo("src/ui/state/constants.js");
const { isPageCheat, PAGE_RUNS, pageRowOf } = await importRepo("src/ui/menu/pageCheats.js");
const { valueCommandOf } = await importRepo("src/ui/menu/valueCommands.js");

const text = (node) =>
    typeof node === "string" ? node : node?.nodeType === 3 ? node.data : (node?.childNodes ?? []).map(text).join("");
const elements = (node, out = []) => {
    if (node?.nodeType !== 1) return out;
    out.push(node);
    for (const child of node.childNodes) elements(child, out);
    return out;
};

const area = store.data.cheats.filter((cheat) => !isPageCheat(cheat.value));
const page = Cheats();
await until(() => page.querySelectorAll(".tabbed-list__tab").length > 0, "the tabs");
const rowOf = (command) => elements(page).find((el) => el.attributes["data-cheat"] === command);

test("the nine groups are the shared list's tabs, in their order, with Dangerous last and marked", () => {
    const tabs = page.querySelectorAll(".tabbed-list__tab");
    assert.deepEqual(tabs.map(text), CATEGORY_ORDER);
    assert.equal(CATEGORY_ORDER.at(-1), "Dangerous");
    assert.equal(text(page.querySelector(".tabbed-list__tab .cheats-danger-word")), "Dangerous");
    assert.equal(page.querySelectorAll(".tab-btn").length, 0, "no tab style of its own");
    assert.equal(page.querySelectorAll(".global-search-input").length, 0, "the top bar is its search");
    assert.equal(page.attributes["data-page"], "cheats", "the top bar's This page finds it");
});

test("each group's cheats are sorted A-Z by their command", async () => {
    const { cheatGroups } = await importRepo("src/ui/components/views/Cheats.js");
    for (const [group, rows] of cheatGroups(store.data.cheats)) {
        const labels = rows.map((row) => row.cheat);
        assert.deepEqual(
            labels,
            [...labels].sort((a, b) => a.localeCompare(b)),
            group
        );
    }
});

test("every Cheats command has one row with its description, save note and control", async () => {
    const { cheatWordsOf } = await importRepo("src/ui/menu/cheatWords.js");
    const shown = page.querySelectorAll(".cheats-rows .system-cheats__row").map((row) => row.attributes["data-cheat"]);
    const commands = new Set(area.map((cheat) => valueCommandOf(cheat.value) || cheat.value));
    assert.equal(shown.length, commands.size, "one row each");
    assert.deepEqual(new Set(shown), commands, "every cheat is reachable");
    for (const row of page.querySelectorAll(".cheats-rows .system-cheats__row")) {
        const command = row.attributes["data-cheat"];
        const words = cheatWordsOf(command);
        assert.ok(words?.line, command);
        assert.equal(text(row.querySelector(".account-row__name")), words.line, command);
        assert.equal(text(row.querySelector(".account-row__note")), words.stays ?? "", command);
        assert.equal(row.attributes["data-search"], command);
        assert.ok(row.querySelector(".row-opener"), command);
        const toggle = area.find((cheat) => cheat.value === command)?.toggle;
        assert.ok(row.querySelector(toggle ? '[role="switch"]' : ".system-cheats__run"), command);
        if (command.startsWith("wipe ")) {
            assert.ok(words.stays, command);
            assert.ok(row.querySelector(".system-cheats__run").attributes["aria-label"].includes(words.stays), command);
        }
    }
});

test("the four currency switches warn what can be saved at zero", () => {
    for (const [command, saved] of [
        ["unlock obolfrag", "9,001 fragments"],
        ["unlock silvpen", "one Silver Pen"],
        ["unlock teleports", "one World Teleport"],
        ["unlock tickets", "one ticket"],
    ]) {
        const note = text(rowOf(command).querySelector(".account-row__note"));
        assert.ok(note.includes("zero") && note.includes("save") && note.includes(saved), command);
    }
});

test("Set a level warns about shrine progress before Run and explains which progress is lost", async () => {
    const row = rowOf("lvl");
    const note = text(row.querySelector(".account-row__note"));
    assert.match(note, /[Ss]hrine/);
    assert.ok(row.querySelector(".system-cheats__run").attributes["aria-label"].includes(note));
    const open = row.querySelector(".row-opener");
    open.listeners.click();
    await until(() => text(row.querySelector(".row-detail")).includes("clears all hours"), "shrine progress warning");
    open.listeners.click();
    await until(() => !row.querySelector(".cheat-words__command"), "details to close");
});

test("Display keeps its switches and size field, with each command in its details", async () => {
    const { cheatWordsOf } = await importRepo("src/ui/menu/cheatWords.js");
    const display = area.filter((cheat) => cheat.category === "Display");
    assert.ok(display.length);
    for (const { value } of display) {
        const row = rowOf(value);
        const words = cheatWordsOf(value);
        assert.ok(words?.line, value);
        assert.equal(text(row.querySelector(".account-row__name")), words.line);
        assert.equal(row.attributes["data-search"], value);
        assert.ok(row.querySelector('[role="switch"]'), value);
        assert.equal(row.querySelectorAll(".account-row__note").length, 0);
        const open = row.querySelector(".row-opener");
        open.listeners.click();
        await until(() => row.querySelector(".cheat-words__command"), value);
        assert.equal(text(row.querySelector(".cheat-words__command")), "Command" + value);
        assert.ok(text(row.querySelector(".row-detail")).includes(words.more[0]));
        open.listeners.click();
        await until(() => !row.querySelector(".cheat-words__command"), "details to close");
    }
    assert.equal(rowOf("wide bigmodel").querySelector(".system-cheats__value").attributes.placeholder, "Size");
});

test("the short names are real cheats of the area, on one line, and a cheat that takes a value has its hint", () => {
    for (const [command, { label }] of Object.entries(CHEAT_NAMES)) {
        // A cheat a page runs itself ("wide attire") has no row here, but Home lists it when it's on.
        assert.ok(
            area.some((cheat) => cheat.value === command) ||
                Object.keys(PAGE_RUNS).some((run) => `${command} `.startsWith(`${run} `)),
            `${command} is a cheat of the Cheats area, or one a page runs`
        );
        assert.ok(label.length <= 30, `"${label}" fits on one line`);
    }
    for (const cheat of area.filter((c) => c.needsParam && CHEAT_NAMES[c.value]))
        assert.ok(CHEAT_NAMES[cheat.value].hint, `${cheat.value} says what its value is`);
});

// Seen on Home and in the pinned strip: "The Ballot and Meritocracy bonuses picked on their page, all of them…" on four lines.
test("no cheat that can be on, or pinned, is called by a whole sentence", () => {
    const { cheats } = store.data;
    const ran = Object.keys(PAGE_RUNS)
        .filter((value) => !/stats$/.test(value)) // run by a page after a change, never on
        .map((value) => cheats.find((cheat) => cheat.value === value));
    // An item's or list's own name can be longer; an automation's name is its page's.
    const long = [...area, ...ran.filter((cheat) => cheat && cheat.value !== "automation")]
        .filter(({ value }) => !pageRowOf(value) && !/^(drop|nomore|multiplestacks|lvl) /.test(value))
        .filter((cheat) => cheatName(cheat).label.length > 30)
        .map(({ value }) => value);
    assert.deepEqual(long, []);
    assert.equal(
        cheatName({ value: "drop X", message: "3rd Anniversary|Ice Cream Topper" }).label.includes("|"),
        false
    );
});

test("Tools checks for updates with the sidebar and waits for Accept before installing", async (t) => {
    const { UpdateModal } = await importRepo("src/ui/components/UpdateModal.js");
    const modal = UpdateModal();
    const row = rowOf("update");
    const run = row.querySelector(".system-cheats__run");
    const press = () => run.listeners.click({ currentTarget: run });
    const said = () => text(row.querySelector(".system-cheats__said"));
    const original = router.routes.GET.get("/api/update/check");
    t.after(() => {
        router.get("/api/update/check", original);
        store.closeUpdateModal();
        store.app.updateInfo = null;
    });

    requests.length = 0;
    await press();
    assert.deepEqual(requests, ["GET /api/update/check?force=1"]);
    assert.equal(store.app.updateModalOpen, false);
    await until(() => said() === "You have the latest version.", "the current version confirmed");

    router.get("/api/update/check", (req, res) => res.json({ error: "Offline" }));
    await press();
    await until(() => said().includes("Offline"), "the reason the check failed");
    assert.equal(store.app.updateModalOpen, false);

    const { promise, resolve } = Promise.withResolvers();
    router.get("/api/update/check", async (req, res) => {
        await promise;
        res.json({ updateAvailable: true, canApplyUpdate: true, latestVersion: "4.0.0" });
    });
    requests.length = 0;
    const check = press();
    const sidebar = store.openUpdateModal();
    await until(() => said() === "Checking for updates…", "the pending check");
    resolve();
    await check;
    assert.equal(await sidebar, true);
    await until(() => !modal.attributes.class.includes("is-hidden"), "the update dialog");
    await until(() => said() === "An update is available.", "the check result");
    assert.match(text(modal), /4\.0\.0/);
    assert.equal(text(elements(modal).find((el) => el.attributes.id === "modal-accept")), "Accept");
    elements(modal)
        .find((el) => el.attributes.id === "modal-cancel")
        .listeners.click();
    assert.equal(store.app.updateModalOpen, false);
    assert.deepEqual(requests, ["GET /api/update/check?force=1"], "one shared check, no install or cheat");
});

test("Dangerous says what it can do, and its commands ask on their button before they run", async () => {
    assert.match(text(page.querySelector(".cheats-rows .cheats-warning")), /wipe parts of your save/);
    assert.equal(page.querySelectorAll(".warning-banner").length, 0, "a plain line, not a box");
    const run = rowOf("wipe inv").querySelector(".system-cheats__run");
    assert.match(String(run.attributes.class), /btn-danger/);
    requests.length = 0;
    await run.listeners.click({ currentTarget: run });
    assert.equal(run.attributes["data-again"], "Click again");
    assert.ok(!requests.includes("POST /api/toggle"), "one press didn't run it");
    await run.listeners.click({ currentTarget: run });
    await until(() => requests.includes("POST /api/toggle"), "the second press to run it");
});

test("another tab drops a Click again that waits", async () => {
    const run = rowOf("wipe chest").querySelector(".system-cheats__run");
    await run.listeners.click({ currentTarget: run });
    assert.equal(run.attributes["data-again"], "Click again");
    const tab = (name) => page.querySelectorAll(".tabbed-list__tab").find((el) => text(el) === name);
    tab("Tools").listeners.click();
    await until(() => run.attributes["data-again"] === undefined, "the question to go");
});

test("a value field's hint starts with a capital, and what it can't take is said before anything is sent", async () => {
    const row = rowOf("qnty inv");
    const field = row.querySelector(".system-cheats__value");
    assert.equal(field.attributes.placeholder ?? field.placeholder, "Amount");
    const run = row.querySelector(".system-cheats__run");
    const said = () => text(row.querySelector(".system-cheats__said"));
    for (const [typed, reason] of [
        ["", "Needs a number"],
        ["abc", "Not a number."],
        ["5abc", "Not a number."],
        ["1e999", "Not a number."],
        ["-1", "0 or more."],
    ]) {
        field.value = typed;
        requests.length = 0;
        await run.listeners.click({ currentTarget: run });
        await until(() => said() === reason, `"${typed}" to say ${reason}`);
        assert.ok(!requests.includes("POST /api/toggle"), `"${typed}" isn't sent`);
    }
    field.value = "5";
    await run.listeners.click({ currentTarget: run });
    await until(() => requests.includes("POST /api/toggle"), "a number to run");

    // A value that is words isn't held to numbers.
    const exp = rowOf("wipe exp");
    const button = exp.querySelector(".system-cheats__run");
    requests.length = 0;
    await button.listeners.click({ currentTarget: button });
    await until(() => text(exp.querySelector(".system-cheats__said")) === "Needs a skill", "the skill to be asked for");
    exp.querySelector(".system-cheats__value").value = "all";
    await button.listeners.click({ currentTarget: button });
    await button.listeners.click({ currentTarget: button });
    await until(() => requests.includes("POST /api/toggle"), "words to run");
});

test("a config read that fails is said with Try again, and Try again that works brings the settings", async (t) => {
    const { VIEWS } = await importRepo("src/ui/state/constants.js");
    const realFetch = globalThis.fetch;
    let down = true;
    globalThis.fetch = async (url, options) =>
        down && /\/api\/config$/.test(String(url))
            ? new Response(JSON.stringify({ error: "down" }), { status: 500 })
            : realFetch(url, options);
    const before = store.app.activeTab;
    t.after(() => {
        globalThis.fetch = realFetch;
        store.app.activeTab = before;
    });
    const view = Cheats();
    store.app.activeTab = VIEWS.CHEATS.id;
    const notice = () => view.querySelector(".system-cheats__failed");
    await until(() => notice().attributes.hidden === false, "the failure to be said");
    assert.equal(text(notice()), "Couldn't read the settings.Try again");
    assert.equal(notice().attributes.role, "status");
    down = false;
    const again = elements(notice()).find((node) => node.attributes.type === "button");
    await again.listeners.click({ currentTarget: again });
    await until(() => notice().attributes.hidden === true, "Try again to read the settings");
    await until(() => view.querySelectorAll(".row-opener").length > 0, "the settings openers");
});

test("a setting picked from search opens its cheat's strength under the row", async (t) => {
    const { VIEWS } = await importRepo("src/ui/state/constants.js");
    const { activeTab, cheatFocus } = store.app;
    t.after(() => Object.assign(store.app, { activeTab, cheatFocus }));
    const key = "cheatConfig.godlike.respawn";
    const view = Cheats();
    store.app.activeTab = VIEWS.CHEATS.id;
    const setting = () => elements(view).find((node) => node.attributes["data-setting"] === key);
    await until(() => view.querySelectorAll(".row-opener").length > 0, "the settings openers");
    assert.equal(setting(), undefined, "closed until it is asked for");
    store.openMenu({ view: "CHEATS", cheat: "godlike respawn", setting: key, focus: true });
    await until(setting, "the setting under its cheat");
    assert.match(text(setting()), /Respawn/);
});

test("config reads take turns, and an older one that fails says nothing once a newer one was asked for", async (t) => {
    const { VIEWS } = await importRepo("src/ui/state/constants.js");
    const realFetch = globalThis.fetch;
    const answers = [];
    globalThis.fetch = (url, options) =>
        /\/api\/config$/.test(String(url))
            ? new Promise((resolve, reject) => answers.push({ resolve, reject }))
            : realFetch(url, options);
    const before = store.app.activeTab;
    t.after(() => {
        globalThis.fetch = realFetch;
        store.app.activeTab = before;
    });
    // Away from the area, so only this view reads, and only on Try again.
    store.app.activeTab = VIEWS.PAGES.id;
    const view = Cheats();
    const notice = () => view.querySelector(".system-cheats__failed");
    const again = elements(notice()).find((node) => node.attributes.type === "button");
    again.listeners.click({ currentTarget: again });
    await until(() => answers.length === 1, "the first read");
    again.listeners.click({ currentTarget: again });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(answers.length, 1, "Try again's read waits: the file is read after every save asked for before it");
    answers[0].reject(new TypeError("down"));
    await until(() => answers.length === 2, "Try again's read");
    assert.equal(notice().attributes.hidden, true, "the older failure isn't said");
    answers[1].resolve(await realFetch("/api/config"));
    await until(() => view.querySelectorAll(".row-opener").length > 0, "the newer read's settings");
    assert.equal(notice().attributes.hidden, true);
});

test("the settings notice waits for the cheat list: without it, only the list's own message shows", async (t) => {
    const { VIEWS } = await importRepo("src/ui/state/constants.js");
    const realFetch = globalThis.fetch;
    let refused = 0;
    globalThis.fetch = (url, options) =>
        /\/api\/config$/.test(String(url))
            ? (refused++, Promise.reject(new TypeError("down")))
            : realFetch(url, options);
    const cheats = store.data.cheats;
    const before = store.app.activeTab;
    t.after(() => {
        globalThis.fetch = realFetch;
        store.data.cheats = cheats;
        store.app.activeTab = before;
    });
    store.data.cheats = [];
    const view = Cheats();
    store.app.activeTab = VIEWS.CHEATS.id;
    const notice = () => view.querySelector(".system-cheats__failed");
    await until(() => refused > 0, "the config read");
    // A refused fetch settles in promise steps only, so one turn of the event loop lets the read finish.
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(notice().attributes.hidden, true, "no settings notice without a list");
    store.data.cheats = cheats;
    await until(() => notice().attributes.hidden === false, "the notice once the list is there");
});

test("a name two items share asks which one, even where words go through", async (t) => {
    const { ValueFields } = await importRepo("src/ui/components/ValueFields.js");
    const cheats = store.data.cheats;
    t.after(() => (store.data.cheats = cheats));
    store.data.cheats = [
        ...cheats,
        { value: "nomore StonePremWIS", message: "Premium Stone", category: "general" },
        { value: "nomore StonePremSTR", message: "Premium Stone", category: "general" },
    ];
    const { element, read } = ValueFields("nomore", "Stop an item dropping");
    const choice = element.querySelector(".value-fields__choice");
    const typeIn = (words) => choice.listeners.input({ target: { value: words } });
    typeIn("Premium Stone");
    assert.equal(read().refuse, "More than one item has that name. Pick one.");
    typeIn("premium stone (stonepremstr)");
    assert.equal(read().action, "nomore StonePremSTR");
    typeIn("StonePrem");
    assert.equal(read().action, "nomore StonePrem", "a pattern still goes through");
});

test("a run keeps nothing in the browser: no favorites, no recents", () => {
    assert.equal(store.data.favoriteCheats, undefined);
    assert.equal(store.data.recentCheats, undefined);
    assert.equal(page.querySelectorAll(".cheats-star").length, 0);
});

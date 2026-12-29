/**
 * Known bugs (issue #9) and the small harness their tests share.
 *
 * Every bug below has a test in this folder that asserts the correct behaviour, so it fails until the
 * bug is fixed. The test passes its entry here as its `todo`, which reports the failure without
 * failing `npm test`. When you fix a bug, delete its entry: the test then has to pass like any other.
 */
import assert from "node:assert/strict";
import { createHook, executionAsyncResource } from "node:async_hooks";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, afterEach, beforeEach } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";

export const KNOWN_BUGS = {};

const root = fileURLToPath(new URL("../../", import.meta.url));
export const importRepo = (path) => import(pathToFileURL(join(root, path)).href);

// src/cheats and src/ui are ES modules in a package without "type": "module"; Node warns once per file.
const emitWarning = process.emitWarning;
process.emitWarning = (warning, ...rest) =>
    rest[0]?.code === "MODULE_TYPELESS_PACKAGE_JSON" ? undefined : emitWarning.call(process, warning, ...rest);

/** Load a fresh copy of a CommonJS file from the repo, with some of its require() calls answered by fakes. */
export function loadCommonJs(path, fakes = {}) {
    const filename = join(root, path);
    const realRequire = createRequire(filename);
    const module = { exports: {} };
    const source = readFileSync(filename, "utf8");
    const wrapper = vm.runInThisContext(`(function (exports, require, module, __filename, __dirname) {${source}\n})`, {
        filename,
    });
    wrapper(
        module.exports,
        (name) => (name in fakes ? fakes[name] : realRequire(name)),
        module,
        filename,
        dirname(filename)
    );
    return module.exports;
}

/** A stand-in for utils/logger.js that keeps every line as "level: message". */
export function captureLogger() {
    const lines = [];
    const write =
        (level) =>
        (message, ...rest) =>
            lines.push(`${level}: ${[message, ...rest].join(" ")}`);
    const log = {
        debug: write("debug"),
        info: write("info"),
        warn: write("warn"),
        error: write("error"),
        file: (level, ...rest) => write(level)(...rest),
    };
    return { lines, createLogger: () => log, logFile: () => "logs/idleon-injector-test.log" };
}

/**
 * Make a temporary install folder the working directory, as the config code reads config.js and
 * config.custom.js from there. Returns the folder; it is removed after the test.
 */
export function useInstallDir(t, { cheatConfig = {}, injectorConfig = { webPort: 8080 }, custom } = {}) {
    const dir = mkdtempSync(join(tmpdir(), "known-bugs-"));
    // The real config.js always holds the follower pick, which a read of the game compares (#407).
    const defaults = {
        startupCheats: [],
        cheatConfig: { w1: { companion: { current: "" } }, ...cheatConfig },
        injectorConfig,
    };
    writeFileSync(
        join(dir, "config.js"),
        Object.entries(defaults)
            .map(([key, value]) => `exports.${key} = ${JSON.stringify(value)};`)
            .join("\n")
    );
    if (custom !== undefined) writeFileSync(join(dir, "config.custom.js"), custom);
    const previous = process.cwd();
    process.chdir(dir);
    t.after(() => {
        process.chdir(previous);
        rmSync(dir, { recursive: true, force: true });
    });
    return dir;
}

/** Require a file that was just written, bypassing the require cache. */
export function requireFresh(file) {
    const require = createRequire(file);
    delete require.cache[file];
    return require(file);
}

/** Lets the fake elements say what they stand in, for a test whose keys and clicks ask for it (MenuSearch.js). */
export const holdsControls = () => {
    Object.getPrototypeOf(globalThis.document.createElement("i")).closest = function (selector) {
        const fits = (node) => node.parentNode?.querySelectorAll(selector).includes(node);
        for (let at = this; at?.nodeType === 1; at = at.parentNode) if (fits(at)) return at;
        return null;
    };
};

/** What setup colours the game's own bar with (keepBarColour in src/cheats/ui/overlay.js). */
const barParts = () => ({
    head: { appendChild() {} },
    documentElement: { classList: { toggle() {} }, style: { setProperty() {} } },
});

/** Lets work that takes turns (the search, then its list, then the page) come to its end. */
export const turns = async () => {
    for (let i = 0; i < 12; i++) await new Promise((resolve) => setTimeout(resolve, 2));
};

/**
 * Wait until `check()` holds, failing with `what` (a string, or a function that says it) after `ms`. The fake API
 * answers and VanJS renders within a few turns of the event loop, so the check runs again after each turn first;
 * what waits for a page's timer is then checked every 10 ms, as before. It fails only when a check that started after
 * `ms` doesn't hold: a render queued before the check (thousands of rows, on a busy machine) can run past `ms` and
 * make it hold. Its timer keeps the file running (containUi's don't): a page that opens outside a test may take longer
 * than those turns.
 */
export async function until(check, what, ms = 10000) {
    const end = performance.now() + ms;
    for (let turn = 0; ; turn++) {
        const late = performance.now() > end;
        if (await check()) return;
        if (late) assert.fail(`timed out waiting for ${typeof what === "function" ? what() : what}`);
        await new Promise((resolve) => (turn < 20 ? setImmediate(resolve) : setTimeout(resolve, 10).ref?.()));
    }
}

/** The paths a request reads from the game, alone or with the tick's other reads (services/api.js); none for any other. */
export const pathsRead = (url, body) => {
    if (!/\/gga\/read(-many)?$/.test(String(url))) return [];
    const { path, paths } = typeof body === "string" ? JSON.parse(body) : (body ?? {});
    return paths ?? [path];
};

/**
 * The game answers a read of a path `matches` picks with `answer`: {} for no value, { error } for one that fails. It is
 * the same whether the path is read alone or in a batch, whose other paths read as ever. Returns what puts it back.
 */
export const answerReadsOf = (matches, answer) => {
    const realFetch = globalThis.fetch;
    const reply = (body, status = 200) =>
        new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    globalThis.fetch = async (url, options) => {
        const paths = pathsRead(url, options?.body);
        if (!paths.some(matches)) return realFetch(url, options);
        if (String(url).endsWith("/read")) return reply(answer, answer.error ? 500 : 200);
        const { results } = await (await realFetch(url, options)).json();
        return reply({
            results: results.map((read) =>
                matches(read.path) ? { path: read.path, ok: !answer.error, ...answer } : read
            ),
        });
    };
    return () => (globalThis.fetch = realFetch);
};

/** A name as it is said, without the marks for where it may and may not break (PressTile). */
const plain = (name) => name.replace(/\u00a0/g, " ").replace(/\u00ad/g, "");

/** The line on the right of what the page shows as pictures (PressPage.js), its picture pressed first; undefined for none. */
export function pressedRow(root, name) {
    const nodes = (node) => (node?.nodeType === 1 ? [node, ...[...node.childNodes].flatMap(nodes)] : []);
    const text = (node) =>
        typeof node === "string" ? node : (node?.data ?? [...(node?.childNodes ?? [])].map(text).join(""));
    const find = (from, part) => nodes(from).filter((node) => String(node.attributes.class).split(" ").includes(part));
    // A tile's warning stands in its name.
    const nameOf = (tile) =>
        plain(text(find(tile, "press-tile__name")[0]).replace(text(find(tile, "press-tile__warning")[0]), ""));
    const tile = find(root, "press-tile").find((node) => nameOf(node) === plain(name));
    if (!tile) return undefined;
    if (!find(tile, "is-open").length) tile.listeners.click({ detail: 1, preventDefault() {}, currentTarget: tile });
    // Its line, or its lines where it has several.
    return [...find(root, "press-lines"), ...find(root, "press-values")].find(
        (node) => plain(text(find(node, "press-head__name")[0])) === plain(name)
    );
}

/** An Account Options slot, picked: its line, with its note and its field open under it. */
export async function pickedOption(root, index) {
    const nodes = (node) => (node?.nodeType === 1 ? [node, ...[...node.childNodes].flatMap(nodes)] : []);
    const row = () => nodes(root).find((node) => node.attributes["data-index"] === index);
    const part = (name) => nodes(row()).find((node) => String(node.attributes.class).split(" ").includes(name));
    await until(row, `slot ${index} to be listed`);
    part("option-row__head").listeners.click({});
    await until(() => part("save-state"), `slot ${index} to open`);
    return row();
}

/**
 * Presses the picture called `name` on such a page and hands back what stands on the right for it: `tile`, its `rows`
 * (a number each: `rows.Level`, or `rows[0]`) and its switches by their words (`switches.Unlocked`, each { box, note }).
 */
export async function pressOne(root, name) {
    const nodes = (node) => (node?.nodeType === 1 ? [node, ...[...node.childNodes].flatMap(nodes)] : []);
    const text = (node) =>
        typeof node === "string" ? node : (node?.data ?? [...(node?.childNodes ?? [])].map(text).join(""));
    const find = (from, part) => nodes(from).filter((node) => String(node.attributes.class).split(" ").includes(part));
    const nameOf = (tile) =>
        plain(text(find(tile, "press-tile__name")[0]).replace(text(find(tile, "press-tile__warning")[0]), ""));
    let tile;
    await until(
        () => (tile = find(root, "press-tile").find((node) => nameOf(node) === plain(name))),
        `a picture ${name}`
    );
    // The first one on the right is what changes everything at once.
    const open = () =>
        find(root, "press-side__one")
            .slice(1)
            .find((node) => !node.attributes.hidden);
    if (!String(tile.attributes.class).includes("is-open"))
        tile.listeners.click({ detail: 1, preventDefault() {}, currentTarget: tile });
    await until(() => open() && String(tile.attributes.class).includes("is-open"), `${name} on the right`);
    const one = open();
    const rows = [];
    for (const row of nodes(one).filter((node) => /press-(values|field)( |$)/.test(String(node.attributes.class)))) {
        rows.push(row);
        rows[text(find(row, "press-field__word")[0] ?? find(row, "press-values__label")[0])] ??= row;
    }
    const switches = {};
    for (const row of find(one, "press-switch"))
        switches[text(find(row, "press-switch__word")[0])] = {
            box: nodes(row).find((node) => node.attributes.role === "switch"),
            note: () => text(find(row, "press-switch__note")[0]),
        };
    return { tile, one, rows, switches };
}

/** Call a route the way TinyRouter would, and return the response. */
export async function request(router, method, url, body = {}) {
    const response = {
        statusCode: 200,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(value) {
            this.body = JSON.parse(JSON.stringify(value));
            return this;
        },
    };
    const handler = router.routes[method].get(url.split("?")[0]);
    if (typeof handler !== "function") throw new Error(`${method} ${url} is not registered`);
    await handler({ url, headers: { host: "localhost" }, json: async () => body }, response);
    return response;
}

/**
 * A fake game window: every property read finds another fake, so any code can walk it, and every
 * function the cheat code assigns onto it (a hook) is recorded in `installed` by its path.
 */
function fakeGame({ ready = true } = {}) {
    const installed = [];
    // A bound function has no own `prototype`, so X.prototype is a fake too and its methods exist, as in the game.
    const fake = (path) =>
        new Proxy(function () {}.bind(), {
            get(target, key) {
                if (typeof key === "symbol" || Object.prototype.hasOwnProperty.call(target, key)) return target[key];
                if (key in Function.prototype && key !== "constructor") return target[key];
                return (target[key] = fake(`${path}.${key}`));
            },
            set(target, key, value) {
                if (typeof value === "function") installed.push(`${path}.${key}`);
                target[key] = value;
                return true;
            },
            apply: () => fake(`${path}()`),
            construct: () => fake(`new ${path}`),
        });
    const context = fake("window");
    const engine = context["com.stencyl.Engine"].engine;
    void engine.scene;
    engine.sceneInitialized = ready;
    engine.behaviors.behaviors[0].script._CloudLoadComplete = 1;
    const gga = engine.gameAttributes.h;
    gga.PixelHelperActor = Array(28).fill(0); // 0 is the game's "UI actor not created yet"
    // The game always has these; hooks go on their entries one by one.
    Object.assign(gga.CustomLists.h, gameLists());
    Object.assign(gga.ItemDefinitionsGET.h, gameItems());
    return { context, gga, installed };
}

/** One entry of each custom list the hooks go on, as deep as the hooks look. */
export const gameLists = () => ({
    MTXinfo: [[[[0, 0, 0, 300, 0, 5, 0, 700]]]],
    RefineryInfo: [Array(12).fill("1")],
    SaltLicks: [Array(3).fill("1")],
    PrayerInfo: [Array(7).fill("1")],
    PostOfficePossibleOrders: [[[Array(2).fill("1")]]],
    GuildGPtasks: [Array(2).fill("1")],
    TaskDescriptions: [[Array(15).fill("1")]],
    SSignInfoUI: [Array(5).fill("1")],
    WorshipBASEinfos: [Array(7).fill("1")],
    AlchemyVialItemsPCT: [5],
    CardStuff: [[[0, 0, 0, "Dmg", "1"]]],
    ArtifactInfo: [[0, 0, 1]],
    ItemToCraftEXP: {},
});

/** One item definition of each kind the hooks go on. */
export const gameItems = () => ({
    Timecandy1: { h: { Type: "TIME_CANDY", ID: 3600 } },
    SwordGame: { h: { Type: "WEAPON", typeGen: "aWeapon", Speed: 4, Class: "WARRIOR", lvReqToEquip: 1 } },
    StoneGame: { h: { Type: "STONE", typeGen: "dStone", Amount: 30, Trigger: 1 } },
});

/**
 * Import the real in-game cheat code (each test file runs in its own process, so it is fresh), with the
 * default config.js settings and a fake game. `ready: false` is a game still loading; `setupDone: false`
 * leaves setup to the first cheat, as in the game.
 */
export async function loadGame({ ready = true, setupDone = ready } = {}) {
    // An automation left on keeps its timer and setup opens a WebSocket to the injector; neither may keep the test alive.
    const setIntervalReal = globalThis.setInterval;
    globalThis.setInterval = (...args) => setIntervalReal(...args).unref();
    globalThis.WebSocket = class {
        send() {}
    };
    // The game page's document: setup listens for the Steam shell's X on it (core/setup.js). A UI test may have put a
    // fuller fake document there already.
    globalThis.document ??= { addEventListener() {}, createElement: () => ({}), ...barParts() };
    // The game's console only reaches the injector's debug log; keep it out of the test output.
    console.log = console.error = () => {};
    const state = await importRepo("src/cheats/core/state.js");
    state.setCheatConfig({ ...loadCommonJs("config.js").cheatConfig, ingameUI: false });
    // The cheat files the build bundles (rollup.config.mjs).
    for (const file of (await importRepo("rollup.config.mjs")).cheatFiles())
        await importRepo(`src/cheats/cheats/${file}`);
    // The hook files the build bundles (rollup.config.mjs), so setup installs them as in the game.
    for (const file of (await importRepo("rollup.config.mjs")).hookFiles())
        await importRepo(`src/cheats/hooks/${file}`);
    // The automation files the build bundles (rollup.config.mjs).
    for (const file of (await importRepo("rollup.config.mjs")).automationFiles())
        await importRepo(`src/cheats/automations/${file}`);
    const { cheat, defineCheat } = await importRepo("src/cheats/core/registration.js");
    const game = fakeGame({ ready });
    if (ready) (await importRepo("src/cheats/core/globals.js")).registerCommonVariables(game.context);
    if (setupDone) state.markSetupDone();
    // The part of what cheats/main.js puts on the game window that these tests call over (fake) CDP.
    const window = {
        context: game.context,
        cheat: (action, on) => cheat(action, game.context, on),
        cheatStateList: (await importRepo("src/cheats/api/stateAccessors.js")).getcheatStateList,
        getHookFailures: (await importRepo("src/cheats/core/hooks.js")).getHookFailures,
        updateCheatConfig: state.updateCheatConfig,
        readCheatConfig: state.readCheatConfig,
    };
    // The bridge evaluates with awaitPromise, so a promise (window.cheat's) comes back as its value.
    const runtime = {
        async evaluate({ expression }) {
            try {
                return { result: { value: await vm.runInNewContext(expression, window) } };
            } catch (error) {
                return { result: {}, exceptionDetails: { text: String(error) } };
            }
        },
    };
    return { ...game, state, defineCheat, cheat: window.cheat, runtime };
}

/**
 * In a test file's process, once for the whole file (loadUi may run inside a test, or twice):
 * - A timeout (a ✓ that fades, an Undo offered for 10 s) doesn't keep the file open after its last test. It still
 *   fires on time, and nothing cancels it: one timer of the harness keeps the process up while a test runs instead.
 * - What the menu (src/ui) logs about a failure it handled (a refused save, a dropped request), which most tests set
 *   up on purpose, is printed only when the test that started the work fails, so a failure's own log stays beside it.
 *   A test's result is final only once its own after hooks ran too (they run after afterEach), so its lines wait for
 *   the next test or the file's end. A line that comes later still (a request still running) is printed then, under
 *   that test's name, if that test failed. Anything else logs at once, as before.
 * - With loadUi's `pagesEnd`, a page a test opened ends with it, as a page taken out of the document does: its elements
 *   then say they are off the page and VanJS lets go of them. Without it every page a file ever opened is drawn again at
 *   each change, so a file's later tests get slower and slower. A page opened outside a test stays for the file.
 * The hooks go on the file's root when this module loads, not on a test.
 */
const uiLogs = new Map(); // test -> its lines, until its result is final
const testsEnded = new Map(); // test -> its pages; afterEach ran, its after hooks may still fail it or use a page
const testsFinal = new Set();
const testOf = Symbol("test");
let currentTest = null;
const wholeFile = { isConnected: true };
let pagesOfTest = wholeFile; // what the elements made now ask whether their page is still open
let pagesEnd = false;
const inTestFile = /\.test\.mjs$/.test(process.argv[1] ?? "");
const settleUiLogs = () => {
    for (const [t, pages] of testsEnded) {
        if (pages !== wholeFile) pages.isConnected = false;
        testsFinal.add(t);
        for (const write of uiLogs.get(t) ?? []) if (!t.passed) write();
        uiLogs.delete(t);
    }
    testsEnded.clear();
};
if (inTestFile) {
    const [setIntervalReal, clearIntervalReal] = [globalThis.setInterval, globalThis.clearInterval];
    let running = 0;
    let keepUp;
    beforeEach((t) => {
        if (running++ === 0) keepUp = setIntervalReal(() => {}, 60_000);
        settleUiLogs();
        currentTest = t;
        if (pagesEnd) pagesOfTest = { isConnected: true };
    });
    afterEach((t) => {
        if (--running === 0) clearIntervalReal(keepUp);
        currentTest = null;
        testsEnded.set(t, pagesOfTest);
        pagesOfTest = wholeFile;
    });
    after(() => {
        settleUiLogs();
        uiLogs.forEach((writes) => writes.forEach((write) => write()));
    });
}
let uiContained = false;
function containUi() {
    if (!inTestFile || uiContained) return;
    uiContained = true;
    const setTimeoutReal = globalThis.setTimeout;
    globalThis.setTimeout = (...args) => {
        const timer = setTimeoutReal(...args);
        timer?.unref?.();
        return timer;
    };
    // Work keeps the test that started it: each async resource (a promise, a timer) takes its creator's test.
    // ponytail: an init hook on every async resource, in UI test files only; AsyncLocalStorage can't be set per test.
    createHook({
        init(asyncId, type, triggerAsyncId, resource) {
            resource[testOf] = executionAsyncResource()[testOf] ?? currentTest;
        },
    }).enable();
    for (const level of ["error", "warn"]) {
        const write = console[level].bind(console);
        console[level] = (...args) => {
            const caller = new Error().stack.split("\n")[2] ?? "";
            const test = executionAsyncResource()[testOf] ?? currentTest;
            if (!caller.includes("/src/ui/") || !test) write(...args);
            else if (!testsFinal.has(test)) uiLogs.set(test, [...(uiLogs.get(test) ?? []), () => write(...args)]);
            else if (!test.passed) write(`(late, from the failed test "${test.fullName}")`, ...args);
        };
    }
}

/**
 * VanJS keeps what a component derives for as long as the element it is in, and outside every element (a test calls
 * component() itself) for good. While a page is built (definePage), such a derive goes with the test's pages instead.
 */
async function endPages() {
    if (pagesEnd) return;
    pagesEnd = true;
    const van = (await importRepo("src/ui/vendor/van-1.6.0.js")).default;
    const model = await importRepo("src/ui/menu/menuModel.js");
    const { derive } = van;
    const probe = van.state(0);
    van.derive = (f, s, dom) => {
        if (!dom && model.buildingSystem !== null) {
            // VanJS numbers a derive made inside an element until the element is there.
            derive(() => probe.val);
            if (typeof probe._listeners.pop()._dom !== "number") dom = pagesOfTest;
        }
        return derive(f, s, dom);
    };
}

/**
 * Import WebUI modules in Node: a minimal DOM for VanJS, an in-memory localStorage, and fetch answered
 * by the given API router. `pagesEnd` is for a file whose tests each open their own page: a page then ends with its test,
 * and pressing something on it later fails.
 */
export async function loadUi(router, { pagesEnd: ends = false } = {}) {
    containUi();
    if (ends) await endPages();
    // A page that reads the game again every few seconds (Farming's field) doesn't keep the test alive.
    const setIntervalReal = globalThis.setInterval;
    globalThis.setInterval = (...args) => {
        const timer = setIntervalReal(...args);
        timer?.unref?.();
        return timer;
    };
    // Re-renders swap the node in its parent, so a test can read what a page shows after a change.
    class Node {
        madeFor = pagesOfTest;
        get isConnected() {
            if (this.madeFor.isConnected) return true;
            // A row drawn during a test on a page the whole file shares stays as long as that page.
            let page = this;
            while (page.parentNode) page = page.parentNode;
            return page.madeFor.isConnected;
        }
        // A test takes a node off the page by hand (it was replaced, which nothing here says).
        set isConnected(on) {
            Object.defineProperty(this, "isConnected", { value: on, writable: true });
        }
        replaceWith(next) {
            const siblings = this.parentNode?.childNodes ?? [];
            const index = siblings.indexOf(this);
            if (index < 0) return;
            siblings[index] = next;
            next.parentNode = this.parentNode;
        }
        remove() {
            const siblings = this.parentNode?.childNodes ?? [];
            const index = siblings.indexOf(this);
            if (index >= 0) siblings.splice(index, 1);
            this.parentNode = null;
        }
    }
    class Element extends Node {
        nodeType = 1;
        childNodes = [];
        attributes = {};
        listeners = {};
        handlers = {};
        constructor(name) {
            super();
            this.nodeName = name;
        }
        append(...children) {
            for (const child of children) {
                if (typeof child !== "object") continue;
                child.remove?.(); // moved, as in a browser, never in two places
                child.parentNode = this;
            }
            this.childNodes.push(...children);
        }
        prepend(...children) {
            const first = this.firstChild;
            for (const child of children) this.insertBefore(child, first);
        }
        replaceChildren(...children) {
            for (const child of this.childNodes) if (child.parentNode === this) child.parentNode = null;
            this.childNodes = [];
            this.append(...children);
        }
        get firstChild() {
            return this.childNodes[0] ?? null;
        }
        // The sidebar's sliding lists swap their panels by it (Sidebar.js).
        get children() {
            return this.childNodes.filter((node) => node?.nodeType === 1);
        }
        get nextSibling() {
            const siblings = this.parentNode?.childNodes ?? [];
            return siblings[siblings.indexOf(this) + 1] ?? null;
        }
        insertBefore(node, before) {
            node.remove?.();
            node.parentNode = this;
            const index = before ? this.childNodes.indexOf(before) : -1;
            if (index < 0) this.childNodes.push(node);
            else this.childNodes.splice(index, 0, node);
            return node;
        }
        contains(node) {
            for (let at = node; at; at = at.parentNode) if (at === this) return true;
            return false;
        }
        setAttribute(name, value) {
            this.attributes[name] = value;
        }
        getAttribute(name) {
            return this.attributes[name] ?? null;
        }
        hasAttribute(name) {
            return name in this.attributes;
        }
        removeAttribute(name) {
            delete this.attributes[name];
        }
        toggleAttribute(name, on = !this.hasAttribute(name)) {
            if (on) this.setAttribute(name, "");
            else this.removeAttribute(name);
            return on;
        }
        style = { setProperty() {} };
        // No layout in Node: every box is empty, at the top.
        getClientRects() {
            return [];
        }
        getBoundingClientRect() {
            return { top: 0, right: 0, bottom: 0, left: 0, width: 0, height: 0 };
        }
        // On the class attribute, where VanJS puts a `class` binding here.
        get classList() {
            const names = () =>
                String(this.attributes.class ?? "")
                    .split(/\s+/)
                    .filter(Boolean);
            return {
                add: (name) => (this.attributes.class = [...new Set([...names(), name])].join(" ")),
                remove: (name) =>
                    (this.attributes.class = names()
                        .filter((other) => other !== name)
                        .join(" ")),
                contains: (name) => names().includes(name),
            };
        }
        // listeners[type](event) runs every listener and returns the first one's result (a click handler's promise).
        addEventListener(type, listener) {
            (this.handlers[type] ??= []).push(listener);
            this.listeners[type] ??= (event) => {
                assert.ok(
                    this.isConnected,
                    `a ${type} on a page of an earlier test: open it in this test, or above the first one`
                );
                return this.handlers[type].map((handler) => handler(event))[0];
            };
        }
        removeEventListener(type, listener) {
            this.handlers[type] = this.handlers[type]?.filter((handler) => handler !== listener);
        }
        // Nothing scrolls here; the menu's tab rows call it (Pages.js).
        scrollIntoView() {}
        // A blank canvas: the menu cuts its own pictures from the game's in the background (pagePictures.js), also after
        // a test that lent the page pictures is over.
        getContext() {
            const blank = (x, y, width, height) => ({ data: new Uint8ClampedArray(width * height * 4), width, height });
            return new Proxy({}, { get: (_, name) => (name === "getImageData" ? blank : () => {}), set: () => true });
        }
        // Focus is only where it went last (the cog board gives it back to the cog its editor was for).
        click() {
            this.listeners.click?.({ detail: 0, preventDefault() {}, currentTarget: this, target: this });
        }
        focus() {
            globalThis.document.activeElement = this;
        }
        blur() {
            globalThis.document.activeElement = body;
        }
        // The selectors the sidebar asks for (".drill-item", '[data-key="2"]', ".a:not(.b) .c.d"): classes, an
        // attribute's value and :not(.class), with spaces between ancestors and commas between selectors.
        // ponytail: no tag names, child combinators or other pseudo-classes; add them when a test needs one.
        querySelectorAll(selector) {
            if (selector.includes(",")) {
                const found = new Set(selector.split(",").flatMap((one) => this.querySelectorAll(one)));
                return this.querySelectorAll("").filter((el) => found.has(el));
            }
            const parts = selector.trim().split(/\s+/);
            const fits = (el, part) => {
                const classes = String(el.className ?? el.attributes?.class ?? "").split(/\s+/);
                for (const [, cls, attr, value, not] of part.matchAll(
                    /\.([\w-]+)|\[([\w-]+)="([^"]*)"\]|:not\(\.([\w-]+)\)/g
                )) {
                    if (cls && !classes.includes(cls)) return false;
                    if (attr && String(el.attributes?.[attr]) !== value) return false;
                    if (not && classes.includes(not)) return false;
                }
                return true;
            };
            const within = (el, i) => {
                if (i < 0) return true;
                for (let at = el.parentNode; at; at = at.parentNode)
                    if (at.nodeType === 1 && fits(at, parts[i]) && within(at, i - 1)) return true;
                return false;
            };
            const all = (el) =>
                (el.childNodes ?? []).flatMap((child) => (child?.nodeType === 1 ? [child, ...all(child)] : []));
            return all(this).filter((el) => fits(el, parts.at(-1)) && within(el, parts.length - 2));
        }
        querySelector(selector) {
            return this.querySelectorAll(selector)[0] ?? null;
        }
    }
    // A page always has a body: the UI's one live region (inPlace's announce) goes there.
    const body = new Element("body");
    body.madeFor = wholeFile;
    body.appendChild = (child) => body.append(child);
    globalThis.document = {
        nodeType: 9,
        body,
        ...barParts(),
        createElement: (name) => new Element(name),
        createElementNS: (_, name) => new Element(name),
        // Page-wide keys (a tabbed list's Escape); no test presses one on the document.
        addEventListener() {},
        removeEventListener() {},
    };
    // Every browser has it; nothing here is laid out, so no frame ever comes (a test that times frames sets its own).
    globalThis.requestAnimationFrame ??= () => 0;
    // A window listens too (the pins read the config again when it comes back); the fake game may have made a bare one.
    (globalThis.window ??= {}).addEventListener ??= () => {};
    // The part of the window a phone's keyboard leaves free (MenuSearch.js).
    globalThis.window.visualViewport ??= { addEventListener() {}, offsetTop: 0, height: 0 };
    globalThis.ResizeObserver ??= class {
        observe() {}
        disconnect() {}
    };
    // Nothing here scrolls, so nothing comes on screen (a test that scrolls the Slab sets its own).
    globalThis.IntersectionObserver ??= class {
        observe() {}
        disconnect() {}
    };
    // Every browser has it too; no page here is opened in the top bar's sense, so the page search never watches one.
    globalThis.MutationObserver ??= class {
        observe() {}
        disconnect() {}
    };
    globalThis.Text = class extends Node {
        nodeType = 3;
        constructor(text) {
            super();
            this.data = String(text);
        }
    };
    const storage = new Map();
    Object.defineProperty(globalThis, "localStorage", {
        configurable: true,
        value: {
            getItem: (key) => storage.get(key) ?? null,
            setItem: (key, value) => storage.set(key, String(value)),
            removeItem: (key) => storage.delete(key),
        },
    });
    const requests = [];
    globalThis.fetch = async (url, options = {}) => {
        const method = options.method ?? "GET";
        requests.push(`${method} ${url}`);
        const response = await request(router, method, url, options.body ? JSON.parse(options.body) : {});
        return new Response(JSON.stringify(response.body), {
            status: response.statusCode,
            headers: { "content-type": "application/json" },
        });
    };
    const store = (await importRepo("src/ui/state/store.js")).default;
    return { store, requests };
}

/**
 * A page that shows what is pressed on the right (PressPage): presses its first `count` dim pictures (what isn't owned),
 * one after the other, and hands back what each shows there. All of them stay on the page.
 */
export const pressDim = async (root, count) => {
    const all = (node) => (node?.nodeType === 1 ? [node, ...node.childNodes.flatMap(all)] : []);
    const byClass = (name) => all(root).filter((node) => String(node.attributes.class).split(" ").includes(name));
    const dim = () => byClass("press-tile").filter((tile) => String(tile.attributes.class).includes("is-bare"));
    await until(() => dim().length >= count, `${count} dim pictures`);
    const rows = [];
    for (const tile of dim().slice(0, count)) {
        const before = byClass("press-values");
        await tile.listeners.click({ currentTarget: tile, preventDefault() {} });
        const added = () => byClass("press-values").find((row) => !before.includes(row));
        await until(added, "the pressed one on the right");
        rows.push(added());
    }
    return rows;
};

/**
 * The same for the thing with this name: what it shows on the right, there already or once it is pressed. `at` picks one
 * of several with the same name.
 */
export const pressNamed = async (root, name, at = 0) => {
    const all = (node) => (node?.nodeType === 1 ? [node, ...node.childNodes.flatMap(all)] : []);
    const byClass = (from, one) => all(from).filter((node) => String(node.attributes.class).split(" ").includes(one));
    const text = (node) =>
        typeof node === "string" ? node : node.nodeType === 3 ? node.data : (node.childNodes ?? []).map(text).join("");
    const named = () =>
        byClass(root, "press-tile").filter(
            (tile) => plain(text(byClass(tile, "press-tile__name")[0])).trim() === plain(name)
        )[at];
    await until(named, `${name} on the page`);
    const shown = () => {
        const one = byClass(root, "press-side__one").find((node) => !node.hidden && !node.attributes.hidden);
        const says = one && byClass(one, "press-head__name")[0];
        // One that shares its name with another has its number behind it there: "Bell Ring/hr (Method 3)".
        return says &&
            [name, `${name} (`].includes(
                plain(text(says))
                    .trim()
                    .slice(0, name.length + 2)
            )
            ? one
            : null;
    };
    const open = String(named().attributes.class).split(" ").includes("is-open");
    if (!open) await named().listeners.click({ currentTarget: named(), preventDefault() {}, detail: 1 });
    await until(shown, `${name} on the right`);
    return shown();
};

/** The row of its number there (`word` for one of several, "Qty"): what holds the field and hears Enter. */
export const pressField = async (root, name, word = "", at = 0) => {
    const all = (node) => (node?.nodeType === 1 ? [node, ...node.childNodes.flatMap(all)] : []);
    const rows = all(await pressNamed(root, name, at)).filter((node) =>
        String(node.attributes.class).split(" ").includes("press-values")
    );
    return rows.find((row) => !word || row.attributes["data-change-label"] === `${name} · ${word}`);
};

/** A kitchen's three levels as one row of fields (ValueTableRow), as the pages whose row holds several numbers have it. */
export const kitchenRow = async (kitchen, k) => {
    const van = (await importRepo("src/ui/vendor/van-1.6.0.js")).default;
    const { ValueTableRow } = await importRepo("src/ui/components/views/account/EditableFieldsRow.js");
    const { gga } = await importRepo("src/ui/services/api.js");
    const name = `Kitchen ${k + 1}`;
    const fields = ["Speed", "Fire", "Luck"].map((label, i) => ({
        key: label,
        label,
        valueState: van.state(kitchen[6 + i]),
        paths: [`Cooking[${k}][${6 + i}]`],
    }));
    const read = async () => {
        const now = await gga(`Cooking[${k}]`);
        return Object.fromEntries(fields.map(({ key }, i) => [key, now[6 + i]]));
    };
    const info = [van.tags.span({ class: "account-row__name" }, name)];
    return van.tags.div(ValueTableRow({ name, info, fields, read }));
};

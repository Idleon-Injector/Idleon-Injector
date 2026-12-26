/**
 * Screenshot every page of the WebUI against the fake game, at desktop and overlay width, and flag the ones
 * that need a look: errors, anything too wide for the window, a break of the layout rules in DESIGN.md's Page
 * standards (layout.mjs, measured at rest and with every row's controls showing; boxes.mjs, with the longest numbers
 * and with what a press opens), and changes since the baseline.
 *
 *   npm run page-shots                      run, compare with the baseline, print the flagged shots
 *   npm run page-shots -- --update-baseline  then make this run the new baseline (after the release check)
 *   npm run page-shots -- --only world-1     only the areas whose name contains "world-1"
 *   npm run page-shots -- --pages w1.anvil,w5.gaming   only these pages (a PR's summary shoots the pages it touches)
 *   npm run page-shots -- --widths 400,740,1024,1440   other window widths (default 1440,1280,960,800,400)
 *   npm run page-shots -- --config-copies <dir>   History's config history from this folder (none by default)
 *   npm run page-shots -- --measure          only the layout rules on every page: no pictures, no comparing;
 *                                            --pictures w1.anvil,w5.gaming takes those pages' pictures all the same
 *   npm run page-shots -- --part 1/4         every fourth page, so four can run side by side
 *
 * Screenshots go to .scratch/page-shots/current (with report.json and, for changed shots, a diff image);
 * the baseline is .scratch/page-shots/baseline. Both stay outside git. Needs Chrome, Edge or Chromium
 * (CHROME_PATH picks one). Exits 1 when a shot is flagged.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import { startFakeApi } from "./fake-api.mjs";
import { DIFF_THRESHOLD, areaOf, flagsFor, summarize } from "./report.mjs";
import { collectLayout, layoutBreaks } from "./layout.mjs";
import { pageBoxBreaks } from "./boxes.mjs";

const require = createRequire(import.meta.url);
const CDP = require("chrome-remote-interface");
const root = fileURLToPath(new URL("../../", import.meta.url));

/**
 * The pages whose rows, tables or columns fold in a small window beside the sidebar. A --measure run takes its width on
 * these (and on those it takes pictures of) only: on every page it takes half as long again.
 */
const FOLDING = [
    "settings",
    "raw-settings",
    "value-search",
    "automation.overview",
    "automation.construction",
    "automation.sushi",
    "w1.pets",
    "w2.sigils",
    "w3.construction.buildings",
    "w3.refinery",
    "w3.traps",
    "w4.tome",
    "w4.breeding.fenceyard",
    "w4.lab.chips",
    "w4.cooking.meals",
    "w4.cooking.tables",
    "w5.gaming",
    "w5.sailing",
    "w6.farming",
    "w6.sneaking",
    "w7.sushistation",
    "classes.royalarmory",
];
/** The pages with a row of pictures or a right side: also measured in the bigger window the Steam game starts with. */
const PICTURED = [
    "account.player",
    "account.attire-rack",
    "account.map",
    "account.upgradevault",
    "account.cards",
    "account.storage-tabs",
    "account.taskboard",
    "account.orion",
    "account.poppy",
    "account.bubba",
    "account.eventshop",
    "account.dailygifts",
    "w3.printer",
    "w3.hatrack",
    "w3.prayers",
    "w3.deathnote",
    "w3.traps",
    "w4.tome",
    "w4.breeding.fenceyard",
    "w4.lab.chips",
    "w5.hole.caverns",
    "w7.legendtalents",
    "w7.menagerie",
    "w7.research.grid",
    "w7.spelunking.caves",
];
/**
 * Desktop, the Steam game's window as it first opens (what most players see) and its bigger one, a small window, and the
 * in-game overlay's width. `asIs`: measured at its own height, since rules for a short window stop when it is stretched.
 */
const WIDTHS = [
    { width: 1440, height: 900 },
    { width: 1280, height: 800, only: PICTURED },
    { width: 960, height: 572, asIs: true },
    { width: 800, height: 800, only: FOLDING },
    { width: 400, height: 800 },
];
const MAX_HEIGHT = 8000;
/** The areas a menu view opens (the worlds come from the menu); History's three tabs are three areas. */
const VIEW_AREAS = [
    { name: "home", open: { view: "HOME" } },
    { name: "cheats", open: { view: "CHEATS" } },
    { name: "settings", open: { view: "CONFIG" } },
    { name: "raw-settings", open: { view: "RAW" } },
    { name: "value-search", open: { view: "SEARCH" } },
    { name: "devtools", open: { view: "DEVTOOLS" } },
    { name: "account-options", open: { view: "ACCOUNT_OPTIONS" } },
    { name: "history/changes", open: { view: "HISTORY" } },
    { name: "history/save-copies", open: { view: "SAVE_COPIES" } },
    { name: "history/config-history", open: { view: "CONFIG_HISTORY" } },
    { name: "support", open: { view: "SUPPORT" } },
];
// ponytail: the usual install paths; CHROME_PATH covers anything else.
const BROWSERS = [
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
];

const { values: args } = parseArgs({
    options: {
        out: { type: "string", default: join(root, ".scratch/page-shots/current") },
        baseline: { type: "string", default: join(root, ".scratch/page-shots/baseline") },
        "update-baseline": { type: "boolean", default: false },
        only: { type: "string" },
        pages: { type: "string" },
        threshold: { type: "string", default: String(DIFF_THRESHOLD) },
        widths: { type: "string" },
        "config-copies": { type: "string" },
        measure: { type: "boolean", default: false },
        pictures: { type: "string", default: "" },
        part: { type: "string", default: "1/1" },
    },
});
const widths = args.widths
    ? args.widths
          .split(",")
          .map(Number)
          .map((width) => ({
              height: width > 1000 ? 900 : 800,
              ...WIDTHS.find((own) => own.width === width),
              width,
              only: undefined,
          }))
    : WIDTHS;

async function launchBrowser() {
    const exe = process.env.CHROME_PATH || BROWSERS.find((path) => existsSync(path));
    if (process.env.CHROME_PATH && !existsSync(exe)) throw new Error(`CHROME_PATH ${exe} does not exist.`);
    if (!exe) throw new Error("No Chrome, Edge or Chromium found; set CHROME_PATH to one.");
    const profile = await mkdtemp(join(tmpdir(), "page-shots-"));
    const browser = spawn(
        exe,
        [
            "--headless=new",
            "--remote-debugging-port=0",
            `--user-data-dir=${profile}`,
            "--no-first-run",
            "--no-default-browser-check",
            "--force-color-profile=srgb",
            "--font-render-hinting=none",
            // A mouse, also on a runner without one: rows rest until they are pointed at.
            "--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4",
            "about:blank",
        ],
        { stdio: "ignore" }
    );
    const exited = new Promise((resolve) => browser.once("exit", resolve));
    // Chrome writes the port it picked to DevToolsActivePort.
    let port = 0;
    for (let i = 0; i < 150 && !port; i++) {
        await delay(100);
        port = Number((await readFile(join(profile, "DevToolsActivePort"), "utf8").catch(() => "")).split("\n")[0]);
    }
    if (!port) {
        browser.kill();
        throw new Error(`${exe} did not open its debugging port`);
    }
    const client = await CDP({ port });
    const close = async () => {
        await client.close().catch(() => {});
        browser.kill();
        await exited;
        await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    };
    return { client, close };
}

/**
 * In the page: where it loaded its own modules from (/v-<version>/, webServer.js). The same file from another address
 * is another module, with a state of its own.
 */
const MENU_FILES = `new URL("..", document.querySelector('link[href$="/entry/style.css"]').href).href`;

/** Runs in the page: helpers the crawl calls through Runtime.evaluate. */
const PAGE_HELPERS = String.raw`(() => {
    const visible = (el) => el.getClientRects().length > 0;
    const pane = () => document.querySelector(".tab-pane.active") || document.body;
    // A nav by its own classes and labels; its state classes (the pill, a cut edge) come and go as tabs open.
    const navKey = (nav) => nav.className.replace(/(has-pill|pill-glides|pill-at-start|pill-at-end|has-band|is-cut-start|is-cut-end)/g, "").trim() + "|" + [...nav.querySelectorAll(".account-sub-tab-btn")].map((b) => b.textContent.trim()).join("/");
    const navs = () => [...pane().querySelectorAll(".account-sub-nav")].filter(visible);
    const describe = (el) => {
        if (!el) return "";
        const classes = [...el.classList].slice(0, 2).map((c) => "." + c).join("");
        return el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + classes;
    };
    // Boxes the stylesheets ask to scroll sideways (overflow-x or overflow: auto/scroll); the rest shouldn't.
    let sideways = null;
    const sidewaysSelectors = () => {
        const found = [];
        const walk = (rules) => {
            for (const rule of rules) {
                if (rule.cssRules) walk(rule.cssRules);
                if (rule.styleSheet) walk(rule.styleSheet.cssRules);
                if (rule.selectorText && /auto|scroll/.test(rule.style?.overflowX || "")) found.push(rule.selectorText);
            }
        };
        for (const sheet of document.styleSheets) {
            try { walk(sheet.cssRules); } catch { /* another origin's sheet */ }
        }
        return found;
    };
    // The tabs the crawl opened on this page, and their names.
    let opened = new Set();
    let named = [];
    window.__shots = {
        // What the page still waits for, "" when it is all there: the page itself, or a loader in it.
        waits(page) {
            if (page && !pane().querySelector('.world-sub-pane.active[data-page="' + page + '"]')?.childElementCount) return "the page";
            return [...document.querySelectorAll(".loader-box")].some(visible) ? "a loader" : "";
        },
        enter() { opened = new Set(); named = []; },
        // Whether the page's pick of its parts (a row of pictures or a picker, in place of tabs) stands on this one.
        picked(name) {
            const on = [...pane().querySelectorAll("button[aria-expanded], .picture-row__item.is-picked")].some((b) => visible(b) && (b.querySelector(".picture-row__name") ?? b).textContent.trim().startsWith(name));
            if (on) named.push(name);
            return on;
        },
        // The page's tabs the crawl didn't open: a tab row the page holds (shown or not), and what definePage names.
        missed(declared) {
            const place = pane().querySelector(".world-sub-pane.active") || pane();
            const label = (b) => b.textContent.trim();
            return [...new Set([
                ...[...place.querySelectorAll(".account-sub-tab-btn")].filter((b) => !opened.has(b)).map(label),
                ...declared.filter((name) => !named.some((n) => n.includes(name))),
            ])];
        },
        nextNav(skip) {
            const nav = navs().find((n) => !skip.includes(navKey(n)));
            return nav ? { key: navKey(nav), labels: [...nav.querySelectorAll(".account-sub-tab-btn")].map((b) => b.textContent.trim()) } : null;
        },
        click(key, index) {
            const nav = navs().find((n) => navKey(n) === key);
            const tab = nav.querySelectorAll(".account-sub-tab-btn")[index];
            opened.add(tab);
            named.push(tab.textContent.trim());
            tab.click();
        },
        overflow() {
            sideways ??= sidewaysSelectors();
            const viewport = document.documentElement.clientWidth;
            const boxes = [];
            const page = document.scrollingElement;
            if (page.scrollWidth > page.clientWidth + 1) boxes.push({ el: page, box: "the page" });
            for (const el of document.querySelectorAll("body *")) {
                if (el.scrollWidth <= el.clientWidth + 1 || !visible(el)) continue;
                if (!/auto|scroll/.test(getComputedStyle(el).overflowX)) continue;
                if (/auto|scroll/.test(el.style.overflowX) || sideways.some((s) => el.matches(s))) continue;
                boxes.push({ el, box: describe(el) });
            }
            if (!boxes.length) return null;
            return {
                viewport,
                boxes: boxes.map(({ el, box }) => {
                    const edge = el === page ? viewport : el.getBoundingClientRect().right;
                    // The outermost thing that sticks out: its parent doesn't.
                    const culprit = [...el.querySelectorAll("*")].find((c) => visible(c) && c.getBoundingClientRect().right > edge + 1 && !(c.parentElement !== el && c.parentElement.getBoundingClientRect().right > edge + 1));
                    return { box, by: el.scrollWidth - el.clientWidth, culprit: describe(culprit) };
                }),
            };
        },
        // Lists and grids with something in them that the page gives no height, so nothing of it shows.
        flat() {
            return [...pane().querySelectorAll(".tabbed-list, .tabbed-list__body, .press-grid")]
                .filter((el) => visible(el) && el.clientHeight < Math.min(100, el.scrollHeight - 1))
                .map((el) => describe(el) + " shows " + el.clientHeight + " of its " + el.scrollHeight + " px");
        },
        height() {
            let extra = 0;
            for (const el of document.querySelectorAll("*")) {
                if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY) && visible(el)) {
                    extra = Math.max(extra, el.scrollHeight - el.clientHeight);
                }
            }
            return Math.max(document.scrollingElement.scrollHeight, innerHeight + extra);
        },
    };
    const style = document.createElement("style");
    style.textContent = "*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition:none!important;caret-color:transparent!important}";
    document.head.appendChild(style);
})()`;

/** Compare two PNGs (base64) in the browser: share of changed pixels, and a diff image when any changed. */
const COMPARE = String.raw`async (before, after) => {
    const load = async (b64) => createImageBitmap(await (await fetch("data:image/png;base64," + b64)).blob());
    const [a, b] = await Promise.all([load(before), load(after)]);
    if (a.width !== b.width || a.height !== b.height) {
        return { sizeChanged: true, before: a.width + "x" + a.height, after: b.width + "x" + b.height };
    }
    const pixels = (img) => {
        const ctx = new OffscreenCanvas(img.width, img.height).getContext("2d");
        ctx.drawImage(img, 0, 0);
        return ctx.getImageData(0, 0, img.width, img.height).data;
    };
    const p = pixels(a), q = pixels(b);
    const out = new ImageData(a.width, a.height);
    let changed = 0;
    for (let i = 0; i < p.length; i += 4) {
        const d = Math.max(Math.abs(p[i] - q[i]), Math.abs(p[i + 1] - q[i + 1]), Math.abs(p[i + 2] - q[i + 2]));
        const grey = 170 + ((q[i] + q[i + 1] + q[i + 2]) / 3) * 0.33;
        out.data.set(d > 24 ? [255, 0, 90, 255] : [grey, grey, grey, 255], i);
        if (d > 24) changed++;
    }
    if (!changed) return { ratio: 0 };
    const canvas = new OffscreenCanvas(a.width, a.height);
    canvas.getContext("2d").putImageData(out, 0, 0);
    const blob = await canvas.convertToBlob();
    const image = await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1]);
        reader.readAsDataURL(blob);
    });
    return { ratio: changed / (p.length / 4), image };
}`;

const slug = (text) =>
    text
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "tab";

// The shots a --pages run takes: each picked page's shot and its tabs' ("world-1/anvil", "world-5/gaming/garden").
// Filled while the pages are listed; null for a run without --pages.
let pickedShots = null;
const isPickedShot = (name) => {
    const rest = name.slice(name.indexOf("/") + 1);
    return pickedShots.some(
        (p) => rest === p || rest.startsWith(`${p}/`) || (rest.startsWith(p) && /^-\d+$/.test(rest.slice(p.length)))
    );
};

async function listPngs(dir) {
    const entries = await readdir(dir, { recursive: true }).catch(() => []);
    return entries
        .map((f) => f.split("\\").join("/"))
        .filter(
            (f) =>
                f.endsWith(".png") &&
                !f.startsWith("diff/") &&
                widths.some(({ width }) => f.startsWith(`${width}/`)) &&
                (!args.only ||
                    areaOf(
                        f.slice(f.indexOf("/") + 1, -".png".length),
                        VIEW_AREAS.map((area) => area.name)
                    ).includes(args.only))
        )
        .map((f) => f.slice(0, -4))
        .filter((name) => !pickedShots || isPickedShot(name));
}

async function main() {
    if (args.only && args["update-baseline"]) throw new Error("--update-baseline needs a full run, without --only.");
    if (args.pages && args["update-baseline"]) throw new Error("--update-baseline needs a full run, without --pages.");
    if (args.widths && args["update-baseline"])
        throw new Error("--update-baseline needs a full run, without --widths.");
    if (args.measure && args["update-baseline"])
        throw new Error("--update-baseline needs pictures, without --measure.");
    const threshold = Number(args.threshold);
    const pictured = args.pictures.split(",").map((id) => id.trim());
    const picked = args.pages ? new Set(args.pages.split(",").map((id) => id.trim())) : null;
    if (!(threshold >= 0 && threshold < 1)) throw new Error("--threshold is a share of pixels, like 0.001.");
    const api = await startFakeApi({ configCopiesDir: args["config-copies"] });
    // ponytail: one retry; a CI runner's Chrome once missed the port wait and failed the layout gate (#235).
    const { client, close } = await launchBrowser().catch((error) => {
        console.warn(`${error.message.replace(/\.$/, "")}. Trying once more.`);
        return launchBrowser();
    });
    const { Page, Runtime, Network, Emulation, Input, Log } = client;
    const shots = [];
    try {
        await Promise.all([Page.enable(), Runtime.enable(), Network.enable(), Log.enable()]);

        // Errors since the last shot; a shot takes them.
        let errors = [];
        Runtime.exceptionThrown(({ exceptionDetails: d }) =>
            errors.push(d.exception?.description?.split("\n")[0] ?? d.text)
        );
        Runtime.consoleAPICalled(({ type, args: a }) => {
            if (type === "error") errors.push(a.map((x) => x.value ?? x.description?.split("\n")[0] ?? "").join(" "));
        });
        Log.entryAdded(({ entry }) => {
            // The fake game hands out no pictures (fake-api.test.mjs), so a card asking for its monster's gets a 404.
            if (/\/api\/game\/\w+-picture\?/.test(entry.url ?? "")) return;
            if (entry.level === "error")
                errors.push(`${entry.text}${entry.url ? ` (${entry.url.replace(api.url, "/")})` : ""}`);
        });
        // Only the current page's requests count: one cut off by the next navigation never reports back.
        const inflight = new Set();
        let pageLoader = null;
        Network.requestWillBeSent(({ requestId, loaderId }) => {
            if (loaderId === pageLoader) inflight.add(requestId);
        });
        Network.loadingFinished(({ requestId }) => inflight.delete(requestId));
        Network.loadingFailed(({ requestId }) => inflight.delete(requestId));

        const evaluate = async (expression) => {
            const { result, exceptionDetails } = await Runtime.evaluate({
                expression,
                awaitPromise: true,
                returnByValue: true,
            });
            if (exceptionDetails)
                throw new Error(
                    `${expression.slice(0, 80)}: ${exceptionDetails.exception?.description ?? exceptionDetails.text}`
                );
            return result.value;
        };
        const open = async (url) => {
            const loaded = Page.loadEventFired();
            inflight.clear();
            pageLoader = null;
            ({ loaderId: pageLoader } = await Page.navigate({ url }));
            await loaded;
        };
        // Quiet: no request for `quiet` ms (10s at most), then two frames. On a slow machine a quiet moment comes before
        // the page is there, so it goes on until the page shows and no loader does; one that never ends is an error.
        let page = null;
        const settle = async (quiet = args.measure ? 100 : 300) => {
            const deadline = Date.now() + 30000;
            for (;;) {
                const start = Date.now();
                let quietSince = Date.now();
                while (Date.now() - start < 10000) {
                    await delay(Math.min(50, quiet));
                    if (inflight.size) quietSince = Date.now();
                    else if (Date.now() - quietSince >= quiet) break;
                }
                await evaluate("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))");
                const waits = await evaluate(`__shots.waits(${JSON.stringify(page?.id ?? "")})`);
                if (!waits) return;
                if (Date.now() > deadline) return void errors.push(`still waits for ${waits} after 30 seconds`);
            }
        };

        const touch = async (enabled) => {
            await Emulation.setTouchEmulationEnabled({ enabled });
            await evaluate("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))");
        };

        const point = async (x, y) => {
            await Input.dispatchMouseEvent({ type: "mouseMoved", x, y });
            await evaluate("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))");
        };

        // Only its own: the width folders, the diffs and the report. Anything else kept in the folder stays.
        for (const own of [...widths.map(({ width }) => String(width)), "diff", "report.json"])
            await rm(join(args.out, own), { recursive: true, force: true });
        const [part, parts] = args.part.split("/").map(Number);
        let turn = 0;
        for (const { width, height, only, asIs } of widths) {
            const metrics = (h) =>
                Emulation.setDeviceMetricsOverride({ width, height: h, deviceScaleFactor: 1, mobile: false });
            await metrics(height);
            await open(api.url);
            await evaluate("localStorage.clear()");
            await open(api.url);
            await evaluate(`(async () => {
                const { menuTree } = await import(${MENU_FILES} + "menu/pageRegistry.js");
                for (let i = 0; i < 200 && !menuTree.val; i++) await new Promise((r) => setTimeout(r, 50));
            })()`);
            await evaluate(PAGE_HELPERS);
            await settle();
            errors = [];

            // A world's pages are its list in the sidebar, so each one is opened by its id.
            const worlds = await evaluate(
                `import(${MENU_FILES} + "menu/pageRegistry.js").then((r) => r.menuTree.val.map((w) => ({
                    name: w.folder,
                    open: { world: w.id },
                    pages: w.systems.flatMap((s) =>
                        s.pages.map((p) => ({ id: p.id, tabs: p.tabs ?? [], path: s.pages.length > 1 ? [s.name, p.tab || p.system] : [s.name] }))
                    ),
                })))`
            );
            // Nothing measured is no pass.
            if (!worlds.length) throw new Error("The menu listed no pages.");
            if (picked) {
                const known = new Set(worlds.flatMap((w) => w.pages.map((p) => p.id)));
                const unknown = [...picked].filter((id) => !known.has(id));
                if (unknown.length) throw new Error(`--pages: no page has the id ${unknown.join(", ")}.`);
                pickedShots = worlds.flatMap((w) =>
                    w.pages.filter((p) => picked.has(p.id)).map((p) => [w.name, ...p.path.map(slug)].join("/"))
                );
            }
            let areas = [...VIEW_AREAS, ...worlds]
                .filter((area) => !args.only || area.name.includes(args.only))
                .map((area) => (picked ? { ...area, pages: (area.pages ?? []).filter((p) => picked.has(p.id)) } : area))
                .filter((area) => !picked || area.pages.length);
            if (!areas.length) throw new Error(`--only: no area's name contains ${args.only}.`);
            if (args.measure && only && !picked) {
                const all = [...only, ...pictured.filter(Boolean)];
                const known = new Set(areas.flatMap((area) => [area.name, ...(area.pages ?? []).map((p) => p.id)]));
                const gone = only.filter((id) => !known.has(id));
                if (gone.length && !args.only) throw new Error(`${width} px: no page is ${gone.join(", ")}.`);
                areas = areas
                    .map((area) =>
                        area.pages ? { ...area, pages: area.pages.filter((p) => all.includes(p.id)) } : area
                    )
                    .filter((area) => (area.pages ? area.pages.length : all.includes(area.name)));
            }
            if (picked) {
                const kept = new Set(areas.flatMap((area) => (area.pages ?? []).map((p) => p.id)));
                const dropped = [...picked].filter((id) => !kept.has(id));
                if (dropped.length) throw new Error(`--only=${args.only} leaves out --pages ${dropped.join(", ")}.`);
            }

            let picture = false;
            const shoot = async (path) => {
                let name = `${width}/${path.join("/")}`;
                for (let n = 2; shots.some((s) => s.name === name); n++) name = `${width}/${path.join("/")}-${n}`;
                await settle();
                const overflow = await evaluate("__shots.overflow()");
                const flat = await evaluate("__shots.flat()");
                // The layout rules, at rest and as on a touch screen, where every row shows its − / + and pickers.
                const measure = () => evaluate(`(${collectLayout})(document)`);
                const quiet = await measure();
                await touch(true);
                const shown = await measure();
                await touch(false);
                const layout = [...flat, ...layoutBreaks(quiet, shown)];
                if (!asIs) await metrics(Math.min(MAX_HEIGHT, Math.max(height, await evaluate("__shots.height()"))));
                await settle();
                if (picture) {
                    const { data } = await Page.captureScreenshot({ format: "png" });
                    const file = join(args.out, `${name}.png`);
                    await mkdir(dirname(file), { recursive: true });
                    await writeFile(file, data, "base64");
                }
                // The boxes come after the picture: they need the longest numbers typed and the openers pressed.
                await pageBoxBreaks({
                    evaluate,
                    settle: () => settle(40),
                    touch,
                    point,
                    // A phone is touched, a small window pointed at; a wide one is either, a tablet's too.
                    screens: width > 1023 ? [false, true] : [width <= 600],
                    onOpen: (opened, breaks) =>
                        layout.push(...breaks.map((b) => (opened ? `what "${opened}" opens: ${b}` : b))),
                });
                await metrics(height);
                // Last: a part that throws once it is opened or typed in counts like a page that throws as it loads.
                shots.push({
                    name,
                    errors,
                    overflow,
                    layout,
                    diff: null,
                    misses: Object.fromEntries(api.game.misses),
                });
                errors = [];
                api.game.misses.clear();
                process.stdout.write(".");
            };
            // Click every tab of the first tab row not opened yet, and go into each; a page with none is a shot.
            const crawl = async (path, opened) => {
                const nav = await evaluate(`__shots.nextNav(${JSON.stringify(opened)})`);
                if (!nav) return shoot(path);
                for (const [index, label] of nav.labels.entries()) {
                    await evaluate(`__shots.click(${JSON.stringify(nav.key)}, ${index})`);
                    await settle();
                    await crawl([...path, slug(label)], [...opened, nav.key]);
                }
            };
            for (const area of areas) {
                for (page of area.pages?.length ? area.pages : [null]) {
                    if (turn++ % parts !== part - 1) continue;
                    picture = !args.measure || pictured.includes(page?.id);
                    const open = page ? { ...area.open, page: page.id } : area.open;
                    await evaluate(
                        `import(${MENU_FILES} + "state/store.js").then((m) => m.default.openMenu(${JSON.stringify(open)}))`
                    );
                    await evaluate("__shots.enter()");
                    await settle();
                    await crawl([area.name, ...(page ? page.path.map(slug) : [])], []);
                    const tabs = page?.tabs ?? [];
                    const missing = () => evaluate(`__shots.missed(${JSON.stringify(tabs.map(({ label }) => label))})`);
                    const isPicked = (name) => evaluate(`__shots.picked(${JSON.stringify(name)})`);
                    // Parts behind a pick instead of tabs: each is opened as the search opens it.
                    for (const label of await missing()) {
                        const tab = tabs.find((t) => t.label === label);
                        if (!tab || (await isPicked(label))) continue;
                        await evaluate(
                            `import(${MENU_FILES} + "state/store.js").then((m) => m.default.openMenu(${JSON.stringify({ ...open, tab: tab.id })}))`
                        );
                        await settle();
                        if (await isPicked(label)) await shoot([area.name, ...page.path.map(slug), slug(label)]);
                    }
                    const missed = await missing();
                    if (missed.length) shots.at(-1).errors.push(`tabs not measured: ${missed.join(", ")}`);
                }
            }
            page = null;
        }
        process.stdout.write("\n");

        // Compare with the baseline in a blank page.
        const baselineNames = args.measure ? [] : await listPngs(args.baseline);
        await open("about:blank");
        for (const shot of shots) {
            if (!baselineNames.includes(shot.name)) continue;
            const [before, after] = await Promise.all(
                [args.baseline, args.out].map((dir) => readFile(join(dir, `${shot.name}.png`), "base64"))
            );
            const { image, ...diff } = await evaluate(
                `(${COMPARE})(${JSON.stringify(before)}, ${JSON.stringify(after)})`
            );
            shot.diff = diff;
            if (image) {
                const file = join(args.out, "diff", `${shot.name}.png`);
                await mkdir(dirname(file), { recursive: true });
                await writeFile(file, image, "base64");
            }
        }
    } finally {
        await close();
        api.server.close();
    }

    const summary = summarize(shots, args.measure ? [] : await listPngs(args.baseline), threshold);
    const report = {
        threshold,
        shots: shots.map((shot) => ({ ...shot, flags: flagsFor(shot, threshold) })),
        ...summary,
    };
    await mkdir(args.out, { recursive: true });
    await writeFile(join(args.out, "report.json"), JSON.stringify(report, null, 2));
    console.log(summary.text);
    console.log(`\nScreenshots and report.json: ${relative(process.cwd(), args.out) || "."}`);
    if (args["update-baseline"]) {
        await rm(args.baseline, { recursive: true, force: true });
        await cp(args.out, args.baseline, { recursive: true, filter: (src) => !/[\\/]diff([\\/]|$)/.test(src) });
        console.log(`This run is now the baseline: ${relative(process.cwd(), args.baseline)}`);
    }
    process.exitCode = summary.flagged.length ? 1 : 0;
}

await main();

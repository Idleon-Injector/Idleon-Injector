// The game names the injector depends on, checked against a pinned list taken from a known game version.
//
//   node scripts/game-names.mjs check            (part of npm run check) every name in src/cheats and src/ui must be
//                                                 in scripts/game-names.json; no game file needed
//   node scripts/game-names.mjs update [N.js]    look every name up in the game's code (a file path or URL; default:
//                                                 the web game), fail on missing ones, rewrite game-names.json and
//                                                 list the hooked game functions whose code changed
//   node scripts/game-names.mjs watch [N.js]     (the Game update watch workflow) compare the game's code with
//                                                 game-names.json; open one GitHub issue per new game version, and
//                                                 one per version of the code that breaks a name or changes a hooked
//                                                 function
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const PINNED_PATH = path.join(root, "scripts", "game-names.json");
const SITE = "https://www.legendsofidleon.com";
const SOURCE_DIRS = ["src/cheats", "src/ui"];

// Names a pattern catches that belong to the injector, not the game.
const OWN_NAMES = new Set(["_isPatched", "gga", "cheatConfig", "injectorConfig"]);

// kind -> [regex over source text, how the captured name becomes the game name]
const PATTERNS = [
    ["class", /\bevents\((\d+)\)/g, (n) => `scripts.ActorEvents_${n}`],
    ["method", /["'.](_(?:customBlock|customEvent|event)_\w+)/g],
    // A hooked prototype method is named with its class: "_event_3" alone is defined in a dozen classes.
    [
        "method",
        /\bevents\((\d+)\)\.prototype\.(_(?:customBlock|customEvent|event)_\w+)/g,
        (n, m) => `scripts.ActorEvents_${n}.${m}`,
    ],
    // Not inside a longer dotted name: "com.stencyl.behavior.Script" is a class name, not a behavior.
    ["behavior", /(?<![.\w$])behavior\s*\.(\w+)/g],
    ["firebase", /(?<![.\w$])firebase\.(\w+)/g],
    ["clist", /\bcList\.(\w+)/g],
    ["clist", /\breadCList\(\s*["'`](\w+)/g],
    ["clist", /\bdefinitionsPath\s*:\s*["'`](\w+)/g],
    ["gga", /\bgga\.(\w+)/g],
    ["gga", /\b(?:gga|writeVerified|readGgaEntries)\(\s*["'`](\w+)/g],
    // Pages also pass a save key through settings like writePath: `UpgVault[${i}]`, levelsPath: "Atoms" or
    // const EQUIPPED_MAIN_PATH = "EquipmentOrder[0]".
    ["gga", /\b(?!definitionsPath\b)\w*(?:[pP]ath|PATH)\s*[:=]\s*["'`](\w+)(?=[[."'`])/g],
    // defineHook({ early: "scripts.ActorEvents_116", ... }) hooks that class before setup.
    ["class", /\bearly\s*:\s*["'`](scripts\.(?:Actor|Scene)Events_\d+)["'`]/g],
];
// ponytail: a name that only reaches the game through a variable or another helper isn't seen. The mod model (#14-#18)
// declares names in one place; the collector reads those declarations (defineHook so far). Until then a list of names
// the code passes on that way (["HolesBuildings", "CosmoUpgrades"].map((path) => readCList(path))) carries a
// "// game names: clist" (or gga) comment right above it, other comment lines allowed between, and each string's
// leading name counts.
const LIST =
    /\/\/\s*game names:\s*(\w+)[^\n]*\n(?:[ \t]*\/\/[^\n]*\n)*[^[\n]*\[((?:\s*(?:"[^"]*"|'[^']*'|`[^`]*`)(?:\s*,)?)*)\s*\]/g;

// The game names one source file uses, as "kind:name" strings. Comments and import lines are skipped: a comment
// naming "firebase.js" or an import of "./gga.js" isn't a dependency. A // after a colon is a URL, not a comment.
export function namesInSource(text, file = "source") {
    const uncommented = text.replace(/\/\*[\s\S]*?\*\//g, "");
    const lists = [...uncommented.matchAll(LIST)];
    // Counted loosely, so a misspelled marker fails the check instead of being skipped.
    if (
        lists.length !== (uncommented.match(/\/\/\s*game[\s-]*names\s*:/gi) ?? []).length ||
        lists.some(([, kind]) => kind !== "clist" && kind !== "gga")
    ) {
        throw new Error(`${file}: a "// game names: clist" or "gga" comment needs a list of strings right below it`);
    }
    const found = new Set();
    for (const [, kind, list] of lists) {
        for (const s of list.matchAll(/"([^"]*)"|'([^']*)'|`([^`]*)`/g)) {
            found.add(`${kind}:${(s[1] ?? s[2] ?? s[3]).match(/^\w*/)[0]}`);
        }
    }
    const code = uncommented
        .replace(/(?<![:"'`\\])\/\/.*$/gm, "")
        .replace(/^\s*(?:import|export)\b[^;]*?\bfrom\s*["'][^"']*["'];?/gm, "")
        // defineHook({ target: () => firebase, method: "playButton" }) wraps firebase.playButton, and
        // defineHook({ target: () => gga, property: "GemsOwned" }) hooks gga.GemsOwned.
        .replace(/\btarget\s*:\s*\(\)\s*=>\s*([\w$.()]+)\s*,\s*(?:method|property)\s*:\s*["'`](\w+)["'`]/g, "$1.$2")
        // defineHook({ early: "scripts.ActorEvents_340", method: "_event_1sec" }) hooks events(340).prototype._event_1sec,
        // with its keys in any order.
        .replace(/\{[^{}]*\}/g, (obj) => {
            const n = obj.match(
                /\bearly\s*:\s*["'`]scripts\.ActorEvents_(\d+)["'`]|\btarget\s*:\s*\(\)\s*=>\s*events\((\d+)\)\.prototype\b/
            );
            const method = obj.match(/\bmethod\s*:\s*["'`](\w+)["'`]/);
            return n && method ? `${obj} events(${n[1] ?? n[2]}).prototype.${method[1]}` : obj;
        })
        // for (const method of ["_event_Click", ...]) { defineHook({ early: "scripts.ActorEvents_203", method }) }
        // hooks each listed method of that class.
        .replace(
            /\bfor\s*\(\s*const\s+method\s+of\s*\[([^\]]*)\]\s*\)\s*\{\s*defineHook\(\s*\{([^}]*)\}/g,
            (all, list, decl) => {
                const n = decl.match(/\bevents\((\d+)\)\.prototype\b|\bearly\s*:\s*["'`]scripts\.ActorEvents_(\d+)/);
                if (!n || !/\bmethod\s*(?:,|$)/.test(decl)) return all;
                const methods = [...list.matchAll(/["'`](\w+)["'`]/g)].map(
                    (m) => ` events(${n[1] ?? n[2]}).prototype.${m[1]}`
                );
                return all + methods.join("");
            }
        );
    for (const [kind, re, toName = (n) => n] of PATTERNS) {
        for (const m of code.matchAll(re)) if (!OWN_NAMES.has(m[1])) found.add(`${kind}:${toName(...m.slice(1))}`);
    }
    return found;
}

// Every name used under src/cheats and src/ui -> the files that use it.
export function collectNames(dir = root) {
    const names = new Map();
    const walk = (d) => {
        for (const e of fs.readdirSync(d, { withFileTypes: true })) {
            const p = path.join(d, e.name);
            if (e.isDirectory()) walk(p);
            else if (p.endsWith(".js") && !p.includes(`${path.sep}vendor${path.sep}`)) {
                const rel = path.relative(dir, p).replaceAll("\\", "/");
                for (const n of namesInSource(fs.readFileSync(p, "utf8"), rel)) {
                    if (!names.has(n)) names.set(n, new Set());
                    names.get(n).add(rel);
                }
            }
        }
    };
    for (const d of SOURCE_DIRS) walk(path.join(dir, d));
    // A bare method name that a hook also names with its class (menu._customEvent_X() and a hook on
    // events(481).prototype._customEvent_X) is that one method: keep the class's name, with both files.
    for (const [n, files] of names) {
        const bare = n.startsWith("method:scripts.") && `method:${n.slice(n.lastIndexOf(".") + 1)}`;
        if (!names.has(bare)) continue;
        for (const f of names.get(bare)) files.add(f);
        names.delete(bare);
    }
    return names;
}

// Where `.<name>=function` (or `<name>:function` with `sep` ":") starts its "function" keyword, or -1. The game's file
// has line breaks in odd places, for example between "=" and "function".
// A name with its class ("scripts.ActorEvents_340._event_1sec") is looked up as `<method>:function` in that class's
// prototype, which runs from its `.__name__="scripts.ActorEvents_340"` to the next class's.
export function functionAt(game, name, sep = "=") {
    const dot = name.lastIndexOf(".");
    if (dot > 0) {
        const start = game.indexOf(`.__name__="${name.slice(0, dot)}"`);
        if (start < 0) return -1;
        const end = game.indexOf('.__name__="', start + 1);
        const at = functionAt(game.slice(start, end < 0 ? game.length : end), name.slice(dot + 1), ":");
        return at < 0 ? -1 : start + at;
    }
    const head = sep === "=" ? `.${name}=` : `${name}:`;
    for (let i = game.indexOf(head); i >= 0; i = game.indexOf(head, i + 1)) {
        // "_event_3:" must not match inside "Shop_event_3:".
        if (sep === ":" && /[\w$]/.test(game[i - 1] ?? "")) continue;
        let k = i + head.length;
        while (k < game.length && /\s/.test(game[k])) k++;
        if (game.startsWith("function", k)) return k;
    }
    return -1;
}

// `text` somewhere not followed by more of a name: ".h.Cards" must not match ".h.Cards2".
const includesName = (game, text) => {
    for (let i = game.indexOf(text); i >= 0; i = game.indexOf(text, i + 1)) {
        if (!/[\w$]/.test(game[i + text.length] ?? "")) return true;
    }
    return false;
};

// How each kind appears in the game's code. Plain indexOf only: N.js holds a 1.4 MB run of word characters that an
// unanchored \w+ regex takes minutes on.
const IN_GAME = {
    class: (g, x) => g.includes(`["${x}"]=`),
    // A static block (k._customBlock_X=function) or a prototype method (_customEvent_X:function).
    method: (g, x) => functionAt(g, x) >= 0 || (!x.startsWith("_customBlock_") && functionAt(g, x, ":") >= 0),
    behavior: (g, x) => functionAt(g, x) >= 0,
    // A function, or a list it keeps (u.messageQueue=[]).
    firebase: (g, x) => functionAt(g, x) >= 0 || functionAt(g, x, ":") >= 0 || g.includes(`.${x}=[]`),
    clist: (g, x) => g.includes(`"${x}"`) || includesName(g, `.${x}`),
    gga: (g, x) => g.includes(`"${x}"`) || includesName(g, `.h.${x}`),
};

export const inGame = (game, name) => {
    const [kind, ...rest] = name.split(":");
    return IN_GAME[kind](game, rest.join(":"));
};

// The source of `.<name>=function(...){...}` (or `<name>:function`), from its first brace to the matching one,
// skipping strings and comments.
// ponytail: a bare `<name>:function` defined in more than one class reads the first; hooks name their class, so only
// a helper's call (menu._customEvent_X()) is bare, and every such name is defined once today.
export function functionSource(game, name) {
    let at = functionAt(game, name);
    if (at < 0) at = functionAt(game, name, ":");
    if (at < 0) return null;
    const open = game.indexOf("{", at);
    let depth = 0;
    for (let i = open; i < game.length; i++) {
        const c = game[i];
        if (c === '"' || c === "'" || c === "`") {
            for (i++; i < game.length && game[i] !== c; i++) if (game[i] === "\\") i++;
        } else if (c === "/" && game[i + 1] === "*") {
            i = game.indexOf("*/", i + 2) + 1;
        } else if (c === "{") depth++;
        else if (c === "}" && --depth === 0) return game.slice(open, i + 1);
    }
    return null;
}

// A hash of a game function's code that ignores the minifier's renaming: identifiers of up to three characters that
// aren't property names (e, t, Na, ...) all count as the same name. Property names, strings and numbers count.
// The minified file breaks lines at random places, so a line break doesn't count either: it becomes a space where the
// code needs one (between two word characters, "+ +" or "- -") and nothing elsewhere.
export function fingerprint(game, name) {
    const src = functionSource(game, name);
    if (src === null) return null;
    const normal = src
        .replace(/(?<=[\w$])\s*\n\s*(?=[\w$])|(?<=\+)\s*\n\s*(?=\+)|(?<=-)\s*\n\s*(?=-)/g, " ")
        .replace(/\s*\n\s*/g, "")
        .replace(/(?<![.\w$])[A-Za-z_$][\w$]{0,2}(?![\w$])/g, "_");
    return createHash("sha256").update(normal).digest("hex").slice(0, 16);
}

// The functions worth a fingerprint: the game methods and behaviors the injector names.
const fingerprinted = (names) =>
    [...names]
        .filter((n) => n.startsWith("method:") || n.startsWith("behavior:"))
        .map((n) => n.slice(n.indexOf(":") + 1))
        .sort();

export function unknownNames(names, pinned) {
    const known = new Set(Object.entries(pinned.names).flatMap(([kind, list]) => list.map((x) => `${kind}:${x}`)));
    return [...names.keys()].filter((n) => !known.has(n)).sort();
}

export function buildPinned(names, game, meta) {
    const byKind = {};
    for (const n of [...names.keys()].sort()) {
        const [kind, ...rest] = n.split(":");
        (byKind[kind] ??= []).push(rest.join(":"));
    }
    const fingerprints = {};
    for (const f of fingerprinted(names.keys())) fingerprints[f] = fingerprint(game, f);
    return { game: meta, names: byKind, fingerprints };
}

// A download that skips every cache on the way: on 2026-12-13 a plain fetch got the old N.js minutes after the update.
export const fetchFresh = (url) =>
    fetch(`${url}${url.includes("?") ? "&" : "?"}fresh=${Date.now()}`, { headers: { "cache-control": "no-cache" } });

// The game's version: the number its code compares with OptionsListAccount[241] when a save loads
// ("145>=c.asNumber(a.engine.getGameAttribute("OptionsListAccount")[241])"), or null if that check moved. The minifier
// breaks lines anywhere outside a string, so each spot is read with its whitespace taken out.
export function gameVersion(game) {
    const check = /(\d+)>=[\w$]+\.asNumber\([\w$]+\.engine\.getGameAttribute\("OptionsListAccount"\)\[241\]\)/;
    for (let i = game.indexOf('"OptionsListAccount"'); i >= 0; i = game.indexOf('"OptionsListAccount"', i + 1)) {
        const m = game
            .slice(Math.max(0, i - 80), i + 40)
            .replace(/\s+/g, "")
            .match(check);
        if (m) return Number(m[1]);
    }
    return null;
}

// The web game's N.js. Its folder (ytGl5oc in 2026) can change, so it's read from the site's "Play" link, which
// lives in one of the scripts the landing page loads.
export async function findWebGameUrl(fetchText = async (url) => (await fetchFresh(url)).text()) {
    const landing = await fetchText(`${SITE}/`);
    for (const [, script] of landing.matchAll(/(?:href|src)="(\/[^"]+\.js)"/g)) {
        const folder = (await fetchText(`${SITE}${script}`)).match(/className:"[^"]*Play[^"]*",href:"\/([\w-]+)\/"/);
        if (folder) return `${SITE}/${folder[1]}/N.js`;
    }
    throw new Error(`No Play link found on ${SITE}: the site changed, so the watcher can't find the game's code.`);
}

export async function loadGame(source) {
    if (!/^https?:/.test(source)) {
        const text = fs.readFileSync(source, "utf8");
        return { text, meta: { source: path.basename(source), version: gameVersion(text), sha256: sha256(text) } };
    }
    const res = await fetchFresh(source);
    if (!res.ok) throw new Error(`${source}: HTTP ${res.status}`);
    const text = await res.text();
    const meta = { source, etag: res.headers.get("etag"), lastModified: res.headers.get("last-modified") };
    return { text, meta: { ...meta, version: gameVersion(text), sha256: sha256(text) } };
}

const sha256 = (text) => createHash("sha256").update(text).digest("hex");

// What's off between the code's game names, the pinned fingerprints and one version of the game's code.
export function compare(names, pinned, game) {
    const missing = [...names.keys()].filter((n) => !inGame(game, n)).sort();
    const changed = Object.entries(pinned.fingerprints)
        .filter(([f, hash]) => hash !== null && fingerprint(game, f) !== hash)
        .map(([f]) => f)
        .sort();
    return { missing, changed };
}

// The issue for a new game version, or for code that breaks something, or null. Its title carries the version
// ("v146") and the code's id, so the watcher can tell it already reported them. A version it can't read counts as new.
// `version` is set when the issue only reports a newer version: one such issue per version is enough. Code that breaks
// something gets its own issue per code id, also within a version already reported.
export function watchIssue({ missing, changed }, meta, names, pinnedVersion) {
    const broken = missing.length > 0 || changed.length > 0;
    const newVersion = meta.version === null || meta.version !== pinnedVersion;
    if (!newVersion && !broken) return null;
    const newer = meta.version !== null && (pinnedVersion === null || meta.version > pinnedVersion);
    const id = meta.sha256.slice(0, 12);
    const day = meta.lastModified ? `${new Date(meta.lastModified).toISOString().slice(0, 10)} ` : "";
    const version = meta.version === null ? "" : `v${meta.version} `;
    const counts = [];
    if (missing.length) counts.push(`${missing.length} missing game name${missing.length > 1 ? "s" : ""}`);
    if (changed.length) counts.push(`${changed.length} changed game function${changed.length > 1 ? "s" : ""}`);
    if (!counts.length) {
        counts.push(meta.version === null ? "version unreadable" : newer ? "new game version" : "older game version");
    }
    const lines = [
        `The web game's code changed (\`N.js\` from ${meta.lastModified ?? "an unknown date"}, sha256 \`${id}\`).`,
    ];
    if (meta.version === null) {
        lines.push(
            "",
            "The watch couldn't read the game's version: the check against `OptionsListAccount[241]` moved. Fix `gameVersion` in `scripts/game-names.mjs`."
        );
    } else if (newer) {
        lines.push("", `Game version ${meta.version} (pinned: ${pinnedVersion ?? "none"}).`);
    } else if (newVersion) {
        lines.push(
            "",
            `Game version ${meta.version} is older than the pinned ${pinnedVersion}: the game went back a version.`
        );
    }
    if (!missing.length && !changed.length) {
        lines.push(
            "",
            "No game name went missing and no hooked function changed. Lists, shop slots and save keys can still have moved, so check what changed before closing this."
        );
    }
    if (missing.length) {
        lines.push("", "Missing from the game's code. The code that uses them is broken until it's fixed:");
        for (const n of missing) lines.push(`- \`${n}\` in ${[...(names.get(n) ?? [])].join(", ")}`);
    }
    if (changed.length) {
        lines.push(
            "",
            "Game functions the injector names whose code changed. Check that their hooks still do the right thing:"
        );
        for (const f of changed) lines.push(`- \`${f}\``);
    }
    lines.push(
        "",
        "Once the code is fixed, run `npm run game-names:update` and commit `scripts/game-names.json`. The watcher then finds nothing for this version.",
        "",
        "Opened by the Game update watch workflow."
    );
    // known-problem: lumbot tells players about open issues with this label. A new version that touches nothing the
    // injector names isn't a known problem until someone finds one.
    return {
        id,
        version: newer && !broken ? meta.version : null,
        title: `Game update ${version}${day}(${id}): ${counts.join(", ")}`,
        body: lines.join("\n"),
        labels: missing.length || changed.length ? ["known-problem"] : [],
    };
}

const gh = (...args) => execFileSync("gh", args, { encoding: "utf8" });
const GITHUB = {
    issueTitles: () =>
        JSON.parse(gh("issue", "list", "--state", "all", "--limit", "1000", "--json", "title")).map((i) => i.title),
    openIssue: ({ title, body, labels }) =>
        gh(
            "issue",
            "create",
            "--title",
            title,
            "--body",
            body,
            ...labels.flatMap((label) => ["--label", label])
        ).trim(),
};

// One watch run: report a game version, and each version of its code that breaks something, once. A version or code id
// already in a "Game update" issue title (open or closed) is skipped. A version older than the pinned one can be a stale
// copy from a cache, so it's downloaded again; still older, the game went back a version, and that's reported once.
// Returns the code it checked and the issue it opened (its URL), if any.
export async function watch({ names, pinned, source, load = loadGame, github = GITHUB, log = console.log }) {
    const pinnedVersion = pinned.game?.version ?? null;
    const older = ({ meta }) => meta.version !== null && pinnedVersion !== null && meta.version < pinnedVersion;
    let got = await load(source);
    if (older(got)) {
        log(`Got game version ${got.meta.version}, older than the pinned ${pinnedVersion}. Downloading again.`);
        got = await load(source);
    }
    const { text, meta } = got;
    const issue = watchIssue(compare(names, pinned, text), meta, names, pinnedVersion);
    if (!issue) {
        log(`The game's code (v${meta.version}, ${meta.sha256.slice(0, 12)}) matches the pinned build.`);
        return { text, meta };
    }
    const reported = github
        .issueTitles()
        .filter((t) => t.startsWith("Game update"))
        .some((t) => t.includes(`(${issue.id})`) || (issue.version !== null && t.includes(` v${issue.version} `)));
    if (reported) {
        log(`Already reported: ${issue.version === null ? "" : `v${issue.version} `}${issue.id}`);
        return { text, meta };
    }
    const opened = github.openIssue(issue);
    log(`Opened ${opened}`);
    return { text, meta, opened };
}

const where = (names, n) => [...names.get(n)].join(", ");
const readPinned = () => JSON.parse(fs.readFileSync(PINNED_PATH, "utf8"));

async function main([command = "check", source]) {
    const names = collectNames();
    if (command === "check") {
        const unknown = unknownNames(names, readPinned());
        for (const n of unknown) console.error(`Unknown game name ${n} (${where(names, n)})`);
        if (unknown.length) {
            console.error("If the name is new, run: npm run game-names:update");
            return 1;
        }
        console.log(`game names: ${names.size} known`);
        return 0;
    }
    if (command === "watch") {
        const { text, meta, opened } = await watch({
            names,
            pinned: readPinned(),
            source: source ?? (await findWebGameUrl()),
        });
        // In the workflow: keep the code for the change report and the next update, and tell the next steps.
        if (process.env.GAME_CODE_DIR) {
            const code = `game-code-v${meta.version ?? "unknown"}-${meta.sha256.slice(0, 12)}`;
            fs.mkdirSync(process.env.GAME_CODE_DIR, { recursive: true });
            fs.writeFileSync(path.join(process.env.GAME_CODE_DIR, `${code}.js`), text);
            fs.appendFileSync(process.env.GITHUB_OUTPUT, `code=${code}\nissue=${opened ?? ""}\n`);
        }
        return 0;
    }
    if (command === "update") {
        const { text, meta } = await loadGame(source ?? (await findWebGameUrl()));
        const missing = [...names.keys()].filter((n) => !inGame(text, n)).sort();
        for (const n of missing) console.error(`Not in the game's code: ${n} (${where(names, n)})`);
        if (missing.length) return 1;
        const old = fs.existsSync(PINNED_PATH) ? JSON.parse(fs.readFileSync(PINNED_PATH, "utf8")) : null;
        const pinned = buildPinned(names, text, meta);
        for (const [f, hash] of Object.entries(pinned.fingerprints)) {
            if (hash === null) console.error(`Couldn't read the code of ${f}`);
            else if (old?.fingerprints?.[f] && old.fingerprints[f] !== hash) console.log(`Changed in the game: ${f}`);
        }
        fs.writeFileSync(PINNED_PATH, `${JSON.stringify(pinned, null, 4)}\n`);
        console.log(`game-names.json: ${names.size} names, ${Object.keys(pinned.fingerprints).length} fingerprints`);
        return 0;
    }
    console.error("usage: node scripts/game-names.mjs check | update [N.js path or URL] | watch [N.js path or URL]");
    return 2;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    process.exitCode = await main(process.argv.slice(2)).catch((err) => {
        console.error(err.message);
        return 1;
    });
}

// The change report for a game update: compares two N.js builds of one platform and writes what changed.
//
//   node scripts/game-update/report.mjs <old N.js> <new N.js> [out dir, default game-update-report] [steam N.js]
//
// summary.md       the short version, posted on the Game update issue: save keys, Account Options, gem packs, lists,
//                  hooked functions, counts
// items.md         items added and changed (with descriptions)
// monsters.md      monsters added and changed
// lists.md         cList (and other literal) lists: added, removed, rows changed, rows inserted in the middle
// names.md         getGameAttribute keys, save list indexes, Account Options indexes, _customBlock_ functions, classes
// options.md       Account Options: new and removed indexes, and indexes the game reads in new places
// packs.md         gem shop packs: free slots each needs, against the injector's bundleSlots and pack names
// strings-new.txt  string literals that are new (translations counted, not listed)
// functions.md     every game function whose code changed, hooked ones marked
// funcs/*.diff     statement diff of each changed hooked function and each changed _customBlock_
//
// The optional Steam file is checked against the new web file by its data only (items, monsters, lists). Needs git on
// PATH for the function diffs.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fingerprint, gameVersion } from "../game-names.mjs";
import * as L from "./lib.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const short = (v, max = 160) => {
    const s = typeof v === "string" ? v : JSON.stringify(v);
    return s.length > max ? `${s.slice(0, max)}...` : s;
};
const pretty = (s) => String(s).replace(/_/g, " ");
const none = (list) => list.join(", ") || "(none)";

// Where b is a with k rows put in (or taken out) at one index, so every row after it moved: { at, k } with k < 0 for
// rows taken out, or null. A list can keep its length when the game fills a placeholder row at its end (CardSets in
// v145: a set inserted at [10], the "Blank" row at the end used up).
export function shiftOf(a, b) {
    const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
    let at = 0;
    while (at < a.length && at < b.length && same(a[at], b[at])) at++;
    for (let k = 1; k <= 3; k++) {
        for (const [from, to, sign] of [
            [a, b, 1],
            [b, a, -1],
        ]) {
            const rest = Math.min(from.length - at, to.length - at - k);
            // Two rows at least: one equal row after a change is as likely a changed row plus one at the end.
            if (rest >= 2 && same(from.slice(at, at + rest), to.slice(at + k, at + k + rest)))
                return { at, k: sign * k };
        }
    }
    return null;
}

// The rows of a changed list, as lines for lists.md, and notes for the summary: length changes and shifted rows.
function diffValue(a, b, p, lines, notes) {
    if (!Array.isArray(a) || !Array.isArray(b)) return lines.push(`  - ${p}: ${short(a, 300)} -> ${short(b, 300)}`);
    const shift = shiftOf(a, b);
    if (shift && shift.at < Math.min(a.length, b.length)) {
        const n = Math.abs(shift.k);
        const what = `${n} row${n > 1 ? "s" : ""} ${shift.k > 0 ? "inserted" : "removed"} at ${p}[${shift.at}]`;
        const note = `${what}, the rows after it moved (${a.length} -> ${b.length} rows)`;
        notes.push(note);
        lines.push(`  - ${note}`);
        const row = shift.k > 0 ? b.slice(shift.at, shift.at + n) : a.slice(shift.at, shift.at + n);
        return lines.push(`    ${shift.k > 0 ? "new" : "old"}: ${short(row, 400)}`);
    }
    if (a.length !== b.length) notes.push(`${p} ${a.length} -> ${b.length} rows`);
    if (![...a, ...b].some(Array.isArray)) {
        const cols = [];
        for (let i = 0; i < Math.max(a.length, b.length); i++) {
            if (a[i] !== b[i]) cols.push(`[${i}] ${short(a[i] ?? "(none)", 80)} -> ${short(b[i] ?? "(none)", 80)}`);
        }
        if (cols.length > 12) {
            return lines.push(
                `  - ${p}: ${cols.length} values changed (len ${a.length} -> ${b.length}); first: ${cols.slice(0, 6).join(" | ")}`
            );
        }
        return lines.push(`  - ${p}: ${cols.join(" | ")}`);
    }
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
        if (i >= a.length) lines.push(`  - ${p}[${i}] ADDED: ${short(b[i], 400)}`);
        else if (i >= b.length) lines.push(`  - ${p}[${i}] REMOVED: ${short(a[i], 400)}`);
        else if (JSON.stringify(a[i]) !== JSON.stringify(b[i])) diffValue(a[i], b[i], `${p}[${i}]`, lines, notes);
    }
}

// A statement-level diff of two versions of one function, through git diff --no-index.
export function functionDiff(a, b) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "game-update-"));
    const [fa, fb] = [path.join(dir, "old.js"), path.join(dir, "new.js")];
    fs.writeFileSync(fa, `${L.split(a).join("\n")}\n`);
    fs.writeFileSync(fb, `${L.split(b).join("\n")}\n`);
    let d = "";
    try {
        execFileSync(
            "git",
            ["-c", "core.autocrlf=false", "diff", "--no-index", "--minimal", "-U1", "--no-color", fa, fb],
            {
                maxBuffer: 1 << 28,
                stdio: ["ignore", "pipe", "ignore"],
            }
        );
    } catch (e) {
        if (e.status !== 1) throw e;
        d = String(e.stdout).split("\n").slice(4).join("\n"); // exit 1: they differ
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
    // Name each hunk's sub-command: the nearest "Name"==x test above it in the new code.
    const lines = L.split(b);
    return d.replace(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@.*$/gm, (h, start) => {
        for (let i = +start - 1; i >= 0; i--) {
            const m = lines[i].match(/"(\w+)"==_/);
            if (m) return `${h.slice(0, h.lastIndexOf("@@") + 2)} [in "${m[1]}"]`;
        }
        return h;
    });
}

// What the injector knows that the report checks against, read from the repo.
export function injectorFacts(dir = root) {
    const read = (p) => fs.readFileSync(path.join(dir, p), "utf8");
    const slots = read("src/cheats/helpers/bundles.js").match(/export const bundleSlots = \{([\s\S]*?)\n\};/)[1];
    return {
        pinned: JSON.parse(read("scripts/game-names.json")),
        bundleSlots: new Map([...slots.matchAll(/(\w+):\s*(\d+)/g)].map((m) => [m[1], Number(m[2])])),
        packNames: new Set([...read("src/cheats/constants.js").matchAll(/"(b[a-z]n_\w+)"/g)].map((m) => m[1])),
        schema: JSON.parse(read("src/ui/config/optionsAccountSchema.json")),
    };
}

// The whole report: { files: { name: text }, summary }.
export function report(o, n, facts, { steam = null, oldName = "old", newName = "new" } = {}) {
    const files = {};
    const [vO, vN] = [gameVersion(o), gameVersion(n)];
    const summary = [`# Game update report: v${vO} -> v${vN}`, "", `Old code: ${oldName}. New code: ${newName}.`, ""];
    const bullet = (label, text) => summary.push(`- ${label}: ${text}`);

    // ---------- save keys and save list indexes ----------
    const [nO, nN] = [L.names(o), L.names(n)];
    const added = (k) => [...nN[k].keys()].filter((x) => !nO[k].has(x));
    const removed = (k) => [...nO[k].keys()].filter((x) => !nN[k].has(x));
    let md = "# Names\n\n";
    for (const k of Object.keys(nO)) {
        md += `## ${k}\n\nadded: ${none(added(k))}\n\nremoved: ${none(removed(k))}\n\n`;
        if (k === "ola" || k === "gga" || k === "saveKeys") {
            const moreUses = [...nN[k].keys()].filter((x) => nO[k].has(x) && nN[k].get(x) !== nO[k].get(x));
            md += `use count changed: ${none(moreUses.map((x) => `${x} ${nO[k].get(x)}->${nN[k].get(x)}`))}\n\n`;
        }
    }
    files["names.md"] = md;
    bullet("New save keys", none(added("saveKeys")));
    if (removed("saveKeys").length) bullet("Save keys gone", none(removed("saveKeys")));
    // Research[19] and [20] in v145: new rows of an old save list.
    const newIndexes = added("ggaIndex").filter((x) => x.split("[")[0] !== "OptionsListAccount");
    bullet("Save list indexes the game reads for the first time", none(newIndexes.sort()));

    // ---------- Account Options ----------
    const schemaName = (i) => (facts.schema[i] ? `"${facts.schema[i].name}"` : "not in the schema");
    const [rO, rN] = [L.olaReads(o), L.olaReads(n)];
    const newOla = [...rN.keys()].filter((i) => !rO.has(i)).sort((x, y) => x - y);
    const goneOla = [...rO.keys()].filter((i) => !rN.has(i)).sort((x, y) => x - y);
    // 241 holds the game version, and its check carries the new number every update.
    const movedOla = [...rN.keys()]
        .filter((i) => i !== "241" && rO.has(i) && rN.get(i).some((c) => !rO.get(i).includes(c)))
        .sort((x, y) => x - y);
    md = "# Account Options\n\nIndexes of `OptionsListAccount` the game reads, old against new code.\n\n";
    md += `## New\n\n${newOla.map((i) => `- ${i}: ${schemaName(i)}`).join("\n") || "(none)"}\n\n`;
    md += `## Gone\n\n${goneOla.map((i) => `- ${i}: ${schemaName(i)}`).join("\n") || "(none)"}\n\n`;
    md += "## Read in new places\n\nCheck that the schema's text still says what the slot does.\n\n";
    for (const i of movedOla) {
        md += `### ${i}: ${schemaName(i)}\n\n`;
        for (const c of rN.get(i).filter((c) => !rO.get(i).includes(c))) md += `    ${c}\n`;
        md += "\n";
    }
    files["options.md"] = md;
    bullet("New Account Options indexes", none(newOla.map((i) => `${i} (${schemaName(i)})`)));
    if (goneOla.length) bullet("Account Options indexes no longer read", none(goneOla));
    bullet("Account Options read in new places (check the schema text)", none(movedOla));

    // ---------- gem packs ----------
    const [pO, pN] = [L.packSlots(o), L.packSlots(n)];
    md =
        "# Gem shop packs\n\nFree inventory slots each pack needs when it arrives, against `bundleSlots` in `src/cheats/helpers/bundles.js` and the names in `src/cheats/constants.js`.\n\n";
    md += "| pack | old | new | injector slots | injector name |\n|---|---|---|---|---|\n";
    const packNotes = [];
    for (const code of [...new Set([...pO.keys(), ...pN.keys()])].sort()) {
        const [a, b, inj] = [pO.get(code), pN.get(code), facts.bundleSlots.get(code) ?? 0];
        const named = facts.packNames.has(code);
        md += `| ${code} | ${a ?? "-"} | ${b ?? "-"} | ${inj} | ${named ? "yes" : "no"} |\n`;
        const slots = (x) => `${x} slot${x === 1 ? "" : "s"}`;
        if (a === undefined && b !== undefined) packNotes.push(`${code} is new (${slots(b)})`);
        else if (b === undefined) packNotes.push(`${code} is gone`);
        else if (a !== b) packNotes.push(`${code} needs ${slots(b)}, was ${a}`);
        // The injector asks more than the game for a few packs on purpose (bon_w to bon_y), so only a count the update
        // changed is checked against it.
        if (b !== undefined && a !== b && b !== inj)
            packNotes.push(`${code}: the injector's bundleSlots says ${inj}, the game ${b}`);
        if (b !== undefined && !named && a === undefined) packNotes.push(`${code} has no name in constants.js`);
    }
    files["packs.md"] = md;
    bullet("Gem packs", `${pO.size} -> ${pN.size}. ${packNotes.join("; ") || "No changes."}`);

    // ---------- lists ----------
    const [lO, lN] = [L.lists(o), L.lists(n)];
    const dl = L.diffMaps(lO, lN);
    const used = new Set(facts.pinned.names.clist);
    const tag = (k) => (used.has(k) ? " (injector)" : "");
    md = `# Lists\n\nold ${lO.size}, new ${lN.size}. A list marked (injector) is named in game-names.json.\n\n## Added lists\n\n`;
    for (const k of dl.added)
        md += `### ${k}${tag(k)}\n\n\`\`\`\n${JSON.stringify(lN.get(k)).slice(0, 6000)}\n\`\`\`\n\n`;
    md += `## Removed lists\n\n${none(dl.removed)}\n\n## Changed lists\n\n`;
    const listNotes = [];
    for (const k of dl.changed) {
        const lines = [];
        const notes = [];
        diffValue(lO.get(k), lN.get(k), k, lines, notes);
        md += `### ${k}${tag(k)}\n\n${lines.join("\n")}\n\n`;
        const more = notes.length > 6 ? `, and ${notes.length - 6} more` : "";
        listNotes.push(`  - ${k}${tag(k)}: ${notes.slice(0, 6).join("; ") || "values changed"}${more}`);
    }
    files["lists.md"] = md;
    bullet("New lists", none(dl.added.map((k) => `${k}${tag(k)}`)));
    if (dl.removed.length) bullet("Lists gone", none(dl.removed.map((k) => `${k}${tag(k)}`)));
    summary.push(`- Changed lists (${dl.changed.length}):`, ...listNotes);

    // ---------- functions ----------
    const [fO, fN] = [L.functions(o), L.functions(n)];
    const hooked = new Set(Object.keys(facts.pinned.fingerprints));
    const changedF = [...fO.keys()].filter((k) => fN.has(k) && L.normal(fO.get(k)) !== L.normal(fN.get(k)));
    const addedF = [...fN.keys()].filter((k) => !fO.has(k));
    const removedF = [...fO.keys()].filter((k) => !fN.has(k));
    const changedHooked = changedF.filter((k) => hooked.has(k.split("#")[0]));
    const pinnedOff = [...hooked].filter(
        (f) => facts.pinned.fingerprints[f] !== null && fingerprint(n, f) !== facts.pinned.fingerprints[f]
    );
    md = `# Functions\n\nHooked functions whose code really changed: ${changedHooked.length} of ${hooked.size}. Against the pinned fingerprints in game-names.json: ${pinnedOff.length}.\n\n`;
    md += `All named functions: old ${fO.size}, new ${fN.size}; changed ${changedF.length}, added ${addedF.length}, removed ${removedF.length}\n\n`;
    md += `## Added functions\n\n${none(addedF)}\n\n## Removed functions\n\n${none(removedF)}\n\n## Changed functions (+/- statements)\n\n`;
    for (const k of changedF) {
        const base = k.split("#")[0];
        const d = functionDiff(fO.get(k), fN.get(k));
        md += `- ${k}${hooked.has(base) ? " (hooked)" : ""}: +${(d.match(/^\+/gm) || []).length} -${(d.match(/^-/gm) || []).length}\n`;
        if (hooked.has(base) || base.startsWith("_customBlock_")) files[`funcs/${k.replace("#", "_")}.diff`] = d;
    }
    for (const k of addedF.filter((x) => x.startsWith("_customBlock_"))) {
        files[`funcs/NEW_${k.replace("#", "_")}.js`] = L.split(fN.get(k)).join("\n");
    }
    files["functions.md"] = md;
    bullet(`Hooked functions changed (${changedHooked.length} of ${hooked.size})`, none(changedHooked));
    bullet("New _customBlock_ functions", none(addedF.filter((k) => k.startsWith("_customBlock_"))));

    // ---------- items, monsters, strings ----------
    const [dO, dN] = [L.definitions(o), L.definitions(n)];
    const desc = (f) =>
        Object.keys(f)
            .filter((k) => /^desc_line\d$/.test(k) && f[k] !== "Filler")
            .map((k) => pretty(f[k]))
            .join(" ");
    const fieldDiff = (a, b) =>
        [...new Set([...Object.keys(a), ...Object.keys(b)])]
            .filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]))
            .map((k) => `${k}: ${short(a[k] ?? "(none)")} -> ${short(b[k] ?? "(none)")}`);
    const BORING = new Set(["displayName", "sellPrice", "typeGen", "ID", "Type", "lvReqToCraft", "_kind", "Class"]);
    const stats = (f) =>
        Object.entries(f)
            .filter(([k, v]) => !BORING.has(k) && !/^desc_line\d$/.test(k) && v !== "0" && v !== "Filler" && v !== "")
            .map(([k, v]) => `${k}=${v}`)
            .join(" ");
    const di = L.diffMaps(dO.items, dN.items);
    md = `# Items\n\nold ${dO.items.size}, new ${dN.items.size}: +${di.added.length} -${di.removed.length} ~${di.changed.length}\n\n## Added\n\n`;
    md += "| key | kind | name | type | typeGen | lvReq | description or stats |\n|---|---|---|---|---|---|---|\n";
    for (const k of di.added) {
        const f = dN.items.get(k);
        md += `| ${k} | ${f._kind} | ${pretty(f.displayName)} | ${f.Type} | ${f.typeGen} | ${f.lvReqToCraft ?? ""} | ${desc(f) || stats(f)} |\n`;
    }
    md += `\n## Removed\n\n${none(di.removed)}\n\n## Changed\n\n`;
    for (const k of di.changed) {
        md += `- **${k}** (${pretty(dN.items.get(k).displayName)}): ${fieldDiff(dO.items.get(k), dN.items.get(k)).join("; ")}\n`;
    }
    files["items.md"] = md;

    const dm = L.diffMaps(dO.monsters, dN.monsters);
    md = `# Monsters\n\nold ${dO.monsters.size}, new ${dN.monsters.size}: +${dm.added.length} -${dm.removed.length} ~${dm.changed.length}\n\n## Added\n\n`;
    md +=
        "| key | name | AFKtype | HP | exp | defence | damage | respawn | special |\n|---|---|---|---|---|---|---|---|---|\n";
    for (const k of dm.added) {
        const m = dN.monsters.get(k);
        md += `| ${k} | ${pretty(m.Name)} | ${m.AFKtype} | ${m.MonsterHPTotal} | ${m.ExpGiven} | ${m.Defence} | ${JSON.stringify(m.Damages)} | ${m.RespawnTime} | ${m.SpecialType} |\n`;
    }
    md += `\n## Removed\n\n${none(dm.removed)}\n\n## Changed\n\n`;
    for (const k of dm.changed) {
        md += `- **${k}** (${pretty(dN.monsters.get(k).Name)}): ${fieldDiff(dO.monsters.get(k), dN.monsters.get(k)).join("; ")}\n`;
    }
    files["monsters.md"] = md;

    const [sO, sN] = [L.strings(o), L.strings(n)];
    const newS = [...sN.keys()].filter((s) => !sO.has(s));
    const goneS = [...sO.keys()].filter((s) => !sN.has(s));
    const plain = (a) => a.filter((s) => !L.isCjk(s)).map((s) => short(s, 400));
    const cjk = (a) => a.filter(L.isCjk).length;
    files["strings-new.txt"] =
        `# ${newS.length} new string values (${cjk(newS)} translation), ${goneS.length} gone (${cjk(goneS)} translation)\n\n` +
        `## New\n${plain(newS).join("\n")}\n\n## Gone\n${plain(goneS).join("\n")}\n`;

    summary.push(
        `- Items +${di.added.length} -${di.removed.length} ~${di.changed.length}, monsters +${dm.added.length} -${dm.removed.length} ~${dm.changed.length}, string values +${newS.length} -${goneS.length}, functions changed ${changedF.length}, added ${addedF.length}, removed ${removedF.length}`
    );

    // ---------- Steam ----------
    if (steam) {
        // "Blank" is skipped: the first item's field scan picks up code before it, which differs by minifier.
        const ds = L.definitions(steam);
        const diffs = ["items", "monsters"]
            .map((k) => L.diffMaps(dN[k], ds[k]))
            .concat([L.diffMaps(lN, L.lists(steam))]);
        const off = diffs.flatMap((d) => [...d.added, ...d.removed, ...d.changed]).filter((k) => k !== "Blank");
        bullet(
            `Steam (v${gameVersion(steam)})`,
            off.length
                ? `items, monsters and lists differ from web: ${off.join(", ")}`
                : "same items, monsters and lists as web"
        );
    }
    files["summary.md"] = `${summary.join("\n")}\n`;
    return { files, summary: files["summary.md"] };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const [oldP, newP, outDir = "game-update-report", steamP] = process.argv.slice(2);
    if (!oldP || !newP) {
        console.error("usage: node scripts/game-update/report.mjs <old N.js> <new N.js> [out dir] [steam N.js]");
        process.exit(2);
    }
    const read = (p) => fs.readFileSync(p, "utf8");
    const { files, summary } = report(read(oldP), read(newP), injectorFacts(), {
        steam: steamP ? read(steamP) : null,
        oldName: path.basename(oldP),
        newName: path.basename(newP),
    });
    fs.rmSync(outDir, { recursive: true, force: true });
    for (const [name, text] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(outDir, name)), { recursive: true });
        fs.writeFileSync(path.join(outDir, name), text);
    }
    console.log(summary);
}

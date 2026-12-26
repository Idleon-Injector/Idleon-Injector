// Readers for a Legends of Idleon N.js: item and monster definitions, cList lists, string literals, game names, gem
// packs and Account Options reads. They work on the web build and the Steam build, because they only read what
// survives minification (string literals, property names, numbers). Compare code only within one platform: the Steam
// build is minified differently, so its code against web code is all noise. Its data (items, monsters, lists) is fine.
import vm from "node:vm";

// Decode the body of a "..." or '...' JS string literal.
export function decodeString(body) {
    return body.replace(/\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|[\s\S])/g, (_, e) => {
        if (e[0] === "u" && e[1] === "{") return String.fromCodePoint(parseInt(e.slice(2, -1), 16));
        if (e[0] === "u" && e.length === 5) return String.fromCharCode(parseInt(e.slice(1), 16));
        if (e[0] === "x" && e.length === 3) return String.fromCharCode(parseInt(e.slice(1), 16));
        return { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", v: "\v", 0: "\0", "\n": "" }[e] ?? e;
    });
}

// A literal value as text: strings decoded, numbers normalised (1E3 -> 1000, .5 -> 0.5).
const STR = String.raw`"(?:[^"\\\n]|\\[\s\S])*"`;
const NUM = String.raw`-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?`;
const literal = (v) => (v[0] === '"' ? decodeString(v.slice(1, -1)) : String(Number(v)));

// The {...} body of the function whose definition starts at `at`, skipping strings and comments.
export function functionSourceAt(t, at) {
    const open = t.indexOf("{", at);
    let depth = 0;
    for (let i = open; i < t.length; i++) {
        const c = t[i];
        if (c === '"' || c === "'" || c === "`") {
            for (i++; i < t.length && t[i] !== c; i++) if (t[i] === "\\") i++;
        } else if (c === "/" && t[i + 1] === "*") {
            i = t.indexOf("*/", i + 2) + 1;
        } else if (c === "{") depth++;
        else if (c === "}" && --depth === 0) return t.slice(open, i + 1);
    }
    return null;
}

// Every addNewEquip/Quest/Consumable/Item/Monster("Key", x) call, with the h.field=literal assignments made since the
// previous call.
// ponytail: the first entry of each definitions function also picks up the tail of the code before it.
export function definitions(t) {
    const re = /[\w$]{1,3}\.addNew(Equip|Quest|Consumable|Item|Monster)\("([^"]+)",/g;
    const field = new RegExp(String.raw`\.h\.(\w+)=\s*(${STR}|${NUM})(?=[;,)\s])`, "g");
    const out = { items: new Map(), monsters: new Map() };
    let last = 0;
    for (const m of t.matchAll(re)) {
        const chunk = t.slice(last, m.index);
        last = m.index + m[0].length;
        if (m[1] === "Monster") {
            // addNewMonster("key",{Name:"...",...,Type:G.MONSTER_TYPE}): an object literal after the key.
            // A definition that isn't plain literals is kept as its text, so one odd monster doesn't stop the report.
            const obj = (functionSourceAt(t, last - 1) ?? "").replace(/[\w$]{1,3}\.([A-Z_]+)\b/g, '"$1"');
            try {
                out.monsters.set(m[2], vm.runInNewContext(`(${obj})`, Object.create(null), { timeout: 1000 }));
            } catch {
                out.monsters.set(m[2], { Name: m[2], unreadable: obj.slice(0, 300) });
            }
            continue;
        }
        const fields = { _kind: m[1] };
        for (const f of chunk.matchAll(field)) fields[f[1]] = literal(f[2]);
        out.items.set(m[2], fields);
    }
    return out;
}

// Every `.Name=function(){return[...]}` whose body is only literals: the cList lists (and a few other tables).
export function lists(t) {
    const out = new Map();
    for (const m of t.matchAll(/\.(\w+)=\s*function\(\)\{return\b/g)) {
        const src = functionSourceAt(t, m.index);
        if (!src || out.has(m[1])) continue;
        try {
            const v = vm.runInNewContext(`(function()${src})()`, Object.create(null), { timeout: 2000 });
            if (Array.isArray(v)) out.set(m[1], v);
        } catch {
            // not a pure literal list
        }
    }
    return out;
}

// Multiset of decoded string literals.
// ponytail: a regex scan, so a quote inside a regex literal can shift it; both builds shift the same way, so the diff
// stays fair.
export function strings(t) {
    const out = new Map();
    for (const m of t.matchAll(new RegExp(`${STR}|'(?:[^'\\\\\\n]|\\\\[\\s\\S])*'`, "g"))) {
        const s = decodeString(m[0].slice(1, -1));
        out.set(s, (out.get(s) ?? 0) + 1);
    }
    return out;
}

// Names the game code uses, with their counts: getGameAttribute keys, Account Options indexes, save list indexes read
// with a constant (Research[19]), save keys, _customBlock_ definitions and ActorEvents classes.
export function names(t) {
    const count = (re, pick = (m) => m[1]) => {
        const out = new Map();
        for (const m of t.matchAll(re)) out.set(pick(m), (out.get(pick(m)) ?? 0) + 1);
        return out;
    };
    return {
        gga: count(/getGameAttribute\("(\w+)"\)/g),
        ggaSet: count(/gameAttributes\.h\.(\w+)=/g),
        ola: count(/getGameAttribute\("OptionsListAccount"\)\[(\d+)\]/g),
        ggaIndex: count(/getGameAttribute\("(\w+)"\)\[(\d+)\]/g, (m) => `${m[1]}[${m[2]}]`),
        saveKeys: count(/addSaveEntry\w*\("(\w+)"/g),
        customBlockDefs: count(/\.(_customBlock_\w+)=\s*function/g),
        actorEvents: count(/\["scripts\.(ActorEvents_\d+)"\]=/g),
    };
}

// Is a string translation text (Japanese, Korean, Chinese)? The game also uses single CJK characters as text markup
// ("薪_@_*MINING EXPANSION..."), so a string counts only when a fifth or more of it is CJK.
export const isCjk = (s) =>
    (s.match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uf900-\ufaff]/g)?.length ?? 0) >= Math.max(1, s.length / 5);

// Map diff: added keys, removed keys, changed keys (by JSON equality).
export function diffMaps(a, b) {
    const added = [...b.keys()].filter((k) => !a.has(k));
    const removed = [...a.keys()].filter((k) => !b.has(k));
    const changed = [...a.keys()].filter((k) => b.has(k) && JSON.stringify(a.get(k)) !== JSON.stringify(b.get(k)));
    return { added, removed, changed };
}

// Function code with the minifier's noise taken out, like game-names.mjs fingerprint: short identifiers become _ (here
// keywords like "if" stay, so the diffs read better), and a line break becomes a space only where the code needs one
// (between two word characters, "+ +" or "- -"). split() puts one statement per line for a diff.
export const normal = (src) =>
    src
        .replace(/\s*\n\s*/g, "\uE000")
        .replace(/(?<=[\w$])\uE000(?=[\w$])|(?<=\+)\uE000(?=\+)|(?<=-)\uE000(?=-)/g, " ")
        .replace(/\uE000/g, "")
        .replace(/(?<![.\w$])(?!(?:if|for|var|new|do|in|try|let)(?![\w$]))[A-Za-z_$][\w$]{0,2}(?![\w$])/g, "_");
export const split = (src) =>
    normal(src)
        .replace(/([;{}?:,])/g, "$1\n")
        .split("\n")
        .filter(Boolean);

// Every `.name=function` and `name:function` definition, keyed name, name#2, ... in file order.
export function functions(t) {
    const map = new Map();
    const seen = new Map();
    for (const m of t.matchAll(/(?:\.|[{,]\s*)([A-Za-z_$][\w$]*)(?:=|:)\s*function\b/g)) {
        const i = (seen.get(m[1]) ?? 0) + 1;
        seen.set(m[1], i);
        const src = functionSourceAt(t, m.index + m[0].length);
        if (src) map.set(i === 1 ? m[1] : `${m[1]}#${i}`, src);
    }
    return map;
}

// The free inventory slots each gem shop pack asks for when it arrives (SERVER_ITEM_BUNDLE):
// "ban_p"==b[2]?1!=...getGameAttribute("BundlesReceived").h.ban_p&&2<=...._customBlock_OpenInvSpace()&&... A pack
// that doesn't check the inventory needs 0.
export function packSlots(t) {
    const out = new Map();
    const re =
        /"(b[a-z]n_\w+)"==[\w$]+\[2\]\?1!=[\w$]+\.engine\.getGameAttribute\("BundlesReceived"\)\.h\.\1&&\(?(?:(\d+)<=[\w$]+\._customBlock_OpenInvSpace\(\))?/g;
    for (const m of t.replace(/\n/g, "").matchAll(re)) out.set(m[1], Number(m[2] ?? 0));
    return out;
}

// The items each gem shop pack gives, { item: amount }: what it hands over (GiveItem), and what a starter pack puts on
// the character in play (EquipmentOrder[0][12], its cape, and [15], its outfit). A pack without items has none.
export function packItems(t) {
    const flat = t.replace(/\n/g, "");
    const pack = /"(b[a-z]n_\w+)"==[\w$]+\[2\]\?1!=[\w$]+\.engine\.getGameAttribute\("BundlesReceived"\)/g;
    const found = new Map();
    for (const { 1: code, index } of flat.matchAll(pack)) {
        // It is marked as received last.
        const from = flat.slice(index, index + 5000);
        const part = from.slice(0, from.search(new RegExp(`"BundlesReceived"\\)\\.h\\.${code}=\\s*1`)));
        const items = {};
        for (const [, item, amount] of part.matchAll(/_customBlock_GiveItem\("(\w+)",\s*(\d+)/g))
            items[item] = (items[item] ?? 0) + Number(amount);
        for (const [, item] of part.matchAll(/"EquipmentOrder"\)\[0\]\[1[25]\]=\s*"(\w+)"/g)) items[item] = 1;
        // The game has every pack twice, and Cozy Giftmas Pack is marked first in one of them.
        if (Object.keys(items).length >= Object.keys(found.get(code) ?? {}).length) found.set(code, items);
    }
    return found;
}

// The code around each place that reads OptionsListAccount[i], by index, with the minifier's names replaced, so the
// same read in two builds looks the same.
export function olaReads(t) {
    const flat = t.replace(/\n/g, "");
    const needle = 'getGameAttribute("OptionsListAccount")[';
    const out = new Map();
    for (let k = flat.indexOf(needle); k >= 0; k = flat.indexOf(needle, k + 1)) {
        const index = flat.slice(k + needle.length).match(/^(\d+)\]/)?.[1];
        if (index === undefined) continue;
        const around = flat.slice(Math.max(0, k - 160), k + needle.length + 100);
        if (!out.has(index)) out.set(index, []);
        out.get(index).push(around.replace(/(?<![.\w$])[A-Za-z_$][\w$]{0,2}(?![\w$])/g, "_"));
    }
    return out;
}

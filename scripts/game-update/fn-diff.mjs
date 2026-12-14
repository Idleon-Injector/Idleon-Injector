// Is a changed game function a real change, or did only its line breaks move? Prints the statements added (+) and
// removed (-) in one named function, the minifier's short names shown as _. Nothing printed: no real change.
//
//   node scripts/game-update/fn-diff.mjs <function name> <old N.js> <new N.js>
import fs from "node:fs";
import * as L from "./lib.mjs";

const [name, oldP, newP] = process.argv.slice(2);
if (!name || !oldP || !newP) {
    console.error("usage: node scripts/game-update/fn-diff.mjs <function name> <old N.js> <new N.js>");
    process.exit(2);
}
const statements = (p) => {
    const src = L.functions(fs.readFileSync(p, "utf8")).get(name);
    if (!src) console.error(`${p}: no function ${name}`);
    return src ? L.split(src) : [];
};
const count = (list) => list.reduce((m, s) => m.set(s, (m.get(s) ?? 0) + 1), new Map());
const [a, b] = [count(statements(oldP)), count(statements(newP))];
for (const [s, c] of b) for (let i = a.get(s) ?? 0; i < c; i++) console.log("+", s);
for (const [s, c] of a) for (let i = b.get(s) ?? 0; i < c; i++) console.log("-", s);

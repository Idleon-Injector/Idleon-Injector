// What stands on the menu's pages, for the menu's search: the headings, fields, switches and buttons each page file
// declares, by the page's id, read from the code (their names are only drawn once a page has loaded from the game).
// `node scripts/page-parts.mjs` (npm run search:generate) rewrites src/ui/menu/pageParts.js; menu-search-finds.test.mjs
// fails until it is up to date.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseAst } from "rollup/parseAst";
import * as prettier from "prettier";

const root = fileURLToPath(new URL("../", import.meta.url));
const pagesDir = join(root, "src/ui/pages");
export const partsFile = join(root, "src/ui/menu/pageParts.js");

const textOf = (node) => {
    if (node?.type === "Literal" && typeof node.value === "string") return node.value.trim();
    if (node?.type === "TemplateLiteral" && !node.expressions.length) return node.quasis[0].value.cooked.trim();
    return "";
};
const prop = (object, key) => object.properties.find((p) => p.type === "Property" && p.key.name === key)?.value;
// `visit` returns false for what isn't walked further.
const walk = (node, visit) => {
    if (!node || typeof node.type !== "string" || visit(node) === false) return;
    for (const value of Object.values(node)) {
        if (Array.isArray(value)) value.forEach((child) => walk(child, visit));
        else if (value && typeof value === "object") walk(value, visit);
    }
};
// What makes an object with a name a field, switch, button or group of the page: something it writes, does, is limited to or
// holds (a page of pictures' `things` and their `fields`).
const FIELD_SIGNS = ["path", "writePath", "tooltip", "onClick", "index", "key", "min", "max", "fields", "things"];
// Buttons that only say what to do, not with what, and fields that only say what is counted, not of what.
const BARE =
    /^(add|all|buy|cancel|delete|done|lock|own|print|remove|reset|save|turn|undo|unlock|use)( again| all| it| them| on| off)?$|^(not available|amount|exp|level|unlocked)$/i;
// A thing in a picture grid stands there by its name; what its fields and switches are called shows only once it's pressed.
const isThing = (node) =>
    Boolean(prop(node, "name") && prop(node, "picture") && (prop(node, "fields") || prop(node, "on")));

/** The parts one page file declares, each `[name, what it says about it]`, by name. */
const partsOf = (code) => {
    const parts = new Map();
    walk(parseAst(code), (node) => {
        if (node.type === "CallExpression" && node.callee.name === "AccountSection") {
            const title = node.arguments[0]?.type === "ObjectExpression" && textOf(prop(node.arguments[0], "title"));
            if (title && !parts.has(title)) parts.set(title, "");
        }
        if (node.type !== "ObjectExpression") return;
        const name = textOf(prop(node, "label")) || textOf(prop(node, "name"));
        const pressed = isThing(node);
        if (!name || !(pressed || FIELD_SIGNS.some((key) => prop(node, key)))) return !pressed;
        const about =
            ["tooltip", "description", "note", "search"].map((key) => textOf(prop(node, key))).find(Boolean) ?? "";
        parts.set(name, parts.get(name) || about);
        return !pressed;
    });
    return parts;
};

/** src/ui/menu/pageParts.js as it should be now. */
export const pagePartsSource = async () => {
    const pages = [];
    for (const file of readdirSync(pagesDir, { recursive: true }).sort()) {
        if (!file.endsWith(".js")) continue;
        const path = join(pagesDir, file);
        const { default: page } = await import(pathToFileURL(path).href);
        const parts = partsOf(readFileSync(path, "utf8"));
        // The page's own name and tabs are found already. What stands only in a card the player opens (`inCards`, a
        // sushi's Knowledge XP) isn't there to be lit: its tab is found by it instead, as by its keywords.
        const tabs = (page.tabs ?? []).flatMap((tab) => [tab.label, ...(tab.inCards ?? [])]);
        for (const name of [page.system, page.tab, ...tabs]) parts.delete(name);
        pages.push([page.id, parts]);
    }
    const seen = new Map();
    for (const [, parts] of pages) for (const name of parts.keys()) seen.set(name, (seen.get(name) ?? 0) + 1);
    // "Max all" or "Level" stands on many pages: finding it would only list pages.
    const lists = pages
        .map(([id, parts]) => [id, [...parts].filter(([name]) => seen.get(name) < 3 && !BARE.test(name))])
        .filter(([, parts]) => parts.length)
        .sort(([a], [b]) => (a < b ? -1 : 1));
    const code = `/**
 * What stands on each page, for the menu's search: headings, fields, switches and buttons, as [name, what it says].
 * Written by \`npm run search:generate\` from the page files; don't edit it.
 */
export const PAGE_PARTS = ${JSON.stringify(Object.fromEntries(lists))};
`;
    return prettier.format(code, { ...(await prettier.resolveConfig(partsFile)), filepath: partsFile });
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    writeFileSync(partsFile, await pagePartsSource());
    process.exit(0);
}

// What the menu's search is measured on (menu-search-finds.test.mjs): the whole menu as the search sees it in the game,
// and the things players really looked for, each with the places that answer it (menu-search-finds.json):
//   asked    what players asked for or couldn't find
//   typed    the same kind of thing, typed fast: typos, short forms, half words
//   fresh    collected after the search was built, to check it on words it was not built for
//   easy     names as the menu writes them
//   nothing  things the injector doesn't have: they find nothing
//   items, monsters   the game's names closest to those searches, by code (it has thousands)
// Only search words, never who asked or what they wrote. When somebody can't find something, add it to `asked`.
//
// `node scripts/menu-search-finds.mjs` prints how often the answer comes first, in the first five or not at all;
// with `asked`, `typed`, ... after it, also each search whose answer isn't first.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { importRepo } from "./known-bugs/index.mjs";
import { createFakeGame } from "./page-shots/fake-game.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (path) => JSON.parse(readFileSync(join(root, path), "utf8"));

export const finds = read("scripts/menu-search-finds.json");

/** Every entry the menu's search bar searches, as MenuSearch.js puts them together. */
export const wholeMenu = async ({ items, monsters } = finds) => {
    const log = [console.log, console.error];
    const { runtime } = await createFakeGame();
    [console.log, console.error] = log;
    // The fake game's own few items and monsters make room for the real names.
    const cheats = (await runtime.evaluate({ expression: "getAutoCompleteSuggestions()" })).result.value.filter(
        ({ value }) => !/^(drop|nomore|multiplestacks|spawn) /.test(value)
    );
    for (const [code, message] of Object.entries(items))
        cheats.push(
            { value: `drop ${code}`, message, needsParam: true, category: "drop" },
            { value: `nomore ${code}`, message, category: "nomore" },
            { value: `multiplestacks ${code}`, message, needsParam: true, category: "general" }
        );
    for (const [code, message] of Object.entries(monsters))
        cheats.push({ value: `spawn ${code}`, message, needsParam: true, category: "spawn" });
    const model = await importRepo("src/ui/menu/menuModel.js");
    const { configDescriptions } = await importRepo("src/ui/config/configDescriptions.js");
    const pages = [];
    for (const file of readdirSync(join(root, "src/ui/pages"), { recursive: true }))
        if (file.endsWith(".js"))
            pages.push((await import(pathToFileURL(join(root, "src/ui/pages", file)).href)).default);
    const tree = model.buildMenuTree(pages);
    // The Map's places are named in the code, so they are here without a game to read.
    const { linesToEntries } = await importRepo("src/ui/menu/pageLines.js");
    const world = tree.find(({ id }) => id === "account");
    const system = world.systems.find(({ pages }) => pages.some(({ id }) => id === "account.map"));
    const [page] = system.pages;
    return [
        ...model.menuEntries(tree),
        ...linesToEntries(page.lines(), { world, system, page }),
        ...model.cheatSearchEntries(cheats, configDescriptions, tree),
        ...model.optionSearchEntries(read("src/ui/config/optionsAccountSchema.json")),
    ];
};

/** A result as menu-search-finds.json names it: a place by its path, a cheat by its command, a setting by its key. */
export const nameOf = (entry) => {
    if (entry.kind === "Option") return entry.more ? entry.label : `#${entry.target.slot}`;
    if (entry.kind === "Setting") return entry.target.setting;
    if (entry.kind) return entry.command;
    if (entry.target.page === null) return entry.label;
    return entry.where ? `${entry.where} › ${entry.label}` : entry.label;
};

/** Where the answer to `ask` stands in the list, from 0; -1 when it isn't in it. */
export const placeOf = (searchMenu, entries, { type, want }) =>
    searchMenu(entries, type).findIndex((hit) => want.includes(nameOf(hit)));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const say = console.log;
    const entries = await wholeMenu();
    const { searchMenu } = await importRepo("src/ui/menu/menuModel.js");
    const names = new Set(entries.map(nameOf));
    const PARTS = ["asked", "typed", "fresh", "easy"];
    for (const ask of PARTS.flatMap((part) => finds[part]))
        for (const want of ask.want) if (!names.has(want)) say(`not in the menu: ${want} (${ask.type})`);
    for (const part of PARTS) {
        const at = finds[part].map((ask) => placeOf(searchMenu, entries, ask));
        const first = at.filter((n) => n === 0).length;
        const five = at.filter((n) => n >= 0 && n < 5).length;
        say(`${part}: ${at.length} searches, ${first} first, ${five} in the first 5, ${at.length - five} missed`);
        if (process.argv.includes(part))
            finds[part].forEach((ask, i) => {
                if (at[i] === 0) return;
                const got = searchMenu(entries, ask.type).map(nameOf);
                say(
                    `  ${at[i] < 0 ? "missed" : `#${at[i] + 1}`} "${ask.type}" -> ${ask.want[0]} | ${got.slice(0, 5).join(" ; ")}`
                );
            });
    }
    for (const type of finds.nothing) {
        const got = searchMenu(entries, type).map(nameOf);
        if (got.length) say(`"${type}" isn't in the injector but shows ${got.slice(0, 5).join(" ; ")}`);
    }
    say(`${entries.length} entries`);
    process.exit(0);
}

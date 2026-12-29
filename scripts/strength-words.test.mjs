// How strong a cheat is reads in plain words (config/strengthWords.js). A new cheat can't forget them: every setting in
// config.js has words that fit its row and say what the value does, or stands in LEFT_OUT with where it is set. The
// words change nothing that is saved: what a row reads is what it writes.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { importRepo, loadGame } from "./known-bugs/index.mjs";

await loadGame();
const { cheatConfig, injectorConfig } = createRequire(import.meta.url)("../config.js");
const {
    STRENGTH_WORDS,
    LEFT_OUT,
    NORMAL,
    meaningOf,
    rawOf,
    storedOf,
    sayNumber,
    readRaw,
    unitOf,
    wordOf,
    stepRaw,
    codeState,
    isCalm,
    isFloors,
    hasStrength,
} = await importRepo("src/ui/config/strengthWords.js");
/** All a field says at rest: a word, or the number between its units. */
const says = (meaning, raw) => wordOf(meaning, raw) || unitOf(meaning).join(sayNumber(meaning, raw));
const { configDescriptions } = await importRepo("src/ui/config/configDescriptions.js");
const { FUNCTION_TYPES, generateFunctionString, isFunction, parseFunction } = await importRepo(
    "src/ui/utils/functionParser.js"
);
const { placeOfSetting } = await importRepo("src/ui/menu/settingPlaces.js");
const { cheats } = await importRepo("src/cheats/core/registration.js");

const valueOf = (key) => {
    const value = key
        .split(".")
        .slice(1)
        .reduce((node, part) => node?.[part], cheatConfig);
    return typeof value === "function" ? value.toString() : value;
};
const settings = Object.keys(configDescriptions).filter(
    (key) => key.startsWith("cheatConfig.") && valueOf(key) !== undefined
);
// An automation's settings are on its own page in the Automation section, in that page's words.
const ofCheats = settings.filter((key) => !key.startsWith("cheatConfig.automation."));
const rows = Object.entries(STRENGTH_WORDS).flatMap(([command, groups]) =>
    groups.flatMap(([title, list]) =>
        list.map(([key, name, note = "", on, meaning]) => ({ command, title, key, name, note, on, meaning }))
    )
);
const problems = (check) => rows.flatMap((row) => (check(row) ? [`${row.command} · ${row.name} (${row.key})`] : []));

test("every setting of a cheat has words, or a reason in LEFT_OUT", () => {
    const worded = new Set(rows.map(({ key }) => key));
    assert.deepEqual(
        ofCheats.filter((key) => !worded.has(key) && !LEFT_OUT[key]),
        [],
        "add its words to STRENGTH_WORDS in src/ui/config/strengthWords.js"
    );
    assert.deepEqual(
        Object.keys(LEFT_OUT).filter((key) => worded.has(key) || !ofCheats.includes(key)),
        [],
        "left out, though it has words or is gone"
    );
});

test("every row is a setting there is, once, under a command there is", () => {
    assert.deepEqual(
        problems(({ key }) => !ofCheats.includes(key)),
        [],
        "no such setting"
    );
    assert.equal(new Set(rows.map(({ key }) => key)).size, rows.length, "a setting stands twice");
    // The injector's own switches are on the Settings page, no command of their own.
    const own = ["unban", "ingameui", "steamachieve", "fpslimit"];
    assert.deepEqual(
        Object.keys(STRENGTH_WORDS).filter((command) => !cheats[command] && !own.includes(command)),
        []
    );
    for (const { cheat } of Object.values(LEFT_OUT)) assert.ok(!cheat || (cheats[cheat] && hasStrength(cheat)), cheat);
});

test("the words fit their row and are the ones players use", () => {
    assert.deepEqual(
        problems(({ name, note }) => !name || name.length > 26 || name.split(" ").length > 4 || note.length > 44),
        [],
        "a name is up to 26 letters and four words, its line up to 44"
    );
    assert.deepEqual(
        problems(({ note }) => note && !note.endsWith(".")),
        [],
        "a line ends in a full stop"
    );
    const code = /[—–;]|\b(EXP|multiplier|multi|config|proc|base value|defense)\b/;
    assert.deepEqual(
        problems(({ name, note }) => code.test(name) || code.test(note)),
        [],
        "code words"
    );
    for (const [command, groups] of Object.entries(STRENGTH_WORDS)) {
        const names = groups.flatMap(([title, list]) => [...(title ? [title] : []), ...list.map(([, name]) => name)]);
        const lower = names.map((name) => name.toLowerCase());
        assert.equal(new Set(lower).size, lower.length, `${command}: two things of one name`);
    }
});

test("in a long list every value stands under a heading that holds it", () => {
    const calm = Object.keys(STRENGTH_WORDS).filter(isCalm);
    assert.equal(calm.length, 16);
    assert.deepEqual(
        problems(({ command, title }) => isCalm(command) && !title),
        [],
        "put it in a group of STRENGTH_WORDS"
    );
});

test('"If your own value is higher, it stays" stands only over floors, whose fields say only the number', () => {
    const floors = Object.keys(STRENGTH_WORDS).filter((command) => isCalm(command) && isFloors(command));
    assert.deepEqual(floors, ["w4 mainframe", "w4 chipbonuses"]);
    for (const { command, key, on } of rows) {
        if (!floors.includes(command) || on !== undefined) continue;
        const meaning = meaningOf(key, configDescriptions[key], valueOf(key));
        assert.ok(meaning === "times" || meaning.startsWith("least"), key);
        const raw = rawOf(meaning, valueOf(key));
        if (raw === null) continue;
        const said = wordOf(meaning, raw) || sayNumber(meaning, raw) + unitOf(meaning)[1];
        assert.match(said, /^(Normal|[\d.,]+[%×]?)$/, said);
        assert.equal(Number(readRaw(meaning, said)), raw, `"${said}" reads back`);
    }
});

test("a value reads as words, and saves as what it was", () => {
    const shape = (value) => (isFunction(value) ? parseFunction(value) : value);
    for (const { key, note, on } of rows) {
        const value = valueOf(key);
        if (typeof value === "boolean") continue;
        if (on !== undefined) {
            const given = generateFunctionString(FUNCTION_TYPES.FIXED, on);
            assert.ok([given, NORMAL].includes(value), `${key}: its switch gives ${given}, the setting is ${value}`);
            continue;
        }
        const meaning = meaningOf(key, configDescriptions[key], value);
        const raw = rawOf(meaning, value);
        if (raw === null) {
            assert.equal(codeState(value, value), "Boosted", key);
            assert.ok(note, `${key} is code: its line says what it does`);
            continue;
        }
        const said = says(meaning, raw);
        assert.doesNotMatch(said, /undefined|NaN|=>/, key);
        assert.equal(Number(readRaw(meaning, said)), raw, `${key}: "${said}" reads back`);
        assert.deepEqual(shape(storedOf(meaning, raw)), shape(value), `${key}: "${said}" saves as it was`);
    }
});

test("typed words, and what one press of − and + gives", () => {
    assert.equal(says("price", 0), "Free");
    assert.equal(says("price", 4), "4× cheaper");
    assert.equal(says("times", 1), "Normal");
    assert.equal(readRaw("price", "free"), "0");
    assert.equal(readRaw("times", " 8× "), "8");
    assert.equal(readRaw("times", "Normal"), "1");
    assert.equal(readRaw("faster", "5x faster"), "5");
    assert.equal(readRaw("times", ".5"), ".5");
    assert.equal(readRaw("price", "10,000× cheaper"), "10000");
    for (const typed of ["", "abc", "-3", "free", "0,5", "1,5", "1e6", "5 apples", "8 9"])
        assert.equal(readRaw("times", typed), null, typed);
    assert.deepEqual(
        [1, 2.5, 3, 19, 20].map((raw) => stepRaw("times", raw, 1)),
        [1.5, 3, 4, 20, 25]
    );
    assert.deepEqual(
        [1, 1.5, 3, 20, 25].map((raw) => stepRaw("times", raw, -1)),
        [1, 1, 2.5, 19, 20],
        "never below the game's own"
    );
    assert.equal(stepRaw("price", 0, 1), 0, "free is as cheap as it gets");
});

test("at least: a floor reads and saves as one number, 0 is the game's own", () => {
    assert.equal(rawOf("least%", "(t) => Math.max(t, 1200)"), 1200);
    assert.equal(says("least%", 1200), "At least 1,200%");
    assert.equal(says("least×", 2), "At least 2×");
    assert.equal(says("least", 0), "Normal");
    assert.equal(storedOf("least", 0), NORMAL);
    assert.equal(rawOf("least", NORMAL), 0);
    assert.equal(storedOf("least", 1.5), "(t) => Math.max(t, 1.5)");
    for (const typed of ["300", "300%", "at least 300%", "At least 300 %", " 300 "])
        assert.equal(readRaw("least%", typed), "300", typed);
    assert.equal(readRaw("least%", "normal"), "0");
    for (const typed of ["", "abc", "-3", "free", "0,5", "1e6", "at least", "3% more"])
        assert.equal(readRaw("least%", typed), null, typed);
    // A chance is stored as a part of 1 and said in percent, without the rounding a computer adds.
    for (const percent of [0.1, 7, 10, 29, 100]) {
        const value = storedOf("leastChance", percent);
        assert.doesNotMatch(value, /\d{6}/, value);
        assert.equal(rawOf("leastChance", value), percent);
    }
    assert.equal(rawOf("leastChance", "(t) => Math.max(t, 0.1)"), 10);
    for (const other of ["(t) => t * 2", "(t) => Math.min(t, 5)", "(t) => Math.max(22, t + 2)", "(t) => 7"])
        assert.equal(rawOf("least", other), null, `${other} stays code`);
    assert.deepEqual(
        [0, 1.5, 19, 20, 195, 200, 1500].map((raw) => stepRaw("least", raw, 1)),
        [1, 2, 20, 25, 200, 250, 1550]
    );
    assert.deepEqual(
        [0, 1, 20, 25, 200, 250].map((raw) => stepRaw("least", raw, -1)),
        [0, 0, 19, 20, 195, 200]
    );
});

test("a value that is code is Boosted as the injector gives it, Custom once it was written", () => {
    const code = "(t) => Math.max(22, t + 2)";
    assert.equal(codeState(code, code), "Boosted");
    assert.equal(codeState("(t) => Math.min(t, 7)", code), "Custom");
    assert.equal(codeState(NORMAL, code), "");
});

test("every setting has a place in the menu", () => {
    const keys = [...settings, ...Object.keys(injectorConfig).map((name) => `injectorConfig.${name}`)];
    const pageIds = new Set();
    const walk = (dir) => {
        for (const entry of readdirSync(dir, { withFileTypes: true }))
            if (entry.isDirectory()) walk(new URL(`${entry.name}/`, dir));
            else if (entry.name.endsWith(".js"))
                for (const [, id] of readFileSync(new URL(entry.name, dir), "utf8").matchAll(/^ {4}id: "([\w.-]+)"/gm))
                    pageIds.add(id);
    };
    const pages = new URL("../src/ui/pages/", import.meta.url);
    assert.ok(existsSync(pages));
    walk(pages);
    for (const key of keys) {
        const place = placeOfSetting(key);
        // Home keeps the pins; the game's path is only for a config file of one's own.
        if (/pinnedCheats|gameExePath/.test(key)) assert.equal(place, null, key);
        else if ("page" in place) assert.ok(pageIds.has(place.page), `${key}: no page ${place.page}`);
        else assert.ok(place.settings || place.raw || cheats[place.cheat], key);
    }
});

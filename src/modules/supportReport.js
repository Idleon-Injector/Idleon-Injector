/**
 * The help report (#411): one plain text a player copies from the Support page and pastes in their lumbot thread.
 * It fits one Discord message without Nitro (2,000 characters). Problems come first, so they are the last to be cut.
 *
 * It holds paths, counts, setting names and error text, never whole save values. Character names become "Character 1"
 * and on; the guild name, the Windows user name and user folders are taken out of every line.
 *
 * This module also keeps two short lists for it, since start: the game's red errors (cheatInjection.js) and the cheat
 * commands run (gameBridge.js).
 */

const LIMIT = 1900;
const KEPT = 20;
const SHOWN = 5; // menu changes and commands
// Setup settings that say nothing about a problem: the web port, the browser and its profile folder, the debugging port.
const SETUP = ["injector.webPort", "injector.browserPath", "injector.browserUserDataDir", "injector.cdpPort"];
const LINE = 300;

const errors = []; // oldest first: { time, text, frame, count }
const commands = []; // oldest first: { time, command, action }

/** A red error from the game's console; the same one again moves to the end and counts. True for a new one. */
function noteGameError(text, frame = "") {
    // Whole: the report cuts each line after it takes names out, so a name never ends up half cut and unmatched.
    text = String(text).split("\n")[0];
    // Noise: a failed cheat command that shows under Commands run (registration.js logs it; a startup command isn't
    // listed there, so its failure stays), and the web game's routine snapshot line (firebase.js:
    // console.error("SNAP:", snapshot)).
    if (commands.some((c) => text.startsWith(`Cheat '${c.command}' failed:`)) || /^SNAP:( |$)/.test(text)) return;
    const at = errors.findIndex((error) => error.text === text && error.frame === frame);
    const error = at < 0 ? { text, frame, count: 0 } : errors.splice(at, 1)[0];
    error.time = Date.now();
    error.count++;
    errors.push(error);
    if (errors.length > KEPT) errors.shift();
    return at < 0;
}

/** A cheat command run from the console window or the menu; `on` when the menu set a switch rather than flipped it. */
function noteCommand(action, on) {
    const set = typeof on === "boolean" ? (on ? " (on)" : " (off)") : "";
    commands.push({ time: Date.now(), command: String(action), action: String(action) + set });
    if (commands.length > SHOWN) commands.shift();
}

const gameErrors = () => [...errors];
const commandsRun = () => [...commands];

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const word = (text) => new RegExp(`(?<![\\w])${escape(text)}(?![\\w])`, "gi");

/**
 * Takes the private words out of a line: character names ("Character N" by their place in the list), the guild name,
 * user folders on Windows, macOS and Linux, and the user name itself.
 */
function scrubber({ players = [], guild = null, user = "" }) {
    const swaps = [];
    // Longest first, so a name inside a longer one doesn't cut that one in half.
    players
        .map((name, i) => [String(name), `Character ${i + 1}`])
        .filter(([name]) => name.length > 1)
        .sort((a, b) => b[0].length - a[0].length)
        .forEach(([name, swap]) => swaps.push([word(name), swap]));
    if (typeof guild === "string" && guild.trim().length > 1) swaps.push([word(guild.trim()), "<guild>"]);
    // The whole folder name, spaces too ("C:\Users\John Smith"): up to the next slash, quote, bracket or line end.
    swaps.push([/([a-z]:[\\/]+(?:users|documents and settings)[\\/]+)[^\\/\r\n"'`)]+/gi, "$1<user>"]);
    swaps.push([/(\/(?:Users|home)\/)[^/\r\n"'`)]+/g, "$1<user>"]);
    if (user) swaps.push([word(user), "<user>"]);
    return (text) => swaps.reduce((line, [find, swap]) => line.replace(find, swap), String(text));
}

const clock = (time) => new Date(time).toLocaleTimeString("en-GB", { hour12: false });
const hhmm = (time) => clock(time).slice(0, 5);
// Local time, as the player's clock shows it: "2026-12-11 14:32".
const stamp = (date) =>
    `${[date.getFullYear(), date.getMonth() + 1, date.getDate()].map((n) => String(n).padStart(2, "0")).join("-")} ${hhmm(date)}`;
const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
const cut = (text) => (text.length > LINE ? `${text.slice(0, LINE - 1)}…` : text);

/** Every setting path under a diff of the settings ("w1.companion.companions"): a list is one setting. */
function settingNames(diff, prefix = "") {
    if (diff === undefined) return [];
    if (!diff || typeof diff !== "object" || Array.isArray(diff)) return prefix ? [prefix] : [];
    return Object.keys(diff).flatMap((key) => settingNames(diff[key], prefix ? `${prefix}.${key}` : key));
}

/**
 * Every cheat that is on, by its command, from the game's cheat states (the menu's Home list does the same); with `want`
 * false, every one that is off.
 */
function cheatsOn(states, prefix = "", want = true) {
    const on = [];
    for (const key in states) {
        const value = states[key];
        if (value && typeof value === "object") on.push(...cheatsOn(value, `${prefix}${key} `, want));
        else if (value === want) {
            const parent = key.slice(0, -1);
            on.push(prefix + (key.endsWith("s") && typeof states[parent] === "object" ? parent : key));
        }
    }
    return on;
}

/** One History action as a line: when, what and where, then old → new for one number, or how many values. */
function changeLine(action, characterOf) {
    const entries = action.entries;
    const what = [action.label, action.page].filter(Boolean).join(", ") || "Change";
    const who = [...new Set(entries.map((entry) => characterOf(entry.character)).filter(Boolean))];
    const one = entries.length === 1 ? entries[0] : null;
    const values =
        one && typeof one.after === "number" && (!one.hasBefore || typeof one.before === "number")
            ? `${one.hasBefore ? one.before : "nothing"} → ${one.after}`
            : plural(entries.length, "value");
    const undone =
        entries.length && entries.every((entry) => entry.undone)
            ? ", undone"
            : entries.some((entry) => entry.unsure || entry.waiting)
              ? ", the game didn't answer"
              : "";
    return `${hhmm(action.time)} ${what}: ${values}${who.length === 1 ? ` (${who[0]})` : ""}${undone}`;
}

/**
 * The report's text from what was gathered (see routes/support.js). Each part keeps its newest or first lines; when the
 * whole is over the limit, the parts lower down give up lines first, down to 5 each, then the problems too.
 */
function buildReport(data) {
    const { game, user = "" } = data;
    // Names from the last report that could read the game, when this one can't (routes/support.js keeps them).
    const names = game?.players ? game : data.known;
    const scrub = scrubber({ players: names?.players, guild: names?.guild, user });
    const players = names?.players ?? [];
    // Without any names to take out, the free text parts stay out of the report.
    const hidden = names ? null : "Hidden while the game can't be read.";
    const characterOf = (name) => (name && players.includes(name) ? `Character ${players.indexOf(name) + 1}` : "");

    // A startup entry can be a group ("w1"), which starts every cheat under it, or carry a value ("wide gembuylimit 100"
    // starts "wide gembuylimit"; registration.js takes a number or true/false).
    const under = (name, entry) => {
        const command = entry.replace(/ (?:true|false|-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)$/i, "");
        return name === command || name.startsWith(`${command} `);
    };
    const startsOn = (name) => data.startup.some((entry) => under(name, entry));

    const at = players.indexOf(game?.character);
    const facts = [
        `Injector ${data.version}`,
        data.target === "web" ? "Web" : "Steam",
        game?.gameVersion !== undefined && game?.gameVersion !== null ? `Game version ${game.gameVersion}` : null,
        game && !game.error ? (at < 0 ? "No character in play" : `Character ${at + 1} of ${players.length}`) : null,
        // The same quiet line the Support page shows (#411).
        game?.shadowban
            ? `Shadowban on${game.shadowban.why.length ? ` (${game.shadowban.why.join(", ")})` : ""}`
            : null,
    ].filter(Boolean);

    const problems = game?.error
        ? [`Couldn't check the save: ${game.error}`]
        : game.problems.map(
              (p) =>
                  `! ${p.path}${p.count > 1 ? ` (${p.count} values)` : ""} ${p.what}${p.limit ? ` (${p.limit})` : ""}`
          );
    const sections = [
        {
            title: "Problems in the save",
            n: game?.error ? false : game.total,
            items: problems,
            // A problem can stand for a run of values (checkSave's count).
            more: game?.error ? 0 : game.total - game.problems.reduce((n, p) => n + (p.count ?? 1), 0),
            weights: game?.error ? [] : game.problems.map((p) => p.count ?? 1),
            empty: "None found.",
        },
        {
            title: "Red errors from the game",
            n: hidden ? false : undefined,
            items: (hidden ? [] : data.errors)
                .slice()
                .reverse()
                .map(
                    (e) =>
                        `${clock(e.time)} ${e.text}${e.count > 1 ? ` (${e.count} times)` : ""}${e.frame ? `\n    at ${e.frame}` : ""}`
                ),
            empty: hidden ?? "None since start.",
        },
        {
            title: "Cheats on",
            n: data.cheatsOnError ? false : undefined,
            items: data.cheatsOnError
                ? [data.cheatsOnError, ...data.startup.map((s) => `${s} (startup)`)]
                : [
                      ...data.cheatsOn.map((name) => (startsOn(name) ? `${name} (startup)` : name)),
                      // Off only when the states say so: a startup "nomore Copper" is a rule, with no switch to read.
                      ...data.startup
                          .filter((s) => !data.cheatsOn.some((name) => under(name, s)))
                          .map((s) =>
                              data.cheatsOff.some((name) => under(name, s)) ? `${s} (startup, off)` : `${s} (startup)`
                          ),
                  ],
            join: ", ",
            empty: "None.",
        },
        {
            title: "Changed settings (names only)",
            items: data.settings.filter((name) => !SETUP.includes(name)),
            join: ", ",
            empty: "None.",
        },
        {
            title: "Recent menu changes",
            items: data.changes
                .slice(-SHOWN)
                .reverse()
                .map((action) => changeLine(action, characterOf)),
            more: Math.max(0, data.changes.length - SHOWN),
            empty: "None this session.",
        },
        {
            title: "Commands run this session",
            n: hidden ? false : undefined,
            items: (hidden ? [] : data.commands)
                .slice()
                .reverse()
                .map((c) => `${hhmm(c.time)} ${c.action}`),
            empty: hidden ?? "None.",
        },
        {
            title: "Changed since the last cloud save",
            note: data.saveKeys?.at ? `saved ${stamp(new Date(data.saveKeys.at))}` : "",
            items: data.saveKeys?.keys?.map(({ key, n }) => `${key} (${plural(n, "value")})`) ?? [],
            empty: data.saveKeys?.none ?? "Nothing.",
        },
    ];
    for (const section of sections) {
        section.items = section.items.map((item) => cut(scrub(item)));
        section.empty = cut(scrub(section.empty)); // a failure's text can carry a path
        section.n ??= section.items.length + (section.more ?? 0);
        section.more ??= 0;
    }

    const head = ["lumbot help report v1", facts.join(" · "), `Made ${stamp(new Date(data.time))}`];
    const render = () =>
        [
            ...head,
            ...sections.map((s) => {
                const more = s.more ? `… ${s.more} more` : "";
                const body = [s.items.join(s.join ?? "\n"), more].filter(Boolean).join(s.join ?? "\n") || s.empty;
                const count = [s.n === false ? "" : s.n, s.note].filter((part) => part !== "" && part !== undefined);
                return `\n## ${s.title}${count.length ? ` (${count.join(", ")})` : ""}\n${body}`;
            }),
        ].join("\n");

    let text = render();
    for (const floor of [5, 0]) {
        for (let i = sections.length - 1; i >= 0 && text.length > LIMIT; i--) {
            const section = sections[i];
            while (section.items.length > floor && text.length > LIMIT) {
                section.items.pop();
                // A problem line can stand for a run of values.
                section.more += section.weights?.[section.items.length] ?? 1;
                text = render();
            }
        }
    }
    return text.slice(0, LIMIT);
}

module.exports = {
    LIMIT,
    noteGameError,
    noteCommand,
    gameErrors,
    commandsRun,
    scrubber,
    settingNames,
    cheatsOn,
    buildReport,
};

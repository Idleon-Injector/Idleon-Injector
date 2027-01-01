const os = require("os");
const { isDeepStrictEqual } = require("util");
const { version } = require("../../../../package.json");
const { getDeepDiff } = require("../../utils/helpers");
const { getRuntimePath } = require("../../utils/runtimePaths");
const { diffSave, listCopies, readCopy, writeCopy } = require("../../saveCopies");
const { normalizeReadValue, writeGamePaths } = require("./game");
const { setSaveBroken } = require("../wsServer");
const { track } = require("../../shutdown");
const { buildReport, cheatsOn, commandsRun, gameErrors, settingNames } = require("../../supportReport");
const { createLogger } = require("../../utils/logger");

const log = createLogger("Support");

// Until a character is in play the save isn't all there, so the check at start asks this often until one is.
const START_CHECK_MS = 10 * 1000;

// The Windows (or Mac, Linux) user name, so the report can take it out; os.userInfo throws for a user without a name.
const userName = () => {
    try {
        return os.userInfo().username;
    } catch {
        return process.env.USERNAME || process.env.USER || "";
    }
};

/**
 * The help report (#411), built fresh on each Copy report: the game's check of its save, the injector's own lists, and
 * the save keys changed since the newest save copy. A part that can't be read says why in its place. Also the account
 * check the Support page shows, and its Fix buttons; the check runs by itself once a character is in play, so the
 * sidebar can mark Support when the save has a break.
 * @param {object} app - TinyRouter
 * @param {object} gameBridge
 * @param {object} config - the live config (cheatConfig, defaultConfig, startupCheats, injectorConfig, saveCopiesDir)
 * @param {Array<object>} changes - the History change log (routes/changes.js)
 * @returns {{ stop: () => void }}
 */
function setupSupportRoutes(app, gameBridge, config, changes) {
    const dir = config.saveCopiesDir ?? getRuntimePath("save-copies");
    const helper = async (name) => {
        const result = await gameBridge.callHelper(name);
        if (result.error) throw new Error(result.error.text);
        return result.value;
    };

    /** Which save keys the player changed since the newest copy of the character in play, by key with a count. */
    const changedSinceCopy = async (character) => {
        // Copies are listed by the file name's form of the name (writeCopy in saveCopies.js).
        const name = String(character).replace(/\W/g, "_");
        const copy = (await listCopies(dir)).find((entry) => entry.character === name && !entry.label);
        if (!copy) return { none: "No cloud save copy yet." };
        const before = await readCopy(dir, copy.id);
        const now = JSON.parse(await helper("readSave"));
        // Values line up only while that character is in play (the same check as routes/saveCopies.js).
        if (before.character !== character || now.character !== character)
            return { none: "Character changed. Copy again." };
        const keys = diffSave(before, now)
            // A key the copy doesn't hold was added to the copies after it was made (v145's DailyGifts, ResFund): the
            // player didn't change it.
            .filter(({ key }) => key in before.save)
            .map(({ key, changes: list }) => ({ key, n: list.filter((change) => !change.onItsOwn).length }))
            .filter(({ n }) => n > 0);
        return { keys, at: copy.time };
    };

    // The names the last readable check gave, so a report made after the game closed still takes them out.
    let known = null;

    /** The account check now; every UI hears whether it found a break. */
    const checkNow = async () => {
        const check = await helper("checkSave");
        known = { players: check.players, guild: check.guild };
        void setSaveBroken(check.total > 0);
        return check;
    };

    const startCheck = setInterval(async () => {
        const check = await checkNow().catch(() => null);
        if (check?.inPlay) clearInterval(startCheck);
    }, START_CHECK_MS);
    startCheck.unref();

    /** { check } or 503 with why: the game's check of its save, for the Support page. */
    app.get("/api/account-check", async (req, res) => {
        try {
            res.json({ check: await checkNow() });
        } catch (error) {
            res.status(503).json({ error: error.message });
        }
    });

    /**
     * { path, character, expected? } -> { ok, before, check, error? }. Fix one problem the check offers to repair.
     * First a copy of the save ("Before fix", the way back from History > Save copies), then the check's writes through the game's
     * path writer, each guarded by the broken value and read back in that same call, on the character the page showed
     * only. `check` is the save's check after it. One fix runs at a time.
     */
    async function fix(req, res) {
        const { path, character, expected } = await req.json();
        if (typeof path !== "string" || !path || typeof character !== "string") {
            return res.status(400).json({ error: "path and character must be strings" });
        }
        const check = await checkNow();
        if (check.character !== character) return res.status(409).json({ error: "Character changed. Refresh." });
        const problem = check.problems.find((p) => p.path === path);
        if (!problem) {
            // A run that only changed its ends ("ItemQuantity[1…2]" now "ItemQuantity[2]") isn't fixed: the page
            // re-reads and shows its new path.
            const run = (at) => {
                const [, list, from, to = from] = /^(.*)\[(\d+)(?:…(\d+))?\]$/.exec(at) ?? [];
                return list && { list, from: Number(from), to: Number(to) };
            };
            const asked = run(path);
            const overlaps = (p) => {
                const now = run(p.path);
                return now && now.list === asked.list && now.from <= asked.to && now.to >= asked.from;
            };
            // Not all problems are listed: this one may only have moved past the end of the list.
            const listed = check.problems.reduce((n, p) => n + p.count, 0);
            if (check.total > listed || (asked && check.problems.some(overlaps)))
                return res.status(409).json({ error: "Check changed. Try again." });
            // Gone already: the game or another window fixed it.
            return res.json({ ok: true, before: null, check });
        }
        if (!problem.fix) return res.status(400).json({ error: "This one has no fix." });
        // A preview can veto a different fix at the same path. Only the fresh check supplies writes.
        if (expected !== undefined) {
            const current = problem.fix.map((write) => write.expect);
            if (!isDeepStrictEqual(expected, current))
                return res.status(409).json({ error: "Check changed. Try again." });
        }

        const before = await track(writeCopy(dir, Date.now(), await helper("readSave"), { kind: "fix" }));
        let written;
        try {
            written = await writeGamePaths(gameBridge, problem.fix, character);
        } catch (error) {
            if (error.refused) return res.status(409).json({ error: error.message, before });
            throw error;
        }
        const landed = problem.fix.filter((write, i) => {
            const wrote = written.results?.[i];
            return wrote?.ok && isDeepStrictEqual(normalizeReadValue(wrote.value), write.value);
        }).length;
        log.info(`Fixed ${landed} of ${problem.fix.length} values at ${path}`);
        const after = await checkNow().catch(() => null);
        if (landed < problem.fix.length) return res.status(500).json({ error: "Couldn't fix. Try again.", before });
        res.json({ ok: true, before, check: after });
    }
    let fixing = Promise.resolve();
    app.post("/api/account-check/fix", async (req, res) => {
        const turn = fixing.then(() => fix(req, res));
        fixing = turn.catch(() => {});
        try {
            await turn;
        } catch (error) {
            log.error("Error in /api/account-check/fix:", error);
            res.status(500).json({ error: error.message });
        }
    });

    app.get("/api/support-report", async (req, res) => {
        try {
            const game = await checkNow().catch((error) => ({ error: error.message }));
            const states = await helper("cheatStateList").catch((error) => ({ error: error.message }));
            const saveKeys = game.error
                ? { none: "Couldn't read the save." }
                : await changedSinceCopy(game.character).catch((error) => ({
                      none: `Couldn't compare: ${error.message}`,
                  }));
            const text = buildReport({
                time: Date.now(),
                version,
                target: (config.injectorConfig.target || "steam").toLowerCase(),
                user: userName(),
                game,
                known,
                errors: gameErrors(),
                cheatsOn: states.error ? [] : cheatsOn(states),
                cheatsOff: states.error ? [] : cheatsOn(states, "", false),
                cheatsOnError: states.error ? `Couldn't read: ${states.error}` : undefined,
                startup: [...config.startupCheats],
                settings: [
                    ...settingNames(getDeepDiff(config.cheatConfig, config.defaultConfig?.cheatConfig)),
                    ...settingNames(
                        getDeepDiff(config.injectorConfig, config.defaultConfig?.injectorConfig),
                        "injector"
                    ),
                ],
                changes,
                commands: commandsRun(),
                saveKeys,
            });
            res.json({ text });
        } catch (error) {
            log.error("The help report failed:", error);
            res.status(500).json({ error: error.message });
        }
    });

    return { stop: () => clearInterval(startCheck) };
}

module.exports = { setupSupportRoutes };

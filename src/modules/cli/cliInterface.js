const { createGameBridge } = require("../game/gameBridge");
/**
 * CLI Interface Module
 *
 * Provides the command-line interface for the Idleon Cheat Injector.
 * Handles user interaction through an autocomplete prompt system, cheat execution,
 * and special commands like Chrome DevTools integration. Supports confirmation
 * prompts for parameter-requiring commands and maintains an interactive loop.
 */

const Enquirer = require("enquirer");
const { execFile } = require("child_process");
const { openUrl } = require("../utils/openUrl");
const { getInjectorConfig, getCheatConfig, pullGameConfig } = require("../config/configManager");
const { createLogger, setActivePrompt } = require("../utils/logger");
const { broadcastCheatStates } = require("../server/wsServer");
const { createUpdater } = require("../updateService");
const { exitAfterWrites } = require("../shutdown");
const board = require("./board");

const log = createLogger("CLI");

/** A command's answer: in the log (a failure as an error, kept at every log level), and on the board under the cheat line. */
function reply(command, text, ok = true) {
    log.file(ok ? "info" : "error", `${command}: ${text}`);
    board.result(command, text, ok);
}

const commandHistory = [];
let historyIndex = -1;

/**
 * Add command to history if it differs from the last entry
 * @param {string} command - Command to add
 */
function addToHistory(command) {
    if (commandHistory[commandHistory.length - 1] !== command) {
        commandHistory.push(command);
    }
}

/**
 * Navigate command history and return the value to use
 * @param {string} direction - "up" or "down"
 * @returns {string} History value to display
 */
function navigateHistory(direction) {
    if (commandHistory.length === 0) return null;

    if (direction === "up") {
        if (historyIndex === -1) {
            historyIndex = commandHistory.length - 1;
        } else if (historyIndex > 0) {
            historyIndex--;
        }
    } else {
        if (historyIndex < commandHistory.length - 1) {
            historyIndex++;
        } else {
            historyIndex = -1;
            return "";
        }
    }
    return commandHistory[historyIndex] || "";
}

/** Several spaces count as one: the game splits a command at each of them. */
const tidy = (input) => input.trim().replace(/\s+/g, " ");

/**
 * The commands that match the typed text, in the game's order. One that is typed in full comes first, whatever else
 * matches it; a value typed behind a command that takes one never brings up another command.
 */
function matching(input, choices) {
    if (!input) return [choices[0]];
    const text = tidy(input).toLowerCase();
    let command = "";
    for (const { value, needsParam } of choices)
        if (needsParam && value.length >= command.length && text.startsWith(`${value.toLowerCase()} `))
            command = `${value.toLowerCase()} `;
    const words = text.split(" ");
    const whole = [];
    const others = [];
    for (const choice of choices) {
        const value = choice.value.toLowerCase();
        if (value === text) whole.push(choice);
        else if (value.startsWith(command) && !text.startsWith(`${value} `)) {
            const message = choice.message.toLowerCase(); // the command and what it does
            if (words.every((word) => message.includes(word))) others.push(choice);
        }
    }
    return [...whole, ...others];
}

// The keys the cheat line knows besides text. Enquirer's own list has more, for other prompts (Ctrl+N adds a choice,
// Ctrl+G starts over, Page Down makes the list longer than the window), and some of them lock the cheat line.
const KEYS = {
    ctrl: {},
    option: {},
    shift: { up: "up", down: "down", tab: "prev" },
    keys: {
        return: "submit",
        enter: "submit",
        escape: "cancel",
        up: "up",
        down: "down",
        tab: "next",
        home: "home",
        end: "end",
        left: "left",
        right: "right",
        backspace: "delete",
        delete: "deleteForward",
    },
};

// An emoji is one character to the player, and more than one to a string.
const segmenter = new Intl.Segmenter();
const characters = (text) => Array.from(segmenter.segment(text), ({ segment }) => segment);

/**
 * Make an Enquirer autocomplete follow the typing: Enquirer puts the matches in a step after the key and compares
 * thousands of cheats with each other for it, so an Enter typed right behind the text ran a row of an older list.
 */
function followTyping(prompt, stdin) {
    prompt.complete = function () {
        // While it asks for a cheat's value, that cheat is the whole list.
        this.asking = this.input.trim() === this.asked?.value;
        this.state.choices = this.asking ? [this.asked] : this.options.suggest(this.input, this.state._choices);
        this.state.limit = undefined;
        // An arrow pressed while nothing matched left NaN.
        this.index = Math.min(Math.max(this.visible.length - 1, 0), this.index || 0);
        return this.render();
    };
    // Enquirer's own puts an older list back when it is done drawing. The board brings its own (stylePrompt).
    prompt.render = Object.getPrototypeOf(Object.getPrototypeOf(prompt)).render;
    const edit = (before, after) => {
        prompt.input = before + after;
        prompt.cursor = before.length;
        return prompt.complete();
    };
    const before = () => prompt.input.slice(0, prompt.cursor);
    const after = () => prompt.input.slice(prompt.cursor);
    prompt.append = function (char) {
        // Esc and a letter within half a second arrive as one key without a character: the letter counts.
        const { sequence } = this.state.keypress ?? {};
        const typed = char ?? (sequence?.length === 2 && sequence[0] === "\x1b" ? sequence[1] : undefined);
        // Another key without one (F5, Ctrl+G) types nothing.
        if (!typed || typed < " " || typed === "\x7f") return;
        return edit(before() + typed, after());
    };
    prompt.delete = () => edit(characters(before()).slice(0, -1).join(""), after());
    prompt.deleteForward = () => edit(before(), characters(after()).slice(1).join(""));
    prompt.left = function () {
        this.cursor -= characters(before()).at(-1)?.length ?? 0;
        return this.render();
    };
    prompt.right = function () {
        this.cursor += characters(after())[0]?.length ?? 0;
        return this.render();
    };
    prompt.home = function () {
        this.index = 0;
        return this.complete();
    };
    // Enquirer's own marks a row below the list when it is short: Enter then ran the text as typed.
    prompt.end = function () {
        this.complete();
        const { choices } = this.state;
        const from = choices.length - this.visible.length;
        this.state.choices = [...choices.slice(from), ...choices.slice(0, from)];
        this.index = this.visible.length - 1;
        return this.render();
    };
    // Keys that came in right behind the Enter are for the next line.
    const later = [];
    const keypress = prompt.keypress;
    prompt.keypress = function (char, key) {
        // A raw console sends Ctrl+C as a key; it closes the injector whatever the line is doing, as it does during the
        // start, once a save copy or setting on its way to disk is written.
        if (key?.ctrl && key.name === "c") {
            this.off("close", this.stop); // Node closed the keys on it already, and closing them twice throws
            return exitAfterWrites(130);
        }
        if (!this.answered) return keypress.call(this, char, key);
        later.push(key?.sequence ?? char);
    };
    prompt.once("submit", () => later.length && stdin.unshift(later.join("")));
}

/** Keys typed from now until the returned function runs go nowhere: they don't answer a question that isn't there yet. */
function dropKeys(stdin) {
    const drop = (data) => String(data).includes("\x03") && exitAfterWrites(130);
    const raw = stdin.isRaw;
    stdin.setRawMode?.(true); // or the console keeps them until the question opens
    stdin.on("data", drop).resume();
    return () => {
        stdin.off("data", drop).pause();
        stdin.read();
        stdin.setRawMode?.(raw);
    };
}

/**
 * Handle the "update" CLI command: check for updates, prompt, download, and apply.
 * @param {Object} client - CDP client instance
 * @param {Object} options - CLI options (injectorConfig, cdpPort, etc.)
 */
async function handleUpdateCommand(client, options) {
    if (!process.pkg) {
        reply("update", "Updates only work in the downloaded injector.", false);
        return;
    }

    log.info("Checking for updates...");
    const updater = createUpdater();
    const stdin = board.keys() ?? process.stdin;
    const updateInfo = await updater.check().finally(dropKeys(stdin));

    if (updateInfo?.error) {
        reply("update", `Couldn't check for updates: ${updateInfo.error}`, false);
        return;
    }
    if (!updateInfo || !updateInfo.updateAvailable) {
        reply("update", "You have the newest version.");
        return;
    }

    log.info(`Update available: v${updateInfo.latestVersion}`);
    const { proceed } = await new Enquirer().prompt({
        type: "confirm",
        name: "proceed",
        stdin,
        message: `Update to ${updateInfo.latestVersion}? The injector closes for it.`,
        onRun() {
            setActivePrompt(this);
            board.styleQuestion(this, { yes: "Update", no: "Not now" });
        },
        // Esc is a no. Ctrl+C, which a raw console sends as a key, closes the injector as at the cheat line.
        cancel(char, key) {
            if (key?.ctrl && key.name === "c") return exitAfterWrites(130);
            return this.dispatch("n");
        },
    });

    setActivePrompt(null);

    if (!proceed) {
        reply("update", "Not updated.");
        return;
    }

    reply("update", "Getting the update ready. The injector closes when it's done; then start it again.");
    try {
        await updater.prepareAndExit(client, options, updateInfo);
    } catch (updateError) {
        log.error("Update failed:", updateError.message);
    }
}

/**
 * Start the CLI interface for user interaction
 * @param {string} context - JavaScript expression for game context
 * @param {Object} client - CDP client instance
 * @param {Object} options - Configuration options
 * @param {Object} options.injectorConfig - Injector configuration
 * @param {number} options.cdpPort - CDP port number
 */
async function startCliInterface(context, client, options = {}) {
    const { cdpPort } = options;
    const gameBridge = createGameBridge(client.Runtime, context);

    log.debug("CLI initialized. Type to filter, Enter to select. (Ctrl+Up/Down for history)");

    const choicesResult = await gameBridge.callHelper("getAutoCompleteSuggestions");

    if (choicesResult.error) {
        log.error("Error getting autocomplete suggestions:", choicesResult.error.text);
        return;
    }

    const choices = (choicesResult.value || []).map((choice) => {
        // Set name to value for Enquirer display/selection
        if (!choice.name) choice.name = choice.value;
        // Create display message: "value (description)" for CLI readability
        choice.displayMessage = choice.message;
        const paramHint = choice.needsParam ? " [+param]" : "";
        choice.message = `${choice.value}${paramHint} (${choice.message || ""})`;
        return choice;
    });

    // Failures in a row with no answered prompt between them (a closed console fails every prompt at once).
    let failedInARow = 0;
    async function promptUser() {
        try {
            const enquirer = new Enquirer();
            const stdin = board.keys() ?? process.stdin;

            historyIndex = -1;

            const { action } = await enquirer.prompt({
                name: "action",
                message: "Action",
                type: "autocomplete",
                stdin,
                initial: 0,
                limit: 15,
                choices: choices,
                suggest: matching,
                actions: KEYS,
                // Custom submit logic to handle confirmation for cheats that need parameters
                onSubmit: async function (name, value) {
                    // Nothing typed, so nothing runs.
                    if (!this.input) return new Promise(function () {});
                    const choice = this.focused;
                    value = choice?.value ?? tidy(this.input);

                    // A cheat that takes a value asks for it once: it stands in the line, and a second Enter runs it.
                    if (choice?.needsParam && choice !== this.asked) {
                        this.asked = choice;
                        this.input = value;
                        this.cursor = value.length;
                        this.complete();
                        return new Promise(function () {});
                    } else {
                        this.answered = true;
                        await this.addChoice({ name: value, value: value }, this.choices.length + 1);
                        return true;
                    }
                },
                onRun: async function () {
                    setActivePrompt(this);
                    followTyping(this, stdin);
                    board.stylePrompt(this);
                    const prompt = this;
                    this.on("keypress", (char, key) => {
                        if (!key?.ctrl || (key.name !== "up" && key.name !== "down")) return;
                        const historyValue = navigateHistory(key.name);
                        if (historyValue === null) return;
                        prompt.input = historyValue;
                        prompt.cursor = historyValue.length;
                        prompt.complete();
                    });
                    await this.complete();
                },
                cancel: function () {},
            });

            failedInARow = 0;
            addToHistory(action);
            setActivePrompt(null);

            if (action === "update") {
                await handleUpdateCommand(client, options);
            } else if (action === "chromedebug") {
                const response = await client.Target.getTargetInfo();
                const url = `http://localhost:${cdpPort}/devtools/inspector.html?experiment=true&ws=localhost:${cdpPort}/devtools/page/${response.targetInfo.targetId}`;
                const browserPath = getInjectorConfig().devtoolsBrowserPath;
                const onOpened = (error) => {
                    if (error) log.error("Failed to open chrome debugger:", error);
                    else reply(action, `Opened in ${browserPath || "your default browser"}`);
                };
                if (browserPath) {
                    // Pass the URL as one argument; executable paths are not shell commands.
                    execFile(browserPath, [url], { windowsHide: true }, onOpened);
                } else {
                    openUrl(url, onOpened);
                }
            } else {
                const cheatResponse = await gameBridge.executeCheat(action);
                if (cheatResponse.error) {
                    log.error(`Error executing cheat '${action}':`, cheatResponse.error.text);
                } else {
                    const { ok, message } = cheatResponse.value;
                    reply(action, message, ok);
                    await pullGameConfig(gameBridge, getCheatConfig());
                    // Not waited for: the cheat line is back sooner, and the block draws around it.
                    void broadcastCheatStates();
                }
            }
            await promptUser();
        } catch (promptError) {
            setActivePrompt(null);
            log.error("Error in promptUser:", promptError);
            // Tries again 1, 2, 4 and 8 s later; the fifth failure in a row stops the console.
            if (++failedInARow >= 5) {
                log.error("The console stopped after 5 failures in a row. Restart the injector to use it again.");
                return;
            }
            await new Promise((res) => setTimeout(res, 1000 * 2 ** (failedInARow - 1)));
            await promptUser();
        }
    }

    await promptUser();
}

module.exports = {
    startCliInterface,
};

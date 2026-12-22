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

/**
 * Make an Enquirer autocomplete follow the typing: Enquirer puts the matches in a step after the key and compares
 * thousands of cheats with each other for it, so an Enter typed right behind the text ran a row of an older list.
 */
function followTyping(prompt, stdin) {
    prompt.complete = function () {
        this.state.choices = this.options.suggest(this.input, this.state._choices);
        this.state.limit = undefined;
        this.index = Math.min(Math.max(this.visible.length - 1, 0), this.index);
        return this.render();
    };
    // Enquirer's own puts an older list back when it is done drawing. The board brings its own (stylePrompt).
    prompt.render = Object.getPrototypeOf(Object.getPrototypeOf(prompt)).render;
    prompt.append = function (char) {
        // Esc and a letter within half a second arrive as one key without a character: the letter counts.
        const { sequence } = this.state.keypress ?? {};
        const typed = char ?? (sequence?.length === 2 && sequence[0] === "\x1b" ? sequence[1] : undefined);
        // Another key without one (F5, Ctrl+G) types nothing.
        if (!typed || typed < " " || typed === "\x7f") return;
        const { cursor, input } = this.state;
        this.input = input.slice(0, cursor) + typed + input.slice(cursor);
        this.moveCursor(typed.length);
        return this.complete();
    };
    // Keys that came in right behind the Enter are for the next line.
    const later = [];
    const keypress = prompt.keypress;
    prompt.keypress = function (char, key) {
        if (!this.answered) return keypress.call(this, char, key);
        later.push(key?.sequence ?? char);
    };
    prompt.once("submit", () => later.length && stdin.unshift(later.join("")));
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
    const updateInfo = await updater.check();

    if (updateInfo?.error) {
        reply("update", `Couldn't check for updates: ${updateInfo.error}`, false);
        return;
    }
    if (!updateInfo || !updateInfo.updateAvailable) {
        reply("update", "You have the newest version.");
        return;
    }

    log.info(`Update available: v${updateInfo.latestVersion}`);
    // Keys typed before the question shows don't answer it.
    const stdin = board.keys();
    stdin?.read();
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
            let valueChosen = false;
            const enquirer = new Enquirer();
            const stdin = board.keys();

            historyIndex = -1;

            const { action } = await enquirer.prompt({
                name: "action",
                message: "Action",
                type: "autocomplete",
                stdin,
                initial: 0,
                limit: 15,
                choices: choices,
                suggest: function (input, choices) {
                    if (input.length === 0) return [choices[0]];
                    const str = input.toLowerCase();
                    const mustInclude = str.split(" ");
                    return choices.filter((ch) => {
                        const msg = (ch.message || "").toLowerCase();
                        const val = (ch.value || "").toLowerCase();

                        if (str.startsWith(val + " ")) return false;

                        for (const word of mustInclude) {
                            // Match if word is in either value or message
                            if (!msg.includes(word) && !val.includes(word)) return false;
                        }
                        return true;
                    });
                },
                // Custom submit logic to handle confirmation for cheats that need parameters
                onSubmit: async function (name, value, prompt) {
                    // Nothing typed, so nothing runs.
                    if (!this.input) return new Promise(function () {});
                    value = this.focused ? this.focused.value : this.input;
                    const choiceNeedsParam = this.focused?.needsParam === true;

                    // If parameter input needed and not yet given, re-render with the chosen value requiring a second Enter press
                    if (choiceNeedsParam && !valueChosen && this.focused) {
                        prompt.input = value;
                        prompt.state.cursor = value.length;
                        prompt.askValue = value;
                        prompt.render();
                        valueChosen = true;
                        return new Promise(function () {});
                    } else {
                        this.answered = true;
                        await this.addChoice({ name: value, value: value }, this.choices.length + 1);
                        return true;
                    }
                },
                onRun: async function () {
                    setActivePrompt(this);
                    followTyping(this, stdin ?? process.stdin);
                    board.stylePrompt(this);
                    const prompt = this;
                    this.on("keypress", (char, key) => {
                        // A raw console sends Ctrl+C as a key; it closes the injector, as it does during the start,
                        // once a save copy or setting on its way to disk is written.
                        if (key?.ctrl && key.name === "c") exitAfterWrites(130);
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

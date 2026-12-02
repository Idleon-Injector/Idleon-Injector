const { execFileSync, spawn } = require("child_process");
const { performUpdate } = require("./autoUpdater");
const { checkForUpdates } = require("./updateChecker");
const { createLogger } = require("./utils/logger");
const { startUpdating, stopUpdating } = require("./shutdown");
const { version } = require("../../package.json");

const log = createLogger("UpdateService");

/**
 * Close the current game target before handing off to the updater.
 * @param {Object} client - CDP client instance
 * @param {string} target - Configured injection target
 */
async function closeGameForUpdate(client, target) {
    if ((target || "steam").toLowerCase() === "web") {
        try {
            await Promise.race([client.Browser.close(), new Promise((resolve) => setTimeout(resolve, 3000))]);
        } catch {
            // Browser may already be closed
        }

        try {
            await client.close();
        } catch {
            // Ignore CDP disconnect errors
        }

        return;
    }

    try {
        await client.close();
    } catch {
        // Ignore CDP disconnect errors
    }

    try {
        if (process.platform === "win32") {
            execFileSync("taskkill", ["/IM", "LegendsOfIdleon.exe", "/F"], {
                stdio: "pipe",
            });
        } else {
            execFileSync("pkill", ["-f", "LegendsOfIdleon"], { stdio: "pipe" });
        }
    } catch {
        // Game may already be closed
    }
}

/**
 * Launch the prepared updater script in the background.
 * @param {{scriptPath: string}} preparedUpdate
 */
function launchPreparedUpdate(preparedUpdate) {
    if (process.platform === "win32") {
        spawn("cmd.exe", ["/c", preparedUpdate.scriptPath], { detached: true, stdio: "ignore" }).unref();
        return;
    }

    spawn("bash", [preparedUpdate.scriptPath], { detached: true, stdio: "ignore" }).unref();
}

/**
 * Close the game, launch the prepared updater, and exit the injector.
 * @param {Object} client - CDP client instance
 * @param {Object} options - Runtime options
 * @param {Object} options.injectorConfig - Injector configuration
 * @param {{scriptPath: string, updatedFileNames: string}} preparedUpdate
 */
async function applyPreparedUpdateAndExit(client, options, preparedUpdate) {
    log.info("Closing game...");
    await closeGameForUpdate(client, options.injectorConfig?.target || "steam");

    launchPreparedUpdate(preparedUpdate);

    log.info(`Update is ready for: ${preparedUpdate.updatedFileNames}`);
    log.info("Update will be applied after exit. Please start the application manually.");
    process.exit(0);
}

/** Own cached checks and preparation; callers choose when a prepared update may exit. */
function createUpdater({
    checkRelease = () => checkForUpdates(version),
    prepareRelease = performUpdate,
    applyPrepared = applyPreparedUpdateAndExit,
} = {}) {
    let cachedUpdateInfo = null;
    let updateCheckRequest = null;

    const check = (force = false) => {
        if (!force && cachedUpdateInfo) return cachedUpdateInfo;
        if (!force && updateCheckRequest) return updateCheckRequest;

        updateCheckRequest = checkRelease()
            .then((updateInfo) => {
                // A check that didn't reach GitHub says so, and isn't kept: the next check tries again.
                if (!updateInfo) return { updateAvailable: false, error: "GitHub didn't answer" };
                cachedUpdateInfo = updateInfo;
                return cachedUpdateInfo;
            })
            .finally(() => {
                updateCheckRequest = null;
            });

        return updateCheckRequest;
    };

    return {
        check,
        // An update closes the game itself and exits once the updater has started, so from the start of its download
        // the game closing doesn't end the injector early; if it fails before the hand-off, it does again (shutdown.js).
        async prepare() {
            startUpdating();
            let preparedUpdate = null;
            try {
                const updateInfo = await check();
                if (updateInfo?.updateAvailable) preparedUpdate = await prepareRelease(updateInfo);
                return preparedUpdate;
            } finally {
                if (!preparedUpdate) stopUpdating();
            }
        },
        applyPrepared,
        async prepareAndExit(client, options, updateInfo) {
            log.info("Preparing update...");
            startUpdating();
            try {
                await applyPrepared(client, options, await prepareRelease(updateInfo));
            } catch (error) {
                stopUpdating();
                throw error;
            }
        },
    };
}

module.exports = { createUpdater };

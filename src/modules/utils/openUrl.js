const childProcess = require("child_process");

// No shell: the URL is one argument, so nothing in it can run as a command.
const OPENERS = {
    win32: ["rundll32", ["url.dll,FileProtocolHandler"]],
    darwin: ["open", []],
};

/**
 * Open a URL in the default browser.
 * @param {string} url - The URL to open
 * @param {(error: Error|null) => void} callback - Called once the opener exits
 */
function openUrl(url, callback) {
    const [command, args] = OPENERS[process.platform] || ["xdg-open", []];
    childProcess.execFile(command, [...args, url], { windowsHide: true }, callback);
}

module.exports = { openUrl };

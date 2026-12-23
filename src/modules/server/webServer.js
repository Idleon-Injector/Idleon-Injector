/**
 * Web Server Module
 *
 * Creates and manages the built-in Node.js HTTP server for the Idleon Cheat Injector UI.
 * Handles static file serving, middleware configuration, and server startup.
 * Provides the foundation for the web-based cheat management interface.
 */

const http = require("http");
const net = require("net");
const path = require("path");
const { createHash } = require("crypto");
const fs = require("fs").promises;
const TinyRouter = require("./tinyRouter");
const { sendText } = require("./compress");
const { initWebSocket, closeWebSocket } = require("./wsServer");
const { setupPageRoutes } = require("./routes/pages");
const { createLogger } = require("../utils/logger");

const log = createLogger("WebServer");

const MIME_TYPES = {
    ".html": "text/html",
    ".js": "text/javascript",
    ".css": "text/css",
    ".json": "application/json",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".gif": "image/gif",
    ".svg": "image/svg+xml",
    ".woff2": "font/woff2",
};

const TEXT_FILES = [".html", ".js", ".css", ".json", ".svg"];

// The menu is about 300 files, so a phone waits for 300 answers at each open. The menu page is never kept by a browser
// and names its files under /v-<version>/, which a browser keeps for good: the version is made from what is in every
// file, so any changed one (an update, an edit while the injector runs) gives all of them new addresses. An old version's
// address answers 404, so a menu that stayed open never mixes in a newer file (ws.js reloads it).
let menuFiles = { version: null, hashes: new Map() };
const hashOf = (content) => createHash("sha256").update(content).digest("hex");
// What each file held at its last read, and its size and time then: only one that changed is read again. In the packaged
// injector every file has the program's own time, but there none can change while it runs.
const lastRead = new Map();

async function readMenuFiles(dir) {
    const hashes = new Map();
    const walk = async (folder) => {
        const names = await fs.readdir(folder);
        const readOne = async (name) => {
            const file = path.join(folder, name);
            const stats = await fs.stat(file);
            if (stats.isDirectory()) return walk(file);
            const stamp = `${stats.size} ${stats.mtimeMs}`;
            if (lastRead.get(file)?.stamp !== stamp)
                lastRead.set(file, { stamp, hash: hashOf(await fs.readFile(file)) });
            hashes.set(file, lastRead.get(file).hash);
        };
        // An editor's hidden files aren't the menu's, and one file that can't be read doesn't take the whole menu down.
        const own = names.filter((name) => !name.startsWith("."));
        await Promise.all(own.map((name) => readOne(name).catch(() => {})));
    };
    await walk(dir);
    const all = [...hashes].map(([file, hash]) => [path.relative(dir, file), hash]).sort();
    return { version: hashOf(JSON.stringify(all)).slice(0, 16), hashes };
}

/**
 * Serves static files from the specified directory
 * @param {Object} req - Request object
 * @param {Object} res - Response object
 * @param {string} staticDir - Directory to serve files from
 * @returns {Promise<boolean>} Whether the file was served
 */
async function serveStatic(req, res, staticDir) {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const [, asked, pathname] = /^(?:\/v-(\w+)(?=\/))?(.*)$/.exec(url.pathname);
    const isRootPath = pathname === "/" || pathname === "/index.html";
    let filePath = path.join(staticDir, isRootPath ? "entry/index.html" : pathname);
    if (!filePath.startsWith(staticDir + path.sep)) return false;

    try {
        const stats = await fs.stat(filePath);
        if (stats.isDirectory()) {
            filePath = path.join(filePath, "index.html");
        }

        const ext = path.extname(filePath).toLowerCase();
        let content = await fs.readFile(filePath);
        const headers = { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" };
        if ([".html", ".js", ".css"].includes(ext)) {
            headers["Cache-Control"] = "no-store";
        }
        if (isRootPath) {
            menuFiles = await readMenuFiles(staticDir);
            content = content.toString("utf8").replace(/(["'])\/(?=\w)/g, `$1/v-${menuFiles.version}/`);
        } else if (asked) {
            const isCurrent = () => asked === menuFiles.version && menuFiles.hashes.get(filePath) === hashOf(content);
            // Read again before a no: the injector may have started again with the same files, and not read them yet.
            if (!isCurrent()) {
                lastRead.delete(filePath); // an edit can keep a file's size and time
                menuFiles = await readMenuFiles(staticDir);
            }
            if (!isCurrent()) return false;
            // A browser with its cache off (the game's, cheatInjection.js) keeps nothing, and says so: told it may, it
            // still does the work for it, a tenth of a second for the whole menu.
            if (req.headers["cache-control"] !== "no-cache")
                headers["Cache-Control"] = "private, max-age=31536000, immutable";
        }
        for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
        if (TEXT_FILES.includes(ext)) sendText(req, res, content);
        else res.end(content);
        return true;
    } catch (error) {
        // Only a file that isn't there is a 404: an open menu takes that as an update (ws.js) and loads again.
        if (["ENOENT", "ENOTDIR"].includes(error.code)) return false;
        throw error;
    }
}

/**
 * Whether a request comes from this injector's own pages, or from a program on this computer (it sends no Origin).
 * The Host must be localhost or an IP address: any other name could be a website's name pointed at this computer.
 * @param {Object} req - Request object
 * @param {number} port - The port the server listens on
 * @returns {boolean}
 */
function isOwnRequest(req, port) {
    let host;
    try {
        host = new URL(`http://${req.headers.host}`);
    } catch {
        return false;
    }
    if (host.hostname !== "localhost" && !net.isIP(host.hostname.replace(/^\[|\]$/g, ""))) return false;
    if (Number(host.port || 80) !== port) return false;
    const { origin } = req.headers;
    if (origin !== undefined && origin !== host.origin) return false;
    // A picture or script on another site's page sends no Origin, but browsers say where a request comes from here
    // (older ones send nothing and rely on the checks above). The game's own page opens the menu page in its frame,
    // which counts as another site, so only that page may be opened from elsewhere.
    const site = req.headers["sec-fetch-site"];
    if (site === undefined || site === "same-origin" || site === "none") return true;
    return req.headers["sec-fetch-mode"] === "navigate" && ["/", "/index.html"].includes(req.url.split("?")[0]);
}

/**
 * Creates and configures the TinyRouter
 * @param {Object} config - Configuration object
 * @param {boolean} config.enableUI - Whether to enable the web UI
 * @returns {Object} TinyRouter instance
 */
function createWebServer(config) {
    const router = new TinyRouter();
    router.enableUI = config.enableUI;
    if (config.enableUI) setupPageRoutes(router, path.join(__dirname, "../../ui/pages"));

    log.debug(`Web UI ${config.enableUI ? "enabled" : "disabled"}`);

    return router;
}

/**
 * Starts the web server on the specified port
 * @param {Object} router - TinyRouter instance
 * @param {number} port - Port to listen on
 * @param {Object} [wsConfig] - Optional WebSocket configuration
 * @param {Object} [wsConfig.runtime] - CDP Runtime client for WebSocket
 * @param {string} [wsConfig.context] - Game context expression for WebSocket
 * @param {Object} [options]
 * @param {boolean} [options.lan] - Listen on every network, not only this computer
 * @returns {Promise<Object>} Server instance
 */
function startServer(router, port, wsConfig = null, { lan = false } = {}) {
    const staticDir = path.join(__dirname, "../../ui");
    // Read once ahead, so the first open doesn't wait for it; one that fails is read again then.
    if (router.enableUI) readMenuFiles(staticDir).catch(() => {});

    const server = http.createServer(async (req, res) => {
        try {
            if (!isOwnRequest(req, server.address().port)) {
                log.warn(`Refused a request from ${req.headers.origin || req.headers.host}`);
                res.statusCode = 403;
                return res.end("Forbidden");
            }
            // Only JSON writes: a form or a text post from another page would need no permission to send.
            const type = (req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
            if (req.method !== "GET" && req.method !== "HEAD" && type !== "application/json") {
                res.statusCode = 415;
                return res.end("Send JSON");
            }

            const handledByRouter = await router.handle(req, res);
            if (handledByRouter) return;

            if (router.enableUI) {
                const handledByStatic = await serveStatic(req, res, staticDir);
                if (handledByStatic) return;
            }

            res.statusCode = 404;
            res.end("Not Found");
        } catch (err) {
            log.error("Server error:", err);
            res.statusCode = 500;
            res.end("Internal Server Error");
        }
    });

    return new Promise((resolve, reject) => {
        server
            .listen(port, lan ? undefined : "127.0.0.1", () => {
                const actualPort = server.address().port;
                log.info(`Web UI: http://localhost:${actualPort}${lan ? " (open to your network)" : ""}`);

                // Initialize WebSocket server if config provided
                if (wsConfig && wsConfig.runtime && wsConfig.context) {
                    initWebSocket(server, wsConfig.runtime, wsConfig.context, (req) => isOwnRequest(req, actualPort));
                }

                // Browsers on Windows try localhost's IPv6 address (::1) first and only fall back to 127.0.0.1
                // after 300 ms, so answer there too. The network setting's address already covers ::1.
                if (lan) return resolve(server);
                const loopback6 = net.createServer((socket) => server.emit("connection", socket));
                // Closing the server stops both addresses at once, and its callback waits until both have drained.
                const loopback6Closed = new Promise((done) => loopback6.once("close", done));
                const close = server.close.bind(server);
                server.close = (callback) => {
                    loopback6.close();
                    return close((err) => loopback6Closed.then(() => callback?.(err)));
                };
                loopback6
                    .on("error", (err) => {
                        log.debug(`Not listening on ::1 (${err.code || err.message}), only 127.0.0.1`);
                        resolve(server);
                    })
                    .listen(actualPort, "::1", () => resolve(server));
            })
            .on("error", (err) => {
                log.error("Web server failed to start:", err);
                reject(err);
            });
    });
}

/**
 * Close the server now, dropping every open connection (the menu tabs' WebSockets too), so its port is free once this
 * resolves and open tabs reconnect to whatever listens there next.
 * @param {Object} server - from startServer
 * @returns {Promise<void>}
 */
function stopServer(server) {
    closeWebSocket();
    const closed = new Promise((resolve) => server.close(() => resolve()));
    server.closeAllConnections();
    return closed;
}

module.exports = {
    createWebServer,
    startServer,
    stopServer,
};

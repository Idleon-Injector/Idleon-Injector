const { createGameBridge } = require("../game/gameBridge");
const { createMonitor } = require("./monitor");
/**
 * WebSocket Server Module
 *
 * Manages WebSocket connections for real-time cheat state updates and value monitoring.
 * Provides broadcast functionality to push state changes to all connected UI clients.
 */

const { randomUUID } = require("crypto");
const { WebSocketServer } = require("ws");
const { createLogger } = require("../utils/logger");
const { cheatsOn } = require("../supportReport");
const board = require("../cli/board");

const log = createLogger("WebSocket");

/** @type {WebSocketServer|null} */
let wss = null;

/** Injected into the game with the cheats; the game's page connects with it, whatever its origin. */
const gameKey = randomUUID();

/** @type {Set<WebSocket>} */
const clients = new Set();

let gameBridge = null;
let monitors = null;
// Whether the account check (#411) last found a break in the save: the sidebar marks Support while it did.
let saveBroken = false;

/**
 * The game whose states go out. The start calls it too, for the console's lists when the menu is off or didn't start.
 * @param {Object} runtime - CDP Runtime client
 * @param {string} context - JavaScript expression for game context
 */
function connectGame(runtime, context) {
    gameBridge = runtime && context ? createGameBridge(runtime, context) : null;
}

/**
 * Initializes the WebSocket server attached to the HTTP server
 * @param {Object} httpServer - Node.js HTTP server instance
 * @param {Object} runtime - CDP Runtime client
 * @param {string} context - JavaScript expression for game context
 * @param {(req: Object) => boolean} isAllowed - Whether a connection's request may connect
 */
function initWebSocket(httpServer, runtime, context, isAllowed) {
    connectGame(runtime, context);
    monitors = createMonitor({
        gameBridge,
        sendState: (client, data) => {
            if (client.readyState === client.OPEN) {
                client.send(JSON.stringify({ type: "monitor-state", data }));
            }
        },
    });

    wss = new WebSocketServer({
        server: httpServer,
        verifyClient: ({ req }) => {
            if (isAllowed(req)) return true;
            // A target the parser can't read (`//[`) would throw out of the upgrade and stop the injector.
            const key = URL.canParse(req.url, "http://localhost")
                ? new URL(req.url, "http://localhost").searchParams.get("key")
                : null;
            if (key === gameKey) return true;
            log.warn(`Refused a WebSocket from ${req.headers.origin || req.headers.host}`);
            return false;
        },
    });

    wss.on("connection", (ws) => {
        clients.add(ws);
        ws.clientType = "ui";
        log.debug(`WS client connected (${clients.size} total)`);

        sendCheatStatesToClient(ws);
        monitors.sendState(ws);

        ws.on("message", async (message) => {
            try {
                const msg = JSON.parse(message.toString());
                await handleMessage(ws, msg);
            } catch (err) {
                log.error("Failed to handle WS message:", err.message);
            }
        });

        ws.on("close", () => {
            clients.delete(ws);
            void monitors.disconnect(ws);
            log.debug(`WS client disconnected (${clients.size} total)`);
        });

        ws.on("error", (err) => {
            log.error("WS client error:", err.message);
        });
    });

    log.debug("WebSocket server attached to HTTP server");
}

/**
 * Handles incoming WebSocket messages
 * @param {WebSocket} ws
 * @param {Object} msg
 */
async function handleMessage(ws, msg) {
    switch (msg.type) {
        case "identify":
            ws.clientType = msg.clientType;
            log.debug(`Client identified as: ${ws.clientType}`);
            if (msg.clientType === "game") {
                await broadcastCheatStates();
                monitors.reconnect();
                broadcastMonitorState();
            }
            break;

        case "monitor-update":
            monitors.update(msg);
            break;

        case "monitor-subscribe":
            await monitors.subscribe(ws, msg.path);
            break;

        case "monitor-unsubscribe":
            await monitors.unsubscribe(ws, msg.id, msg.path);
            break;
    }
}

/**
 * Fetches current cheat states from game context via CDP
 * @returns {Promise<Object|null>} Cheat states object, or null when the game didn't tell
 */
async function fetchCheatStates() {
    if (!gameBridge) {
        log.debug("Cannot fetch cheat states - context not ready");
        return null;
    }

    try {
        const statesResult = await gameBridge.callHelper("cheatStateList", [], true);

        if (statesResult.error) {
            log.error("Failed to fetch cheat states:", statesResult.error.text);
            return null;
        }

        return statesResult.value || {};
    } catch (err) {
        log.error("Failed to fetch cheat states:", err.message);
        return null;
    }
}

/**
 * Builds the cheat-states message. It also carries the game hooks that failed to install, so the UI
 * hears about them when it connects, when the game connects after setup, and after every cheat.
 * @param {Promise<Object|null>} asked - The states, when they are asked for already
 * @returns {Promise<string>}
 */
async function cheatStatesMessage(asked = fetchCheatStates()) {
    const [states, failures] = await Promise.all([asked, gameBridge?.callHelper("getHookFailures").catch(() => null)]);
    // null: unknown, for example before the cheats are injected or after the game closed.
    const hookFailures = failures && !failures.error ? failures.value : null;
    return JSON.stringify({
        type: "cheat-states",
        data: states ?? {},
        hookFailures,
        gameOpen: !!gameBridge,
        saveBroken,
    });
}

/**
 * The console window lists what is on (cli/board.js), split as the menu's Home splits it: the automations by the name
 * the menu shows (`label`, from defineAutomation), the cheats by their command. A cheat that only runs on
 * defineAutomation (Autoboss) has no label and stays a cheat; an "automation …" command without one goes by its last
 * word. It keeps its lists when the game didn't tell.
 * @param {Promise<Object|null>} asked - The cheat states
 */
async function showOnBoard(asked) {
    const [states, automations] = await Promise.all([
        asked,
        gameBridge?.callHelper("getAutomations").catch(() => null),
    ]);
    if (!states || !automations?.value) return;
    const running = automations.value.filter(
        ({ on, label, cheat }) => on && (label || cheat.startsWith("automation "))
    );
    const commands = new Set(running.map(({ cheat }) => cheat));
    const byName = (names) => names.sort((a, b) => a.localeCompare(b));
    board.setOn({
        cheats: byName(cheatsOn(states).filter((cheat) => !commands.has(cheat))),
        automations: byName(running.map(({ label, cheat }) => label || cheat.split(" ").pop())),
    });
}

/**
 * The account check's newest answer (routes/support.js): every UI hears it when it changes.
 * @param {boolean} broken
 * @returns {Promise<void>}
 */
function setSaveBroken(broken) {
    if (broken === saveBroken) return Promise.resolve();
    saveBroken = broken;
    return broadcastCheatStates();
}

/**
 * The game's connection closed: stop asking it for states and tell every UI that no cheat is on any more.
 * @returns {Promise<void>}
 */
function gameClosed() {
    gameBridge = null;
    return broadcastCheatStates();
}

/**
 * Sends cheat states to a specific client
 * @param {WebSocket} ws - WebSocket client
 */
async function sendCheatStatesToClient(ws) {
    const message = await cheatStatesMessage();

    if (ws.readyState === ws.OPEN) {
        ws.send(message);
    }
}

/**
 * Broadcasts current cheat states to all connected UI clients and the console window
 * Called after cheat execution to push updated state
 */
async function broadcastCheatStates() {
    const uiClients = Array.from(clients).filter((c) => c.clientType === "ui");
    if (uiClients.length === 0 && !board.on()) return;

    const states = fetchCheatStates();
    const shown = board.on() && showOnBoard(states);
    const message = uiClients.length && (await cheatStatesMessage(states));

    for (const client of uiClients) {
        if (client.readyState === client.OPEN) {
            client.send(message);
        }
    }

    await shown;
    log.debug(`Broadcasted states to ${uiClients.length} UI client(s)`);
}

let telling = false;
let switchedAgain = false;
/**
 * The game says an automation went on or off (src/cheats/core/automations.js), also from a button inside the game.
 * One broadcast at a time: switches while it waits for the game share the next one, so nothing piles up.
 */
async function automationSwitched() {
    switchedAgain = true;
    if (telling) return;
    telling = true;
    try {
        while (switchedAgain) {
            switchedAgain = false;
            await broadcastCheatStates();
        }
    } finally {
        telling = false;
    }
}

/**
 * Broadcasts monitor state to all UI clients (each gets only its own list).
 */
function broadcastMonitorState() {
    const uiClients = Array.from(clients).filter((c) => c.clientType === "ui");
    for (const client of uiClients) {
        monitors.sendState(client);
    }
}

/**
 * Gets the number of connected WebSocket clients
 * @returns {number} Number of connected clients
 */
function getConnectedClients() {
    return clients.size;
}

/**
 * Closes the WebSocket server and drops every connection at once: a tab that stopped answering can't hold it open.
 */
function closeWebSocket() {
    if (wss) {
        monitors.close();
        for (const client of clients) {
            client.terminate();
        }
        clients.clear();
        wss.close();
        wss = null;
        log.debug("Server closed");
    }
}

module.exports = {
    gameKey,
    connectGame,
    initWebSocket,
    broadcastCheatStates,
    automationSwitched,
    setSaveBroken,
    gameClosed,
    getConnectedClients,
    closeWebSocket,
};

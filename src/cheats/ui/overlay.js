/**
 * UI Module
 *
 * The menu over the game: where its button is (the strip, strip.js), its frame, and how it opens and closes. The Steam game
 * has a bar of its own at the top, in the outer page this runs in (the game itself is in a frame under it): the strip lies
 * in that bar, and the menu opens under it. The web game and full screen have none: the strip hangs from the top edge.
 */

import { cheatConfig, onCheatNews, webPort } from "../core/state.js";
import { BAR, STYLES } from "./overlayStyles.js";
import { barColours, createStrip } from "./strip.js";

// The menu (src/ui, App.js) posts these to the game page: it has started, or its Close was pressed.
const READY_MESSAGE = "idleon-injector:ready";
const CLOSE_MESSAGE = "idleon-injector:close";
// Something in the menu was pressed, or Escape: presses and keys there never reach this page.
const PRESSED_MESSAGE = "idleon-injector:pressed";
// The game page posts this to the frame each time it loads; a menu that started answers with READY_MESSAGE.
const PING_MESSAGE = "idleon-injector:ping";
// The game page posts this when the menu is closed, so its pages stop reading the game.
const CLOSED_MESSAGE = "idleon-injector:closed";
// With a command after it: the menu goes to that cheat (one that needs a value first).
const CHEAT_MESSAGE = "idleon-injector:cheat:";
// With "on:" or "off:" and a command after it: a pin switched that automation, and the menu does the rest of what its own
// switches do (whether it starts with the game, its things). It answers with the command and the reason when that fails.
const SWITCHED_MESSAGE = "idleon-injector:switched:";
const SWITCHED = /^idleon-injector:switched:(on|off):(.+)$/;
const SWITCH_FAILED_MESSAGE = /^idleon-injector:switch-failed:([^:]+):(.+)$/s;

// The icon set's close (src/ui/assets/icons.js).
const CROSS =
    `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" ` +
    `stroke-linecap="round" aria-hidden="true"><path d="M8.5 8.5l7 7M15.5 8.5l-7 7"/></svg>`;

// UI state
let uiContainer = null;
let uiIframe = null;
let toggleBtn = null;
let strip = null;
// What the menu is told once it has started.
let forMenu = [];
// The frame loaded, but no menu started in it.
let noMenu = false;

const tellClosed = () => uiIframe.contentWindow?.postMessage(CLOSED_MESSAGE, "*");

// The menu starts on its first opening (or the first automation a pin switches), not with the game: started at character
// select, its page would keep saying no character is in play.
const startMenu = () => {
    if (uiIframe.hasAttribute("src") && !noMenu) return;
    noMenu = false;
    uiContainer.classList.remove("is-loaded");
    uiIframe.src = `http://localhost:${webPort}`;
};
/** The menu didn't start (the injector is closed): what the pins wanted saved wasn't. The next press or opening tries again. */
const menuMissing = () => {
    noMenu = true;
    for (const message of forMenu) {
        const [, state, command] = message.match(SWITCHED) ?? [];
        if (command) strip?.sayFailed(command, `It's ${state} now, but couldn't be saved.`);
    }
    forMenu = [];
};

/** Opens the menu or lets it go. Closed, the frame is hidden, so its controls leave the game's tab order. */
function setOpen(open) {
    if (open) startMenu();
    uiContainer.classList.toggle("is-open", open);
    document.documentElement.classList.toggle("cheat-ui-open", open);
    toggleBtn.setAttribute("aria-expanded", String(open));
    strip?.closeTray();
    // Open, keys go to the menu; closed, they go to the game again (not the button, or Space would reopen it).
    if (open) return uiIframe.focus();
    uiIframe.blur();
    document.querySelector("#app iframe")?.focus(); // the Steam game is in a frame of its own
    tellClosed();
}

const isOpen = () => uiContainer.classList.contains("is-open");

const tellMenu = () => {
    if (!uiContainer.classList.contains("is-ready")) return;
    for (const message of forMenu) uiIframe.contentWindow.postMessage(message, "*");
    forMenu = [];
};
const openAt = (command) => {
    forMenu.push(CHEAT_MESSAGE + command);
    if (!isOpen()) setOpen(true);
    tellMenu();
};
/** A pin switched an automation: the menu, closed or not, does the rest (switchedOutside in its automation.js). */
const tellSwitched = (command, on) => {
    forMenu.push(`${SWITCHED_MESSAGE}${on ? "on" : "off"}:${command}`);
    startMenu();
    tellMenu();
};

/**
 * The game's top bar as the strip needs it: its height, where its title ends and its buttons start. Null when there is
 * none (the web game, full screen), and `false` when the Steam game has one this injector doesn't know.
 */
function readBar() {
    const bar = document.getElementById("menuBar");
    const title = bar?.querySelector(".menuHeader");
    const buttons = bar?.querySelector(".right");
    if (title && buttons && bar.offsetHeight >= 28) {
        const words = document.createRange();
        words.selectNodeContents(title);
        const style = Number(document.getElementById("menuBarBg")?.className.replace(/\D/g, "") || 0);
        const { right } = words.getBoundingClientRect();
        return { height: bar.offsetHeight, left: right, right: buttons.getBoundingClientRect().left, style };
    }
    // Only the Steam game's page has this; full screen keeps the window's X in a corner of its own.
    return document.querySelector("#app iframe") && !document.getElementById("menuBar2") ? false : null;
}

/** The game's bar in the player's colour, or its own; `style` is the game's number for its colour. The two it has now. */
function colourBar(style) {
    const root = document.documentElement;
    const colours = barColours(style);
    root.classList.toggle("cheat-ui-bar-colour", cheatConfig.barColor !== "game");
    root.style.setProperty("--cheat-bar-from", colours[0]);
    root.style.setProperty("--cheat-bar-base", colours[1]);
    return colours;
}

/** With the menu in the game off, only the bar's colour is left of all this. The web game has no bar to colour. */
export function keepBarColour() {
    const style = document.createElement("style");
    style.textContent = BAR;
    document.head.appendChild(style);
    const colour = () => colourBar(null);
    colour();
    onCheatNews(colour);
}

/** Puts the strip where it belongs now: in the bar, or hanging where there is none. False for a bar it doesn't know. */
function placeStrip() {
    const bar = readBar();
    if (bar === false) return false;
    const { clientWidth: width, clientHeight: height } = uiContainer;
    const root = document.documentElement;
    uiContainer.classList.toggle("is-in-bar", !!bar);
    root.classList.toggle("cheat-ui-in-bar", !!bar);
    uiContainer.style.setProperty("--bar", bar ? `${bar.height}px` : "");
    if (!bar) uiContainer.style.removeProperty("--bar");

    const colours = colourBar(bar ? bar.style : null);
    if (!bar) root.classList.remove("cheat-ui-bar-colour");

    const corner = document.getElementById("menuBar2")?.offsetWidth ?? 0;
    const at = strip.place({
        width,
        height,
        inBar: !!bar,
        top: bar ? bar.height : 28,
        left: bar ? bar.left : 0,
        right: bar ? bar.right : width - corner,
        colours,
    });
    // The menu's opening starts as wide as the strip: how far its sides are from the window's.
    const rest = width - at.left - at.width;
    uiContainer.style.setProperty("--from-left", `${at.left}px`);
    uiContainer.style.setProperty("--from-right", `${rest}px`);
    uiContainer.style.setProperty("--across", `${-at.left - rest}px`);
    return true;
}

const button = (id, className, html, onclick) => {
    const node = document.createElement("button");
    node.type = "button";
    if (id) node.id = id;
    node.className = className;
    node.innerHTML = html;
    node.onclick = onclick;
    return node;
};

/** The plain button, for a bar this injector doesn't know: never no way to the menu. */
function usePlainButton() {
    for (const part of [...uiContainer.children])
        if (/cheat-(strip|shelf|said|cloud)/.test(part.className)) part.remove();
    uiContainer.classList.remove("is-in-bar", "has-tray");
    document.documentElement.classList.remove("cheat-ui-in-bar", "cheat-ui-bar-colour");
    uiContainer.style.removeProperty("--bar");
    strip = null;
    toggleBtn = button("cheat-ui-toggle", "cheat-plain", "Cheats", () => setOpen(true));
    toggleBtn.setAttribute("aria-controls", uiIframe.id);
    toggleBtn.setAttribute("aria-expanded", String(isOpen()));
    uiContainer.append(toggleBtn);
}

const follow = () => {
    if (!strip) return;
    try {
        if (placeStrip()) return;
    } catch (error) {
        console.error("The strip in the game's bar failed:", error);
    }
    usePlainButton();
};

/**
 * Inject the web UI overlay into the game.
 * Creates a toggleable iframe overlay that loads the cheat UI.
 */
export function injectWebUI() {
    if (uiContainer) return;
    if (webPort === undefined || webPort === null) return keepBarColour();

    const style = document.createElement("style");
    style.id = "cheat-ui-style";
    style.textContent = STYLES;
    document.head.appendChild(style);

    uiContainer = document.createElement("div");
    uiContainer.id = "cheat-ui-container";

    uiIframe = document.createElement("iframe");
    uiIframe.id = "cheat-ui-frame";
    uiIframe.title = "Cheats";
    // Web, Chrome 142+: lets the frame reach localhost. The injector grants it at start; if that grant didn't take,
    // Chrome asks the player instead of blocking the menu without a word. Older browsers ignore the names.
    uiIframe.allow = "local-network-access; loopback-network";
    // Each load is a new page: the stand-in Close shows until it says it started. A page that failed to load (the
    // injector is down) never answers (#337).
    uiIframe.addEventListener("load", () => {
        uiContainer.classList.remove("is-ready");
        uiContainer.classList.toggle("is-loaded", uiIframe.hasAttribute("src"));
        uiIframe.contentWindow.postMessage(PING_MESSAGE, "*");
    });

    // What the frame is cut free with as it opens (overlayStyles.js), and what it says until the menu's page is there.
    const box = (className, id = "") => {
        const node = document.createElement("div");
        node.className = className;
        if (id) node.id = id;
        return node;
    };
    const under = box("cheat-under");
    const cuts = [1, 2, 3].map((n) => box("cheat-cut", `cheat-cut-${n}`));
    const wait = box("cheat-wait");
    wait.textContent = "Starting the menu";
    wait.addEventListener("animationend", menuMissing); // its 5 s after a load, which the menu's start ends
    cuts[2].append(wait, uiIframe);
    cuts[1].append(cuts[2]);
    cuts[0].append(cuts[1]);
    under.append(box("cheat-dim"), cuts[0]);
    // Something the menu brings into view (a found row, the focus) moves these too, as they are taller than the window:
    // the menu would stay 16 px up. Chromium 87 has no `overflow: clip`.
    under.addEventListener("scroll", ({ target }) => target.scrollTo(0, 0), true);

    const closeBtn = button("cheat-ui-close", "", `${CROSS}Close`, () => setOpen(false));
    uiContainer.append(under, closeBtn);
    document.body.appendChild(uiContainer);

    try {
        strip = createStrip(uiContainer, { toggleMenu: () => setOpen(!isOpen()), openAt, tellSwitched });
        toggleBtn = strip.button;
        toggleBtn.setAttribute("aria-controls", uiIframe.id);
        toggleBtn.setAttribute("aria-expanded", "false");
    } catch (error) {
        console.error("The strip in the game's bar failed:", error);
        return usePlainButton();
    }
    follow();
    if (!strip) return;
    new ResizeObserver(follow).observe(uiContainer);
    onCheatNews(follow);
    // Its font comes with the bar's own; the widths are measured again with it.
    document.fonts?.ready.then(follow);
    // The game swaps its bar for full screen, and recolours it by itself.
    const watch = new MutationObserver(follow);
    const app = document.getElementById("app");
    if (app) watch.observe(app, { childList: true, subtree: true });
    const colour = document.getElementById("menuBarBg");
    if (colour) watch.observe(colour, { attributes: true, attributeFilter: ["class"] });
}

/** The core passes the game page's messages here; only the menu's own frame is listened to. */
export function onMenuMessage(event) {
    if (!uiIframe || event.source !== uiIframe.contentWindow) return;
    if (event.data === READY_MESSAGE) {
        noMenu = false;
        uiContainer.classList.add("is-ready");
        if (!isOpen()) tellClosed(); // closed while it was still starting
        tellMenu();
    }
    const [, command, why] = String(event.data).match(SWITCH_FAILED_MESSAGE) ?? [];
    if (command) strip?.sayFailed(command, why);
    if (event.data === PRESSED_MESSAGE) strip?.closeTray();
    if (event.data === CLOSE_MESSAGE) setOpen(false);
}

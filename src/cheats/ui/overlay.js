/**
 * UI Module
 *
 * Contains:
 * - injectWebUI - In-game overlay injection
 */

import { webPort } from "../core/state.js";

// UI constants
const Z_INDEX_BASE = 1000000;
const SLIDE = "0.6s cubic-bezier(0.05, 0.7, 0.1, 1)";
// The menu (src/ui, App.js) posts these to the game page: it has started, or its Close was pressed.
const READY_MESSAGE = "idleon-injector:ready";
const CLOSE_MESSAGE = "idleon-injector:close";
// The game page posts this to the frame each time it loads; a menu that started answers with READY_MESSAGE.
const PING_MESSAGE = "idleon-injector:ping";

/*
 * In the menu's own colours (src/ui/styles/_variables.css): the menu button is a small ink tab hanging from the top of
 * the game (--c-panel, --c-border-strong); pointed at, it takes a quiet button's hover (--c-btn-hover,
 * --c-btn-edge-hover). The game page doesn't load Fira Sans, so the menu's font stack falls back to the system's sans.
 */
const FONT = `"Fira Sans", "Segoe UI", system-ui, -apple-system, sans-serif`;
const STYLES = `
#cheat-ui-container {
    position: fixed;
    inset: 0;
    z-index: ${Z_INDEX_BASE};
    pointer-events: none;
    overflow: hidden;
}
#cheat-ui-container iframe {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    border: 0;
    background: #08070e;
    pointer-events: auto;
    transform: translateY(-100%);
    visibility: hidden;
    transition: transform ${SLIDE}, visibility 0s linear 0.6s;
}
#cheat-ui-container.is-open iframe {
    transform: none;
    visibility: visible;
    transition: transform ${SLIDE};
}
/*
 * Once the menu is down it covers the whole window, so the game under it isn't drawn; it keeps running. Drawing both
 * took the Steam game from ~89 to ~40 fps with hitches (3.0.0). The game shows again as soon as the menu starts to go.
 */
html.cheat-ui-open body > :not(#cheat-ui-container) {
    visibility: hidden;
    transition: visibility 0s linear 0.6s;
}
#cheat-ui-container button {
    position: absolute;
    z-index: ${Z_INDEX_BASE + 2};
    display: flex;
    align-items: center;
    box-sizing: border-box;
    margin: 0;
    color: #e3e0f6;
    font: 600 14px/1 ${FONT};
    letter-spacing: 0.01em;
    text-transform: none;
    white-space: nowrap;
    cursor: pointer;
    user-select: none;
    pointer-events: auto;
    -webkit-app-region: no-drag;
    transition: background-color 150ms ease, border-color 150ms ease, color 150ms ease;
}
#cheat-ui-container button svg {
    flex: none;
    transition: transform 180ms ease, color 150ms ease;
}
#cheat-ui-container button:hover {
    border-color: #4a4480;
    background: #282546;
    color: #ffffff;
}
#cheat-ui-container button:focus {
    outline: none;
}
#cheat-ui-container button:focus-visible {
    outline: 2px solid #b0a7ff;
    outline-offset: 2px;
}
#cheat-ui-toggle {
    top: 0;
    left: 50%;
    gap: 5px;
    height: 32px;
    padding: 0 12px 0 16px;
    border: 1px solid #36325a;
    border-top: 0;
    border-radius: 0 0 12px 12px;
    background: #161526;
    box-shadow: 0 1px 0 rgba(0, 0, 0, 0.5), 0 10px 24px -10px rgba(0, 0, 0, 0.9);
    transform: translateX(-50%);
}
#cheat-ui-toggle svg {
    width: 16px;
    height: 16px;
    color: #aaa6c8;
}
#cheat-ui-toggle:hover svg {
    color: #ffffff;
    transform: translateY(1px);
}
#cheat-ui-container.is-open #cheat-ui-toggle {
    display: none;
}
/*
 * Close belongs to the menu, at the end of its search row. Until the menu says it has started (it didn't load: the
 * injector isn't running), this one stands in for it, in the same place and look, so the game is never stuck behind
 * the frame.
 */
#cheat-ui-close {
    top: 24px;
    right: 40px;
    gap: 6px;
    height: 44px;
    padding: 0 18px 0 13px;
    border: 1px solid #34305a;
    border-radius: 999px;
    background: #1d1b33;
    font-size: 15px;
}
#cheat-ui-close svg {
    width: 20px;
    height: 20px;
}
#cheat-ui-container:not(.is-open) #cheat-ui-close,
#cheat-ui-container.is-ready #cheat-ui-close {
    display: none;
}
@media (prefers-reduced-motion: reduce) {
    #cheat-ui-container iframe,
    #cheat-ui-container.is-open iframe,
    #cheat-ui-container button,
    #cheat-ui-container button svg,
    html.cheat-ui-open body > :not(#cheat-ui-container) {
        transition: none;
    }
}
`;

// The icon set's drawings (src/ui/assets/icons.js): the chevron pointing down (the menu comes down), and close.
const icon = (d) =>
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" ` +
    `stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const CHEVRON = icon("M7.5 10 10.6 13.1Q12 14.5 13.4 13.1L16.5 10");
const CROSS = icon("M8.5 8.5l7 7M15.5 8.5l-7 7");

// UI state
let uiContainer = null;
let uiIframe = null;
let toggleBtn = null;

/** Slide the menu down or away. Closed, the frame is hidden, so its controls leave the game's tab order. */
function setOpen(open) {
    // The menu starts on its first opening, not with the game: started at character select, its page would keep saying
    // no character is in play.
    if (open && !uiIframe.hasAttribute("src")) uiIframe.src = `http://localhost:${webPort}`;
    uiContainer.classList.toggle("is-open", open);
    document.documentElement.classList.toggle("cheat-ui-open", open);
    toggleBtn.setAttribute("aria-expanded", String(open));
    // Open, keys go to the menu; closed, focus comes back to the game page (not the button, or Space would reopen it).
    if (open) uiIframe.focus();
    else uiIframe.blur();
}

/**
 * Inject the web UI overlay into the game.
 * Creates a toggleable iframe overlay that loads the cheat UI.
 */
export function injectWebUI() {
    if (uiContainer || webPort === undefined || webPort === null) return;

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
        uiIframe.contentWindow.postMessage(PING_MESSAGE, "*");
    });

    toggleBtn = document.createElement("button");
    toggleBtn.id = "cheat-ui-toggle";
    toggleBtn.type = "button";
    toggleBtn.setAttribute("aria-controls", uiIframe.id);
    toggleBtn.setAttribute("aria-expanded", "false");
    toggleBtn.innerHTML = `Cheats${CHEVRON}`;
    toggleBtn.onclick = () => setOpen(true);

    const closeBtn = document.createElement("button");
    closeBtn.id = "cheat-ui-close";
    closeBtn.type = "button";
    closeBtn.innerHTML = `${CROSS}Close`;
    closeBtn.onclick = () => setOpen(false);

    uiContainer.append(uiIframe, toggleBtn, closeBtn);
    document.body.appendChild(uiContainer);
}

/** The core passes the game page's messages here; only the menu's own frame is listened to. */
export function onMenuMessage(event) {
    if (!uiIframe || event.source !== uiIframe.contentWindow) return;
    if (event.data === READY_MESSAGE) uiContainer.classList.add("is-ready");
    if (event.data === CLOSE_MESSAGE) setOpen(false);
}

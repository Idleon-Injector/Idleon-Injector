/**
 * The look of the strip in the game's top bar (strip.js) and of the menu coming out of it (overlay.js).
 *
 * The bar is the game's own; the strip lies in it like the window's buttons do, in its font. Everything stands on whole
 * points, or the small pictures would blur. The Steam game is Chromium 87.
 */

const Z_INDEX = 1000000;
// The menu comes down slowly enough to be followed, and goes a little faster.
const DOWN = "300ms cubic-bezier(0.3, 0.5, 0.12, 1)";
const UP = "260ms cubic-bezier(0.5, 0.05, 0.25, 1)";
const BAR_FONT = `NunitoLocal, "Segoe UI", system-ui, -apple-system, sans-serif`;
const MENU_FONT = `Geist, "Segoe UI", system-ui, -apple-system, sans-serif`;
const RAISED = "inset 0 1px 0 rgba(255, 255, 255, 0.3), 0 1px 2px rgba(0, 0, 0, 0.5)";

const MENU = `
#cheat-ui-container {
    position: fixed;
    inset: 0;
    z-index: ${Z_INDEX};
    pointer-events: none;
    overflow: hidden;
}
/*
 * The menu opens out of the strip. Three clear frames slide against each other: together they cut an opening that grows,
 * and what is in it stands still. Only transform moves, so the game's page isn't laid out again.
 */
.cheat-under {
    position: absolute;
    inset: var(--bar, 0) 0 0;
    overflow: hidden;
}
.cheat-dim {
    position: absolute;
    inset: 0;
    background: #050507;
    opacity: 0;
    transition: opacity 180ms linear;
}
.cheat-cut {
    position: absolute;
    inset: 0 0 -16px;
    overflow: hidden;
    border-radius: 0 0 16px 16px;
    visibility: hidden;
    transition: transform ${UP}, visibility 0s linear 260ms, border-radius 0s;
}
.cheat-cut .cheat-cut {
    bottom: 0;
}
#cheat-cut-1 {
    transform: translate(var(--from-left, 0), -100%);
}
#cheat-cut-2 {
    transform: translate(var(--across, 0), 0);
}
#cheat-cut-3 {
    border-radius: 0;
    background: #0b0b0c;
    transform: translate(var(--from-right, 0), 100%);
}
.is-open .cheat-dim {
    opacity: 0.38;
}
/* Down, the round corners lie below the window; without them there is no corner to cut on each of the menu's frames. */
#cheat-ui-container.is-open .cheat-cut {
    transform: none;
    visibility: visible;
    border-radius: 0;
    transition: transform ${DOWN}, visibility 0s, border-radius 0s linear 300ms;
}
.cheat-wait {
    position: absolute;
    top: 44%;
    left: 0;
    right: 0;
    color: #9a9aa3;
    font: 450 15px/1.35 ${MENU_FONT};
    text-align: center;
}
/* How long a loaded page may take to say it is the menu; overlay.js hears the end (menuMissing). */
.is-loaded .cheat-wait {
    animation: cheat-no-menu 5s;
}
@keyframes cheat-no-menu {
    to {
        opacity: 1;
    }
}
.is-ready .cheat-wait {
    display: none;
}
#cheat-ui-frame {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: calc(100% - 16px);
    border: 0;
    background: #0b0b0c;
    opacity: 0;
    pointer-events: auto;
    transition: opacity 120ms linear 60ms;
}
.is-open.is-loaded #cheat-ui-frame {
    opacity: 1;
    transition: opacity 110ms linear 40ms;
}
/*
 * Once the menu is down it covers the game, so the game under it isn't drawn; it keeps running. Drawing both took the
 * Steam game from ~89 to ~40 fps with hitches (3.0.0). The game shows again as soon as the menu starts to go. Its own bar
 * stays.
 */
html.cheat-ui-open:not(.cheat-ui-in-bar) body > :not(#cheat-ui-container),
html.cheat-ui-open.cheat-ui-in-bar #menuBar ~ * {
    visibility: hidden;
    transition: visibility 0s linear 300ms;
}
`;

const BUTTONS = `
#cheat-ui-container button {
    position: relative;
    flex: none;
    box-sizing: border-box;
    margin: 0;
    padding: 0;
    border: 0;
    background: none;
    color: #fff;
    text-transform: none;
    white-space: nowrap;
    cursor: pointer;
    user-select: none;
    pointer-events: auto;
}
#cheat-ui-container button:focus {
    outline: none;
}
/* An outline has square corners in Chromium 87. */
#cheat-ui-container button:focus-visible::after {
    content: "";
    position: absolute;
    inset: 0;
    border: 2px solid #d6d0ff;
    border-radius: inherit;
    pointer-events: none;
}
/*
 * Close belongs to the menu, at the end of its search row. Until the menu says it has started (it didn't load: the
 * injector isn't running), this one stands in for it, in the same place and look, so the game is never stuck behind
 * the frame. With the bar there, Cheats itself closes the menu.
 */
#cheat-ui-container #cheat-ui-close {
    position: absolute;
    top: calc(var(--bar, 0px) + 24px);
    right: 40px;
    display: none;
    align-items: center;
    gap: 6px;
    height: 46px;
    padding: 0 18px 0 13px;
    border-radius: 14px;
    background: #17171a;
    color: #f2f2f4;
    font: 550 15px/1 ${MENU_FONT};
}
#cheat-ui-container #cheat-ui-close:hover {
    background: #2a2a2e;
}
#cheat-ui-container.is-open:not(.is-ready):not(.is-in-bar) #cheat-ui-close {
    display: flex;
}
/* The plain button: a small dark tab at the top edge, for a bar this injector doesn't know. */
#cheat-ui-container .cheat-plain {
    position: absolute;
    top: 0;
    left: 50%;
    height: 32px;
    padding: 0 16px;
    border-radius: 0 0 12px 12px;
    background: #17171a;
    color: #f2f2f4;
    font: 550 14px/1 ${MENU_FONT};
    transform: translateX(-50%);
    -webkit-app-region: no-drag;
}
#cheat-ui-container .cheat-plain:hover {
    background: #2a2a2e;
}
#cheat-ui-container.is-open .cheat-plain {
    display: none;
}
`;

const STRIP = `
/* One strip, sunk into the bar and tinted by it; what is on is a raised key. */
.cheat-strip {
    position: absolute;
    top: calc((var(--bar, 0px) - 28px) / 2);
    left: 0;
    display: flex;
    align-items: center;
    box-sizing: border-box;
    height: 28px;
    padding: 0 2px;
    border-radius: 8px;
    background: rgba(6, 7, 14, 0.46);
    box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.55), inset 0 0 0 1px rgba(0, 0, 0, 0.28), 0 1px 0 rgba(255, 255, 255, 0.17);
    pointer-events: auto;
    -webkit-app-region: no-drag;
}
#cheat-ui-container .cheat-open {
    height: 24px;
    padding: 0 12px;
    border-radius: 6px;
    background: linear-gradient(rgba(255, 255, 255, 0.27), rgba(255, 255, 255, 0.13));
    box-shadow: ${RAISED};
    font: 600 14px/1 ${BAR_FONT};
    letter-spacing: 0.5px;
    text-shadow: 1px 1px 0 rgba(0, 0, 0, 0.75);
    transition: background-color 140ms ease;
}
.cheat-open span {
    display: inline-block;
    transform: translateY(1px);
}
.cheat-open .cheat-sign {
    display: none;
}
#cheat-ui-container .cheat-open:hover {
    background-color: rgba(255, 255, 255, 0.13);
}
#cheat-ui-container .cheat-open[aria-expanded="true"] {
    background: rgba(0, 0, 0, 0.3);
    box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.6);
}
.cheat-pins {
    display: flex;
}
#cheat-ui-container .cheat-pins .cheat-pin {
    margin-left: 3px;
    border-radius: 6px;
}
/* A press just above or below a key is meant for it. */
.cheat-strip button::before {
    content: "";
    position: absolute;
    inset: -4px 0;
}
.cheat-pic {
    position: relative;
    z-index: 0;
    display: block;
    flex: none;
    width: 28px;
    height: 24px;
    border-radius: 6px;
}
.cheat-pic canvas {
    position: absolute;
    top: -2px;
    left: 0;
    width: 28px;
    height: 28px;
    image-rendering: pixelated;
    transition: opacity 110ms linear;
}
.cheat-line {
    position: absolute;
    inset: 2px 4px;
    color: rgba(236, 238, 246, 0.6);
}
.cheat-line svg {
    display: block;
    width: 20px;
    height: 20px;
}
.cheat-on {
    opacity: 0;
}
[aria-pressed="true"] .cheat-on,
.is-done .cheat-on {
    opacity: 1;
}
[aria-pressed="true"] .cheat-line {
    color: #fff;
}
.cheat-play,
.cheat-tick {
    position: absolute;
    right: 0;
    bottom: 0;
}
.cheat-tick,
.is-done .cheat-play {
    opacity: 0;
}
.is-done .cheat-tick {
    animation: cheat-tick 1300ms linear;
}
@keyframes cheat-tick {
    0%,
    100% {
        opacity: 1;
    }
}
.cheat-pic::after {
    content: "";
    position: absolute;
    inset: 0;
    z-index: -1;
    border-radius: 6px;
    background: linear-gradient(rgba(222, 217, 255, 0.52), rgba(185, 175, 255, 0.3));
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.5), 0 1px 2px rgba(0, 0, 0, 0.5);
    opacity: 0;
    transition: opacity 110ms linear;
}
[aria-pressed="true"] .cheat-pic::after {
    opacity: 1;
}
.cheat-pins .cheat-pin:hover .cheat-pic {
    background: rgba(255, 255, 255, 0.1);
}
#cheat-ui-container .cheat-more {
    display: none;
    min-width: 34px;
    height: 24px;
    margin-left: 3px;
    padding: 2px 7px 0;
    border-radius: 6px;
    color: rgba(255, 255, 255, 0.62);
    font: 600 13.5px/1 ${BAR_FONT};
    letter-spacing: 0.3px;
    text-align: center;
    transition: color 140ms linear, background-color 0.2s;
}
#cheat-ui-container.has-more .cheat-more {
    display: block;
}
#cheat-ui-container .cheat-more:hover,
#cheat-ui-container.has-tray .cheat-more {
    background-color: rgba(221, 221, 221, 0.2);
    color: #fff;
}
#cheat-ui-container .cheat-more.is-on {
    background-image: linear-gradient(rgba(222, 217, 255, 0.4), rgba(185, 175, 255, 0.22));
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.4), 0 1px 2px rgba(0, 0, 0, 0.5);
    color: #fff;
    text-shadow: 1px 1px 0 rgba(0, 0, 0, 0.6);
}
`;

const BELOW = `
/* The rest of the pins, on a piece of the bar itself. Its room is wider than the tray, for the tray's shadow. */
.cheat-shelf {
    position: absolute;
    top: var(--bar, 28px);
    margin-left: -40px;
    padding: 0 40px 50px;
    overflow: hidden;
    visibility: hidden;
    transition: visibility 0s linear 140ms;
}
.has-tray .cheat-shelf {
    visibility: visible;
    transition-delay: 0s;
}
.cheat-tray {
    display: grid;
    grid-auto-flow: column;
    box-sizing: border-box;
    padding: 8px;
    overflow: auto;
    border-radius: 0 0 10px 10px;
    background: linear-gradient(80deg, var(--tone-start), var(--tone-end));
    box-shadow: inset 0 1px 0 rgba(0, 0, 0, 0.35), 0 0 0 1px rgba(0, 0, 0, 0.45), 0 12px 30px rgba(0, 0, 0, 0.5);
    pointer-events: auto;
    transform: translateY(calc(-100% - 8px));
    transition: transform 140ms cubic-bezier(0.5, 0, 0.7, 0.4);
}
.has-tray .cheat-tray {
    transform: none;
    transition: transform 190ms cubic-bezier(0.2, 0.7, 0.2, 1);
}
#cheat-ui-container .cheat-tray .cheat-pin {
    display: flex;
    align-items: center;
    gap: 9px;
    height: 34px;
    padding: 0 14px 0 5px;
    border-radius: 7px;
    color: rgba(255, 255, 255, 0.7);
    font: 600 13.5px/1 ${BAR_FONT};
    letter-spacing: 0.3px;
    transition: color 110ms linear, background-color 0.2s;
}
#cheat-ui-container .cheat-tray .cheat-pin:hover {
    background: rgba(221, 221, 221, 0.13);
}
#cheat-ui-container .cheat-tray [aria-pressed="true"],
#cheat-ui-container .cheat-tray .is-done {
    color: #fff;
}
.cheat-said {
    position: absolute;
    top: var(--bar, 28px);
    box-sizing: border-box;
    padding: 5px 10px 6px;
    border-radius: 0 0 7px 7px;
    background: var(--tone-end);
    box-shadow: 0 1px 0 rgba(0, 0, 0, 0.6), 0 4px 10px rgba(0, 0, 0, 0.35);
    color: #fff;
    font: 600 13px/1.2 ${BAR_FONT};
    letter-spacing: 0.3px;
    width: max-content;
    opacity: 0;
    transition: opacity 90ms linear;
}
.cheat-said.is-shown {
    opacity: 1;
}
.cheat-said small {
    margin-left: 8px;
    font-size: inherit;
    opacity: 0.62;
}
.cheat-said.is-lit small {
    color: #d6d0ff;
    opacity: 1;
}
.cheat-said.is-failed {
    color: #ffd9a1;
}
/* It came after the player went on: nothing will point it away, so it goes by itself. */
.cheat-said.is-late {
    animation: cheat-late 12s forwards;
}
@keyframes cheat-late {
    0%,
    96% {
        opacity: 1;
    }
    100% {
        opacity: 0;
    }
}
.cheat-said.is-beside {
    top: 0;
    display: flex;
    align-items: center;
    height: var(--bar);
    padding: 0;
    background: none;
    box-shadow: none;
    text-shadow: 1px 1px 0 rgba(0, 0, 0, 0.6);
    white-space: nowrap;
}
.cheat-cloud {
    position: absolute;
    top: 1px;
    display: none;
    align-items: center;
    gap: 7px;
    height: var(--bar, 0);
    color: rgba(255, 255, 255, 0.88);
    font: 600 13px/1 ${BAR_FONT};
    font-variant-numeric: tabular-nums;
    letter-spacing: 0.2px;
    white-space: nowrap;
    transition: opacity 120ms linear;
}
.no-cloud-save.is-in-bar .cheat-cloud {
    display: flex;
}
.cheat-said.is-shown.is-beside ~ .cheat-cloud {
    opacity: 0;
}
.cheat-sign {
    flex: none;
    width: 16px;
    height: 16px;
    color: #ffb454;
}
`;

const HANGING = `
/*
 * No bar (the web game, full screen): the same strip hangs from the top edge. At rest only Cheats is there; pointed at,
 * the pins come out beside it, and Cheats stays where it is. They wait a moment before they leave again, so a slip of the
 * mouse or the way into the tray doesn't lose them.
 */
#cheat-ui-container:not(.is-in-bar) .cheat-strip {
    top: 0;
    border-radius: 0;
    background: linear-gradient(rgba(6, 7, 14, 0.46), rgba(6, 7, 14, 0.46)), linear-gradient(80deg, var(--from), var(--base));
    box-shadow: none;
    clip-path: inset(0 calc(100% - var(--rest)) 0 0 round 0 0 8px 8px);
    transition: clip-path 160ms cubic-bezier(0.3, 0.6, 0.2, 1) 400ms, opacity 90ms linear;
}
#cheat-ui-container.is-right:not(.is-in-bar) .cheat-strip {
    flex-direction: row-reverse;
    clip-path: inset(0 0 0 calc(100% - var(--rest)) round 0 0 8px 8px);
}
#cheat-ui-container.is-right:not(.is-in-bar) .cheat-pins .cheat-pin,
#cheat-ui-container.is-right:not(.is-in-bar) .cheat-more {
    margin-right: 3px;
    margin-left: 0;
}
#cheat-ui-container:not(.is-in-bar) .cheat-strip:hover,
#cheat-ui-container:not(.is-in-bar) .cheat-strip:focus-within,
#cheat-ui-container.has-tray:not(.is-in-bar) .cheat-strip {
    clip-path: inset(0 0 0 0 round 0 0 8px 8px);
    transition-delay: 0s;
}
/* A mouse only passing by, along the top edge or to the game's own X, doesn't bring them out. */
#cheat-ui-container:not(.is-in-bar):not(.has-tray) .cheat-strip:hover:not(:focus-within) {
    transition-delay: 160ms, 0s;
}
.no-cloud-save:not(.is-in-bar) .cheat-open .cheat-sign {
    display: inline-block;
    margin: 0 -5px 0 5px;
    vertical-align: -3px;
}
/* The menu covers it and has a Close of its own. Hidden, not only clear: its buttons take presses and Tab by themselves. */
#cheat-ui-container.is-open:not(.is-in-bar) .cheat-strip {
    visibility: hidden;
}
`;

export const BAR = `
/* The game's own bar in the player's colour. */
html.cheat-ui-bar-colour #menuBarBg {
    background-color: var(--cheat-bar-base) !important;
    transition: none;
}
html.cheat-ui-bar-colour #menuBarGradient0 {
    background: linear-gradient(80deg, var(--cheat-bar-from), transparent) !important;
    opacity: 1 !important;
    transition: none;
}
html.cheat-ui-bar-colour #menuBarGradient1 {
    opacity: 0 !important;
    transition: none;
}
`;

const CALM = `
@media (prefers-reduced-motion: reduce) {
    #cheat-ui-container *,
    html.cheat-ui-open body > *,
    html.cheat-ui-open #menuBar ~ * {
        transition: none !important;
    }
}
`;

export const STYLES = [MENU, BUTTONS, STRIP, BELOW, HANGING, BAR, CALM].join("");

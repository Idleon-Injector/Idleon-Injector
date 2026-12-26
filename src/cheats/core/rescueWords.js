/**
 * What the player reads while the crash rescue works (src/modules/game/crashRescue.js says when): a game without its
 * pictures is a black window, and a player who closes it loses what isn't saved yet.
 *
 * It fills the window, over the menu too, but not over the Steam game's own bar. While the game can't be seen, presses
 * stop here instead of hitting it blindly; keys go on to the game, and nothing here takes the focus.
 *
 * The town's puppy and the menu's font are fetched while all is well (prepareRescue): later every canvas is empty, and
 * the menu's server may be out of reach. Without the puppy the words stand alone.
 */
import { setupDone } from "./state.js";
import { atSelect, inPlay } from "./freezeGuard.js";
import { drawGamePictures } from "../helpers/gamePictures.js";

const STAY = "Don't close the game";
const SOON = "It restarts by itself in a moment.";
const RESTARTED_MS = 7000;
const PREPARE_MS = 5000; // how often it looks whether the game has started
const FONT = "Cheats Geist"; // a name of its own: the strip has a font already

// The first line, the second, and which of the three parts (save, restart, back) is under way; none without the bar.
const WORDS = {
    saving: [STAY, "Something broke. Saving your progress…", 0],
    restarting: [STAY, `Something broke. ${SOON}`, 1],
    saved: [STAY, `Saved. ${SOON}`, 1],
    internet: [STAY, "No internet. It restarts once you're saved.", 0],
    later: [STAY, "It can't save yet. It restarts once you're saved.", 0],
    stopped: ["Please restart the game", "Close it and start the injector again."],
    restarted: ["The game crashed and was restarted.", ""],
};

const STYLE = `
#cheat-rescue {
    --scale: 6;
    position: fixed;
    inset: 0;
    z-index: 1000001;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    place-items: center;
    padding: 24px;
    box-sizing: border-box;
    background: radial-gradient(90% 80% at 22% 0, rgba(211, 138, 83, 0.2), rgba(211, 138, 83, 0) 70%), #0b0b0c;
    color: #f2f2f4;
    font: 450 18px/1.45 "${FONT}", "Segoe UI", system-ui, -apple-system, sans-serif;
    font-synthesis: none;
    cursor: default;
    user-select: none;
}
#cheat-rescue[hidden] {
    display: none;
}
.cheat-rescue-scene {
    display: grid;
    grid-template-columns: auto minmax(0, 490px);
    gap: 28px 44px;
    align-items: center;
}
.cheat-rescue-scene > :only-child {
    grid-column: 1 / -1;
    width: 424px;
    max-width: 100%;
}
.cheat-rescue-scene img {
    display: block;
    width: calc(var(--dog) * var(--scale) * 1px);
    image-rendering: pixelated;
}
#cheat-rescue strong {
    display: block;
    font-size: 44px;
    font-weight: 650;
    line-height: 1.1;
    letter-spacing: -0.03em;
}
#cheat-rescue p {
    margin: 14px 0 0;
    color: #b4b4bc;
}
.cheat-rescue-steps {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 6px;
    width: 424px;
    max-width: 100%;
    margin-top: 30px;
}
.cheat-rescue-steps i {
    height: 4px;
    border-radius: 2px;
    background: rgba(255, 255, 255, 0.1);
}
.cheat-rescue-steps .is-done {
    background: #b9afff;
}
.cheat-rescue-steps .is-now {
    background: #b9afff;
    opacity: 0.5;
    animation: cheat-rescue-now 1.8s ease-in-out infinite;
}
/* Back from a crash: a note over the game, which can be pressed through it. */
#cheat-rescue.is-note {
    --scale: 2;
    padding: 16px;
    background: none;
    pointer-events: none;
}
.is-note .cheat-rescue-scene {
    grid-template-columns: auto auto;
    justify-content: center;
    gap: 20px;
    box-sizing: border-box;
    width: 490px;
    max-width: 100%;
    min-height: 88px;
    padding: 14px 20px;
    border-radius: 16px;
    background: #17171a;
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45);
}
.is-note .cheat-rescue-scene > :only-child {
    width: auto;
}
#cheat-rescue.is-note strong {
    font-size: 21px;
    font-weight: 600;
    line-height: 1.3;
    letter-spacing: -0.015em;
}
#cheat-rescue p:empty,
.cheat-rescue-steps[hidden] {
    display: none;
}
@keyframes cheat-rescue-now {
    50% {
        opacity: 0.16;
    }
}
@media (max-width: 640px) {
    #cheat-rescue:not(.is-note) .cheat-rescue-scene {
        grid-template-columns: minmax(0, 1fr);
        width: 100%;
        max-width: 424px;
    }
    #cheat-rescue:not(.is-note) strong {
        font-size: 34px;
    }
    /* Its room stays, or the puppy over the words would move. */
    #cheat-rescue:not(.is-note) .cheat-rescue-steps[hidden] {
        display: grid;
        visibility: hidden;
    }
}
@media (max-height: 440px) {
    #cheat-rescue:not(.is-note) {
        --scale: 3;
    }
}
@media (prefers-reduced-motion: reduce) {
    .cheat-rescue-steps .is-now {
        animation: none;
    }
}
`;

let geist = null; // the menu's font as base64, until it is loaded
let dog = null; // an <img> with its bytes in it: no canvas, so it outlives the graphics process
let fontAsked = false;

/** The puppy as it stands in its town, without the clear room around it; null if the game has none. */
function dogPicture() {
    const strip = drawGamePictures("town", ["Doggy"])?.strip;
    if (!strip) return null;
    const { width, height } = strip;
    const { data } = strip.getContext("2d").getImageData(0, 0, width, height);
    let [left, top, right, bottom] = [width, height, -1, -1];
    for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++)
            if (data[(y * width + x) * 4 + 3]) {
                left = Math.min(left, x);
                right = Math.max(right, x);
                top = Math.min(top, y);
                bottom = y;
            }
    if (right < 0) return null; // empty: the game lost it already
    const cut = document.createElement("canvas");
    cut.width = right - left + 1;
    cut.height = bottom - top + 1;
    cut.getContext("2d").drawImage(strip, -left, -top);
    const picture = document.createElement("img");
    picture.alt = "";
    picture.src = cut.toDataURL("image/png");
    picture.style.setProperty("--dog", cut.width);
    return picture;
}

function getReady() {
    try {
        dog ??= dogPicture();
    } catch (error) {
        console.debug("The rescue's words stand alone:", error);
    }
    if (fontAsked || !geist) return;
    fontAsked = true;
    const bytes = Uint8Array.from(atob(geist), (letter) => letter.charCodeAt(0));
    geist = null;
    new FontFace(FONT, bytes, { weight: "100 900" }).load().then(
        (font) => document.fonts.add(font),
        (error) => console.debug("The rescue's font failed:", error)
    );
}
/**
 * Fetches the picture and the font once the game has started and the browser has a moment.
 * @param {string} font - base64, built in (rollup.config.mjs), as the page can't always reach the menu's server
 */
export function prepareRescue(font) {
    geist = font;
    const wait = () => setTimeout(() => (setupDone ? requestIdleCallback(getReady) : wait()), PREPARE_MS);
    wait();
}

let node = null;
let away; // the timer that ends "restarted"

function build() {
    const make = (name, className = "") => Object.assign(document.createElement(name), { className });
    const style = make("style");
    style.textContent = STYLE;
    document.head.append(style);
    const scene = make("div", "cheat-rescue-scene");
    const words = make("div");
    words.setAttribute("role", "status");
    words.append(make("strong"), make("p"));
    const side = make("div");
    const steps = make("div", "cheat-rescue-steps");
    steps.append(make("i"), make("i"), make("i"));
    side.append(words, steps);
    scene.append(...(dog ? [dog] : []), side);
    // A press would take the keys away from the game.
    const whole = make("div");
    whole.id = "cheat-rescue";
    for (const press of ["pointerdown", "mousedown", "touchstart", "wheel", "contextmenu"])
        whole.addEventListener(press, (event) => event.preventDefault(), { passive: false });
    whole.append(scene);
    document.body.append(whole);
    return { whole, words, steps };
}

/**
 * Shows one of WORDS, or takes the message away without a trace ("").
 * @param {string} state
 * @returns {boolean} whether it was shown: "restarted" waits until character select is up
 */
export function rescueWords(state) {
    if (!state) {
        if (node) node.whole.hidden = true;
        return false;
    }
    if (state === "restarted" && !(setupDone && (atSelect() || inPlay()))) return false;
    // At character select nothing is being saved.
    const [first, second, now] = WORDS[state === "saving" && atSelect() ? "restarting" : state];
    if (!node) {
        getReady(); // it may come sooner than prepareRescue
        node = build();
    }
    const { whole, words, steps } = node;
    clearTimeout(away);
    whole.hidden = false;
    whole.className = state === "restarted" ? "is-note" : "";
    whole.style.top = `${document.getElementById("menuBar")?.offsetHeight ?? 0}px`;
    steps.hidden = now === undefined;
    [...steps.children].forEach((step, i) => (step.className = i < now ? "is-done" : i === now ? "is-now" : ""));
    // A screen reader reads a change in a status it already knows, so the words come a moment after the status.
    setTimeout(() => {
        const [strong, p] = words.children;
        strong.textContent = first;
        p.textContent = second;
    }, 50);
    if (state === "restarted") away = setTimeout(rescueWords, RESTARTED_MS, "");
    return true;
}

/**
 * The strip in the game's top bar: Cheats, which opens the menu, and the pinned cheats beside it as their small game
 * pictures, on or off at a press. What doesn't fit, or is more than the player wants there, is behind "+N" in a tray
 * under it. Where there is no bar (the web game, full screen) it hangs from the top edge: only Cheats at rest, the pins
 * when it's pointed at.
 *
 * Everything here waits to be told: a press, the window's size, a cheat that changed (onCheatNews, through overlay.js), the game's own count of
 * a cloud save's age. Nothing looks again by itself, so the strip costs the game nothing while nothing changes.
 */

import { getcheatStateList } from "../api/stateAccessors.js";
import { onCloudSaveTrouble } from "../core/cloudSave.js";
import { gameContext } from "../core/globals.js";
import { cheats, runCheat } from "../core/registration.js";
import { cheatConfig, pinnedCheats } from "../core/state.js";
import { drawGamePictures } from "../helpers/gamePictures.js";
import { pinPicture } from "./pinPicture.js";
import { LINES, PINS } from "./stripPins.js";

// Points: a pin with the gap after it, the free room kept beside the strip, and beside the window buttons.
const PIN = 31;
const FREE = 24;
const BESIDE_TITLE = 5;
const BESIDE_BUTTONS = 12;
// As many pins as look good in the bar: in a small window, and from a wider one on.
const FEW = { below: 1120, pins: 7 };
const MANY = 12;
// Room kept for the cloud save line: its shortest words, or only its sign in a small window and beside as many pins as
// the player asked for.
const LINE_ROOM = { below: 800, sign: 40, words: 125 };
const TRAY_ROW = 34;
const TRAY_COLUMN = 190;

/** The bar's colours, from its left end to its right one; "game" leaves the game's own. */
const COLOURS = {
    black: ["#303038", "#141417"],
    lavender: ["#574d8c", "#262338"],
    red: ["#8c3040", "#2e1b21"],
    brown: ["#80593a", "#2d221c"],
    blue: ["#2f5596", "#1a2338"],
};
// The game's three, by its own number for them (the class of #menuBarBg).
const GAME_COLOURS = [
    ["#673c7a", "#262231"],
    ["#4c647c", "#222a31"],
    ["#223128", "#223128"],
];

// Why no cloud save gets through (core/cloudSave.js), in the words of the menu's Home.
const NO_SAVE_BECAUSE = {
    internet: "Check your internet.",
    cheat: `"${PINS.cloudz?.[0]}" is on.`,
    account: "Another account signed in.",
    refused: "The server refused it.",
};

const svg = (inner, more = "") =>
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" ` +
    `stroke-linejoin="round" aria-hidden="true" ${more}>${inner}</svg>`;
const WARNING = svg(
    `<path d="M12 5.5v8.6" stroke-width="2.8"/><circle cx="12" cy="18.4" r="1.75" fill="currentColor" stroke="none"/>`,
    `class="cheat-sign"`
);

/** A little sign in the bar's own drawing: white pixels with a hard black edge. */
const sign = (name, rows) => {
    const cells = rows.flatMap((row, y) => [...row].map((dot, x) => dot === "#" && [x + 1, y + 1]).filter(Boolean));
    const [width, height] = [rows[0].length + 2, rows.length + 2];
    const draw = (dots) => dots.map(([x, y, side = 1]) => `M${x} ${y}h${side}v${side}h-${side}z`).join("");
    return (
        `<svg class="cheat-${name}" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" ` +
        `shape-rendering="crispEdges" aria-hidden="true"><path fill="#0c0c10" d="${draw(cells.map(([x, y]) => [x - 1, y - 1, 3]))}"/>` +
        `<path fill="#fff" d="${draw(cells)}"/></svg>`
    );
};
const PLAY = sign("play", ["#..", "##.", "###", "##.", "#.."]);
const TICK = sign("tick", [".....#", "#...##", "##.##.", ".###..", "..#..."]);

const element = (tag, className, html = "") => {
    const node = document.createElement(tag);
    node.className = className;
    node.innerHTML = html;
    if (tag === "button") node.type = "button";
    return node;
};
const rgb = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));

/** What a cheat is called, how it looks and whether the menu has to ask for more first. */
const faceOf = (command) => {
    const [name = command, picture = "", line = "Cheats", flags = "", box] = PINS[command] ?? [];
    return { name, picture, line, asks: flags.includes("?"), whole: flags.includes("1"), box };
};
const isToggle = (command) => !!cheats[command]?.toggle;
export const isOn = (command) => {
    const words = command.split(" ");
    const name = words.pop();
    const parent = words.reduce((state, word) => state?.[word], getcheatStateList());
    // A cheat with subcheats keeps its own flag beside them, as "<name>s".
    return parent?.[typeof parent?.[name] === "object" ? `${name}s` : name] === true;
};
/** What a cheat that ran once had to say, "" for nothing but that it's done. */
export const answerOf = (message) => {
    if (message === "Done") return "";
    try {
        return JSON.parse(message)?.message ?? message; // the Sushi commands answer as data
    } catch {
        return message;
    }
};

const typedNumber = (typed) => (/^\d+$/.test(String(typed ?? "").trim()) ? Number(typed) : null);
/**
 * How many of `count` pins stand in the strip: as many as the player typed, or as look good in a window this wide, and
 * never more than `free` points beside Cheats hold. Null where not even "+N" has room: only Cheats then.
 */
export const pinsShown = (count, typed, width, free) => {
    const number = typedNumber(typed);
    const own = number ?? (width < FEW.below ? FEW.pins : MANY);
    const fits = (shown) => {
        const rest = count - shown;
        return (shown && 1) + shown * PIN + (rest ? 3 + 30 + 8 * String(rest).length : 0) <= free;
    };
    // One more than looks good stands in for its own "+1".
    if (count <= own + (number === null) && fits(count)) return count;
    let shown = Math.min(own, count);
    while (shown > 0 && !fits(shown)) shown--;
    return fits(shown) ? shown : null;
};

/** Whether an element is under the pointer, or holds the keyboard's focus. */
const inUse = (node) => node.matches(":hover") || node.contains(document.activeElement);

/**
 * @param {HTMLElement} container - The overlay's element; the strip's parts go in it
 * @param {{ toggleMenu: () => void, openAt: (command: string) => void, tellSwitched: (command: string, on: boolean) => void }} menu
 * @returns {{ button: HTMLElement, place: (room: object) => { left: number, width: number }, closeTray: () => void,
 *   sayFailed: (command: string, why: string) => void }}
 */
export function createStrip(container, { toggleMenu, openAt, tellSwitched }) {
    const strip = element("div", "cheat-strip");
    const open = element("button", "cheat-open", `<span>Cheats</span>${WARNING}`);
    const row = element("div", "cheat-pins");
    const more = element("button", "cheat-more");
    const shelf = element("div", "cheat-shelf");
    const tray = element("div", "cheat-tray");
    const said = element("div", "cheat-said");
    const cloud = element("div", "cheat-cloud", `${WARNING}<span></span>`);
    open.id = "cheat-ui-toggle";
    said.setAttribute("role", "status");
    tray.id = "cheat-ui-tray";
    more.setAttribute("aria-controls", tray.id);
    strip.append(open, row, more);
    shelf.append(tray);
    container.append(shelf, strip, said, cloud);

    // Where the strip stands (`place`), the pins it was last drawn with, and the cloud save's trouble.
    let room = null;
    let drawn = "";
    let trouble = null;
    // Pins still without their picture (the game hadn't loaded it yet), drawn again when the strip is next used.
    let waiting = [];

    /* ---------- pictures ---------- */
    const draw = (pin) => {
        const { picture, box, whole } = faceOf(pin.dataset.cheat);
        const [kind, name] = picture.split(":");
        if (!name) return true; // it has none: its line icon stays
        let art;
        try {
            const game = drawGamePictures(kind, [name]);
            const place = game?.strip && game.pictures[0];
            art = place && pinPicture(game.strip, box ?? [0, 0, place.width, place.height], whole, room.density);
        } catch {
            return true; // a picture the browser won't let be read: its line icon stays, and so does the strip
        }
        if (!art) return false;
        art.on.className = "cheat-on";
        art.off.className = "cheat-off";
        const seat = pin.querySelector(".cheat-pic");
        seat.querySelector(".cheat-line")?.remove();
        seat.prepend(art.off, art.on);
        return true;
    };
    const drawWaiting = () => (waiting = waiting.filter((pin) => pin.isConnected && !draw(pin)));

    const pinOf = (command, inTray) => {
        const { name, line } = faceOf(command);
        const pin = element(
            "button",
            "cheat-pin",
            `<span class="cheat-pic"><span class="cheat-line">${svg(LINES[line] ?? LINES.Cheats)}</span>` +
                `${isToggle(command) ? "" : PLAY + TICK}</span>`
        );
        if (inTray) pin.append(name);
        else pin.setAttribute("aria-label", name);
        pin.dataset.cheat = command;
        waiting.push(pin);
        return pin;
    };

    /* ---------- what is on ---------- */
    const pins = () => container.querySelectorAll(".cheat-pin");
    const paint = () => {
        let some = false;
        for (const pin of pins()) {
            if (!isToggle(pin.dataset.cheat)) continue;
            const on = isOn(pin.dataset.cheat);
            pin.setAttribute("aria-pressed", String(on));
            if (on && shelf.contains(pin)) some = true;
        }
        more.classList.toggle("is-on", some);
    };

    /* ---------- the name of what is pointed at, or how a press went ---------- */
    let named = null;
    const hideName = () => {
        named = null;
        said.classList.remove("is-shown", "is-late");
    };
    const say = (at, text, state = "", kind = "") => {
        named = at;
        said.textContent = text;
        if (state) said.append(element("small", "", state));
        said.className = `cheat-said is-shown ${kind}`;
        said.style.maxWidth = `${Math.min(460, room.width - 12)}px`;
        // With the tray open, the bar beside the strip has the name, if it has the room; else it hangs under the pin.
        const free = room.place === "left" ? room.right - room.end - 2 * BESIDE_BUTTONS : room.start - room.left - FREE;
        const beside = room.inBar && container.matches(".has-tray") && said.offsetWidth <= free;
        said.classList.toggle("is-beside", beside);
        const pin = at.getBoundingClientRect();
        const width = said.offsetWidth;
        let left = pin.left + pin.width / 2 - width / 2;
        if (beside) left = room.place === "left" ? room.end + BESIDE_BUTTONS : room.start - width - BESIDE_BUTTONS;
        said.style.left = `${Math.round(Math.max(4, Math.min(room.width - width - 4, left)))}px`;
    };
    const showName = (pin) => {
        const command = pin.dataset.cheat;
        const on = isOn(command);
        const { name, asks } = faceOf(command);
        let state = on ? "On" : "Off";
        if (!isToggle(command)) state = pin.matches(".is-done") ? "Done" : "Runs once";
        if (asks && !on) state = "Opens the menu";
        say(pin, name, state, state === "On" || state === "Done" ? "is-lit" : "");
    };

    /* ---------- pressing ---------- */
    const press = (pin) => {
        const command = pin.dataset.cheat;
        const toggle = isToggle(command);
        const next = toggle ? !isOn(command) : undefined;
        if (faceOf(command).asks && next !== false) {
            closeTray();
            hideName();
            return openAt(command);
        }
        const { ok, message } = runCheat(command, gameContext, next);
        // The injector hears the game's console (src/modules/game/cheatInjection.js) and tells every open menu.
        console.log("[Cheats] pressed", command, next);
        if (!ok) return say(pin, message, "", "is-failed");
        if (command.startsWith("automation ")) tellSwitched(command, next);
        if (!toggle) pin.classList.add("is-done"); // until its tick has faded
        const answer = toggle ? "" : answerOf(message);
        if (answer) say(pin, answer, "", "is-answer");
        else showName(pin);
    };

    /** What went wrong after a press, at its pin (the "+N" for one in a closed tray); it fades unless pointed at. */
    const sayFailed = (command, why) => {
        const pin = [...pins()].find(({ dataset }) => dataset.cheat === command);
        const at = shelf.contains(pin) && !container.matches(".has-tray") ? more : (pin ?? open);
        hideName();
        void said.offsetWidth; // or its 12 s would go on from an earlier failure's
        say(at, why, "", `is-failed${pin && inUse(pin) ? "" : " is-late"}`);
    };

    /* ---------- the tray ---------- */
    // The game under the bar is a page of its own, whose presses and keys this one doesn't hear.
    const gamePages = () => {
        const pages = [document];
        for (const frame of document.querySelectorAll("#app iframe"))
            if (frame.contentDocument) pages.push(frame.contentDocument);
        return pages;
    };
    const pressedElsewhere = ({ target }) => {
        if (!strip.contains(target) && !shelf.contains(target)) closeTray();
    };
    const escape = (event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation(); // the game closes its own windows with it
        const byKeyboard = shelf.contains(document.activeElement);
        closeTray();
        if (byKeyboard) more.focus();
    };
    const setTray = (shown) => {
        if (container.matches(".has-tray") === shown) return;
        container.classList.toggle("has-tray", shown);
        more.setAttribute("aria-expanded", String(shown));
        hideName();
        for (const page of gamePages()) {
            const listen = page[shown ? "addEventListener" : "removeEventListener"].bind(page);
            listen("pointerdown", pressedElsewhere, true);
            listen("keydown", escape, true);
        }
        if (shown) drawWaiting();
    };
    const closeTray = () => setTray(false);

    /* ---------- drawing and placing ---------- */
    /** The pins for the strip and for the tray, for the room there is. */
    const share = (all, free) => {
        const shown = pinsShown(all.length, cheatConfig.barPins, room.width, free - open.offsetWidth - 4);
        return shown === null ? [[], []] : [all.slice(0, shown), all.slice(shown)];
    };

    const setTone = () => {
        const [from, base] = room.colours;
        const metal = (at) => {
            const part = Math.min(1, Math.max(0, at / room.width));
            const own = rgb(from).map((value, i) => (value + (rgb(base)[i] - value) * part) * 0.94 + 233 * 0.06);
            const light = own.reduce((sum, value, i) => sum + [0.213, 0.715, 0.072][i] * (value / 255) ** 2.2, 0);
            const dim = Math.min(1, (0.115 / light) ** 0.455); // never brighter than white words can stand
            return `rgb(${own.map((value) => Math.round(value * dim))})`;
        };
        const start = shelf.offsetLeft + 40;
        container.style.setProperty("--from", from);
        container.style.setProperty("--base", base);
        container.style.setProperty("--tone-start", metal(start));
        container.style.setProperty("--tone-end", metal(start + tray.offsetWidth));
    };

    const showCloud = () => {
        const { minutes, why } = trouble ?? {};
        const time = minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h`;
        const short = `No cloud save for ${time}`;
        const full = NO_SAVE_BECAUSE[why] ? `${short}. ${NO_SAVE_BECAUSE[why]}` : short;
        container.classList.toggle("no-cloud-save", !!trouble);
        open.dataset.trouble = trouble ? full : "";
        if (!trouble || !room.inBar) return;
        const right = room.place === "right" ? room.start - 18 : room.right - 16;
        const left = room.place === "right" ? room.left + FREE : room.end + FREE;
        cloud.style.right = `${room.width - right}px`;
        // Its words as far as they fit; its sign always, and the menu's Home says the rest.
        for (const words of [full, short, "No cloud save", ""]) {
            cloud.lastChild.textContent = words;
            if (right - cloud.offsetWidth >= left) break;
        }
        // In a window with no room even for the sign, only the menu says it.
        cloud.style.visibility = right - cloud.offsetWidth >= left - FREE ? "" : "hidden";
    };

    const place = (next = room) => {
        const { width, left, right, inBar } = next;
        const kept = room && { density: room.density, inBar: room.inBar };
        room = { ...next, density: devicePixelRatio || 1 };
        room.place = ["left", "right"].includes(cheatConfig.barPlace) ? cheatConfig.barPlace : "middle";
        const onlySign = width < LINE_ROOM.below || typedNumber(cheatConfig.barPins) !== null;
        const lineRoom = inBar ? (onlySign ? LINE_ROOM.sign : LINE_ROOM.words) + 16 : 0;
        const alone = open.offsetWidth + 4; // the strip with nothing but Cheats

        // The widest the strip may be where it stands, free of the title, the window buttons and the cloud save line.
        const [from, to] = inBar ? [left + FREE, right - lineRoom - FREE] : [8, right - 8];
        let free = right - lineRoom - FREE - (left + BESIDE_TITLE);
        if (room.place === "middle")
            free = inBar ? 2 * Math.min(width / 2 - from, to - width / 2) : to - (width - alone) / 2;
        if (room.place === "right") free = right - BESIDE_BUTTONS - lineRoom - from;

        // The same order as Home's Pinned: A to Z by command.
        const all = [...pinnedCheats].sort((a, b) => a.localeCompare(b));
        const [shown, rest] = share(all, free);
        const key = JSON.stringify([shown, rest, room.density]);
        if (key !== drawn) {
            drawn = key;
            closeTray();
            hideName();
            waiting = [];
            row.replaceChildren(...shown.map((command) => pinOf(command, false)));
            drawWaiting();
            tray.replaceChildren(...rest.map((command) => pinOf(command, true)));
            container.classList.toggle("has-more", rest.length > 0);
            more.textContent = `+${rest.length}`;
            more.setAttribute("aria-label", `${rest.length} more pinned cheat${rest.length === 1 ? "" : "s"}`);
        }
        if (kept && kept.inBar !== inBar) closeTray();

        // Whole points, and an even width, so the middle of the strip is the middle of the bar.
        open.style.width = more.style.width = "";
        const ownWidth = Math.ceil(open.getBoundingClientRect().width);
        open.style.width = `${ownWidth}px`;
        if (rest.length) more.style.width = `${Math.ceil(more.getBoundingClientRect().width)}px`;
        if (strip.offsetWidth % 2) open.style.width = `${ownWidth + 1}px`;
        const wide = strip.offsetWidth;
        const hangs = !inBar && alone;
        let start = Math.floor((width - (hangs || wide)) / 2);
        if (room.place === "left") start = inBar ? Math.round(left) + BESIDE_TITLE : BESIDE_BUTTONS;
        if (room.place === "right") start = Math.round(right) - BESIDE_BUTTONS - wide;
        // A window too small for its place: as near as the title and the buttons let it.
        const last = Math.round(right) - wide - (inBar && room.place === "middle" ? lineRoom : 4);
        start = Math.max(inBar ? Math.round(left) + BESIDE_TITLE : 0, Math.min(start, last));
        room.start = start;
        room.end = start + wide;
        strip.style.left = `${start}px`;
        container.style.setProperty("--rest", `${alone}px`);
        container.classList.toggle("is-right", room.place === "right");

        const most = Math.max(1, Math.floor((width - 28) / TRAY_COLUMN));
        const tall = Math.max(1, Math.floor((next.height - room.top - TRAY_ROW) / TRAY_ROW));
        let columns = rest.length > 14 ? 3 : rest.length > 4 ? 2 : 1;
        columns = Math.min(most, Math.max(columns, Math.ceil(rest.length / tall)));
        tray.style.gridTemplateRows = `repeat(${Math.ceil(rest.length / columns)}, ${TRAY_ROW}px)`;
        tray.style.gridAutoColumns = columns > 1 ? "1fr" : "auto";
        tray.style.maxHeight = `${tall * TRAY_ROW + 16}px`;
        const trayLeft = room.place === "right" ? room.end - tray.offsetWidth : start;
        shelf.style.left = `${Math.max(6, Math.min(trayLeft, width - tray.offsetWidth - 6))}px`;
        setTone();
        showCloud();
        paint();
        return { left: hangs && room.place === "right" ? room.end - alone : start, width: hangs || wide };
    };

    /* ---------- what it hears ---------- */
    open.onclick = () => {
        hideName();
        toggleMenu();
    };
    more.onclick = () => setTray(!container.matches(".has-tray"));
    for (const part of [strip, shelf]) {
        // A press keeps the keyboard in the game, or its Space would press the pin again. (Tab still gets here.)
        part.addEventListener("mousedown", (event) => event.preventDefault());
        // Enter held down presses once.
        part.addEventListener("keydown", (event) => event.key === "Enter" && event.repeat && event.preventDefault());
        part.addEventListener("click", (event) => {
            const pin = event.target.closest(".cheat-pin");
            if (pin) press(pin);
        });
        // The tick of a cheat that ran once fades by itself; then the pin is as it was.
        part.addEventListener("animationend", (event) => {
            const pin = event.target.closest(".cheat-pin");
            if (!pin) return;
            pin.classList.remove("is-done");
            if (named === pin && !said.matches(".is-answer")) showName(pin);
        });
    }
    const point = ({ target }) => {
        if (waiting.length) drawWaiting();
        if (named?.contains(target) && said.matches(".is-late")) return said.classList.remove("is-late"); // it stays now
        const pin = target.closest(".cheat-pin");
        if (pin) return void (named !== pin && showName(pin));
        if (!room.inBar && open.dataset.trouble && open.contains(target)) return say(open, open.dataset.trouble);
        hideName();
    };
    said.addEventListener("animationend", hideName);
    strip.addEventListener("pointerover", point);
    strip.addEventListener("focusin", point);
    strip.addEventListener("pointerleave", hideName);
    strip.addEventListener("focusout", () => !inUse(strip) && hideName());
    onCloudSaveTrouble((now) => {
        trouble = now;
        if (room) place();
    });

    return { button: open, place, closeTray, sayFailed };
}

/** The bar's two colours for the player's pick; `style` is the game's own number for its colour. */
export const barColours = (style) =>
    (cheatConfig.barColor === "game" ? GAME_COLOURS[style] : COLOURS[cheatConfig.barColor]) ?? COLOURS.black;

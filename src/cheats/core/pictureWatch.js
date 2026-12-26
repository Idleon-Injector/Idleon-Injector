/**
 * Whether the game's pictures are gone for good, for the server's crash rescue (src/modules/game/crashRescue.js).
 *
 * The game keeps its cut pictures in canvases on the graphics card. When the browser's graphics process dies (the PC out
 * of memory, a driver restart), each one comes back empty while the game runs on: it draws nothing, 60 times a second.
 * Many of them exist nowhere else, so only loading the game again brings them back.
 */
import { gameContext } from "./globals.js";
import { setupDone } from "./state.js";
import { minimized } from "./fpsLimit.js";
import { atSelect, inPlay } from "./freezeGuard.js";

const SAMPLE = 8;
const SIDE = 16; // a picture is looked at this small

const canvas = () => {
    const made = document.createElement("canvas");
    made.width = made.height = SIDE;
    return made;
};
const painted = () => {
    const made = canvas();
    made.getContext("2d").fillRect(0, 0, SIDE, SIDE);
    return made;
};

let reader;
function hasInk(picture) {
    reader ??= canvas().getContext("2d", { willReadFrequently: true });
    reader.clearRect(0, 0, SIDE, SIDE);
    reader.drawImage(picture, 0, 0, picture.width, picture.height, 0, 0, SIDE, SIDE);
    return reader.getImageData(0, 0, SIDE, SIDE).data.some((value, i) => i % 4 === 3 && value);
}

/** Up to SAMPLE of the game's cut pictures that have something in them. */
function gamePictures() {
    const found = [];
    for (const { animations } of Object.values(gameContext["com.stencyl.Data"]?.get().resources?.map?.h ?? {}))
        for (const { frames } of Object.values(animations?.h ?? {}))
            for (const frame of frames ?? []) {
                // One that quick start (quickStart.js) hasn't cut yet stays uncut: reading it would cut it.
                const cut = frame && Object.getOwnPropertyDescriptor(frame, "image")?.value?.buffer?.__srcCanvas;
                if (cut?.width && cut.height && hasInk(cut) && found.push(cut) === SAMPLE) return found;
            }
    return found;
}

let own; // painted once, never again
let sample = [];

/**
 * True only if our own canvas and every sampled picture of the game, all seen with something in them before, are empty,
 * while a canvas painted now still shows what was painted. Only with a character in play or at character select, and the game in sight.
 */
export function picturesLost() {
    if (!setupDone) return false;
    own ??= painted();
    if (hasInk(own)) {
        if (sample.length < SAMPLE) sample = gamePictures();
        return false;
    }
    if (!sample.length || document.hidden || minimized() || !(inPlay() || atSelect())) return false;
    return hasInk(painted()) && !sample.some(hasInk);
}

/**
 * Quick start: the game starts in about half the time, on about a third of the memory.
 *
 * At its start the game unpacks everything it could ever need: every song, and every frame of every animation as a
 * picture of its own (15,000 of them). Three changes, all made just before it starts loading:
 *
 * - Songs load when they're first played. Short sounds still load at the start, so none comes late.
 * - A picture goes to the browser as text it reads right away, not as a file of its own to open first.
 * - A frame is cut out of its sheet when its picture is first used. Until then a stand-in of the same size takes its
 *   place, which is all most of the game's code asks of a frame.
 *
 * The game's start is never at risk: everything the changes rely on is checked first, and when one thing is missing
 * or different (a game update), none of them is made. A single picture or sound that is different goes the game's own
 * way.
 */
import { cheatConfig } from "./state.js";
import { defineHook, game } from "./hooks.js";

// The songs, and the two sounds outside the music folder that are as long as one.
const LONG_SOUND = /\/music\/|\/sound-73[67]\./;

const told = new Set();
function stepAside(what, ...why) {
    if (!told.has(what)) console.error(`Quick start: ${what}`, ...why);
    told.add(what);
}

/** The game's classes the changes use, or null when a part of them isn't there. */
function parts() {
    const found = {
        AudioBuffer: game["lime.media.AudioBuffer"],
        Future: game["lime.app.Future"],
        Http: game["lime._internal.backend.html5.HTML5HTTPRequest"],
        CanvasUtil: game["lime._internal.graphics.ImageCanvasUtil"],
        BitmapData: game["openfl.display.BitmapData"],
        Rectangle: game["openfl.geom.Rectangle"],
        Assets: game["openfl.utils.Assets"],
        Engine: game["com.stencyl.Engine"],
        Animation: game["com.stencyl.models.actor.Animation"],
    };
    const used = [
        found.AudioBuffer?.loadFromFiles,
        found.AudioBuffer?.fromFiles,
        found.Future?.withValue,
        found.Http?.loadImage,
        found.Http?.loadImageFromBytes,
        found.CanvasUtil?.convertToCanvas,
        found.BitmapData,
        found.Rectangle,
        found.Assets?.getBitmapData,
        found.Engine,
        found.Animation?.prototype?.loadGraphics,
    ];
    return used.every((part) => part) ? found : null;
}

function songsWhenPlayed({ AudioBuffer, Future }) {
    const loadFromFiles = AudioBuffer.loadFromFiles;
    AudioBuffer.loadFromFiles = function (paths) {
        const buffer = LONG_SOUND.test(paths?.[0]) ? AudioBuffer.fromFiles(paths) : null;
        const sound = buffer?.__srcHowl;
        if (sound?._state !== "unloaded" || !sound.load || !sound.play) return loadFromFiles.call(this, paths);
        const play = sound.play;
        // The sound keeps a play that comes before it's loaded, and starts then.
        sound.play = function (...args) {
            if (this._state === "unloaded") this.load();
            return play.apply(this, args);
        };
        return Future.withValue(buffer);
    };
}

function base64(bytes) {
    if (bytes.toBase64) return bytes.toBase64(); // not in Steam's Chromium 87
    let text = "";
    for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
    return btoa(text);
}

function picturesFromText({ Http }) {
    const loadImageFromBytes = Http.loadImageFromBytes;
    Http.loadImageFromBytes = function (bytes, type) {
        // Not by its class: the Steam game runs in a frame, with a Uint8Array of its own.
        if (!ArrayBuffer.isView(bytes?.b) || !bytes.b.subarray) return loadImageFromBytes.call(this, bytes, type);
        return Http.loadImage(`data:${type};base64,${base64(bytes.b)}`);
    };
}

/** A frame of this size without a picture; `cut` makes the picture when it's first asked for. */
function standIn({ BitmapData, Rectangle }, width, height, cut) {
    const frame = new BitmapData(0, 0, true, 0); // the game makes no picture for an empty one
    frame.width = frame.__textureWidth = width;
    frame.height = frame.__textureHeight = height;
    frame.rect = new Rectangle(0, 0, width, height);
    frame.readable = frame.__isValid = true;
    const keep = (value) =>
        Object.defineProperty(frame, "image", { value, writable: true, configurable: true, enumerable: true });
    Object.defineProperty(frame, "image", {
        configurable: true,
        enumerable: true,
        get() {
            const image = cut();
            keep(image);
            return image;
        },
        set: keep,
    });
    return frame;
}

/** Whether a stand-in still looks as the game's own frame does, apart from its picture. */
function standsIn(all) {
    const look = (frame) =>
        JSON.stringify(
            Object.keys(frame)
                .filter((key) => key !== "image")
                .sort()
                .map((key) => [key, frame[key]])
        );
    const own = new all.BitmapData(3, 2, true, 0);
    return !!own.image && look(own) === look(standIn(all, 3, 2, () => null));
}

function framesWhenUsed(all) {
    const { Animation, Assets, BitmapData, CanvasUtil, Engine } = all;
    const loadGraphics = Animation.prototype.loadGraphics;
    Animation.prototype.loadGraphics = function () {
        if (this.graphicsLoaded || !(this.frameCount > 1)) return loadGraphics.call(this);
        const width = (this.frameWidth * Engine.SCALE) | 0;
        const height = (this.frameHeight * Engine.SCALE) | 0;
        const { framesAcross, parent, animID } = this;
        let sheet;
        // As the game's own copy does it, but without turning the whole sheet into a canvas first.
        const cut = (i) => {
            const path = `assets/graphics/${Engine.IMG_BASE}/sprite-${parent.ID}-${animID}.png`;
            sheet = sheet ?? Assets.getBitmapData(path, false).image.buffer;
            const { image } = new BitmapData(width, height, true, 0);
            CanvasUtil.convertToCanvas(image, true);
            const x = (i % framesAcross) * width;
            const y = Math.floor(i / framesAcross) * height;
            const from = sheet.__srcImage ?? sheet.__srcCanvas;
            image.buffer.__srcContext.drawImage(from, x, y, width, height, 0, 0, width, height);
            image.dirty = true;
            image.version++;
            return image;
        };
        // The game's own cutting, on a copy: this animation may have been unloaded since.
        const gamesOwn = (i) => {
            const copy = Object.assign(Object.create(Animation.prototype), this, { graphicsLoaded: false, frames: [] });
            loadGraphics.call(copy);
            return copy.frames[i].image;
        };
        this.frames = Array.from({ length: this.frameCount }, (_, i) =>
            standIn(all, width, height, () => {
                try {
                    return cut(i);
                } catch (error) {
                    stepAside("a picture was cut the game's own way.", error);
                    return gamesOwn(i);
                }
            })
        );
        this.graphicsLoaded = true;
    };
}

/** Makes all three changes, or none. */
function start() {
    if (!cheatConfig.quickStart) return;
    const all = parts();
    if (!all || !standsIn(all)) {
        stepAside("this version of the game loads in another way, so it loads as it always did.");
        return;
    }
    songsWhenPlayed(all);
    picturesFromText(all);
    framesWhenUsed(all);
}

// Around: the changes must be there before the game loads its first file. All its classes are by then.
defineHook({ id: "quickStart", early: "lime.utils.Preloader", method: "load", around: true }, (callOriginal) => {
    try {
        start();
    } catch (error) {
        stepAside("it failed, so the game loads as it always did.", error);
    }
    return callOriginal();
});

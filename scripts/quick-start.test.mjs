// The quicker start against a copy of the game's own loading code: songs and animation frames wait until they're used,
// everything the game sees stays the same, and a game that changed loads as it always did.
import assert from "node:assert/strict";
import { test } from "node:test";
import vm from "node:vm";
import { importRepo, loadGame } from "./known-bugs/index.mjs";

const { state } = await loadGame({ ready: false });
const { cheatConfig } = state;
const errors = [];
console.error = (...args) => errors.push(args.join(" "));

let made; // what this start did: canvases made, sounds loaded, pictures' addresses

const canvas = () => ({ kind: "canvas", drawn: [] });

// A picture as the game keeps it: the file's own image, or a canvas with a context.
class ImageBuffer {}
class Rectangle {
    constructor(x, y, width, height) {
        Object.assign(this, { x, y, width, height });
    }
}

/** The game's classes as far as loading goes (N.js v146). `change` is what a game update could do to them. */
function gameClasses(change = () => {}) {
    made = { canvases: 0, sheets: 0, sounds: [], urls: [] };
    class Howl {
        constructor(src) {
            Object.assign(this, { src, _state: "unloaded", _queue: [], _sounds: [], plays: 0, heard: [] });
            Object.assign(this, { _webAudio: true, _html5: false });
        }
        on(event, listener) {
            if (event === "loaderror") this.heard.push(listener);
        }
        load() {
            made.sounds.push(this.src[0]);
            this._state = "loading";
            if (!made.offline) this._state = "loaded";
            else {
                // Without a connection it tries once more as a plain audio element, then says so and stays as it is.
                Object.assign(this, { _webAudio: false, _html5: true, _sounds: ["broken"] });
                queueMicrotask(() => this.heard.forEach((listener) => listener.call(this, null, 2)));
            }
        }
        play(id) {
            assert.notEqual(this._state, "unloaded", "a sound that never loads would never be heard");
            if (this._state === "loaded") this.plays++;
            else this._queue.push("play");
            return id ?? 7;
        }
        stop() {}
    }
    class Future {
        static withValue(value) {
            return Object.assign(new Future(), { isComplete: true, value });
        }
    }
    class AudioBuffer {
        static fromFiles(paths) {
            return Object.assign(new AudioBuffer(), { __srcHowl: new Howl(paths) });
        }
        static loadFromFiles(paths) {
            const buffer = AudioBuffer.fromFiles(paths);
            buffer.__srcHowl.load();
            return Future.withValue(buffer);
        }
    }
    const Http = {
        loadImage: (url) => (made.urls.push(url), Future.withValue(url)),
        loadImageFromBytes: () => (made.urls.push("blob:"), Future.withValue("blob:")),
    };
    class BitmapData {
        constructor(width, height, transparent) {
            Object.assign(this, { width, height, transparent, rect: new Rectangle(0, 0, width, height) });
            this.__textureWidth = width;
            this.__textureHeight = height;
            if (width > 0 && height > 0) {
                made.canvases++;
                this.image = { buffer: new ImageBuffer(), version: 0 };
                this.readable = this.__isValid = true;
            }
        }
        dispose() {
            this.image = null;
            this.readable = false;
        }
        copyPixels(from, x, y) {
            ImageCanvasUtil.convertToCanvas(this.image, true);
            this.image.buffer.__srcContext.drawImage(from.image.buffer.__srcImage, x, y);
        }
    }
    const ImageCanvasUtil = {
        convertToCanvas(image) {
            image.buffer.__srcCanvas ??= canvas();
            image.buffer.__srcContext ??= {
                drawImage: (...args) => image.buffer.__srcCanvas.drawn.push(args),
            };
        },
    };
    const Assets = {
        gone: false,
        getBitmapData(path) {
            if (Assets.gone) return null;
            made.sheets++;
            const sheet = new BitmapData(0, 0);
            sheet.image = { buffer: { __srcImage: path } };
            return sheet;
        },
    };
    class Animation {
        constructor(frameCount) {
            Object.assign(this, { parent: { ID: 12 }, animID: 3, frameCount, framesAcross: 2, graphicsLoaded: false });
            Object.assign(this, {
                frameWidth: 10,
                frameHeight: 20,
                frames: Array(frameCount).fill(Animation.UNLOADED),
            });
        }
        loadGraphics() {
            if (this.graphicsLoaded) return;
            const sheet = Assets.getBitmapData(`assets/graphics/1x/sprite-${this.parent.ID}-${this.animID}.png`);
            if (!sheet) this.frames = Array(this.frameCount).fill(Animation.UNLOADED);
            else if (this.frameCount === 1) this.frames[0] = sheet;
            else
                for (let i = 0; i < this.frameCount; i++) {
                    this.frames[i] = new BitmapData(10, 20, true);
                    this.frames[i].copyPixels(sheet, (i % 2) * 10, Math.floor(i / 2) * 20);
                }
            this.graphicsLoaded = true;
        }
        unloadGraphics() {
            for (const [i, frame] of this.frames.entries()) {
                if (frame.readable) frame.dispose();
                this.frames[i] = Animation.UNLOADED;
            }
            this.graphicsLoaded = false;
        }
    }
    Animation.UNLOADED = new BitmapData(1, 1);
    Animation.UNLOADED.image.buffer.__srcCanvas = canvas();
    const classes = {
        "lime.media.AudioBuffer": AudioBuffer,
        "lime.app.Future": Future,
        "lime._internal.backend.html5.HTML5HTTPRequest": Http,
        "lime._internal.graphics.ImageCanvasUtil": ImageCanvasUtil,
        "openfl.display.BitmapData": BitmapData,
        "openfl.geom.Rectangle": Rectangle,
        "openfl.utils.Assets": Assets,
        "com.stencyl.Engine": { IMG_BASE: "1x", SCALE: 1 },
        "com.stencyl.models.actor.Animation": Animation,
    };
    change(classes);
    made.canvases = made.sheets = 0;
    return classes;
}

/**
 * The page opens: cheats.js, then the game's script, which registers each class before it gives it its methods, and
 * starts loading in the same go. It uses its own references, never the registry.
 */
let opened = 0;
async function open(change) {
    errors.length = 0;
    const window = (globalThis.window = {});
    const classes = gameClasses(change);
    if (opened++ === 0) await importRepo("src/cheats/core/quickStart.js").catch(() => {});
    (await importRepo("src/cheats/core/hooks.js")).installEarlyHooks();
    window.__idleon_cheats__ = {};
    const registry = window.__idleon_cheats__;
    for (const [name, value] of Object.entries(classes)) {
        const methods = Object.entries(Object.getOwnPropertyDescriptors(value)).filter(
            ([key, { value: method }]) => key !== "prototype" && typeof method === "function"
        );
        for (const [key] of methods) delete value[key];
        registry[name] = value;
        for (const [key, method] of methods) value[key] = method.value;
    }
    classes["lime.media.AudioBuffer"].loadFromFiles?.(["assets/sfx/sound-1.ogg"]);
    made.sounds.length = 0;
    return classes;
}
const bytes = (...list) => ({ b: Uint8Array.from(list) });
const load = (classes, path) => classes["lime.media.AudioBuffer"].loadFromFiles([path]).value.__srcHowl;
const frames = (classes, count = 3) => {
    const animation = new classes["com.stencyl.models.actor.Animation"](count);
    animation.loadGraphics();
    return animation;
};

test("songs load when they're first played, short sounds at the start", async () => {
    const classes = await open();
    const hit = load(classes, "assets/sfx/sound-12.ogg");
    const song = load(classes, "assets/music/sound-363.ogg");
    assert.deepEqual(made.sounds, ["assets/sfx/sound-12.ogg"]);
    assert.equal(song.play(4), 4);
    assert.equal(song.play(), 7);
    assert.deepEqual([song.plays, hit.plays], [2, 0]);
    assert.deepEqual(made.sounds, ["assets/sfx/sound-12.ogg", "assets/music/sound-363.ogg"], "each once");
});

test("a song that couldn't load is loaded again the next time it's played", async () => {
    const song = load(await open(), "assets/music/sound-363.ogg");
    made.offline = true;
    song.play();
    await null;
    assert.equal(song.plays, 0);
    made.offline = false;
    song.play();
    assert.equal(song.plays, 1);
    assert.equal(made.sounds.length, 2);
    assert.deepEqual([song._webAudio, song._html5, song._sounds], [true, false, []], "as the first time");
});

// A sound with the game's queue: it keeps what it's asked until it's loaded, then does one thing at a time and goes on
// when that one answers. A question to a play it doesn't have gets no answer.
class QueuedSound {
    constructor() {
        Object.assign(this, { _state: "unloaded", _queue: [], _sounds: [], _webAudio: true, _html5: false, plays: 0 });
    }
    on(event, listener) {
        if (event === "loaderror") this.failed = listener;
    }
    load() {
        this._state = "loading";
        this._sounds.push({ _ended: true, playing: false });
    }
    arrive() {
        this._state = "loaded";
        this.next();
    }
    next(answered) {
        const [first] = this._queue;
        if (!first) return;
        if (first.event === answered) {
            this._queue.shift();
            this.next();
        } else if (!answered) first.action();
    }
    ask(event, id, action) {
        if (this._state !== "loaded") this._queue.push({ event, action: () => this.ask(event, id, action) });
        else {
            const one = this._sounds.find(({ _id }) => _id === id);
            if (one) action(one);
        }
    }
    play(id) {
        const one = this._sounds.find((sound) => (id ? sound._id === id : sound._ended));
        if (!id) one._id = ++this.plays;
        one._ended = false;
        this.ask("play", one._id, () => {
            one.playing = true;
            this.next("play");
        });
        return one._id;
    }
    seek(to, id) {
        this.ask("seek", id, (one) => {
            const { playing } = one;
            one.playing = false;
            this.next("seek");
            one.playing = playing;
        });
    }
    volume(volume, id) {
        this.ask("volume", id, (one) => {
            one.volume = volume;
            this.next("volume");
        });
    }
    stop(id) {
        this.ask("stop", id, (one) => {
            Object.assign(one, { playing: false, _ended: true });
            this.next("stop");
        });
    }
    get heard() {
        return this._sounds.filter(({ playing }) => playing).map(({ volume }) => volume);
    }
}
async function songOfAMap() {
    const classes = await open((all) => {
        all["lime.media.AudioBuffer"].fromFiles = () => ({ __srcHowl: new QueuedSound() });
    });
    const song = load(classes, "assets/music/sound-363.ogg");
    let id;
    // As the game does it: it reads where the song is, starts it, sets its place and its volume. Leaving fades it out.
    const enter = () => {
        if (song._sounds.length) song.seek(undefined, null);
        id = song.play();
        song.seek(0, id);
        song.volume(1, id);
    };
    const leave = () => {
        song.volume(0, id);
        song.stop(id);
    };
    return { song, enter, leave };
}

test("a song whose load failed plays on the next visit, and only there", async () => {
    const { song, enter, leave } = await songOfAMap();
    enter();
    song.failed();
    leave();
    for (let visit = 0; visit < 2; visit++) {
        enter();
        if (song._state === "loading") song.arrive();
        assert.deepEqual(song.heard, [1]);
        leave();
        assert.deepEqual(song.heard, []);
    }
});

test("a song that arrives after its map was left stays silent until the next visit", async () => {
    const { song, enter, leave } = await songOfAMap();
    enter();
    leave();
    song.arrive();
    assert.deepEqual(song.heard, []);
    enter();
    assert.deepEqual(song.heard, [1]);
});

test("a map left and entered again before its song arrived plays it once", async () => {
    const { song, enter, leave } = await songOfAMap();
    enter();
    leave();
    enter();
    song.arrive();
    assert.deepEqual(song.heard, [1]);
});

test("pictures are read from their own bytes, big ones too", async () => {
    const http = (await open())["lime._internal.backend.html5.HTML5HTTPRequest"];
    // The Steam game's bytes come from a frame, so they aren't this page's kind of Uint8Array.
    http.loadImageFromBytes({ b: vm.runInNewContext("Uint8Array.of(1, 2, 250)") }, "image/png");
    const big = Uint8Array.from({ length: 100000 }, (_, i) => i);
    http.loadImageFromBytes({ b: big }, "image/jpeg");
    assert.deepEqual(made.urls, [
        "data:image/png;base64,AQL6",
        `data:image/jpeg;base64,${Buffer.from(big).toString("base64")}`,
    ]);
    http.loadImageFromBytes({}, "image/png");
    assert.equal(made.urls[2], "blob:", "bytes it doesn't know go the game's own way");
});

test("a frame is cut out of its sheet when its picture is first used", async () => {
    const classes = await open();
    const start = made.canvases; // the one check at the start
    const animation = frames(classes);
    assert.equal(animation.graphicsLoaded, true);
    assert.equal(animation.frames.length, 3);
    assert.deepEqual([animation.frames[2].width, animation.frames[2].height], [10, 20]);
    assert.deepEqual({ ...animation.frames[2].rect }, { x: 0, y: 0, width: 10, height: 20 });
    assert.equal(animation.frames[2].readable, true);
    assert.deepEqual([made.canvases - start, made.sheets], [0, 0], "nothing is cut yet");

    const { image } = animation.frames[2];
    assert.deepEqual(image.buffer.__srcCanvas.drawn[0], [
        "assets/graphics/1x/sprite-12-3.png",
        ...[0, 20, 10, 20],
        ...[0, 0, 10, 20],
    ]);
    assert.equal(animation.frames[2].image, image, "cut once");
    assert.equal(made.canvases - start, 1, "and only that one");
});

test("frames unload and load again as in the game", async () => {
    const classes = await open();
    const animation = frames(classes);
    const [first] = animation.frames;
    animation.unloadGraphics();
    assert.equal(first.image, null);
    assert.equal(animation.frames[0], classes["com.stencyl.models.actor.Animation"].UNLOADED);
    animation.loadGraphics();
    assert.ok(animation.frames[0].image.buffer.__srcCanvas);
});

test("a picture of one frame is the game's own", async () => {
    const classes = await open();
    assert.equal(frames(classes, 1).frames[0].image.buffer.__srcImage, "assets/graphics/1x/sprite-12-3.png");
});

test("a frame that can't be cut comes from the game's own cutting, said once", async () => {
    const classes = await open();
    const animation = frames(classes);
    classes["openfl.utils.Assets"].getBitmapData = ((get) => (path) => {
        const sheet = get(path);
        sheet.image.buffer = { get __srcImage() { throw new Error("moved"); } }; // prettier-ignore
        return sheet;
    })(classes["openfl.utils.Assets"].getBitmapData);
    assert.throws(() => animation.frames[0].image, /moved/, "the game's own way fails there too, as without us");
    classes["openfl.utils.Assets"].gone = true;
    classes["openfl.utils.Assets"].getBitmapData = () => null;
    const other = frames(classes);
    assert.equal(other.frames[0].image, classes["com.stencyl.models.actor.Animation"].UNLOADED.image);
    assert.equal(errors.length, 1);
    assert.match(errors[0], /^Quick start: a picture was cut the game's own way\. .*moved/);
});

/** A start that must be the game's own in every part. */
function gamesOwn(classes) {
    load(classes, "assets/music/sound-363.ogg");
    assert.deepEqual(made.sounds, ["assets/music/sound-363.ogg"], "songs load at the start");
    classes["lime._internal.backend.html5.HTML5HTTPRequest"].loadImageFromBytes?.(bytes(1), "image/png");
    assert.ok(made.urls.every((url) => url === "blob:"));
    frames(classes);
    assert.equal(made.sheets, 1, "frames are cut at the start");
}

test("off in the config, the game loads as it always did", async () => {
    cheatConfig.quickStart = false;
    gamesOwn(await open());
    assert.deepEqual(errors, []);
    cheatConfig.quickStart = true;
});

const updates = {
    "a class is gone": (all) => delete all["openfl.geom.Rectangle"],
    "the sheets come another way": (all) => (all["openfl.utils.Assets"].getBitmapData = undefined),
    "the pictures load another way": (all) => delete all["lime._internal.backend.html5.HTML5HTTPRequest"].loadImage,
    "a picture holds something new": (all) => {
        all["openfl.display.BitmapData"] = class extends all["openfl.display.BitmapData"] {
            constructor(...args) {
                super(...args);
                this.__density = this.width > 0 ? 2 : 0;
            }
        };
    },
};
let said = 0;
for (const [what, change] of Object.entries(updates))
    test(`when ${what}, all of it steps aside`, async () => {
        const classes = await open(change);
        load(classes, "assets/music/sound-363.ogg");
        assert.deepEqual(made.sounds, ["assets/music/sound-363.ogg"], "songs load at the start");
        classes["lime._internal.backend.html5.HTML5HTTPRequest"].loadImageFromBytes(bytes(1), "image/png");
        assert.deepEqual(made.urls, ["blob:"]);
        if (classes["openfl.utils.Assets"].getBitmapData) frames(classes);
        assert.equal(made.sheets, classes["openfl.utils.Assets"].getBitmapData ? 1 : 0, "frames are cut at the start");
        for (const line of errors) assert.match(line, /^Quick start: this version of the game loads in another way/);
        said += errors.length;
    });
test("that is said once", () => assert.equal(said, 1));

test("when the game's own method is gone, nothing is changed and the hook is reported", async () => {
    const classes = await open((all) => {
        all["lime.media.AudioBuffer"].loadFromFile = all["lime.media.AudioBuffer"].loadFromFiles;
        delete all["lime.media.AudioBuffer"].loadFromFiles;
    });
    assert.equal(classes["lime.media.AudioBuffer"].loadFromFiles, undefined);
    classes["lime._internal.backend.html5.HTML5HTTPRequest"].loadImageFromBytes(bytes(1), "image/png");
    assert.deepEqual(made.urls, ["blob:"]);
    frames(classes);
    assert.equal(made.sheets, 1, "frames are cut at the start");
    const { installHooks, getHookFailures } = await importRepo("src/cheats/core/hooks.js");
    installHooks();
    assert.ok(getHookFailures().includes("quickStart: lime.media.AudioBuffer.loadFromFiles not found"));
});

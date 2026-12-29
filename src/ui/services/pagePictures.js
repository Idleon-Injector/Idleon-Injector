/**
 * The pages' own pictures: a place's sign from the player's running game (a world's portal, the townsperson or machine
 * of a system), cut out and scaled once per size and kept while the menu is open. Every picture has its light: the
 * colour it throws on its page. A name with a kind ("item:Quest21") is that picture of the game itself, as the cheats
 * wear them (menu/cheatPictures.js).
 */

import van from "../vendor/van-1.6.0.js";
import { readCanvas } from "../utils/index.js";
import { art, loadArt } from "./gamePictures.js";

// Pictures of systems that belong together, or that go by another name in the Automation section.
const SAME = {
    Clickers: "Orion",
    Masterclasses: "Classes",
    "Critter Traps": "Traps",
    "Stamps & Bribes": "Stamps",
};

// The Emperor's close-up: his helmet and his arm, without the shield (cut along its own rim).
const EMPEROR = {
    outline: [
        [0, 0],
        [194, 0],
        [194, 82],
        [148, 82],
        [140, 86],
        [137, 92],
        [137, 102],
        [140, 110],
        [144, 118],
        [148, 139],
        [0, 139],
    ],
    tall: true,
};
// The Advice Fish's head: the picture ends straight below, so his chin is cut round and gets his own dark line.
const FISH = {
    draw: (pen, source) => {
        const chin = (inset) => {
            pen.beginPath();
            pen.ellipse(88, 149, 92 - inset, 51 - inset, 0, 0, Math.PI * 2);
        };
        pen.save();
        pen.beginPath();
        pen.rect(0, 0, 185, 150);
        pen.ellipse(88, 149, 92, 51, 0, 0, Math.PI * 2);
        pen.clip();
        pen.drawImage(source, 0, 0);
        pen.beginPath();
        pen.rect(0, 152, 185, 100);
        pen.clip();
        pen.globalCompositeOperation = "source-atop";
        pen.strokeStyle = "rgb(101, 60, 48)";
        pen.lineWidth = 4;
        chin(2);
        pen.stroke();
        pen.restore();
    },
};
// The Upgrade Vault's three coins, without the word painted under them. It cut the two lower ones straight: round again.
const COINS = {
    box: [0, 0, 57, 29],
    keep: (x, y) => {
        const half = { 25: 13, 26: 11.5, 27: 9.5, 28: 6.5 }[y];
        return half === undefined || Math.min(Math.abs(x - 13.5), Math.abs(x - 42.5)) <= half;
    },
};

// The light of a place the game has no picture for, and of the menu's own places: Home like a camp.
const LIGHTS = {
    Home: "#58c79c",
    Cheats: "#e29e50",
    Greenstack: "#51d683",
};

/*
 * Each place's picture: its kind and name in the game (the game side's getGamePictures) and the light it throws. What a
 * picture still needs: `box`, the part to show (left, top, right, bottom); `half`, drawn at half its size (the game has it
 * doubled); `whole`, only its largest connected part, without the sparks around it; `rim`, a thin light edge where black
 * would be lost on the dark page; `tall`, a little more room; `oval`, where a portal's oval starts (all seven are the
 * same oval, so World 7's, which stands free, cuts the others out).
 * ponytail: the lights are measured once from the pictures; a changed game picture keeps its old light.
 */
const PICTURES = {
    "World 1": { town: "green", light: "#74c95a", oval: [8, 13] },
    "World 2": { town: "orange", light: "#e9ad4e", oval: [8, 13] },
    "World 3": { town: "blue", light: "#86c8f2", oval: [8, 13] },
    "World 4": { town: "purple", light: "#a877f5", oval: [8, 13] },
    "World 5": { town: "red", light: "#f2683c", oval: [8, 13] },
    "World 6": { town: "w6", light: "#3fcf9f", oval: [10, 12] },
    "World 7": { town: "w7", light: "#4a86f0", oval: [8, 13] },
    Account: { page: "ClassIcons1", light: "#65bfc2" },
    Classes: { page: "ClassSwap", light: "#51bdd6" },
    Stamps: { item: "StampA1", light: "#b9906e", half: true },
    "Resource Fund": { page: "Pigbank", light: "#bd746a", half: true },
    Anvil: { town: "Anvil", light: "#d68f51" },
    Forge: { town: "Furnace", light: "#cdb75a" },
    Statues: { town: "StatueMan", light: "#b99d6e" },
    "Star Signs": { town: "Telescope", light: "#cb9b5c" },
    Pets: { town: "Doggy", light: "#d38a53" },
    "Ore Munchers": { town: "OreMunchA", light: "#d68751" },
    Bribes: { page: "BribeW", light: "#76b96e" },
    Alchemy: { town: "DesAnv", light: "#5199d6" },
    "Arcade Shop": { page: "PachiBall0", light: "#9a9aa6" },
    "Post Office": { town: "Postboy_Pablob", light: "#5198d6" },
    Killroy: { town: "Skull", light: "#9a9aa6" },
    Islands: { town: "Raft", light: "#c8945f" },
    "Weekly Bosses": { town: "Weekly1", light: "#d6515d", box: [15, 5, 65, 66] },
    Construction: { page: "ClassIcons49", light: "#d18956" },
    "3D Printer": { town: "Printer", light: "#d69451" },
    Refinery: { town: "Refinery", light: "#d68c51", box: [0, 46, 75, 116], whole: true },
    "Salt Lick": { town: "SaltLick", light: "#d67151", rim: true },
    "Atom Collider": { town: "AC", light: "#bd716a" },
    "Hat Rack": { town: "Hatrack", light: "#c19265" },
    "Armor Smithy": { town: "LilC", light: "#6e78b9", rim: true },
    Worship: { page: "ClassIcons50", light: "#c551d6" },
    Prayers: { town: "PrayRock", light: "#6e91b9", whole: true },
    "Death Note": { page: "ConTower2", light: "#b99c6e" },
    Library: { town: "Books", light: "#b9966e" },
    Equinox: { town: "Mirror", light: "#b9a46e" },
    Traps: { page: "ClassIcons48", light: "#6e82b9" },
    Cooking: { town: "Kitchen", light: "#cd905a" },
    Breeding: { page: "ClassIcons52", light: "#caae5c" },
    Laboratory: { page: "ClassIcons53", light: "#59bbce" },
    Rift: { town: "RiftRock", light: "#5193d6" },
    Tome: { town: "Tome", light: "#bf68b1" },
    "Cape Vine": { town: "Hatrack2", light: "#d6515c" },
    Sailing: { page: "ClassIcons54", light: "#d19056" },
    Divinity: { page: "ClassIcons55", light: "#b99d6e" },
    Gaming: { town: "Computer", light: "#9a9aa6" },
    Hole: { page: "HoleUIvillager0", light: "#d69651", box: [0, 0, 64, 64] },
    Slab: { town: "Slab", light: "#6e7fb9", rim: true },
    Farming: { page: "ClassIcons57", light: "#bc786b" },
    Sneaking: { page: "ClassIcons58", light: "#5194d6" },
    Summoning: { page: "ClassIcons59", light: "#9a9aa6" },
    Beanstalk: { town: "bs", light: "#b8d651" },
    Emperor: { page: "Boss6", light: "#cfbb58", ...EMPEROR },
    Spelunking: { page: "ClassIcons60", light: "#d69d51" },
    Research: { page: "ClassIcons61", light: "#c38f64" },
    Menagerie: { page: "LumiJel", light: "#d6bb51" },
    "Jelly Operator": { town: "JellyCube", light: "#ccaf5b" },
    Gallery: { town: "butler", light: "#c49463" },
    "Legend Talents": { town: "Whale", light: "#d19255" },
    "Coral Reef": { town: "CoralBoi", light: "#d66651" },
    "Zenith Market": { town: "Zenelith", light: "#bd5dca" },
    "Clam Work": { town: "Musselini", light: "#6191c6" },
    "Advice Fish": { page: "W7_fish", light: "#d65164", ...FISH },
    Minehead: { page: "MineH30", light: "#6ea2b9" },
    Glimbo: { town: "Glimbo", light: "#d69b51" },
    "The Button": { town: "ButtonG", light: "#b4d651" },
    "Sushi Station": { page: "Sushi29", light: "#d69b51" },
    Player: { page: "ClassIcons2", light: "#519dd6" },
    // The whole portal with its arms, where World 1 is only its oval.
    Map: { town: "green", light: "#74c95a", whole: true },
    "Upgrade Vault": { page: "VaultBut", light: "#d69951", ...COINS },
    Cards: { card: "A0", light: "#62d155", box: [1, 1, 27, 35] },
    Bundles: { item: "Quest91", light: "#d69d51" },
    Storage: { town: "Chest", light: "#bc926b" },
    "Task Board": { town: "Grasslands_Gary", light: "#ce9958" },
    "Event Shop": { item: "Quest89", light: "#d66651" },
    "Ballot & Meritocracy": { town: "Ballot2", light: "#d6c451" },
    "Daily Gifts": { page: "DG_Gift0", light: "#d651d5" },
    Orion: { town: "Owl", light: "#d19856" },
    Poppy: { town: "Kangaroo", light: "#d67351", box: [42, 3, 90, 91], whole: true },
    Bubba: { town: "Seal", light: "#57b7d0" },
    Grimoire: { page: "ClassIcons14", light: "#bf8b68" },
    Compass: { page: "ClassIcons29", light: "#b0ca5c" },
    Tesseract: { page: "ClassIcons40", light: "#c25acd" },
    Outposts: { page: "RAupg42", light: "#c9a24a" }, // the Royal Armory upgrade with an outpost on it
    Talents: { talent: "8", light: "#d6b851" }, // Star Player
    "Royal Armory": { page: "ClassIcons16", light: "#6994be" },
    Shops: { item: "Quest52", light: "#d6b851" },
    "Gem shop": { item: "PremiumGem", light: "#51c6d6" },
    "Item drops": { item: "Grasslands1", light: "#52c46f" },
    Fountain: { item: "PureWater", light: "#51c5d6" },
    Cogs: { cog: "1A1", light: "#b9936e" },
};

const placeOf = (name) => {
    if (!name) return null; // a cheat with a line icon (menu/cheatPictures.js)
    const own = SAME[name] ?? name;
    return own in PICTURES || own.includes(":") ? own : null;
};
/** Whether the game has a picture for a place. */
export const hasPicture = (name) => placeOf(name) !== null;
/** The colour a place throws on its page, "" for a place without one. */
export const lightOf = (name) => LIGHTS[name] ?? PICTURES[placeOf(name)]?.light ?? "";

// A place's kind and name in the game; a picture named by them is its own.
const partsOf = (name) => {
    if (!(name in PICTURES)) return name.split(":");
    const kind = ["town", "page", "item", "card", "cog", "talent"].find((one) => PICTURES[name][one]);
    return [kind, PICTURES[name][kind]];
};
const keyOf = (name) => partsOf(name).join(":");
const artOf = (name) => art.get(keyOf(name));

/** A place's picture for the strip in the game's bar (scripts/strip-pins.mjs): its "kind:name", and what of it to show. */
export const gamePictureOf = (name) => {
    const own = placeOf(name);
    if (!own) return null;
    const { box, whole, oval } = PICTURES[own] ?? {};
    return { picture: keyOf(own), ...(box && { box }), ...((whole || oval) && { whole: true }) };
};

const makeCanvas = (width, height, job) =>
    readCanvas(Math.max(1, Math.round(width)), Math.max(1, Math.round(height)), job);

/** Whether a picture has every pixel four times, as the game keeps most of its items. */
const isDoubled = ({ data, width, height }) => {
    if (width % 2 || height % 2) return false;
    const pixels = new Uint32Array(data.buffer);
    for (let y = 0; y < height; y += 2)
        for (let at = y * width; at < (y + 1) * width; at += 2) {
            const one = pixels[at];
            if (one !== pixels[at + 1] || one !== pixels[at + width] || one !== pixels[at + width + 1]) return false;
        }
    return true;
};

/** Only the largest connected part of a picture stays. */
const largestPart = ({ data, width, height }) => {
    const part = new Uint32Array(width * height);
    let best = { id: 0, size: 0 };
    for (let start = 0, id = 0; start < part.length; start++) {
        if (part[start] || data[start * 4 + 3] <= 20) continue;
        const todo = [start];
        part[start] = ++id;
        let size = 0;
        while (todo.length) {
            const at = todo.pop();
            size++;
            const x = at % width;
            for (let dy = -width; dy <= width; dy += width)
                for (let dx = -1; dx <= 1; dx++) {
                    const next = at + dy + dx;
                    if (x + dx < 0 || x + dx >= width || next < 0 || next >= part.length) continue;
                    if (part[next] || data[next * 4 + 3] <= 20) continue;
                    part[next] = id;
                    todo.push(next);
                }
        }
        if (size > best.size) best = { id, size };
    }
    for (let at = 0; at < part.length; at++) if (part[at] !== best.id) data[at * 4 + 3] = 0;
};

const RIM = [122, 130, 158, 255];
/** A thin light edge on the clear pixels beside black ones. */
const lightRim = ({ data, width, height }) => {
    const before = data.slice();
    const dark = (x, y) => {
        if (x < 0 || y < 0 || x >= width || y >= height) return false;
        const at = (y * width + x) * 4;
        return before[at + 3] > 200 && Math.max(before[at], before[at + 1], before[at + 2]) < 24;
    };
    for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
            const at = (y * width + x) * 4;
            if (before[at + 3] >= 20) continue;
            if (dark(x - 1, y) || dark(x + 1, y) || dark(x, y - 1) || dark(x, y + 1)) data.set(RIM, at);
        }
};

/** The picture without the clear pixels around it, and how many solid ones it has. */
const trimmed = (canvas) => {
    const { data, width, height } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
    let [left, top, right, bottom, solid] = [width, height, 0, 0, 0];
    for (let at = 3; at < data.length; at += 4) {
        if (!data[at]) continue;
        const x = (at >> 2) % width;
        const y = Math.floor((at >> 2) / width);
        if (data[at] > 127) solid++;
        [left, top, right, bottom] = [
            Math.min(left, x),
            Math.min(top, y),
            Math.max(right, x + 1),
            Math.max(bottom, y + 1),
        ];
    }
    if (!solid) return null;
    const out = makeCanvas(right - left, bottom - top);
    out.getContext("2d").drawImage(canvas, -left, -top);
    return { canvas: out, solid };
};

// Known for the places (`half`); for a picture by its kind and name, read from it.
const doubled = (name) => {
    if (name in PICTURES) return false;
    const { image, x, width, height } = artOf(name);
    const pen = makeCanvas(width, height, "look").getContext("2d");
    pen.drawImage(image, -x, 0);
    return isDoubled(pen.getImageData(0, 0, width, height));
};

// Each place's picture cut out ({ canvas, solid }), null where the game has none.
const cuts = new Map();
const cutOut = (name) => {
    if (cuts.get(name)) return cuts.get(name);
    const { image, x: from, width, height } = artOf(name);
    const { box, half = doubled(name), whole, rim, outline, draw, keep, oval } = PICTURES[name] ?? {};
    const room = rim ? 1 : 0;
    const [left, top, right, bottom] = box ?? [0, 0, width, height];
    const scale = half ? 0.5 : 1;
    const free = oval && cutPortal();
    if (oval && !free) return null;
    const canvas = free
        ? makeCanvas(free.width, free.height, "cut")
        : makeCanvas((right - left) * scale + room * 2, (bottom - top) * scale + room * 2, "cut");
    const pen = canvas.getContext("2d");
    pen.imageSmoothingEnabled = false;
    if (outline) {
        pen.beginPath();
        for (const [x, y] of outline) pen.lineTo(x, y);
        pen.clip();
    }
    if (draw) {
        const own = makeCanvas(width, height, "source");
        own.getContext("2d").drawImage(image, -from, 0);
        draw(pen, own);
    } else if (oval) {
        pen.drawImage(image, from + oval[0], oval[1], free.width, free.height, 0, 0, free.width, free.height);
        pen.globalCompositeOperation = "destination-in";
        pen.drawImage(free, 0, 0);
    } else {
        const [w, h] = [Math.min(right, width) - left, Math.min(bottom, height) - top];
        pen.drawImage(image, from + left, top, w, h, room, room, w * scale, h * scale);
    }
    if (whole || rim || keep) {
        const pixels = pen.getImageData(0, 0, canvas.width, canvas.height);
        if (whole) largestPart(pixels);
        if (rim) lightRim(pixels);
        if (keep)
            for (let i = 0; i < pixels.data.length / 4; i++)
                if (!keep(i % canvas.width, Math.floor(i / canvas.width))) pixels.data[i * 4 + 3] = 0;
        pen.putImageData(pixels, 0, 0);
    }
    const cut = trimmed(canvas);
    cuts.set(name, cut);
    return cut;
};

// World 7's portal, free of its sparks: the stencil the other portals are cut with.
let stencil = null;
const cutPortal = () => {
    const seventh = artOf("World 7");
    if (stencil || !seventh) return stencil;
    const canvas = makeCanvas(seventh.width, seventh.height, "portal");
    const pen = canvas.getContext("2d");
    pen.drawImage(seventh.image, -seventh.x, 0);
    const pixels = pen.getImageData(0, 0, canvas.width, canvas.height);
    largestPart(pixels);
    for (let at = 3; at < pixels.data.length; at += 4) pixels.data[at] = pixels.data[at] > 127 ? 255 : 0;
    pen.putImageData(pixels, 0, 0);
    stencil = trimmed(canvas)?.canvas ?? null; // null for a blank picture
    return stencil;
};

// The cut pictures at the sizes they are shown at, by "name:pixels".
const scaled = new Map();
/**
 * A picture for a box `pixels` wide: as large as the box, smaller for a bulky one, so all weigh the same to the eye. A
 * thin tall one stands a little taller. One that is nearly its own size keeps every pixel a pixel.
 */
const scaleTo = (name, pixels) => {
    const key = `${name}:${pixels}`;
    if (scaled.has(key)) return scaled.get(key);
    const cut = cutOut(name);
    if (!cut) return null;
    const { canvas, solid } = cut;
    const { tall, oval } = PICTURES[name] ?? {};
    const side = tall || oval || canvas.width < canvas.height * 0.6 ? pixels * 1.15 : pixels;
    let scale = Math.min(side / Math.max(canvas.width, canvas.height), Math.sqrt((0.66 * pixels * pixels) / solid));
    if (scale >= 1 && scale < 1.35) scale = 1;
    let source = canvas;
    if (scale > 1) {
        source = makeCanvas(canvas.width * 4, canvas.height * 4, "grown");
        const big = source.getContext("2d");
        big.imageSmoothingEnabled = false;
        big.drawImage(canvas, 0, 0, source.width, source.height);
    }
    const out = makeCanvas(canvas.width * scale, canvas.height * scale);
    const pen = out.getContext("2d");
    pen.imageSmoothingQuality = "high";
    pen.drawImage(source, 0, 0, out.width, out.height);
    scaled.set(key, out);
    return out;
};

/**
 * A place's picture for a box `size` points wide, to draw from (the one canvas all its copies come from); null while the
 * game hasn't given it, or for a place without one.
 */
export const pageDrawing = (name, size) => {
    const own = placeOf(name);
    return own && artOf(own) ? scaleTo(own, pixelsOf(size)) : null;
};

/** The same as a canvas of its own, to stand on the page. */
export const pagePicture = (name, size) => {
    const picture = pageDrawing(name, size);
    if (!picture) return null;
    const canvas = document.createElement("canvas");
    canvas.width = picture.width;
    canvas.height = picture.height;
    canvas.style.width = `${picture.width / Math.min(3, window.devicePixelRatio || 1)}px`;
    canvas.getContext("2d").drawImage(picture, 0, 0);
    return canvas;
};

/** Ticks as places' pictures come in. */
export const picturesReady = van.state(0);

/** Runs `fn` while the menu has nothing else to do. */
export const idle = (fn) =>
    window.requestIdleCallback ? window.requestIdleCallback(fn, { timeout: 1000 }) : setTimeout(fn, 50);

// The sizes each picture is shown at, in pixels, so it is scaled before it shows, not all of them as they show.
const sizes = new Map();
const pixelsOf = (size) => Math.round(size * Math.min(3, window.devicePixelRatio || 1));

// Pictures to cut in the menu's idle moments: as many in each as it has room for, and on a busy or slow machine for
// WORK_MS at least. What a page waits for goes before the rest.
const WORK_MS = 8;
const [soon, later] = [[], []];
let cutting = false;
const cutSome = (deadline) => {
    const until = performance.now() + WORK_MS;
    while (soon.length || later.length) {
        (soon.shift() ?? later.shift())();
        if (performance.now() >= until && !(deadline?.timeRemaining() > 4)) break;
    }
    cutting = soon.length + later.length > 0;
    if (cutting) idle(cutSome);
};
const cut = (name, line) =>
    new Promise((done) => {
        line.push(() => {
            try {
                if (artOf(name)) for (const pixels of sizes.get(name) ?? []) scaleTo(name, pixels);
                if (artOf(name)) cutOut(name);
            } catch (error) {
                console.error(`The picture of ${name} can't be cut:`, error);
            }
            done();
        });
        if (!cutting) idle(cutSome);
        cutting = true;
    });

/** Asks the game for places' pictures, every kind at once, and cuts them; they show together once all are in. */
const load = async (names, line) => {
    const kinds = new Map();
    for (const name of names) {
        const [kind, own] = partsOf(name);
        kinds.set(kind, [...(kinds.get(kind) ?? []), own]);
    }
    await Promise.all([...kinds].map(([kind, list]) => loadArt(kind, list)));
    const come = names.filter(artOf);
    await Promise.all(come.map((name) => cut(name, line)));
    if (come.length) picturesReady.val++;
};

// What the game doesn't have yet (it isn't up, no character is in) is asked again, at growing intervals, then its line
// icon stays.
const AGAIN = [3000, 8000, 20000, 60000];
const wanted = new Set();
const lacking = new Set();
let gathering = false;
let loading = 0;
let again = null;
let tries = 0;

const ask = async () => {
    // Everything the sidebar's list and the page ask for in one go, once the page's own reads are on their way. What is
    // wanted after that is its own ask: it doesn't wait for this one's pictures.
    await new Promise(idle);
    const names = [...wanted];
    wanted.clear();
    gathering = false;
    // A portal is cut with World 7's.
    if (names.some((name) => PICTURES[name]?.oval)) names.push("World 7");
    loading++;
    await load([...new Set(names)], soon);
    loading--;
    const missing = names.filter((name) => !artOf(name));
    for (const name of missing) lacking.add(name);
    if (missing.length && !again && tries < AGAIN.length) again = setTimeout(askForLacking, AGAIN[tries++]);
    if (missing.length === names.length || loading) return;
    // The rest while nothing else goes on, so the next list opens with its pictures in.
    const rest = Object.keys(PICTURES).filter((name) => !art.has(keyOf(name)));
    if (rest.length) idle(() => load(rest, later));
};
const gather = () => {
    if (!gathering) ask();
    gathering = true;
};
const askForLacking = () => {
    clearTimeout(again);
    again = null;
    if (!lacking.size) return;
    for (const name of lacking) wanted.add(name);
    lacking.clear();
    gather();
};

/** Asks for a place's picture, once, shown in a box `size` points wide; `picturesReady` ticks when it's in. */
export const wantPicture = (name, size) => {
    const own = placeOf(name);
    if (!own) return;
    sizes.set(own, (sizes.get(own) ?? new Set()).add(pixelsOf(size)));
    if (artOf(own) || (again && lacking.has(own))) return;
    wanted.add(own);
    gather();
    if (!again) askForLacking(); // no wait for it runs any more, so it comes along
};

/** The game is back: what it didn't have is asked for again. */
export const askAgain = () => {
    tries = 0;
    askForLacking();
};

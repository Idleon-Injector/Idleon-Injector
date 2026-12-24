/**
 * A game picture as small as the game's top bar needs it: cut free, brought back to the pixels it was drawn with, and
 * scaled so that every picture weighs the same to the eye. Its colours stay the art's own, so it doesn't blur. Drawn
 * once per screen density and kept.
 */

// The picture's room in the bar, in points; the art gets SPAN of it, and as much as covers WEIGHT squared.
export const ROOM = 28;
const SPAN = 24;
const WEIGHT = 18.4;

const canvasOf = (width, height) => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
};
// Read back pixel by pixel, so kept off the graphics card, where the game would wait for it.
const penOf = (canvas) => canvas.getContext("2d", { willReadFrequently: true });

/** Clears every pixel outside the largest connected part (a portal without its sparks). */
const keepLargest = ({ data, width, height }) => {
    const part = new Uint32Array(width * height);
    let best = 0;
    let most = 0;
    for (let start = 0, id = 0; start < part.length; start++) {
        if (part[start] || data[start * 4 + 3] <= 20) continue;
        part[start] = ++id;
        const todo = [start];
        let size = 0;
        while (todo.length) {
            const at = todo.pop();
            size++;
            for (let dy = -1; dy <= 1; dy++)
                for (let dx = -1; dx <= 1; dx++) {
                    const x = (at % width) + dx;
                    const next = at + dy * width + dx;
                    if (x < 0 || x >= width || next < 0 || next >= part.length) continue;
                    if (part[next] || data[next * 4 + 3] <= 20) continue;
                    part[next] = id;
                    todo.push(next);
                }
        }
        if (size > most) [best, most] = [id, size];
    }
    for (let at = 0; at < part.length; at++) if (part[at] !== best) data[at * 4 + 3] = 0;
};

/** The part of `pixels` that isn't clear, as `{ data, width, height }`; null for an empty picture. */
const trimmed = ({ data, width, height }) => {
    let [left, top, right, bottom] = [width, height, -1, -1];
    for (let at = 0; at < width * height; at++) {
        if (data[at * 4 + 3] <= 20) continue;
        const x = at % width;
        const y = (at - x) / width;
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
    }
    if (right < 0) return null;
    const own = { width: right - left + 1, height: bottom - top + 1 };
    own.data = new Uint8ClampedArray(own.width * own.height * 4);
    for (let y = 0; y < own.height; y++) {
        const from = ((top + y) * width + left) * 4;
        own.data.set(data.subarray(from, from + own.width * 4), y * own.width * 4);
    }
    return own;
};

/** The game keeps much of its art two or three times as large as it was drawn; back to one pixel each. */
const asDrawn = (picture) => {
    const { width, height } = picture;
    const pixels = new Uint32Array(picture.data.buffer);
    for (const times of [3, 2]) {
        if (width % times || height % times) continue;
        const own = { width: width / times, height: height / times };
        const small = new Uint32Array(own.width * own.height);
        let other = 0;
        for (let y = 0; y < height; y++)
            for (let x = 0; x < width; x++) {
                const to = Math.floor(y / times) * own.width + Math.floor(x / times);
                if (x % times === 0 && y % times === 0) small[to] = pixels[y * width + x];
                else if (small[to] !== pixels[y * width + x]) other++;
            }
        if (other < pixels.length * 0.03) return { ...own, data: new Uint8ClampedArray(small.buffer) };
    }
    return picture;
};

const toLight = Float32Array.from({ length: 256 }, (_, value) => (value / 255) ** 2.2);

/** `picture` at `width` by `height`, each new pixel the weighed mean of the ones it stands for, in light and by cover. */
const resampled = (picture, width, height) => {
    // One direction at a time: `step` from one pixel to the next along it, `across` from one line to the next.
    const along = (from, length, lines, step, across, size) => {
        const to = new Float32Array(size * lines * 4);
        const wide = Math.max(1, length / size);
        for (let n = 0; n < size; n++) {
            const middle = ((n + 0.5) * length) / size;
            const first = Math.max(0, Math.floor(middle - wide));
            const last = Math.min(length - 1, Math.ceil(middle + wide));
            const weights = [];
            for (let at = first; at <= last; at++) {
                const far = ((at + 0.5 - middle) / wide) * Math.PI;
                const near = Math.abs(far) < Math.PI ? (far ? Math.sin(far) / far : 1) : 0;
                weights.push(near * (0.54 + 0.46 * Math.cos(far)));
            }
            const all = weights.reduce((sum, weight) => sum + weight, 0);
            for (let line = 0; line < lines; line++)
                for (let part = 0; part < 4; part++) {
                    let sum = 0;
                    weights.forEach(
                        (weight, i) => (sum += weight * from[(line * across + (first + i) * step) * 4 + part])
                    );
                    to[(step === 1 ? line * size + n : n * lines + line) * 4 + part] = sum / all;
                }
        }
        return to;
    };
    const light = new Float32Array(picture.data.length);
    for (let at = 0; at < light.length; at += 4) {
        const cover = picture.data[at + 3] / 255;
        for (let part = 0; part < 3; part++) light[at + part] = toLight[picture.data[at + part]] * cover;
        light[at + 3] = cover;
    }
    const narrow = along(light, picture.width, picture.height, 1, picture.width, width);
    return along(narrow, picture.height, width, width, 1, height);
};

/** A smaller `picture` with hard edges, in the colours it already has. */
const shrunk = (picture, width, height) => {
    const colours = new Map();
    for (let at = 0; at < picture.data.length; at += 4)
        if (picture.data[at + 3] > 200) {
            const colour = picture.data.subarray(at, at + 3);
            colours.set((colour[0] << 16) | (colour[1] << 8) | colour[2], colour);
        }
    const own = [...colours.values()];
    const light = resampled(picture, width, height);
    const data = new Uint8ClampedArray(width * height * 4);
    for (let at = 0; at < data.length; at += 4) {
        const cover = light[at + 3];
        if (cover <= 0.45) continue;
        const [red, green, blue] = [0, 1, 2].map((part) => 255 * Math.max(0, light[at + part] / cover) ** (1 / 2.2));
        let nearest = [red, green, blue];
        let least = Infinity;
        for (const colour of own) {
            const off = (colour[0] - red) ** 2 + (colour[1] - green) ** 2 + (colour[2] - blue) ** 2;
            if (off < least) [nearest, least] = [colour, off];
        }
        data.set(nearest, at);
        data[at + 3] = 255;
    }
    return { data, width, height };
};

/** Every pixel `times` as large. */
const enlarged = ({ data, width, height }, times) => {
    const own = { width: width * times, height: height * times };
    const from = new Uint32Array(data.buffer);
    const to = new Uint32Array(own.width * own.height);
    for (let at = 0; at < to.length; at++)
        to[at] = from[Math.floor(at / own.width / times) * width + Math.floor((at % own.width) / times)];
    return { ...own, data: new Uint8ClampedArray(to.buffer) };
};

/** The art at the size it has in the bar at `density` pixels a point. */
const fitted = (picture, density) => {
    let solid = 0;
    for (let at = 3; at < picture.data.length; at += 4) if (picture.data[at] > 127) solid++;
    const { width, height } = picture;
    const largest = (SPAN * density) / Math.max(width, height);
    const scale = Math.min((WEIGHT * density) / Math.sqrt(solid), largest);
    // Nearly its own size: every pixel stays a pixel.
    if (scale > 0.93 && scale < 1.2 && largest >= 0.96) return picture;
    if (scale < 1)
        return shrunk(picture, Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
    // Larger: whole pixels where that nearly fits, else in between them, from pixels drawn four times as large.
    const times = Math.round(scale);
    if (Math.abs(scale / times - 1) < 0.12 && times <= largest * 1.02) return enlarged(picture, times);
    return shrunk(enlarged(picture, 4), Math.round(width * scale), Math.round(height * scale));
};

/**
 * The picture for the bar, as two canvases: `on` in its colours, `off` in quiet greys. Both have a dark edge where the
 * art has none, so it stands off any bar. Null for an empty picture.
 * @param {CanvasImageSource} source
 * @param {number[]} box - The part to show: left, top, right, bottom
 * @param {boolean} whole - Only its largest connected part
 * @param {number} density - Pixels a point
 */
export function pinPicture(source, [left, top, right, bottom], whole, density) {
    const cut = penOf(canvasOf(right - left, bottom - top));
    cut.drawImage(source, -left, -top);
    const pixels = cut.getImageData(0, 0, right - left, bottom - top);
    if (whole) keepLargest(pixels);
    const own = trimmed(pixels);
    if (!own) return null;
    const art = fitted(asDrawn(own), density);

    // Centred by eye: between the middle of its box and its centre of weight.
    let [sumX, sumY, count] = [0, 0, 0];
    for (let at = 0; at < art.width * art.height; at++)
        if (art.data[at * 4 + 3] > 127) {
            sumX += (at % art.width) + 0.5;
            sumY += Math.floor(at / art.width) + 0.5;
            count++;
        }
    const side = Math.round(ROOM * density);
    const seat = (length, sum) => Math.round(side / 2 - ((length / 2) * 0.65 + (sum / count) * 0.35));
    const [x0, y0] = [seat(art.width, sumX), seat(art.height, sumY)];

    const solid = new Uint8Array(side * side); // 1 the art, 2 its light part, which gets an edge
    const on = penOf(canvasOf(side, side));
    const off = penOf(canvasOf(side, side));
    const [lit, grey] = [on.createImageData(side, side), off.createImageData(side, side)];
    for (let y = 0; y < art.height; y++)
        for (let x = 0; x < art.width; x++) {
            const from = (y * art.width + x) * 4;
            const [toX, toY] = [x + x0, y + y0];
            if (art.data[from + 3] <= 127 || toX < 0 || toY < 0 || toX >= side || toY >= side) continue;
            const at = toY * side + toX;
            const [red, green, blue] = art.data.subarray(from, from + 3);
            const light = (red * 0.3 + green * 0.59 + blue * 0.11) / 255;
            solid[at] = light > 0.3 ? 2 : 1;
            lit.data.set([red, green, blue, 255], at * 4);
            const level = light * 0.72 + 0.2;
            grey.data.set([236 * level, 238 * level, 246 * level, 165], at * 4);
        }
    const at = (x, y) => (x < 0 || y < 0 || x >= side || y >= side ? 0 : solid[y * side + x]);
    for (let y = 0; y < side; y++)
        for (let x = 0; x < side; x++) {
            if (at(x, y)) continue;
            const to = (y * side + x) * 4;
            if ([at(x - 1, y), at(x + 1, y), at(x, y - 1), at(x, y + 1)].includes(2)) {
                lit.data.set([18, 14, 24, 235], to);
                grey.data.set([18, 14, 24, 130], to);
            } else if (at(x, y - 1)) lit.data.set([0, 0, 0, 95], to);
        }
    on.putImageData(lit, 0, 0);
    off.putImageData(grey, 0, 0);
    return { on: on.canvas, off: off.canvas };
}

/**
 * Turns a world's background from the game into the evening landscape at the top of its pages, off the menu's own
 * thread: scaled up, its daylight sky into dusk, darkened, and darker and greyer still on the left, where the page's
 * title and words stand. Gets { file, world, wide } (the picture as a data URL), answers with an ImageBitmap.
 */

const HEIGHT = 493;
const DAY_SKY = [109, 183, 240];
const between = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const grey = (r, g, b) => (r + g + b) / 3;

// How much of a pixel is daylight sky (0 to 1), and what stays of a cloud there. Colours are 0 to 1, `y` is 0 to 1 down
// the landscape, `mid` the row's middle grey.
const clearSky = (r, g, b) => {
    const off = Math.abs(r - DAY_SKY[0] / 255) + Math.abs(g - DAY_SKY[1] / 255) + Math.abs(b - DAY_SKY[2] / 255);
    return [between(1 - off / 0.12, 0, 1), 0];
};
const desertSky = (r, g, b, y, mid) => [
    between((b - r - 0.06) / 0.12, 0, 1),
    between(grey(r, g, b) - mid, 0, 0.06) * 0.5,
];
const snowSky = (r, g, b, y) => [
    between((b - g + 0.05) / 0.08, 0, 1) * between((0.5 - y) / 0.12, 0, 1),
    between(grey(r, g, b) - 0.62, 0, 0.38) * 0.12,
];

// Per world: its sky (space, smoke and a forest are dark by themselves), how bright the land stays, the row of the
// picture the landscape starts at, and `deep`, for pale water that would lose its colour if it was only darkened. The
// second value of a pair is for a window wider than 1920. Picked on the pictures of game 146.
const LANDS = {
    1: { sky: clearSky, power: [0.5, 0.5], top: [205, 240] },
    2: { sky: desertSky, power: [0.5, 0.5], top: [185, 218] },
    3: { sky: snowSky, power: [0.37, 0.4], top: [122, 156] },
    4: { power: [0.8, 0.8], top: [165, 199] },
    5: { power: [0.55, 0.55], top: [122, 156] },
    6: { power: [0.43, 0.4], top: [200, 234], deep: 1.7 },
    7: { power: [0.31, 0.3], top: [150, 184], deep: 1.9 },
};

/** The part of the picture the landscape shows, `width` wide: its pixels made bigger first, so they stay crisp. */
const enlarge = (picture, top, width) => {
    const scale = width / picture.width;
    const rows = HEIGHT / scale;
    const times = scale > 1.5 ? 4 : 3;
    const big = new OffscreenCanvas(picture.width * times, Math.ceil(rows * times));
    const bigPen = big.getContext("2d");
    bigPen.fillStyle = `rgb(${DAY_SKY})`;
    bigPen.fillRect(0, 0, big.width, big.height);
    bigPen.imageSmoothingEnabled = false;
    bigPen.drawImage(picture, 0, top, picture.width, rows, 0, 0, big.width, rows * times);
    const canvas = new OffscreenCanvas(width, HEIGHT);
    const pen = canvas.getContext("2d");
    pen.imageSmoothingQuality = "high";
    pen.drawImage(big, 0, 0, big.width, rows * times, 0, 0, width, HEIGHT);
    return { canvas, pen };
};

const paint = (pixels, width, { sky, deep = 1 }, power) => {
    const rowGrey = new Float32Array(width);
    for (let row = 0; row < HEIGHT; row++) {
        const y = row / (HEIGHT - 1);
        const up = between(1 - y * 2, 0, 1);
        const down = between(y * 2, 0, 1);
        const evening = [0.055 * up + 0.17 * down, 0.085 * up + 0.27 * down, 0.12 * up + 0.33 * down];
        const start = row * width * 4;
        let mid = 0;
        if (sky === desertSky) {
            for (let x = 0; x < width; x++) {
                const at = start + x * 4;
                rowGrey[x] = grey(pixels[at], pixels[at + 1], pixels[at + 2]) / 255;
            }
            mid = rowGrey.slice().sort()[width >> 1];
        }
        for (let x = 0; x < width; x++) {
            const at = start + x * 4;
            let r = pixels[at] / 255;
            let g = pixels[at + 1] / 255;
            let b = pixels[at + 2] / 255;
            if (deep !== 1) {
                r = r ** deep;
                g = g ** deep;
                b = b ** deep;
            }
            const [air, cloud] = sky ? sky(r, g, b, y, mid) : [0, 0];
            const land = power * (1 - air);
            r = r * land + (evening[0] + cloud) * air;
            g = g * land + (evening[1] + cloud) * air;
            b = b * land + (evening[2] + cloud) * air;
            // From the words on the left, greyer and darker, to the open land on the right.
            const t = between((x / (width - 1) - 0.22) / 0.33, 0, 1);
            const right = t * t * (3 - 2 * t);
            const plain = grey(r, g, b);
            const own = (1 - right) * 0.6 * 0.85 + right * 0.86;
            const flat = plain * 0.15 * 0.6 * (1 - right);
            // Half a shade of noise, so the dark steps show no bands.
            const noise = Math.random() - 0.5;
            pixels[at] = (r * own + flat) * 255 + noise;
            pixels[at + 1] = (g * own + flat) * 255 + noise;
            pixels[at + 2] = (b * own + flat) * 255 + noise;
            pixels[at + 3] = 255;
        }
    }
};

/**
 * What is drawn on `pen`, or null when the graphics card doesn't hand it over. In the Steam game's Chromium 87 such a
 * read says nothing and gives whatever was in that memory, and a worker's canvas can't be kept off the card (readCanvas
 * in utils/index.js does it for the page's). So the first and last pixel are marked, and get their neighbour's colour back.
 */
const readBack = (pen, width) => {
    const mark = [1, 2, 3].map(() => Math.floor(Math.random() * 256));
    pen.fillStyle = `rgb(${mark})`;
    pen.fillRect(0, 0, 1, 1);
    pen.fillRect(width - 1, HEIGHT - 1, 1, 1);
    const image = pen.getImageData(0, 0, width, HEIGHT);
    const { data } = image;
    const last = data.length - 4;
    if (![0, last].every((at) => mark.every((part, i) => data[at + i] === part))) return null;
    data.copyWithin(0, 4, 8);
    data.copyWithin(last, last - 4, last);
    return image;
};

self.onmessage = async ({ data: { file, world, wide } }) => {
    try {
        const picture = await createImageBitmap(await (await fetch(file)).blob());
        const width = wide ? 2308 : 1668;
        const land = LANDS[world];
        let [canvas, pen, image] = [];
        for (let tries = 0; !image && tries < 5; tries++) {
            ({ canvas, pen } = enlarge(picture, land.top[Number(wide)], width));
            image = readBack(pen, width);
        }
        paint(image.data, width, land, land.power[Number(wide)]);
        pen.putImageData(image, 0, 0);
        const bitmap = canvas.transferToImageBitmap();
        self.postMessage({ world, wide, bitmap }, [bitmap]);
    } catch {
        self.postMessage({ world, wide, bitmap: null });
    }
};

/*
 * The arcade's pictures without the slate they stand on: the game draws each upgrade on a tile of its own, and its rarer
 * balls on the shop's panel. Each works on a picture's pixels (RGBA, as getImageData gives them), making the ground
 * around the thing see-through. Checked on all 80 upgrades of game 146 (2026-12-22).
 */

// The tile's own colour. Towards its top right corner it takes a tint, another one per upgrade.
const TILE = [67, 73, 86];
// How far a pixel may stand from the line between the two and still be tile, and from the tile beside it.
const OFF_LINE = 5;
const STEP = 26;

/** Clears every pixel `seeds` holds and what's reached from them, a neighbour at a time, where `reaches(from, to)`. */
const clearFrom = (pixels, width, height, seeds, reaches) => {
    const seen = new Set(seeds);
    const queue = [...seen];
    while (queue.length) {
        const at = queue.pop();
        const x = at % width;
        const next = [x + 1 < width && at + 1, x > 0 && at - 1, at + width < width * height && at + width, at - width];
        for (const to of next) {
            if (to === false || to < 0 || seen.has(to) || !reaches(at * 4, to * 4)) continue;
            seen.add(to);
            queue.push(to);
        }
    }
    for (const at of seen) pixels[at * 4 + 3] = 0;
};

/** An upgrade without its tile. */
const cutUpgrade = (pixels, width, height) => {
    const solid = (i) => pixels[i + 3] > 8;
    let [left, top, right, bottom] = [width, height, -1, -1];
    for (let at = 0; at < width * height; at++) {
        if (!solid(at * 4)) continue;
        const [x, y] = [at % width, Math.floor(at / width)];
        [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x), y];
    }
    if (right < 0) return;
    const corner = (top * width + right) * 4;
    const tint = TILE.map((c, k) => pixels[corner + k] - c);
    const length = tint.reduce((sum, d) => sum + d * d, 0);
    const isTile = (i) => {
        const far = TILE.map((c, k) => pixels[i + k] - c);
        const along =
            length < 200 ? 0 : Math.min(1, Math.max(0, far.reduce((sum, d, k) => sum + d * tint[k], 0) / length));
        return far.every((d, k) => Math.abs(d - along * tint[k]) <= OFF_LINE);
    };
    // The tile shows at its edges, just inside its lit rim, and wherever its plain colour is.
    const seeds = [];
    for (let y = top; y <= bottom; y++) {
        for (let x = left; x <= right; x++) {
            const i = (y * width + x) * 4;
            const onEdge = x === left || x === right || x === right - 2 || y === top || y === top + 2 || y === bottom;
            const isRim = y === top && Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) > 40;
            if (isRim || (onEdge && isTile(i)) || TILE.every((c, k) => pixels[i + k] === c)) seeds.push(i / 4);
        }
    }
    clearFrom(
        pixels,
        width,
        height,
        seeds,
        (from, to) => solid(to) && TILE.every((_, k) => Math.abs(pixels[from + k] - pixels[to + k]) <= STEP)
    );
};

/** A ball without the shop's grey panel; the ball that stands on nothing stays as it is. */
const cutBall = (pixels, width, height) => {
    const isPanel = (i) => {
        const rgb = [pixels[i], pixels[i + 1], pixels[i + 2]];
        const most = Math.max(...rgb);
        return pixels[i + 3] > 8 && most >= 60 && most <= 150 && most - Math.min(...rgb) <= 40;
    };
    const seeds = [];
    for (let at = 0; at < width * height; at++) {
        const [x, y] = [at % width, Math.floor(at / width)];
        if ((x === 0 || y === 0 || x === width - 1 || y === height - 1) && isPanel(at * 4)) seeds.push(at);
    }
    clearFrom(pixels, width, height, seeds, (_, to) => isPanel(to));
};

/** What to cut away, by the kind of picture (getGamePictures); the other kinds come as they are. */
export const CUTOUTS = { arcade: cutUpgrade, "arcade-ball": cutBall };

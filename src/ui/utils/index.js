/**
 * Shared UI Utilities
 * Common functions used across multiple UI files
 */

const isPlainObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);

/**
 * Apply the fields that differ between base and edited onto latest.
 * Everything the user did not touch keeps its value from latest.
 * @param {object} latest - Current settings; mutated and returned
 * @param {object} base - Settings the edits started from
 * @param {object} edited - Settings including the user's edits
 * @returns {object} latest with the edits applied
 */
export function applyConfigEdits(latest, base, edited) {
    for (const [key, value] of Object.entries(edited)) {
        if (isPlainObject(value) && isPlainObject(latest[key])) {
            applyConfigEdits(latest[key], base?.[key], value);
        } else if (JSON.stringify(value) !== JSON.stringify(base?.[key])) {
            latest[key] = value;
        }
    }
    return latest;
}

/**
 * Debounce a function call
 * @param {Function} func - The function to debounce
 * @param {number} wait - Milliseconds to wait
 * @returns {Function} Debounced function
 */
export function debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
        const later = () => {
            clearTimeout(timeout);
            func(...args);
        };
        clearTimeout(timeout);
        timeout = setTimeout(later, wait);
    };
}

/**
 * Convert a game table payload into an index-ordered array.
 * Supports native arrays and object-keyed arrays returned by the bridge.
 * @param {unknown} raw
 * @returns {Array}
 */
export function toIndexedArray(raw) {
    if (Array.isArray(raw)) return raw;
    if (!raw || typeof raw !== "object") return [];
    return Object.keys(raw)
        .sort((a, b) => Number(a) - Number(b))
        .map((k) => raw[k]);
}

/**
 * Bring an element the menu search landed on into view and flash it once (`.search-found`).
 * `find` returns the element or null; it is retried while the page is still rendering it (about 2 s at most). Whoever
 * moved the focus on meanwhile keeps it.
 * @param {() => Element|null} find
 * @param {boolean} [focus] - also focus it (a button or field), or the first field inside it
 */
export function revealFound(find, focus = false, tries = 40, from = document.activeElement) {
    // Always wait a beat first: the page switch and the row's category render on VanJS's next update.
    setTimeout(() => {
        const el = find();
        if (!el || !el.offsetParent) {
            if (tries > 0) revealFound(find, focus, tries - 1, from);
            return;
        }
        showFound(el, focus && document.activeElement === from);
    }, 50);
}

function showFound(el, focus) {
    el.scrollIntoView({ block: "center" });
    el.classList.remove("search-found");
    void el.offsetWidth; // restart the flash when the same row is found twice
    el.classList.add("search-found");
    el.addEventListener("animationend", () => el.classList.remove("search-found"), { once: true });
    el.dispatchEvent(new Event("searchfound"));
    const fields = el.matches("button, input, select") ? [el] : el.querySelectorAll("input, select, textarea, button");
    // Not a Reset that is out of reach until there is something to reset. What was found itself always takes it: one of
    // a grid's slots, of which Tab reaches only one.
    const field = focus && [...fields].find((node) => node.offsetParent && (node === el || node.tabIndex !== -1));
    if (!field) return;
    field.focus();
    // The Enter that picked it may still be held: its repeats must not press the button it found.
    const held = (e) => e.repeat && e.preventDefault();
    field.addEventListener("keydown", held);
    document.addEventListener("keyup", () => field.removeEventListener("keydown", held), { once: true });
}

/**
 * Detect the type of a search query string for display.
 * @param {string} query - The search query
 * @returns {string} The detected type name
 */
export function detectQueryType(query) {
    const trimmed = query.trim();
    if (trimmed === "") return "empty";
    if (trimmed === "null") return "null";
    if (trimmed === "undefined") return "undefined";
    if (trimmed === "true" || trimmed === "false") return "boolean";
    // Check for range query format: "min-max"
    const rangeMatch = trimmed.match(/^(-?\d+(?:\.\d+)?)\s*-\s*(-?\d+(?:\.\d+)?)$/);
    if (rangeMatch) return "range";
    if (!isNaN(Number(trimmed))) return "number";
    return "string";
}

/**
 * Copy text to clipboard using fallback method for cross-origin iframes.
 * Uses a temporary textarea element since Clipboard API is blocked.
 * @param {string} text - Text to copy
 * @returns {boolean} Whether copy succeeded
 */
export function copyToClipboard(text) {
    try {
        const textarea = document.createElement("textarea");
        textarea.value = text;
        textarea.style.position = "fixed";
        textarea.style.left = "-9999px";
        textarea.style.top = "0";
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        const success = document.execCommand("copy");
        document.body.removeChild(textarea);
        return success;
    } catch {
        return false;
    }
}

const kept = new Map(); // job -> its canvas, for the pictures painted in one go
/**
 * An empty canvas for a picture that is read back (getImageData, toDataURL) or drawn on one that is. Not to be resized.
 *
 * The Steam game's Chromium 87 keeps a canvas on the graphics card, whatever `willReadFrequently` says, until it is read
 * the first time; from then on, at that size, it stays off it. A read from the card makes the menu wait, and when it
 * fails the browser says nothing and hands over whatever was in that memory: a picture of noise (2026-12-27). So it is
 * read once here, while there is nothing on it.
 *
 * @param {number} width
 * @param {number} height
 * @param {string} [job] - the same canvas for pictures of this job and size painted in one go, as the first read takes
 *   more than half a millisecond: done with before the job's next one. Without it, a canvas of its own.
 */
export const readCanvas = (width, height, job) => {
    let canvas = kept.get(job);
    if (canvas?.width !== width || canvas.height !== height) {
        canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        canvas.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, 1, 1);
        // Not kept for longer: once the graphics card starts anew, a canvas from before draws nothing anymore.
        if (job && !kept.size) setTimeout(() => kept.clear());
        if (job) kept.set(job, canvas);
    }
    canvas.width = width; // empties it
    return canvas;
};

/**
 * A part of a picture, from `x`, `y`, grown with no smoothing by the smallest whole step that reaches `outWidth` x
 * `outHeight`.
 */
const grownPart = (source, x, y, width, height, outWidth, outHeight) => {
    const step = Math.max(1, Math.ceil(Math.max(outWidth / width, outHeight / height)));
    const grown = readCanvas(width * step, height * step, "grown");
    const grow = grown.getContext("2d");
    grow.imageSmoothingEnabled = false;
    grow.drawImage(source, x, y, width, height, 0, 0, grown.width, grown.height);
    return grown;
};

/**
 * One frame of a picture (frame `index` of a strip of `width`-wide frames) drawn at the canvas's size: grown by the
 * smallest whole step that reaches it with no smoothing, then shrunk smoothly to the exact size, so the pixels stay
 * crisp at any size. The pets and cards pages draw the game's pictures with it.
 */
export const paintFrame = (canvas, source, index, width, height) => {
    const grown = grownPart(source, index * width, 0, width, height, canvas.width, canvas.height);
    const pen = canvas.getContext("2d");
    pen.imageSmoothingEnabled = true;
    pen.imageSmoothingQuality = "high";
    pen.clearRect(0, 0, canvas.width, canvas.height);
    pen.drawImage(grown, 0, 0, canvas.width, canvas.height);
};

/**
 * Put a read of the game in a state, only when it differs from what the state holds: a page that reads again every few
 * seconds gets new objects with the same content each time, and VanJS would draw every row again for them.
 */
export const setIfChanged = (state, next) => {
    if (JSON.stringify(state.rawVal) !== JSON.stringify(next)) state.val = next;
};

/**
 * Parts of pictures (from `x`, `y` of their source) drawn as paintFrame draws a frame, each as a PNG data URL.
 *
 * @param {Array<{ source: CanvasImageSource, x: number, y: number, width: number, height: number, outWidth: number, outHeight: number }>} pictures
 * @returns {string[]}
 */
export const paintUrls = (pictures) =>
    pictures.map(({ source, x, y, width, height, outWidth, outHeight }) => {
        const out = readCanvas(outWidth, outHeight, "out");
        const pen = out.getContext("2d");
        pen.imageSmoothingEnabled = true;
        pen.imageSmoothingQuality = "high";
        pen.drawImage(grownPart(source, x, y, width, height, outWidth, outHeight), 0, 0, outWidth, outHeight);
        return out.toDataURL("image/png");
    });

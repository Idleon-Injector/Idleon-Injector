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

/** A frame of a picture grown, with no smoothing, by the smallest whole step that reaches `outWidth` x `outHeight`. */
const grownFrame = (source, index, width, height, outWidth, outHeight) => {
    const step = Math.max(1, Math.ceil(Math.max(outWidth / width, outHeight / height)));
    const grown = document.createElement("canvas");
    grown.width = width * step;
    grown.height = height * step;
    // Off the graphics card: most are read back at once as an image, which waits for it for 10 ms and more each.
    const grow = grown.getContext("2d", { willReadFrequently: true });
    grow.imageSmoothingEnabled = false;
    grow.drawImage(source, index * width, 0, width, height, 0, 0, grown.width, grown.height);
    return grown;
};

/**
 * One frame of a picture (frame `index` of a strip of `width`-wide frames) drawn at the canvas's size: grown by the
 * smallest whole step that reaches it with no smoothing, then shrunk smoothly to the exact size, so the pixels stay
 * crisp at any size. The pets and cards pages draw the game's pictures with it.
 */
export const paintFrame = (canvas, source, index, width, height) => {
    const grown = grownFrame(source, index, width, height, canvas.width, canvas.height);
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
 * Whole pictures drawn as paintFrame draws one, each as a PNG data URL. All go on one sheet, kept off the graphics
 * card and read once: where a browser keeps it there all the same (the Steam game's Chromium 87), a canvas each waits
 * for it once a picture (105 ms a strip of 40, this 85; measured 2026-12-23).
 *
 * @param {Array<{ source: CanvasImageSource, width: number, height: number, outWidth: number, outHeight: number }>} pictures
 * @returns {string[]}
 */
export const paintUrls = (pictures) => {
    if (!pictures.length) return [];
    const sheet = document.createElement("canvas");
    sheet.width = pictures.reduce((sum, { outWidth }) => sum + outWidth, 0);
    sheet.height = Math.max(...pictures.map(({ outHeight }) => outHeight));
    const pen = sheet.getContext("2d", { willReadFrequently: true });
    pen.imageSmoothingEnabled = true;
    pen.imageSmoothingQuality = "high";
    let at = 0;
    const places = pictures.map(({ source, width, height, outWidth, outHeight }) => {
        const grown = grownFrame(source, 0, width, height, outWidth, outHeight);
        pen.drawImage(grown, at, 0, outWidth, outHeight);
        at += outWidth;
        return at - outWidth;
    });
    const pixels = pen.getImageData(0, 0, sheet.width, sheet.height);
    return pictures.map(({ outWidth, outHeight }, i) => {
        const own = document.createElement("canvas");
        own.width = outWidth;
        own.height = outHeight;
        own.getContext("2d", { willReadFrequently: true }).putImageData(pixels, -places[i], 0);
        return own.toDataURL("image/png");
    });
};

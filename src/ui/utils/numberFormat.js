/**
 * Number formatting utility — matches IdleOn's display style.
 *
 * Thresholds (3 significant digits):
 *   < 1,000          → raw (e.g. 42)
 *   < 1e6            → K   (e.g. 4.32K)
 *   < 1e9            → M   (e.g. 123M)
 *   < 1e12           → B   (e.g. 1.23B)
 *   < 1e15           → T   (e.g. 4.56T)
 *   < 1e18           → Q   (quadrillion)
 *   < 1e21           → QQ  (quintillion)
 *   < 1e24           → QQQ (sextillion)
 *   ≥ 1e24           → Exx (e.g. 1.31E27)
 */
export function formatNumber(value) {
    const n = Number(value);
    if (!isFinite(n)) return String(value);
    if (n < 0) return "-" + formatNumber(-n);

    if (n < 1_000) return n % 1 === 0 ? String(n) : n.toFixed(2);
    if (n < 1e6) return parseFloat((n / 1e3).toPrecision(3)) + "K";
    if (n < 1e9) return parseFloat((n / 1e6).toPrecision(3)) + "M";
    if (n < 1e12) return parseFloat((n / 1e9).toPrecision(3)) + "B";
    if (n < 1e15) return parseFloat((n / 1e12).toPrecision(3)) + "T";
    if (n < 1e18) return parseFloat((n / 1e15).toPrecision(3)) + "Q";
    if (n < 1e21) return parseFloat((n / 1e18).toPrecision(3)) + "QQ";
    if (n < 1e24) return parseFloat((n / 1e21).toPrecision(3)) + "QQQ";

    // 1.31E27 style
    const expStr = n.toExponential(2).toUpperCase().replace("E+", "E");
    return expStr;
}

/**
 * A typed number without the commas between its thousands. Commas left askew by typing inside a number go too
 * ("1,2345"), but one with one or two digits after it, or after a 0, may be a decimal comma ("1,5T", "0,5"): it stays, so
 * the number is refused instead of saved ten times too big.
 */
export const noCommas = (raw) => {
    const typed = String(raw ?? "");
    return /^\s*(0+,|\d+,\d{0,2}(?![\d,]))/.test(typed) ? typed : typed.replace(/,/g, "");
};

/**
 * Parse a formatted number string back to a numeric value.
 * Handles suffixes: K, M, B, T, Q, QQ, QQQ and scientific Exx notation.
 * Returns null if the string cannot be parsed.
 *
 * @param {string} str
 * @returns {number|null}
 */
export function parseNumber(str) {
    if (str === null || str === undefined) return null;
    const s = String(str).trim();
    if (s === "" || s === "-") return null;

    // Plain number
    const plain = Number(s);
    if (!isNaN(plain)) return plain;

    // Scientific Exx notation (e.g. 1.3E27, 1.3e27, E27)
    // Supports an optional coefficient, e.g. "1.31E27" or just "E27" (which implies 1E27)
    const eMatch = s.match(/^(\d+(?:\.\d+)?)?[eE](\+?-?\d+)$/);
    if (eMatch) {
        const coeff = eMatch[1] ? Number(eMatch[1]) : 1;
        const exp = Number(eMatch[2]);
        return coeff * Math.pow(10, exp);
    }

    // Order matters — longer suffixes must be checked first
    const suffixes = [
        ["QQQ", 1e21],
        ["QQ", 1e18],
        ["Q", 1e15],
        ["T", 1e12],
        ["B", 1e9],
        ["M", 1e6],
        ["K", 1e3],
    ];

    for (const [suffix, mult] of suffixes) {
        if (s.toUpperCase().endsWith(suffix.toUpperCase())) {
            const n = Number(s.slice(0, -suffix.length));
            if (!isNaN(n)) return n * mult;
        }
    }

    return null;
}

const FORMATTED_PRECISION = 3;

/**
 * Compute a meaningful +/− step for a number displayed by `formatNumber`.
 * Returns the value of the least significant displayed digit so that
 * pressing +/− always produces a visible change in the formatted output.
 *
 * @param {number} value
 * @returns {number}
 */
export function formattedStep(value) {
    const n = Math.abs(Number(value));
    if (!isFinite(n) || n < 1000) return 1;
    const exp = Math.floor(Math.log10(n));
    return Math.pow(10, exp - (FORMATTED_PRECISION - 1));
}

/** A time left in hours, rounded up to the minute: "45m", "1h 12m", "2d 3h". */
export function formatTimeLeft(hours) {
    const minutes = Math.ceil(hours * 60);
    const days = Math.floor(minutes / 1440);
    const rest = minutes % 1440;
    if (days) return `${days}d ${Math.floor(rest / 60)}h`;
    return rest >= 60 ? `${Math.floor(rest / 60)}h ${rest % 60}m` : `${rest}m`;
}

/** How long ago a moment was: "just now", "5 min ago", "3 h ago", "2 days ago". */
export const ago = (at) => {
    const minutes = Math.floor((Date.now() - at) / 60e3);
    if (minutes < 1) return "just now";
    if (minutes < 60) return `${minutes} min ago`;
    if (minutes < 1440) return `${Math.floor(minutes / 60)} h ago`;
    const days = Math.floor(minutes / 1440);
    return days === 1 ? "1 day ago" : `${days} days ago`;
};

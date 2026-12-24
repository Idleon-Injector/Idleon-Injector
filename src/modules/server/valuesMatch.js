/**
 * Whether the game kept a value it was given, by the value read back: the WebUI's own rule (matchesVerifiedValue in
 * src/ui/services/api.js, which the server can't import; a test holds the two together). A number may come back as its
 * string, true and false as 1 and 0, and the order of an object's keys doesn't count.
 */
const sorted = (value) => {
    if (Array.isArray(value)) return value.map(sorted);
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(
        Object.keys(value)
            .sort()
            .map((key) => [key, sorted(value[key])])
    );
};
const asNumber = (value) => (typeof value === "string" && value.trim() ? Number(value) : value);
const asBoolean = (value) => {
    if (value === true || value === 1) return true;
    if (value === false || value === 0) return false;
    return { true: true, 1: true, false: false, 0: false }[String(value).trim().toLowerCase()];
};

const valuesMatch = (expected, actual) => {
    if (typeof expected === "number") return Object.is(expected, asNumber(actual));
    if (typeof expected === "string") return String(actual) === expected;
    if (typeof expected === "boolean") return asBoolean(actual) === expected;
    if (expected && typeof expected === "object")
        return JSON.stringify(sorted(actual)) === JSON.stringify(sorted(expected));
    return expected === actual;
};

module.exports = { valuesMatch };

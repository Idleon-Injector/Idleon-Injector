/**
 * Utility functions for the Idleon Cheat Injector
 *
 * This module provides helper functions for object serialization and configuration
 * management, particularly for converting JavaScript objects with functions to/from
 * string representations for injection and API communication.
 */

const { createLogger } = require("./logger");

const log = createLogger("Helpers");

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

/**
 * Write a config value as JavaScript source, for the injected config and config.custom.js. Strings are
 * escaped, null stays null, and functions and RegExps (nomore patterns) are written as their source.
 * @param {*} value - The value to write
 * @param {string} [indent] - Indentation of the line the value starts on
 * @returns {string} JavaScript source that evaluates to the value
 */
const objToString = (value, indent = "") => {
    if (typeof value === "function" || value instanceof RegExp) return value.toString();
    if (value === undefined) return "undefined";
    if (typeof value === "number") return String(value); // keeps NaN and Infinity, which JSON writes as null
    if (value === null || typeof value !== "object") return JSON.stringify(value);
    const inner = `${indent}    `;
    if (Array.isArray(value)) return `[${value.map((item) => objToString(item, indent)).join(", ")}]`;
    const keys = Object.keys(value);
    if (!keys.length) return "{}";
    const lines = keys.map(
        (key) => `${inner}${IDENTIFIER.test(key) ? key : JSON.stringify(key)}: ${objToString(value[key], inner)},`
    );
    return `{\n${lines.join("\n")}\n${indent}}`;
};

// JSON has no RegExp, so a nomore pattern travels as "/source/flags". Only list items are read back
// this way: a plain text setting such as a folder path can look the same.
const REGEXP_LITERAL = /^\/(.+)\/([dgimsuy]*)$/;
const regExpToJson = (value) => (value instanceof RegExp ? String(value) : value);
const toJson = (value) => JSON.stringify(value, (key, item) => regExpToJson(item));

/**
 * Turn "/source/flags" list items back into RegExps, in place.
 * @param {*} value - Config parsed from JSON
 * @returns {*} The same config with its patterns restored
 */
const reviveRegExps = (value) => {
    if (Array.isArray(value)) {
        return value.map((item) => {
            const match = typeof item === "string" && REGEXP_LITERAL.exec(item);
            if (!match) return item;
            try {
                return new RegExp(match[1], match[2]);
            } catch {
                return item;
            }
        });
    }
    if (value && typeof value === "object") {
        for (const key of Object.keys(value)) value[key] = reviveRegExps(value[key]);
    }
    return value;
};

/**
 * Helper function to prepare config for JSON serialization, converting functions to strings
 * @param {Object} obj - The configuration object to prepare
 * @returns {Object} Object with functions converted to strings
 */
const prepareConfigForJson = (obj) => {
    const result = {};
    for (const key in obj) {
        if (Object.hasOwnProperty.call(obj, key)) {
            const value = obj[key];
            if (typeof value === "function") {
                result[key] = value.toString();
            } else if (Array.isArray(value)) {
                result[key] = value.map(regExpToJson);
            } else if (typeof value === "object" && value !== null) {
                result[key] = prepareConfigForJson(value);
            } else {
                result[key] = value;
            }
        }
    }
    return result;
};

/**
 * Helper function to parse config from JSON, converting function strings back to functions
 * @param {Object} obj - The configuration object to parse
 * @param {Object} [options]
 * @param {boolean} [options.strict] - Throw for code that doesn't parse, instead of keeping it as text
 * @returns {Object} Object with function strings converted back to functions
 */
const parseConfigFromJson = (obj, { strict = false } = {}) => {
    const result = {};
    for (const key in obj) {
        if (Object.hasOwnProperty.call(obj, key)) {
            let value = obj[key];
            if (typeof value === "string") {
                const trimmedValue = value.trim();
                // Check if it looks like an arrow function string: (t) => ..., (t, args) => ..., t => ...
                if (/^(\(.*\)|[\w$]+)\s*=>/.test(trimmedValue)) {
                    try {
                        value = new Function(`return (${trimmedValue})`)();
                    } catch (e) {
                        if (strict) throw new Error(`The code has a mistake: ${e.message}`, { cause: e });
                        log.warn(
                            `Failed to convert arrow function string for key '${key}': ${e.message}. Keeping as string.`
                        );
                    }
                }
            } else if (typeof value === "object" && value !== null && !Array.isArray(value)) {
                value = parseConfigFromJson(value, { strict });
            }
            result[key] = value;
        }
    }
    return result;
};

/**
 * Recursively filters an object to only include keys that exist in the template object.
 * @param {Object} target - The object to filter
 * @param {Object} template - The template object acting as the schema
 * @param {Object} [defaults] - The default values: where one is {}, a map a page fills (the Wardrobe's golden food per
 *   character), every key of the target is taken
 * @returns {Object} A new object with only the keys that exist in the template
 */
const filterByTemplate = (target, template, defaults) => {
    if (target === null || target === undefined || template === null || template === undefined) {
        return undefined;
    }

    if (
        typeof target !== "object" ||
        Array.isArray(target) ||
        typeof template !== "object" ||
        Array.isArray(template)
    ) {
        return target;
    }

    const filtered = {};
    for (const key in target) {
        if (Object.hasOwnProperty.call(target, key) && Object.hasOwnProperty.call(template, key)) {
            const targetVal = target[key];
            const templateVal = template[key];

            if (typeof targetVal === "object" && targetVal !== null && !Array.isArray(targetVal)) {
                const map = defaults?.[key]?.constructor === Object && !Object.keys(defaults[key]).length;
                const nestedFiltered = map ? targetVal : filterByTemplate(targetVal, templateVal, defaults?.[key]);
                if (nestedFiltered !== undefined) {
                    filtered[key] = nestedFiltered;
                }
            } else {
                filtered[key] = targetVal;
            }
        }
    }
    return Object.keys(filtered).length > 0 ? filtered : undefined;
};

/**
 * Recursively compares two objects and returns only the properties from `current`
 * that differ from `defaultObj`. Used to save only user overrides to config.custom.js.
 * @param {Object} current - The current full configuration object
 * @param {Object} defaultObj - The default configuration object to compare against
 * @returns {Object} An object containing only the properties that differ from defaults
 */
const getDeepDiff = (current, defaultObj) => {
    if (current === null || current === undefined) {
        return current;
    }
    if (defaultObj === null || defaultObj === undefined) {
        return current;
    }
    if (typeof current !== "object" || Array.isArray(current)) {
        if (toJson(current) !== toJson(defaultObj)) {
            return current;
        }
        return undefined;
    }

    // Helper to normalize values for comparison (handles function strings vs actual functions)
    const normalizeForComparison = (val) => {
        if (typeof val === "function") {
            return val.toString();
        }
        if (typeof val === "string" && /^(\(.*\)|[\w$]+)\s*=>/.test(val.trim())) {
            // It's already a stringified arrow function
            return val.trim();
        }
        return val;
    };

    const diff = {};
    for (const key in current) {
        if (Object.hasOwnProperty.call(current, key)) {
            const currentVal = current[key];
            const defaultVal = defaultObj ? defaultObj[key] : undefined;

            if (typeof currentVal === "object" && currentVal !== null && !Array.isArray(currentVal)) {
                const nestedDiff = getDeepDiff(currentVal, defaultVal);
                if (nestedDiff !== undefined && Object.keys(nestedDiff).length > 0) {
                    diff[key] = nestedDiff;
                }
            } else {
                const normalizedCurrent = normalizeForComparison(currentVal);
                const normalizedDefault = normalizeForComparison(defaultVal);

                const currentStr =
                    typeof normalizedCurrent === "string" && /^(\(.*\)|[\w$]+)\s*=>/.test(normalizedCurrent)
                        ? normalizedCurrent
                        : toJson(normalizedCurrent);
                const defaultStr =
                    typeof normalizedDefault === "string" && /^(\(.*\)|[\w$]+)\s*=>/.test(normalizedDefault)
                        ? normalizedDefault
                        : toJson(normalizedDefault);

                if (currentStr !== defaultStr) {
                    diff[key] = currentVal;
                }
            }
        }
    }

    return Object.keys(diff).length > 0 ? diff : undefined;
};

/**
 * Validates custom configuration against default configuration types.
 * If a type mismatch is found, it logs an error and removes the key from source
 * so it reverts to the default value during merge.
 * @param {Object} target - Default configuration object (reference)
 * @param {Object} source - Custom configuration object (to be validated and cleaned)
 * @param {string} prefix - Path prefix for logging
 */
const validateConfig = (target, source, prefix = "") => {
    if (!source || typeof source !== "object" || Array.isArray(source)) {
        return;
    }

    for (const key in source) {
        if (!Object.prototype.hasOwnProperty.call(source, key)) continue;

        const fullPath = prefix ? `${prefix}.${key}` : key;
        // Own keys only: a saved map key such as "constructor" isn't checked against what every object inherits.
        const targetValue = Object.prototype.hasOwnProperty.call(target, key) ? target[key] : undefined;
        const sourceValue = source[key];

        // Only validate if the key exists in the default config. A null default ("none", e.g. bubblesLinearLevel) says
        // nothing about the type, and typeof null is "object": a saved number there must stay.
        if (targetValue !== undefined && targetValue !== null) {
            const targetType = typeof targetValue;
            const sourceType = typeof sourceValue;

            if (targetType !== sourceType) {
                log.error(`${fullPath} must be a ${targetType}, received '${sourceType}'`);
                delete source[key];
                continue;
            }

            // Recurse for nested objects (excluding null and arrays)
            if (
                targetType === "object" &&
                targetValue !== null &&
                sourceValue !== null &&
                !Array.isArray(targetValue)
            ) {
                validateConfig(targetValue, sourceValue, fullPath);
            }
        }
    }
};

module.exports = {
    objToString,
    reviveRegExps,
    prepareConfigForJson,
    parseConfigFromJson,
    filterByTemplate,
    getDeepDiff,
    validateConfig,
};

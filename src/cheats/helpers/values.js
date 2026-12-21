/**
 * Values Helper
 *
 * Common value calculations and state accessors used across multiple cheat files.
 */

import { cheatConfig } from "../core/state.js";

/**
 * Get a multiply value from cheatConfig, defaulting to 1 if not set, or set to something that isn't a number: a
 * hand-edited config can hold text, and NaN from here ends up in item amounts.
 * @param {string} key - The key in cheatConfig.multiply
 * @returns {number} The multiplier value
 */
export const getMultiplyValue = (key) => {
    const value = parseFloat(cheatConfig?.multiply?.[key]);
    return Number.isFinite(value) ? value : 1;
};

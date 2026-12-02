/**
 * Values Helper
 *
 * Common value calculations and state accessors used across multiple cheat files.
 */

import { cheatConfig } from "../core/state.js";

/**
 * Get a multiply value from cheatConfig, defaulting to 1 if not set.
 * @param {string} key - The key in cheatConfig.multiply
 * @returns {number} The multiplier value
 */
export const getMultiplyValue = (key) => cheatConfig?.multiply?.[key] ?? 1;

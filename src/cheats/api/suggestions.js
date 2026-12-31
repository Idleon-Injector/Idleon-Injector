/**
 * Suggestions API
 *
 * Functions for CLI/WebUI autocomplete:
 * - getAutoCompleteSuggestions
 */

import { cheats } from "../core/registration.js";
import { bulkTypeBlacklist, HIDE_BARE_COMMANDS } from "../constants.js";
import { itemDefs, monsterDefs, itemTypes, gga } from "../core/globals.js";
import { getAllBundles } from "../helpers/bundles.js";
import { canDrop } from "../helpers/dropOnChar.js";

/**
 * Helper to add choices from an object's keys.
 * @param {Array} choices - Target array to push choices to
 * @param {object} source - Source object to iterate keys
 * @param {function} formatter - (key, item) => choice | choice[] | null
 */
function addChoices(choices, source, formatter) {
    if (!source) return;
    for (const key of Object.keys(source)) {
        const result = formatter(key, source[key]);
        if (!result) continue;
        if (Array.isArray(result)) {
            choices.push(...result);
        } else {
            choices.push(result);
        }
    }
}

/**
 * Get autocomplete suggestions for the CLI/WebUI.
 * @returns {Array<{value: string, message: string, category: string, needsParam?: boolean, toggle?: boolean, dangerous?: boolean}> | null}
 *   null while the game hasn't loaded its data yet (asked again later)
 */
export function getAutoCompleteSuggestions() {
    if (!gga) return null;
    const choices = [];
    const pendingProviders = new Map(Object.entries(cheats).filter(([, definition]) => definition.suggestions));
    const addCommandSuggestions = (name) => {
        const definition = pendingProviders.get(name);
        if (!definition) return;
        choices.push(...definition.suggestions());
        pendingProviders.delete(name);
    };

    // "cheats" is the first choice
    if (cheats.cheats) {
        choices.push({
            value: "cheats",
            message: cheats.cheats.message || "list available cheats",
        });
    }

    const allBundles = getAllBundles();

    // cheat commands (skip "cheats" since it's already added as first)
    addChoices(choices, cheats, (name, def) => {
        if (name === "cheats") return null;
        if (HIDE_BARE_COMMANDS.has(name)) return null;
        return {
            value: name,
            message: def.message || "",
            ...(def.needsParam && { needsParam: true }),
            ...(def.toggle && { toggle: true }),
        };
    });

    // item commands (drop, nomore, multiplestacks)
    addChoices(choices, itemDefs, (code, item) => {
        if (!item.h.displayName) return null;
        let name;
        // get the right message names for the cards
        if (code.startsWith("Cards")) {
            name = monsterDefs[item.h.desc_line1]?.h.Name?.replace(/_/g, " ") ?? item.h.desc_line1;
        } else {
            name = item.h.displayName.replace(/_/g, " ");
        }
        // filtering out ui items named strung jewels
        if (code !== "Quest66" && name === "Strung Jewels") return null;

        return [
            ...(canDrop(code) ? [{ value: `drop ${code}`, message: name, needsParam: true }] : []),
            { value: `nomore ${code}`, message: name },
            { value: `multiplestacks ${code}`, message: name, needsParam: true },
        ];
    });

    // monster spawns
    addChoices(choices, monsterDefs, (code, monster) => {
        if (!monster.h.Name) return null;
        const name = monster.h.Name.replace(/_/g, " ");
        return { value: `spawn ${code}`, message: name, needsParam: true };
    });

    // Keep migrated command groups in their legacy autocomplete positions.
    addCommandSuggestions("w6 sumunit");
    addCommandSuggestions("keychain");

    // bulk item types
    for (const type of itemTypes) {
        if (bulkTypeBlacklist.has(type)) continue;
        choices.push({
            value: `bulk ${type}`,
            message: `Drop all ${type} items`,
            needsParam: true,
        });
    }

    // Both pack pickers use the same catalog. Un-buy checks ownership and paid packs when it runs.
    for (const [name, code] of allBundles) {
        choices.push({
            value: `buy ${code}`,
            message: name + " (One Time Use, does not provide gems and pets)",
        });
        choices.push({ value: `unbuy ${code}`, message: name });
    }

    addCommandSuggestions("class");
    addCommandSuggestions("lvl");

    // game attributes (gga)
    for (const key of Object.keys(gga)) {
        choices.push({
            value: `gga ${key}`,
            message: "",
        });
    }

    addCommandSuggestions("w4 chips");

    // Remaining providers follow the legacy groups, including jar gems.
    for (const name of pendingProviders.keys()) {
        addCommandSuggestions(name);
    }

    // Each suggestion takes the group of the cheat it runs (the longest registered name it starts with), and is
    // marked when that cheat can damage the account, so the WebUI can ask before running it.
    for (const choice of choices) {
        const words = choice.value.split(" ");
        for (let i = words.length; i > 0; i--) {
            const definition = cheats[words.slice(0, i).join(" ")];
            if (!definition) continue;
            choice.category = definition.category;
            if (definition.dangerous) choice.dangerous = true;
            break;
        }
    }

    return choices;
}

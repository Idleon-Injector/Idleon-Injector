/**
 * What the masterclasses' pages (Classes: Grimoire, Compass, Tesseract, Royal Armory) share, each an UpgradesPage: a
 * game's upgrade list read in its order, as that page's things with what each gives now, and what the class spends.
 */

import { gga, readCList, readComputedMany } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { bonusText, cleanName, normalCase, toInt, toNum } from "./accountShared.js";
import { upgradeWords } from "./components/UpgradesPage.js";

/** The game's max level for an upgrade without one. */
const NO_MAX = 999999;
// The game's own placeholders: pages still to come in the Grimoire and Tesseract, the Compass's last abominations.
const PLACEHOLDERS = ["These_pages_are_missing...", "Titan_doesnt_exist"];

// "Knockout!_(#)_製": the name before the game's marks; one the game writes in capitals ("FULL_CLEAR") in normal case.
const upgradeName = (raw) => {
    const name = cleanName(raw, "", { stripMarker: true })
        .replace(/\s*\(#\)$/, "")
        .trim();
    return name === name.toUpperCase() ? normalCase(name) : name;
};

// The bonus is the part of the game's line that holds its number ("You have slain the carrot abomination! @ +{%
// Tempest Move Speed": "Tempest Move Speed").
const upgradeBonus = (line) => {
    const parts = String(line ?? "").split("_@_");
    return bonusText(parts.find((part) => /[{}]/.test(part)) ?? parts[0]);
};

/**
 * A masterclass's upgrades, in the game's order, its placeholders left out.
 *
 * @param {object} opts
 * @param {string} opts.definitions the game's list ("GrimoireUpg"): [0] name, [maxAt] max level, the last its line
 * @param {number} [opts.maxAt] where a definition keeps its max level
 * @param {string|null} [opts.orderPath] a game list of upgrade numbers to follow instead ("Research[43]")
 * @param {(def: Array) => boolean} [opts.only] which of the list this page or tab holds
 * @param {(key: string, read: () => Promise<*>) => Promise<*>} [opts.share] one read of a list for a page's tabs
 */
export const readUpgrades = async ({
    definitions,
    maxAt = 4,
    orderPath = null,
    only = () => true,
    share = (_key, read) => read(),
}) => {
    const readList = (path) => share(`CustomLists.h.${path}`, () => readCList(path));
    const [rawDefs, rawOrder] = await Promise.all([readList(definitions), orderPath ? readList(orderPath) : null]);
    const defs = toIndexedArray(rawDefs ?? []).map((raw) => toIndexedArray(raw ?? []));
    const order = rawOrder ? toIndexedArray(rawOrder).map(Number) : defs.map((_, n) => n);
    return order
        .map((n, position) => ({ n, position, def: defs[n] }))
        .filter(({ def }) => def && def[0] && !PLACEHOLDERS.includes(def[def.length - 1]) && only(def))
        .map(({ n, position, def }) => {
            const max = toInt(def[maxAt], { min: 0 });
            return {
                n,
                // The game's place for it: the Royal Armory's shelf.
                shelf: position + 1,
                raw: String(def[0]),
                name: upgradeName(def[0]),
                bonus: upgradeBonus(def[def.length - 1]),
                line: String(def[def.length - 1] ?? ""),
                max: max > 0 && max < NO_MAX ? max : null,
            };
        });
};

/** Each world's portal, for a map nothing is fought on (a town). */
export const WORLD_PORTALS = ["green", "orange", "blue", "purple", "red", "w6", "w7"].map((name) => `town:${name}`);

/** The upgrades' second button (a group's `reset`). */
export const RESET_ALL = { label: "Reset all", verb: "Reset", to: "to 0" };

/**
 * The upgrades as an UpgradesPage's things: `levels` as the game holds them at `levelsPath`, `pictureOf(n)` the picture's
 * name. `line` is the game's own sentence; its number is asked of the game (`givesNow`).
 */
export const upgradeThings = ({ upgrades, levels, levelsPath, pictureOf }) => {
    const held = toIndexedArray(levels ?? []);
    return upgrades.map((upgrade) => ({
        id: `${levelsPath}[${upgrade.n}]`,
        name: upgrade.name,
        picture: pictureOf(upgrade.n),
        words: upgradeWords(upgrade.line),
        upgrade,
        fields: [
            {
                path: `${levelsPath}[${upgrade.n}]`,
                // The level the game holds, above the max too (the game counts it all): Max all lowers it.
                value: toInt(held[upgrade.n], { min: 0 }),
                max: upgrade.max,
                limit: NO_MAX,
            },
        ],
    }));
};

/** What each upgrade gives at its level now, as UpgradesPage's `gives` takes it: the game works the numbers out. */
export const givesNow = (namespace, name) => async (things) => {
    const upgrades = things.filter(({ upgrade }) => upgrade);
    const given = await readComputedMany(
        namespace,
        name,
        upgrades.map(({ upgrade }) => [upgrade.n, 0])
    );
    return upgrades.flatMap(({ id, upgrade }, i) =>
        given[i]?.ok && Number.isFinite(given[i].value)
            ? [[id, upgradeWords(upgrade.line, () => given[i].value).now(0)]]
            : []
    );
};

/** What the class spends, as small tiles over its upgrades: { name, picture, option, full? }, by their account options. */
export const spentThings = async (spent) => {
    const values = await Promise.all(spent.map(({ option }) => gga(`OptionsListAccount[${option}]`)));
    return spent.map(({ option, ...thing }, i) => ({
        id: `option-${option}`,
        // What the class collects lies small in its frame.
        ...(thing.picture.endsWith("_x1") && { trim: true }),
        ...thing,
        fields: [
            {
                path: `OptionsListAccount[${option}]`,
                label: "Amount",
                value: Math.max(0, toNum(values[i], 0)),
                running: true,
            },
        ],
    }));
};

// The Compass's own pictures; the ones after them are shared by upgrades of a kind.
const COMPASS_PICTURES = 106;
/** Reads which picture Compass upgrade n has, as the game picks it (CustomMaps.CompassIconz, else n's own). */
export const readCompassPictures = async () => {
    // An object with numbers for keys comes as a list with holes: null for an upgrade with a picture of its own.
    const shared = (await gga("CustomMaps.h.CompassIconz.h").catch(() => null)) ?? [];
    return (n) => {
        if ((shared[n] ?? null) !== null) return String(COMPASS_PICTURES + Number(shared[n]));
        return n < COMPASS_PICTURES ? String(n) : "";
    };
};

import van from "../../../../vendor/van-1.6.0.js";
import { readCList, readGgaEntries } from "../../../../services/api.js";
import { toIndexedArray } from "../../../../utils/index.js";
import { normalCase } from "../accountShared.js";
import { rowSaving } from "../autoSave.js";
import { GamePicture, loadPictures } from "./GamePicture.js";
import { PictureRow } from "./PictureRow.js";

/** Each character's class by its name: its number (its picture's name) and what it's called. */
export const readClasses = async (roster) => {
    const [classNames, entries] = await Promise.all([
        readCList("ClassNames"),
        readGgaEntries("PlayerDATABASE.h", roster, ["CharacterClass"]),
    ]);
    const list = toIndexedArray(classNames);
    const classes = {};
    for (const name of roster) {
        const number = Number(entries[name]?.h?.CharacterClass ?? entries[name]?.CharacterClass);
        const raw = list[number];
        // The game's capitals in normal case ("Death Bringer").
        if (typeof raw === "string" && raw.length > 1)
            classes[name] = { number: String(number), label: normalCase(raw) };
    }
    return classes;
};

/** Each character's class by its name, in normal case. */
export const classesOf = async (roster) =>
    Object.fromEntries(Object.entries(await readClasses(roster)).map(([name, { label }]) => [name, label]));

// The white figure Account has in the sidebar: for every character at once, and for one whose class can't be read.
export const FIGURE = "1";

/**
 * The character a page shows (Levels, Prayers, Traps), picked on the line under the title out of everyone the account
 * has: each its class's picture, its name and its class (PictureRow). Picking one calls `onChange` with
 * `{ target: { value } }`, the value `getValue` gives that name.
 *
 * @param {object} opts
 * @param {string} opts.id
 * @param {{ val: string }} opts.selected
 * @param {() => boolean} opts.disabled while it reads or saves: a press then waits for its end (PictureRow's `busy`)
 * @param {(event: { target: { value: string } }) => *} opts.onChange
 * @param {() => string} [opts.info] a line about that character
 * @param {(name: string) => string} [opts.getValue]
 * @param {() => boolean} [opts.stay] whether a save that failed holds the page on its character (PictureRow)
 * @param {string} [opts.className]
 */
export const createCharacterSelector = ({
    id,
    selected,
    disabled,
    onChange,
    info,
    getValue = (name) => name,
    stay,
    className,
}) => {
    const names = van.state([]);
    const classes = van.state({});
    const pictures = van.state(false);
    const valueOf = (name) => String(getValue(name, names.val.indexOf(name)));
    const node = PictureRow({
        id,
        name: "Character",
        options: () =>
            names.val.map((name) => ({
                id: valueOf(name),
                label: name,
                note: () => classes.val[name]?.label ?? "",
                art: (size) =>
                    GamePicture({
                        kind: "class",
                        name: () => classes.val[name]?.number ?? FIGURE,
                        shown: pictures,
                        ...size,
                    }),
            })),
        picked: () => String(selected.val),
        onPick: (value) => onChange({ target: { value } }),
        // A row's save loop too: a second number typed while the first one writes belongs to this character.
        busy: () => disabled() || rowSaving(),
        stay,
        info,
        className,
        folds: true, // up to twelve of them, all in sight
    });

    let asked = "";
    return {
        node,
        /**
         * Shows these characters, with their classes and pictures: wait for it before the page's rows show, and nothing
         * comes in later and moves them. Read once for the same characters, again while something is missing.
         */
        setCharacters: async (next) => {
            const key = JSON.stringify(next);
            const same = key === JSON.stringify(names.val);
            if (same && pictures.val && next.some((name) => classes.val[name])) return;
            asked = key;
            // ponytail: a class is only a reminder under the name; without it the names still pick.
            const read = await readClasses(next).catch(() => ({}));
            const numbers = Object.values(read).map(({ number }) => number);
            await loadPictures("class", [...new Set([FIGURE, ...numbers])], pictures);
            if (asked !== key) return;
            classes.val = read;
            if (!same) names.val = [...next];
        },
    };
};

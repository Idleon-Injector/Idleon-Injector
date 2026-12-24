/**
 * The account's characters as a pick on a press page: each with its class and its name, on or off by itself (who did a
 * star sign, who wears a skin). `readPeople` reads who there is.
 */
import van from "../../../../vendor/van-1.6.0.js";
import { gga, readGgaEntries } from "../../../../services/api.js";
import { art, loadArt } from "../../../../services/gamePictures.js";
import { pictureIn } from "./PressPage.js";
import { PressPick } from "./PressParts.js";

const { img, span, wbr } = van.tags;

const FACE = [44, 44];
/** The most characters an account can have. */
export const MOST_PEOPLE = 12;

/** The account's characters: each its number (from 1), its name and its class's picture ("1" where it can't be read). */
export const readPeople = async () => {
    const raw = await gga("GetPlayersUsernames");
    const source = raw?.h ?? raw ?? {};
    const named = Array.from({ length: MOST_PEOPLE }, (_, i) => ({ number: i + 1, name: source[i] })).filter(
        ({ name }) => typeof name === "string" && name.trim() && !name.startsWith("__")
    );
    // ponytail: a class is only a reminder over the name; without it the names still pick.
    const entries = await readGgaEntries(
        "PlayerDATABASE.h",
        named.map(({ name }) => name),
        ["CharacterClass"]
    ).catch(() => ({}));
    const people = named.map((each) => ({
        ...each,
        picture: String(entries[each.name]?.h?.CharacterClass ?? entries[each.name]?.CharacterClass ?? 1),
    }));
    await loadArt("class", ["1", ...people.map(({ picture }) => picture)]);
    // A class the game has no picture for (0, or one newer than the menu knows) is the figure too.
    return people.map((each) => (art.get(`class:${each.picture}`) ? each : { ...each, picture: "1" }));
};

/**
 * `people`: readPeople's; `on(number)`, `save(number)` and the rest as PressPick's. Each is a save by itself, so
 * `failure(number)` gives its own reason, and the line says whose it is.
 */
export const PressFaces = ({ people, ...pick }) =>
    PressPick({
        ...pick,
        said: () =>
            people
                .filter(({ number }) => pick.failure(number).val)
                .map(({ number, name }) => `${name}: ${pick.failure(number).val}`)
                .join(". "),
        className: "press-faces",
        box: FACE,
        options: people.map(({ number, name, picture }) => ({
            id: number,
            // A long name breaks at its underscores.
            label: span({ title: name }, ...name.split("_").flatMap((part, i) => (i ? ["_", wbr(), part] : [part]))),
            art: img({ alt: "", src: () => pictureIn(`class:${picture}`, FACE) }),
        })),
    });

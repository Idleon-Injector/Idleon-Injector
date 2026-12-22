/**
 * The world maps' places: open or lock one, the way to it, or a whole world (see helpers/mapPlaces.js). A place is its
 * map number (map status lists them); the character is the one in play, or the one named last (`map open 57 Name`), or
 * `*` for all: Account > Map names the character it shows.
 */

import { defineCheat } from "../core/registration.js";
import { cList } from "../core/globals.js";
import {
    EVERYONE,
    lockPlace,
    lockWorld,
    mapPlaces,
    openPlace,
    openWay,
    openWorld,
    undoPlaces,
} from "../helpers/mapPlaces.js";

const nameOf = (id) => cList.MapDispName[id].replace(/_/g, " ");
const count = (n, one, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
const whose = (names, all) => (all ? `all ${count(names.length, "character")}` : names[0]);

// The places the game keeps shut until enough characters have them open.
const stillShut = (waiting) =>
    waiting
        .map(({ id, need, have }) => ` ${nameOf(id)} stays shut until ${need} characters have it open, ${have} so far.`)
        .join("");

// [command, what it does, its number, an example, the change, its word for one place]
const CHANGES = [
    ["open", "Open one place", "place", 57, openPlace, "opened"],
    ["way", "Open a place and every locked one on the way to it", "place", 57, openWay, "opened"],
    ["lock", "Lock one place", "place", 57, lockPlace, "locked"],
    ["openall", "Open every place of a world", "world", 2, openWorld, "opened"],
    ["lockall", "Lock every place of a world", "world", 2, lockWorld, "locked"],
];

defineCheat({
    name: "map",
    category: "Unlocks",
    message: "world map places",
    registerParent: false,
    subcheats: [
        ...CHANGES.map(([name, what, unit, example, change, done]) => ({
            name,
            message: `${what}. Usage: map ${name} [${unit}] [character, or ${EVERYONE} for all]`,
            needsParam: true,
            // A lock can clear Death Note kills.
            dangerous: done === "locked",
            fn: ([, id, ...character]) => {
                if (!id) throw new Error(`Say which ${unit}, like map ${name} ${example}`);
                const who = character.join(" ") || undefined;
                const { characters, places, cleared, waiting } = change(Number(id), who);
                const of = whose(characters, who === EVERYONE);
                const waits = done === "opened" ? stillShut(waiting) : "";
                if (!places.length && waits) return `Nothing to change for ${of}.${waits}`;
                if (!places.length) return `Nothing to change for ${of}: already ${done === "opened" ? "open" : done}.`;
                const which = places.length === 1 ? nameOf(places[0]) : count(places.length, "place");
                const lost = cleared ? ` ${count(cleared, "Death Note kill")} cleared.` : "";
                return `${which} ${done} for ${of}.${lost}${waits} map undo puts it back.`;
            },
        })),
        {
            name: "undo",
            message: "Put the kill counts back as they were before the last change",
            // The page says which change (mapPlaces' `undo`), so it never undoes another.
            fn: ([, id]) => {
                const names = undoPlaces(id ? Number(id) : undefined);
                return `Put back for ${whose(names, names.length > 1)}.`;
            },
        },
        {
            name: "status",
            message: "Show a world's places with their numbers. Usage: map status [world]",
            needsParam: true,
            fn: ([, world]) => {
                const { inPlay, places } = mapPlaces(Number(world));
                return places
                    .map(({ id, name, always, portal, characters }) => {
                        if (!portal) return `${id}, ${name}, no portal leads here`;
                        const { open, left, clears } = characters[inPlay];
                        if (always) return `${id}, ${name}, always open`;
                        if (!open) return `${id}, ${name}, locked, ${left.toLocaleString("en-US")} left`;
                        const lost = clears ? `, a lock clears ${count(clears, "Death Note kill")}` : "";
                        return `${id}, ${name}, open${lost}`;
                    })
                    .join("\n");
            },
        },
    ],
});

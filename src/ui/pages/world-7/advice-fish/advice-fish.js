/**
 * World 7 - Advice Fish
 *
 * The Big Fish and what each one's advice gives (Spelunky[18][n]: "Advice_on_Sleeping,Don't_do_it_while_awake._@_+{%_...,
 * 20,31"), with its level (Spelunk[11][n]).
 */
import { definePage } from "../../../menu/menuModel.js";
import { gga, readCList } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { UpgradesPage, upgradeWords } from "../../../components/views/account/components/UpgradesPage.js";
import { bonusText, cleanName, toInt } from "../../../components/views/account/accountShared.js";

// The fish all look the same, so each shows the thing its advice is about; one a game update brings shows the fish.
const PICTURES = [
    "skull:0", // mobs come back faster
    "cave:ShopUpg4", // Stamina in Spelunking
    "cave:ShopUpg12", // Spelunking by itself
    "skull:4", // kills per kill
    "page:ClassSwap", // Class EXP
    "item:PeanutG", // golden food
    "royal:0", // Royal Guardian
];
const FISH = "page:W7_fish";

const fishOf = (raw) => (Array.isArray(raw) ? raw : String(raw ?? "").split(","));
/** "Advice on Sleeping": what it is about is enough under a picture. */
const shortName = (name) => cleanName(name).replace(/^Advice on /, "");
/** What a level gives, as the game works it out: it nears the fish's own most as the level goes up. */
const given = (most) => (level) => Math.round((100 * Number(most) * level) / (100 + level)) / 100;

const read = async () => {
    const [fish, rawLevels] = await Promise.all([readCList("Spelunky[18]"), gga("Spelunk[11]")]);
    const levels = toIndexedArray(rawLevels ?? []);
    const things = toIndexedArray(fish ?? [])
        .map(fishOf)
        .map(([name, text, most], index) => ({
            id: String(index),
            name: shortName(name),
            full: cleanName(name),
            picture: PICTURES[index] ?? FISH,
            words: upgradeWords(text, given(most)),
            fields: [{ path: `Spelunk[11][${index}]`, value: toInt(levels[index], { min: 0 }) }],
        }))
        .filter(({ name }) => name);
    return [{ id: "fish", things }];
};

// Its lines, for the menu's search.
const lines = async () =>
    toIndexedArray((await readCList("Spelunky[18]")) ?? [])
        .map(fishOf)
        .map(([name, text]) => [
            cleanName(name),
            bonusText(
                String(text ?? "")
                    .split("_@_")
                    .pop()
            ),
        ]);

export default definePage({
    id: "w7.advicefish",
    world: 7,
    system: "Advice Fish",
    description: "Big Fish bonus levels.",
    keywords: ["Big Fish"],
    lines,
    component: () =>
        UpgradesPage({
            title: "Advice Fish",
            description: "The Big Fish and the level of what each one's advice gives.",
            what: "Big Fish",
            word: () => "Big Fish",
            read,
            empty: "No Big Fish found",
        }),
});

/**
 * World 7 - Research: Observations
 *
 * The named observations, each with its Insight Lv, its Insight EXP and whether it is unlocked.
 *
 * Data sources:
 *   gga.Research[2][n] - observation n unlocked (1) or not (0)
 *   gga.Research[3][n] - its Insight EXP
 *   gga.Research[4][n] - its Insight Lv
 *   cList.Occurrences  - the observations: [0] the name (a placeholder "Name7" for one the game hasn't named), [1] the
 *                        Research level it needs, [6] the roll a search has to reach, [7] where it is; observation n's picture is the game's ResObj<n>
 */
import { definePage } from "../../../menu/menuModel.js";
import { gga, readCList } from "../../../services/api.js";
import { art, loadArt } from "../../../services/gamePictures.js";
import { toIndexedArray } from "../../../utils/index.js";
import { UpgradesPage } from "../../../components/views/account/components/UpgradesPage.js";
import { cleanName, linesOf, toInt } from "../../../components/views/account/accountShared.js";

const OBSERVATIONS = 80;
const isNamed = (raw) => {
    const name = String(raw ?? "").trim();
    return Boolean(name) && !/^Name\d*$/i.test(name);
};

// Each Insight Lv has its own colour in the game, which draws the grey of the picture in it; from 10 on it stays (there it
// gets darker on a light page, which nothing would be left of here).
const GREY = [149, 148, 148];
const COLOURS = [
    GREY,
    [152, 116, 99],
    [116, 187, 207],
    [204, 167, 93],
    [77, 115, 239],
    [202, 47, 225],
    [225, 47, 47],
    [44, 151, 69],
    [255, 138, 195],
    [255, 137, 46],
    [118, 104, 121],
];
/** The observation's picture in its level's colour, drawn once from the game's own; that one while it isn't here. */
const pictureAt = (index, level) => {
    const own = `observation:${index}`;
    const pic = art.get(own);
    const at = Math.max(0, Math.min(COLOURS.length - 1, toInt(level)));
    if (!pic || !at) return own;
    const key = `${own}@${at}`;
    if (!art.get(key)) {
        const { width, height } = pic;
        const image = Object.assign(document.createElement("canvas"), { width, height });
        const pen = image.getContext("2d", { willReadFrequently: true });
        pen.drawImage(pic.image, pic.x, 0, width, height, 0, 0, width, height);
        const pixels = pen.getImageData(0, 0, width, height);
        for (let i = 0; i < pixels.data.length; i += 4)
            if (GREY.every((part, c) => pixels.data[i + c] === part)) pixels.data.set(COLOURS[at], i);
        pen.putImageData(pixels, 0, 0);
        art.set(key, { image, x: 0, width, height });
    }
    return key;
};

const read = async ({ held }) => {
    const [unlocked, exp, levels, occurrences] = (
        await Promise.all([gga("Research[2]"), gga("Research[3]"), gga("Research[4]"), readCList("Occurrences")])
    ).map((raw) => toIndexedArray(raw ?? []));
    const things = occurrences
        .slice(0, OBSERVATIONS)
        .map((raw, index) => ({ index, observation: toIndexedArray(raw ?? []) }))
        .filter(({ observation }) => isNamed(observation[0]))
        .map(({ index, observation }) => {
            const needs = Number(observation[1]) || 0;
            return {
                id: String(index),
                name: cleanName(observation[0]),
                picture: () => pictureAt(index, held(String(index), "level")),
                lines: [
                    cleanName(observation[7]).replace(/[,\s]+$/, ""),
                    needs > 1 ? `The game opens it at Research LV ${needs}.` : "",
                ].filter(Boolean),
                on: {
                    label: "Unlocked",
                    off: "Locked",
                    path: `Research[2][${index}]`,
                    value: Math.round(Number(unlocked[index]) || 0) !== 0,
                },
                fields: [
                    {
                        key: "level",
                        label: "Insight Lv",
                        path: `Research[4][${index}]`,
                        value: Number(levels[index]) || 0,
                    },
                    {
                        key: "exp",
                        label: "Insight EXP",
                        path: `Research[3][${index}]`,
                        value: Math.max(0, Math.round(Number(exp[index]) || 0)),
                        running: true,
                    },
                ],
                note: (level) => `Lv ${toInt(level).toLocaleString("en-US")}`,
            };
        });
    // Here before the page shows, so each comes up in its colour.
    await loadArt(
        "observation",
        things.map(({ id }) => id)
    );
    return [
        {
            id: "observations",
            things,
            sets: [{ field: "level", label: "Insight Lv" }],
            flip: { on: "Unlock all", did: "unlocked", label: "Unlocks" },
        },
    ];
};

export default definePage({
    id: "w7.research.observations",
    world: 7,
    system: "Research",
    tab: "Observations",
    description: "Unlock, insight level and insight EXP of each observation.",
    keywords: ["Insight"],
    // Its lines, for the menu's search.
    lines: async () =>
        linesOf(await readCList("Occurrences"), ([name], i) => i < OBSERVATIONS && isNamed(name) && [cleanName(name)]),
    component: () =>
        UpgradesPage({
            title: "Observations",
            description: "Each observation's Insight Lv and Insight EXP, and whether it's unlocked.",
            what: "Observation",
            word: (n) => (n === 1 ? "observation" : "observations"),
            read,
            empty: "No named observations found",
        }),
});

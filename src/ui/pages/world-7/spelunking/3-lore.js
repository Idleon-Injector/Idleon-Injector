/**
 * World 7 - Spelunking: Lore
 *
 * The Lore Journal's chapters (SpelunkChapters[c][p]: a page's bonus), one for each cave's boss, whose picture the game
 * draws over it (CaveBoss<c>), each with its pages' levels (Spelunk[8][4 * c + p]).
 */
import { definePage } from "../../../menu/menuModel.js";
import { gga, readCList } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { UpgradesPage } from "../../../components/views/account/components/UpgradesPage.js";
import { bonusText, toInt } from "../../../components/views/account/accountShared.js";

const PAGES_PER_CHAPTER = 4;

const readChapters = async () =>
    toIndexedArray((await readCList("SpelunkChapters")) ?? [])
        .map((rawPages, chapter) => ({
            chapter,
            pages: toIndexedArray(rawPages ?? [])
                .map((page, index) => ({ index, bonus: bonusText(toIndexedArray(page ?? [])[0]) }))
                .filter(({ bonus }) => bonus),
        }))
        .filter(({ pages }) => pages.length);

const read = async ({ held }) => {
    const [chapters, rawLevels] = await Promise.all([readChapters(), gga("Spelunk[8]")]);
    const levels = toIndexedArray(rawLevels ?? []);
    const things = chapters.map(({ chapter, pages }) => {
        const id = String(chapter);
        const total = () => pages.reduce((sum, { index }) => sum + held(id, String(index)), 0);
        return {
            id,
            name: `Chapter ${chapter + 1}`,
            picture: `cave:Boss${chapter}`,
            note: () => `${total().toLocaleString("en-US")} levels`,
            bare: () => total() === 0,
            search: pages.map(({ index, bonus }) => `Page ${index + 1} ${bonus}`).join(" "),
            fields: pages.map(({ index, bonus }) => ({
                key: String(index),
                label: `Page ${index + 1}`,
                about: bonus,
                path: `Spelunk[8][${chapter * PAGES_PER_CHAPTER + index}]`,
                value: toInt(levels[chapter * PAGES_PER_CHAPTER + index], { min: 0 }),
            })),
        };
    });
    const word = (n) => (n === 1 ? "page" : "pages");
    return [{ id: "chapters", large: true, things, sets: [{ field: "*", label: "Level", word }] }];
};

export default definePage({
    id: "w7.spelunking.lore",
    world: 7,
    system: "Spelunking",
    tab: "Lore",
    description: "Lore Journal chapter page levels.",
    keywords: ["Spelunk", "Lore Journal", "Chapters"],
    // Its lines, for the menu's search.
    lines: async () =>
        (await readChapters()).flatMap(({ chapter, pages }) =>
            pages.map(({ index, bonus }) => [`Page ${index + 1}`, bonus, `Chapter ${chapter + 1}`].slice(0, 2))
        ),
    component: () =>
        UpgradesPage({
            title: "Lore",
            description: "The Lore Journal's chapters and the level of each of their pages.",
            what: "Chapter",
            word: (n) => (n === 1 ? "chapter" : "chapters"),
            read,
            empty: "No chapters found",
        }),
});

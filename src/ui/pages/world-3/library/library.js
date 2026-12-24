/**
 * W3 - Active Player Library Tab
 *
 * Shows all talents for the currently active in-game character only.
 * Reads live game state — not a selected database character.
 *
 * Data sources:
 *   readCharacterInPlay()                - who is in play; rejects at character select
 *   gga.CharacterClass                   - active player's class ID
 *   gga.SkillLevelsMAX[talentId]         - max talent level (editable)
 *   cList.TalentOrder        - talent IDs per class page + slot
 *   cList.TalentIconNames    - talent names
 *   cList.ClassNames         - class display names
 *   cList.RANDOlist[16]      - talents the game's Library blocks with "This Book is not Available" (left out here)
 *   gga.DNSM.h.TalentDL2                 - available talent points per class page (indexed by group order)
 *
 * Computed:
 *   p._customBlock_WorkbenchStuff("maxBookLv", 0, 0)             — global max book level cap
 *
 * The game's talent pages are a row of pictures: the class path to the character in play, then the special talents. The
 * picked page's talents are tiles; a pressed one's max level shows on the right, and with none pressed Max books sets the
 * ones the top bar's search shows to the book cap. The special talents have no book cap: there it is Set all.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { readComputed, gga, readCList } from "../../../services/api.js";
import { art } from "../../../services/gamePictures.js";
import { toIndexedArray } from "../../../utils/index.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { GamePicture } from "../../../components/views/account/components/GamePicture.js";
import { PictureRow, ROW_PICTURE } from "../../../components/views/account/components/PictureRow.js";
import { LevelNote, loadPictures, usePressLevels } from "../../../components/views/account/components/PressLevels.js";
import { SetAllLevels } from "../../../components/views/account/components/PressParts.js";
import {
    CHARACTER_CHANGED,
    NO_CHARACTER,
    bonusText,
    normalCase,
    readCharacterInPlay,
    runBulkSet,
    toNum,
    useWriteStatus,
    writeManyVerified,
} from "../../../components/views/account/accountShared.js";

// A class's talents five to a line, as on the game's own page; the special ones are many.
const ACROSS = [5, 4, 3];
const SPECIAL_ACROSS = [7, 6, 5, 4, 3];

const LIBRARY_CLASS_PARENT_OFFSETS = [null, 0, 1, 1, 2, 2, 3, 3, 4, 5, 6, 7];
const SPECIAL_TALENT_ORDER_START = 615;

/**
 * Returns the Library class-page IDs available to the active character.
 * Each 12-class family is a small parent tree; Library shows the path from
 * family root to the active class.
 */
function getLibraryClassPageIds(classId) {
    if (classId < 6) {
        const pageIds = [];
        for (let pageId = 1; pageId <= classId; pageId++) pageIds.push(pageId);
        return pageIds;
    }

    const familyBase = 6 + 12 * Math.floor((classId - 6) / 12);
    const offsets = [];

    for (let offset = classId - familyBase; offset !== null; offset = LIBRARY_CLASS_PARENT_OFFSETS[offset]) {
        offsets.unshift(offset);
    }

    return offsets.map((offset) => familyBase + offset);
}

const getBlockedLibraryTalentIds = (rawBlockedList) => {
    const out = new Set();
    for (const value of toIndexedArray(rawBlockedList ?? [])) {
        const n = Number(value);
        if (Number.isFinite(n)) out.add(n);
    }
    return out;
};

const buildStaticMeta = async () => {
    const [rawTalentOrder, rawTalentIconNames, rawClassNames, rawBlockedLibraryTalents, rawTalentDescriptions] =
        await Promise.all([
            readCList("TalentOrder"),
            readCList("TalentIconNames"),
            readCList("ClassNames"),
            readCList("RANDOlist[16]"),
            readCList("TalentDescriptions"),
        ]);

    return {
        talentOrder: toIndexedArray(rawTalentOrder ?? []),
        talentIconNames: toIndexedArray(rawTalentIconNames ?? []),
        classNames: toIndexedArray(rawClassNames ?? []),
        blockedLibraryTalentIds: getBlockedLibraryTalentIds(rawBlockedLibraryTalents),
        talentDescriptions: toIndexedArray(rawTalentDescriptions ?? []),
    };
};

/** The talent pages of a class: one per class on its path, then the special talents. */
const SPECIAL = "special";
const talentWord = (n) => `talent${n === 1 ? "" : "s"}`;
const talentGroups = (meta, classId) => {
    const nameOf = (id) => normalCase(meta.classNames[id] ?? "") || `Class ${id}`;
    const talentOf = (talentId) => ({
        talentId,
        name: normalCase(meta.talentIconNames[talentId] ?? "") || `Talent ${talentId}`,
        // What a talent does, in the game's words: the first line of its description, without the number.
        lines: [bonusText(toIndexedArray(toIndexedArray(meta.talentDescriptions[talentId] ?? [])[0] ?? [])[0])].filter(
            Boolean
        ),
        picture: `talent:${talentId}`,
    });
    const pages = getLibraryClassPageIds(classId).map((pageId) => ({
        id: String(pageId),
        title: nameOf(pageId),
        picture: `class:${pageId}`,
        talents: meta.talentOrder
            .slice(15 * (pageId - 1), 15 * pageId)
            .filter((id) => id !== null && id !== undefined)
            .map(Number)
            // A talent the Library has no book for (Base STR/AGI/WIS) isn't shown.
            .filter((id) => !meta.blockedLibraryTalentIds.has(id))
            .map(talentOf),
    }));
    const talents = meta.talentOrder
        .slice(SPECIAL_TALENT_ORDER_START)
        .filter((id) => meta.talentDescriptions[id][0][0] !== "_")
        .map(talentOf);
    // The game's special page has no picture of its own: its first talent stands for it.
    const special = { id: SPECIAL, title: "Special", picture: talents[0]?.picture ?? "", talents };
    return [...pages, special].filter((group) => group.talents.length > 0);
};

const LibraryTab = () => {
    const bulk = useWriteStatus();
    const { loading, error, run } = useAccountLoad({ label: "Library", busy: () => bulk.status.val === "loading" });
    const className = van.state("");
    const bookCap = van.state(0);
    const pages = van.state([]);
    const picked = van.state("");
    const classPictures = van.state(false);
    // Each class page's points not spent yet, by its place on the path.
    const pointsLeft = van.state({});
    let staticMeta = null;
    const isSpecial = () => picked.val === SPECIAL;

    // SkillLevelsMAX is the live copy of whoever is in play: a save goes there only while that is still the character the
    // talents were read for, and the game checks again as it writes.
    const checkCharacter = async (character) => {
        if (String(await gga("UserInfo[0]")) !== character) throw new Error(CHARACTER_CHANGED);
    };
    const save = async ({ character, talentId }, level) => {
        await checkCharacter(character);
        await writeManyVerified([{ path: pathOf({ talentId }), value: level }], { character });
        return level;
    };
    const pathOf = ({ talentId }) => `SkillLevelsMAX[${talentId}]`;

    const isKnown = ({ index }) => library.levels(index).val !== -1;
    // The shown talents Max books can set: not a locked one.
    const books = () => (isSpecial() ? [] : library.shown().filter(isKnown));
    const maxBooks = async () => {
        const talents = books();
        if (!talents.length) return;
        const [{ character }] = talents;
        const result = await bulk.run(async () => {
            await checkCharacter(character);
            await runBulkSet({
                character,
                entries: talents,
                getTargetValue: ({ max }) => max,
                getValueState: ({ index }) => library.levels(index),
                getPath: pathOf,
                shouldWrite: ({ currentValue, targetValue }) => toNum(currentValue) !== targetValue,
            });
            for (const { index } of talents) library.failures.of(index).val = "";
        });
        // Some of it may have landed, or another character is in play: the page shows what the game holds.
        if (!result.ok && !result.cancelled) await load();
    };

    const unread = () => loading.val || Boolean(error.val);
    const tools = (ask, press) => {
        const max = ActionButton({
            label: "Max books",
            status: bulk.status,
            disabled: () => unread() || !books().length,
            onClick: (e) => {
                e.preventDefault();
                return maxBooks();
            },
        });
        const setAll = SetAllLevels({
            press,
            ask,
            word: talentWord,
            bulk,
            disabled: () => unread() || !library.shown().some(isKnown),
            // A locked talent stays locked: a level would unlock it.
            lines: () =>
                library
                    .shown()
                    .filter(isKnown)
                    .map((talent) => ({
                        index: talent.index,
                        valueState: library.levels(talent.index),
                        max: null,
                        path: null,
                        write: (value) => save(talent, value),
                    })),
        });
        van.derive(() => {
            max.hidden = isSpecial();
            setAll.hidden = !isSpecial();
        });
        return [max, setAll];
    };
    const library = usePressLevels({
        one: "Talent",
        word: talentWord,
        across: ACROSS,
        state: { loading, error },
        reload: () => load(),
        bulk,
        part: { page: "w3.library", picked },
        whose: ([talent]) => `${talent?.character}|${picked.val}`,
        tools,
        acts: isKnown,
        fieldWord: () => (isSpecial() ? "Level" : ""),
        // A max level of -1 is a talent the character hasn't unlocked.
        note: ({ max }, level) => (level === -1 ? "Locked" : LevelNote(level, max)),
        row: (talent) => ({
            write: (level) => save(talent, level),
            writePath: undefined,
            max: talent.max ?? Infinity,
            integerMode: talent.max === null ? "floor" : null,
            // A locked one has no number yet; its picture says Locked.
            inputProps: { placeholder: () => (library.levels(talent.index).val === -1 ? "–" : "") },
            unset: -1,
        }),
    });

    const load = () =>
        run(async () => {
            const [meta, rawUserInfo, rawCharClass, rawSkillLevelsMAX, rawMaxBookLv, rawTalentDL2] = await Promise.all([
                staticMeta ?? buildStaticMeta(),
                readCharacterInPlay(),
                gga("CharacterClass"),
                gga("SkillLevelsMAX"),
                readComputed("workbench", "maxBookLv", [0, 0]),
                gga("DNSM.h.TalentDL2"),
            ]);
            staticMeta = meta;

            const character = String(rawUserInfo);
            const classId = toNum(rawCharClass);
            if (!classId) throw new Error(NO_CHARACTER);

            const cap = Math.max(1, toNum(rawMaxBookLv));
            const levels = toIndexedArray(rawSkillLevelsMAX ?? []);
            const points = toIndexedArray(rawTalentDL2 ?? []);
            const groups = talentGroups(meta, classId);
            await loadPictures(groups.map(({ picture }) => picture));
            classPictures.val = groups.some(({ picture }) => art.get(picture));

            className.val = normalCase(meta.classNames[classId] ?? "") || `Class ${classId}`;
            bookCap.val = cap;
            pointsLeft.val = Object.fromEntries(
                groups.map(({ id }, i) => [id, id === SPECIAL ? null : toNum(points[i])])
            );
            const shape = groups.map(({ id, title, picture }) => ({ id, title, picture }));
            if (JSON.stringify(shape) !== JSON.stringify(pages.val)) pages.val = shape;
            if (!groups.some(({ id }) => id === picked.val)) picked.val = groups[0].id;
            await library.show(
                groups.map(({ id, title, talents }) => ({
                    id,
                    title,
                    across: id === SPECIAL ? SPECIAL_ACROSS : ACROSS,
                    things: talents.map((talent) => ({
                        ...talent,
                        // Another character has its own: a save that lands late stays on its own tiles.
                        index: `${character}:${talent.talentId}`,
                        character,
                        level: toNum(levels[talent.talentId]),
                        max: id === SPECIAL ? null : cap,
                    })),
                }))
            );
        });
    load();

    const left = (id) => {
        const n = pointsLeft.val[id];
        return typeof n === "number"
            ? `${n < 0 ? "−" : ""}${Math.abs(n).toLocaleString("en-US")} talent points left`
            : "";
    };
    return library.page({
        title: "Library",
        description: () =>
            `Talent max levels for the ${className.val || "character"} in play. Max books sets them to the book cap${bookCap.val ? ` (${bookCap.val})` : ""}.`,
        reads: "the library",
        toolbar: PictureRow({
            name: "Talent page",
            // A bulk save goes on to its end on the page it was pressed on.
            busy: () => bulk.status.val === "loading",
            options: () =>
                pages.val.map(({ id, title, picture }) => {
                    const [kind, name] = picture.split(":");
                    return {
                        id,
                        label: title,
                        note: () => library.matching(id),
                        art: GamePicture({ kind, name, shown: classPictures, ...ROW_PICTURE }),
                    };
                }),
            picked: () => picked.val,
            onPick: (id) => (picked.val = id),
            info: () => left(picked.val),
        }),
    });
};

// Its lines, for the menu's search: the talents of the character in play.
const lines = async () => {
    const [meta, classId] = await Promise.all([buildStaticMeta(), gga("CharacterClass").then(toNum)]);
    return classId
        ? talentGroups(meta, classId).flatMap(({ talents }) =>
              talents.map(({ name, lines: [bonus = ""] }) => [name, bonus])
          )
        : [];
};

export default definePage({
    id: "w3.library",
    world: 3,
    system: "Library",
    description: "Talent max levels for the character you are playing.",
    keywords: ["Talents"],
    lines,
    linesChange: true,
    component: LibraryTab,
});

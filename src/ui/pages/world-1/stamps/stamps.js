/**
 * W1 - Stamps Tab
 *
 * Data sources:
 *   StampLevel[page][order]    -> current stamp level
 *   StampLevelMAX[page][order] -> unlocked max level
 *   Compass[4]                 -> exalted stamp codes
 *   OptionsListAccount[366]    -> Exalted Stamp uses from a past limited gem shop sale: each is one more stamp to
 *                                 exalt (_customBlock_Windwalker "StampDoublersLeft" adds it to the Compass and
 *                                 event shop uses)
 *
 * Stamp definition lookup:
 *   ItemDefinitionsGET.h.Stamp{A|B|C}{N}.displayName -> stamp name
 *   ItemDefinitionsGET.h.Stamp{A|B|C}{N}.desc_line1  -> step metadata (index 4)
 *
 * Exalted code format in Compass[4]:
 *   "_1" -> page 0, stamp index 1
 *   "a0" -> page 1, stamp index 0
 *   "b4" -> page 2, stamp index 4
 *
 * A saved level writes both StampLevel and StampLevelMAX, the max rounded up to the next step. Level 0 locks the stamp.
 *
 * Every stamp is its picture (PressPage), an exalted one with the game's shard on its corner; the pressed one's level and
 * exalt are on the right, and with none pressed the open tab's stamps all at once.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { shownBySearch } from "../../../menu/pageSearch.js";
import { gga, readGgaEntries } from "../../../services/api.js";
import { countWord } from "../../../services/changeWords.js";
import { art, loadArt } from "../../../services/gamePictures.js";
import { toIndexedArray } from "../../../utils/index.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { TabbedList } from "../../../components/views/account/tabShared.js";
import {
    ACCOUNT,
    failedFlip,
    layersIn,
    notSaved,
    pictureIn,
    PressHead,
    PressSide,
    PressSwitch,
    PressTile,
    usePress,
} from "../../../components/views/account/components/PressPage.js";
import {
    BigPicture,
    BoxGrid,
    PressAllLine,
    PressField,
    PressFrame,
    PressLevel,
    PressRest,
    SetAllLevels,
    useFailures,
    useTiles,
} from "../../../components/views/account/components/PressParts.js";
import {
    cleanName,
    oneAtATime,
    runBulkSet,
    sortPrefixedNumericCodes,
    useWriteStatus,
    writeManyVerified,
    writeVerified,
} from "../../../components/views/account/accountShared.js";

const { div, span } = van.tags;

// `noun` is the tab in a sentence ("30 skill stamps").
const PAGES = [
    { id: 0, section: "combat", label: "Combat", noun: "combat" },
    { id: 1, section: "skills", label: "Skills", noun: "skill" },
    { id: 2, section: "misc", label: "Misc", noun: "misc" },
];
const PAGE_LETTERS = ["A", "B", "C"];
const stampId = (page, order) => `Stamp${PAGE_LETTERS[page]}${order + 1}`;
const EXALTED_PAGE_PREFIXES = ["_", "a", "b"];
const EXALTED_CODE_REGEX = /^[_ab]\d+$/;
// The small tile for the uses bought, which isn't a stamp.
const USES = "uses";

const normalizeExaltedCodes = (rawCodes) =>
    (rawCodes instanceof Set
        ? [...rawCodes]
        : rawCodes && typeof rawCodes !== "string" && typeof rawCodes[Symbol.iterator] === "function"
          ? [...rawCodes]
          : toIndexedArray(rawCodes)
    )
        .map((code) =>
            String(code ?? "")
                .trim()
                .toLowerCase()
        )
        .filter((code) => EXALTED_CODE_REGEX.test(code));

const makeExaltedStampCode = (page, order) => `${EXALTED_PAGE_PREFIXES[page] ?? "_"}${order}`;

const EXALTED_USES_PATH = "OptionsListAccount[366]";
// An account that never bought one holds 0 or nothing. A count may be text ("3"), as the game reads the slot through
// its number conversion; anything but a whole count from 0 is a broken read.
const readExaltedUses = (raw) => {
    const stored = raw ?? 0;
    const uses = Number(stored);
    if (
        !["number", "string"].includes(typeof stored) ||
        String(stored).trim() === "" ||
        !Number.isInteger(uses) ||
        uses < 0
    )
        throw new Error(`Unexpected Exalted Stamp uses count: ${JSON.stringify(raw)}`);
    return uses;
};

// A stamp's bonus in the game's own words: its description's 12th part, "{}%_Total_Damage" -> "Total Damage %". The
// number is the game's, worked out with many multipliers, so only the words show.
const stampBonus = (template = "") => {
    const words = template.replace(/{}%?/, "").replace(/[_|]/g, " ").trim();
    return words && template.includes("{}%") ? `${words} %` : words;
};

// A stamp's max level goes up in its step: a level saved is rounded up to the next step for the max.
const maxLevelFor = (step, level) => (step > 0 && level > 0 ? Math.ceil(level / step) * step : level);

// A tile's picture: the stamp, an exalted one with the game's shard on its corner.
const BOX = [72, 72];
const SHARD = ["page:ExaltFrag", BOX[0] - 31, BOX[1] - 22];
const tileArt = (id, exalted) => layersIn([[`item:${id}`, 0, 0], ...(exalted ? [SHARD] : [])], BOX, BOX);

const StampsTab = () => {
    // Exalted flips save in turn (saveExalted); a reload waits for them.
    const inTurn = oneAtATime();
    const { loading, error, run } = useAccountLoad({ label: "Stamps", busy: inTurn.busy });
    const exaltedCodes = van.state(new Set());
    const exaltedUses = van.state(0);
    const pictures = van.state(true);
    const press = usePress({ whose: ACCOUNT });
    const failures = useFailures(press);
    const tiles = useTiles(press);
    const activeTab = van.state(PAGES[0].section);
    // Every stamp by its id ("StampA1"): its page, order, name, bonus, step, level and last failed exalt.
    const stamps = van.state([]);
    const isExalted = ({ page, order }) => exaltedCodes.val.has(makeExaltedStampCode(page, order));
    // Uses counts saved: a load that read the count before a save landed leaves the saved one shown.
    let exaltedUsesSaves = 0;

    // ---- Saving ----
    const levelWrites = ({ page, order, step }, level) => [
        { path: `StampLevel[${page}][${order}]`, value: level },
        { path: `StampLevelMAX[${page}][${order}]`, value: maxLevelFor(step, level), says: { beside: true } },
    ];
    const readExaltedCodes = async () => (exaltedCodes.val = new Set(normalizeExaltedCodes(await gga("Compass[4]"))));

    // Every exalted stamp lives in one list, so flips save one at a time, each from the list the game holds now:
    // a stamp exalted in the game, or by a flip still saving, isn't written over. The game refuses the write
    // ("changed since") if the list changed after the read. Either way the switches then show what the game holds.
    const saveExalted = (change) =>
        inTurn(async () => {
            try {
                const read = await gga("Compass[4]");
                const next = new Set(normalizeExaltedCodes(read));
                change(next);
                await writeManyVerified([
                    {
                        path: "Compass[4]",
                        value: [...next].sort(sortPrefixedNumericCodes),
                        expect: read,
                        says: { name: "Exalted stamps", word: (codes) => countWord(codes, "exalted") },
                    },
                ]);
                exaltedCodes.val = next;
            } finally {
                await readExaltedCodes().catch(() => {});
            }
        });

    // ---- The tiles ----
    const stampTile = (stamp) =>
        PressTile({
            press,
            id: stamp.id,
            name: stamp.name,
            note: () =>
                span(
                    stamp.level.val.toLocaleString("en-US"),
                    isExalted(stamp) ? span({ class: pictures.val ? "sr-only" : "" }, " · Exalted") : null
                ),
            art: () => tileArt(stamp.id, isExalted(stamp)),
            search: stamp.bonus,
            failed: () => failures.on(stamp.id) || notSaved(failedFlip(stamp.flip, isExalted(stamp))),
            bare: () => stamp.level.val === 0,
        });
    const usesTile = () =>
        PressTile({
            press,
            id: USES,
            name: "Exalted Stamp uses",
            note: () => exaltedUses.val.toLocaleString("en-US"),
            art: () => pictureIn("page:ExaltFrag", [40, 40], 1),
            failed: () => failures.on(USES),
            small: true,
        });
    const grids = PAGES.map(() => BoxGrid({ box: BOX, longWords: true }));
    const uses = BoxGrid({ box: [40, 40], className: "stamps-uses" });

    // ---- A pressed one ----
    // The uses from a past limited gem shop sale. The game sets no max, so neither does the field.
    const usesDetail = () =>
        PressLevel({
            valueState: exaltedUses,
            integerMode: "floor",
            max: Infinity,
            write: async (count) => {
                const verified = await writeVerified(EXALTED_USES_PATH, count);
                exaltedUsesSaves++;
                return verified;
            },
            failure: failures.of(USES),
            art: BigPicture(press, "page:ExaltFrag"),
            name: "Exalted Stamp uses",
            word: "Uses",
            lines: ["Each lets you exalt one more stamp in the game.", "Once sold in the gem shop."],
        });
    const detail = (id) => {
        if (id === USES) return usesDetail();
        const stamp = stamps.val.find((each) => each.id === id);
        const { status, run: runFlip } = useWriteStatus();
        return div(
            { class: "press-lines" },
            PressHead({
                art: BigPicture(press, `item:${id}`),
                name: stamp.name,
                lines: [stamp.bonus, "Level 0 locks it again."].filter(Boolean),
            }),
            PressField({
                thing: stamp.name,
                label: "Level",
                valueState: stamp.level,
                max: Infinity,
                write: async (level) => {
                    await writeManyVerified(levelWrites(stamp, level));
                    return level;
                },
                failure: failures.of(id),
            }),
            PressSwitch({
                label: "Exalted",
                thing: stamp.name,
                note: () => "Raises what the stamp gives.",
                checked: () => isExalted(stamp),
                failed: stamp.flip,
                disabled: () => status.val === "loading" && bulk.status.val === "loading",
                onFlip: (on) => {
                    const code = makeExaltedStampCode(stamp.page, stamp.order);
                    return runFlip(() => saveExalted((next) => (on ? next.add(code) : next.delete(code))));
                },
            })
        );
    };

    // ---- Nothing pressed: the open tab's stamps, or the ones the top bar's search shows ----
    // The tools share one status, so a bulk write runs alone; each reads its tab when pressed, and a question asked on
    // one tab is asked again on another.
    const bulk = useWriteStatus();
    const pageNow = () => PAGES.find(({ section }) => section === activeTab.val);
    const shown = () =>
        stamps.val.filter(({ id, page }) => page === pageNow().id && shownBySearch(press.tiles.get(id)?.node));
    const stampWord = (n) => `${pageNow().noun} stamp${n === 1 ? "" : "s"}`;
    const exalted = () => shown().filter(isExalted);

    // Every exalt lives in one list: the tab's codes go in (or out) in one write, in turn with the switches.
    const exaltAll = (on) => {
        const all = shown();
        const codes = all.map(({ page, order }) => makeExaltedStampCode(page, order));
        return bulk.run(async () => {
            await saveExalted((next) => codes.forEach((code) => (on ? next.add(code) : next.delete(code))));
            for (const { flip } of all) flip.val = null;
        });
    };
    const rest = PressRest({
        press,
        things: shown,
        word: stampWord,
        picture: ({ id }) => `item:${id}`,
        where: () => `${exalted().length} exalted`,
        activeId: activeTab,
        busy: () => bulk.status.val === "loading",
        fieldWord: "Level",
        tools: (ask) => {
            // Taking exalts away asks first; once none is left to take, it does nothing.
            const askUnexalt = () => {
                const n = exalted().length;
                if (!n) return;
                ask({
                    question: `Unexalt ${n} ${stampWord(n)}?`,
                    confirmLabel: n === 1 ? "Unexalt it" : "Unexalt them",
                    from: unexaltAll,
                    lowers: () => exalted().map(({ id }) => id),
                    again: askUnexalt,
                    onConfirm: () => exaltAll(false),
                });
            };
            const unexaltAll = ActionButton({
                label: "Unexalt all",
                status: bulk.status,
                variant: "danger",
                disabled: () => !exalted().length,
                onClick: (e) => {
                    e.preventDefault();
                    askUnexalt();
                },
            });
            return [
                // A level for all: stamps have no max, so it asks only before it lowers. Each stamp's max goes with it.
                SetAllLevels({
                    press,
                    ask,
                    bulk,
                    lines: () => shown().map(({ line }) => line),
                    word: stampWord,
                    disabled: () => !shown().length,
                    write: (plan) =>
                        runBulkSet({
                            entries: plan,
                            getTargetValue: ({ value }) => value,
                            getValueState: ({ line }) => line.valueState,
                            getWrites: ({ entry, currentValue, targetValue }) =>
                                Number(currentValue) === targetValue ? [] : levelWrites(entry.line.stamp, targetValue),
                        }),
                    onDone: (result, all) => {
                        if (result?.ok) for (const { stamp } of all) failures.of(stamp.id).val = "";
                    },
                }),
                div(
                    { class: "press-buttons" },
                    ActionButton({
                        label: "Exalt all",
                        status: bulk.status,
                        disabled: () => exalted().length === shown().length,
                        onClick: (e) => {
                            e.preventDefault();
                            return exaltAll(true);
                        },
                    }),
                    unexaltAll
                ),
            ];
        },
    });

    // ---- Reading ----
    const load = () =>
        run(async () => {
            const exaltedUsesSavesBefore = exaltedUsesSaves;
            const [levels, maxLevels, rawExaltedCodes, rawExaltedUses] = await Promise.all([
                gga("StampLevel"),
                gga("StampLevelMAX"),
                gga("Compass[4]"),
                gga(EXALTED_USES_PATH),
            ]);
            const usesNow = readExaltedUses(rawExaltedUses);
            if (exaltedUsesSaves === exaltedUsesSavesBefore) exaltedUses.val = usesNow;
            const held = toIndexedArray(levels).map(toIndexedArray);
            const heldMax = toIndexedArray(maxLevels).map(toIndexedArray);
            const ids = PAGE_LETTERS.flatMap((_, page) =>
                Array.from({ length: Math.max(held[page]?.length ?? 0, heldMax[page]?.length ?? 0) }, (_, order) => ({
                    id: stampId(page, order),
                    page,
                    order,
                }))
            );
            exaltedCodes.val = new Set(normalizeExaltedCodes(rawExaltedCodes));
            const known = new Map(stamps.val.map((stamp) => [stamp.id, stamp]));
            const levelOf = ({ page, order }) => Number(held[page]?.[order] ?? 0);
            for (const each of ids) if (known.has(each.id)) known.get(each.id).level.val = levelOf(each);
            // After the levels are in, so a save that lands while the game draws isn't written over by the older read.
            const names = ids.map(({ id }) => id);
            const [definitions] = await Promise.all([
                names.every((id) => known.has(id))
                    ? {}
                    : readGgaEntries("ItemDefinitionsGET.h", names, ["displayName", "desc_line1"]),
                loadArt("item", names),
                loadArt("page", ["ExaltFrag"]),
            ]);
            pictures.val = names.some((id) => art.get(`item:${id}`));
            tiles({
                key: names,
                side,
                ids: [USES, ...names],
                make: () => {
                    const made = ids.map((each) => {
                        if (known.has(each.id)) return known.get(each.id);
                        const parts = (definitions[each.id]?.desc_line1 || "").split(",");
                        const stamp = {
                            ...each,
                            name: cleanName(definitions[each.id]?.displayName, each.id.replace("Stamp", "Stamp ")),
                            step: parseInt(parts[4], 10) || 0,
                            bonus: stampBonus(parts[11]),
                            level: van.state(levelOf(each)),
                            flip: van.state(null),
                        };
                        // One line each and kept, so a question can tell whether its stamps changed while it was open.
                        stamp.line = { stamp, valueState: stamp.level, max: null, min: 0 };
                        return stamp;
                    });
                    uses.replaceChildren(usesTile());
                    PAGES.forEach(({ id }) =>
                        grids[id].replaceChildren(...made.filter(({ page }) => page === id).map(stampTile))
                    );
                    stamps.val = made;
                },
            });
        });
    // Only the player's own Refresh takes back what failed: a refused undo reads the page too, and its reason stays.
    const refresh = () => {
        failures.clear();
        rest.clear();
        for (const { flip } of stamps.val) flip.val = null;
        return load();
    };

    const list = TabbedList({
        name: "Stamps",
        page: "w1.stamps",
        activeId: activeTab,
        onTab: press.close,
        tabs: PAGES.map(({ id, section, label }) => ({
            id: section,
            label,
            content: [
                PressAllLine(press, () => `Change all ${shown().length} ${stampWord(shown().length)}`),
                grids[id],
            ],
        })),
    });
    list.prepend(uses);
    const side = PressSide({ press, list, name: "Stamp", rest, detail });
    load();

    return PressFrame({
        title: "Stamps",
        description: "Stamp levels and which ones are exalted.",
        reads: "the stamps",
        load: refresh,
        busy: () => bulk.status.val === "loading",
        state: { loading, error },
        pictures,
        className: "stamps-page",
        list,
        side,
    });
};

// Its lines, for the menu's search.
const lines = async () => {
    const counts = toIndexedArray(await gga("StampLevel")).map((page) => toIndexedArray(page).length);
    const ids = PAGE_LETTERS.flatMap((_, page) =>
        Array.from({ length: counts[page] ?? 0 }, (_, i) => stampId(page, i))
    );
    const stamps = await readGgaEntries("ItemDefinitionsGET.h", ids, ["displayName", "desc_line1"]);
    return ids.map((id) => [
        cleanName(stamps[id]?.displayName),
        stampBonus((stamps[id]?.desc_line1 || "").split(",")[11]),
    ]);
};

export default definePage({
    id: "w1.stamps",
    world: 1,
    system: "Stamps",
    description: "Stamp levels, exalted stamps and Exalted Stamp uses.",
    // The uses were a limited gem shop item, so search finds them by the shop's words too.
    keywords: ["Exalted", "Exalted Stamp uses", "Combat", "Skills", "Misc", "Limited", "Gem shop", "FOMO"],
    lines,
    component: StampsTab,
});

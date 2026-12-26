/**
 * W1 - Anvil Tab
 *
 * AnvilPAstats layout:
 *   [0] = points left  (the game works it out only while the Anvil's Produce tab is open; the page works it out
 *                       itself with anvilPointsLeft and shows it beside the title)
 *   [1] = Points bought with money        (max 600)
 *   [2] = Points bought with monster parts (max 700)
 *   [3] = Bonus Exp  (allocated)
 *   [4] = Speed/hr   (allocated)
 *   [5] = Capacity   (allocated)
 * Every character has their own: the one in play in AnvilPAstats, the others in PlayerDATABASE.h[name].h.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { gga, readComputed, readGgaEntries } from "../../../services/api.js";
import { art, loadArt } from "../../../services/gamePictures.js";
import { captureGesture } from "../../../services/changeLog.js";
import { toIndexedArray } from "../../../utils/index.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { createCharacterSelector } from "../../../components/views/account/components/CharacterSelector.js";
import { PressSide, PressTile, pictureIn, usePress } from "../../../components/views/account/components/PressPage.js";
import {
    BigPicture,
    BoxGrid,
    PressAllLine,
    PressFrame,
    PressLevel,
    PressList,
    PressPart,
    PressRest,
    useFailures,
    useTiles,
} from "../../../components/views/account/components/PressParts.js";
import {
    CHARACTER_CHANGED,
    NO_CHARACTER,
    oneAtATime,
    readCharacterInPlay,
    runBulkSet,
    unwrapH,
    useWriteStatus,
    writeVerified,
} from "../../../components/views/account/accountShared.js";

const { div, span } = van.tags;

// The game shows these as words and buttons only: each has a picture of what it is about.
const CATEGORIES = [
    { label: "Money Points", index: 1, max: 600, picture: "page:Coins5", says: "Points bought with coins." },
    {
        label: "Monster Part Points",
        index: 2,
        max: 700,
        picture: "item:Grasslands1",
        says: "Points bought with what monsters drop.",
    },
    { label: "Bonus Exp", index: 3, max: null, picture: "item:ExpSmith1", says: "More Smithing EXP." },
    { label: "Speed/hr", index: 4, max: null, picture: "item:SmithingHammerChisel2", says: "Makes things faster." },
    { label: "Capacity", index: 5, max: null, picture: "item:MaxCapBag3", says: "Holds more before you collect." },
];
const BOUGHT = CATEGORIES.filter(({ max }) => max !== null);
const SPENT = CATEGORIES.filter(({ max }) => max === null);

const asNumber = (value) =>
    typeof value === "number" || (typeof value === "string" && value.trim() !== "") ? Number(value) : NaN;

/**
 * Points left, the way the game works them out (ActorEvents_124, while the Anvil's Produce tab is open):
 * Smithing level + SkillLevels[281] + talent 281's number × floor(Smithing level / 10) + [1] + [2] − ([3] + [4] + [5]).
 * The game never stops overspending, so the result can be below zero. Null when an input isn't a number.
 */
export const anvilPointsLeft = ({ smithingLevel, talentLevel, talentNumber, stats = [] }) => {
    const values = [smithingLevel, talentLevel, talentNumber, ...[1, 2, 3, 4, 5].map((i) => stats[i])].map(asNumber);
    if (!values.every(Number.isFinite)) return null;
    const [level, talent, perTen, money, parts, exp, speed, capacity] = values;
    return level + talent + perTen * Math.floor(level / 10) + money + parts - (exp + speed + capacity);
};

/** Points bought less the ones spent. */
const unspent = (stats) => stats[1] + stats[2] - stats[3] - stats[4] - stats[5];

const AnvilTab = () => {
    const inTurn = oneAtATime();
    const { loading, error, run } = useAccountLoad({ label: "Anvil", busy: inTurn.busy });
    const bulk = useWriteStatus();
    const stats = Array.from({ length: 6 }, () => van.state(0));
    const statOf = ({ index }) => stats[index].val;
    const pictures = van.state(true);
    const current = van.state(""); // the character in play
    // Whose points show, once read; the row's pick can be ahead of it while the next one's are read.
    const selected = van.state("");
    const shownName = van.state("");
    const press = usePress({ whose: () => shownName.val });
    const failures = useFailures(press);
    const tiles = useTiles(press);
    // The formula's other inputs, read with the stats; null until read, for a character who isn't in play, or when one
    // couldn't be read.
    const formulaInputs = van.state(null);

    const readFormulaInputs = async () => {
        const [level, talent, perTen] = await Promise.allSettled([
            gga("Lv0[2]"),
            gga("SkillLevels[281]"),
            // "1" is the game's own first argument: GetTalentNumber(1, 281).
            readComputed("talent", "1", [281]),
        ]);
        const read = (result) => (result.status === "fulfilled" ? result.value : null);
        return { smithingLevel: read(level), talentLevel: read(talent), talentNumber: read(perTen) };
    };

    // Worked out from the page's own values, so it follows every change at once. Without one of the inputs, from the
    // game's own count when the page read it. Null where nobody knows: the game counts them only for the character in
    // play, while their Anvil is open.
    const pointsLeft = () => {
        if (!formulaInputs.val) return null;
        const now = stats.map((state) => state.val);
        return anvilPointsLeft({ ...formulaInputs.val, stats: now }) ?? formulaInputs.val.given + unspent(now);
    };
    // The game lets a character spend more than they have: below zero reads as wrong.
    const left = (words = "left") => {
        const n = pointsLeft();
        if (n === null) return "";
        return span({ class: n < 0 ? "amount-left--over" : "" }, `${n.toLocaleString("en-US")} ${words}`);
    };

    /** Where a character's points are now: another one may have come into play since the page read them. */
    const placeOf = async (name) => {
        const active = await readCharacterInPlay();
        if (!name) throw new Error(NO_CHARACTER);
        if (name !== shownName.val) throw new Error(CHARACTER_CHANGED);
        return { active, root: name === active ? "AnvilPAstats" : `PlayerDATABASE.h[${name}].h.AnvilPAstats` };
    };
    const save = (name, index, value) =>
        inTurn(async () => {
            // Its write joins its own row's change after the read (Undo stays with the row).
            const inOwnAction = captureGesture();
            const { active, root } = await placeOf(name);
            return inOwnAction(() => writeVerified(`${root}[${index}]`, value, { character: active }));
        });

    // ---- The two parts: what was bought, and what the points went to. ----
    const box = () => (press.sheet.val ? [72, 72] : [96, 96]);
    const tile = (category) =>
        PressTile({
            press,
            id: String(category.index),
            name: category.label,
            note: () => {
                const now = statOf(category).toLocaleString("en-US");
                return category.max === null ? now : `${now} / ${category.max}`;
            },
            art: () => pictureIn(category.picture, box()),
            failed: () => failures.on(category.index),
            bare: () => statOf(category) === 0,
        });
    const bought = BoxGrid({ box });
    const spent = BoxGrid({ box });
    const list = PressList({
        line: PressAllLine(press, "Change both bought"),
        body: div(
            { class: "anvil-parts" },
            PressPart(
                {
                    title: "Points bought",
                    note: () => BOUGHT.reduce((sum, each) => sum + statOf(each), 0).toLocaleString("en-US"),
                },
                bought
            ),
            PressPart({ title: "Spent on", note: () => left() }, spent)
        ),
    });

    // ---- A pressed one: of the character its tile is of, also when the next one couldn't be read. ----
    const detail = (id) => {
        const { index, label, max, picture, says } = CATEGORIES.find((category) => String(category.index) === id);
        const name = shownName.val;
        return PressLevel({
            valueState: stats[index],
            write: (value) => save(name, index, value),
            max: max ?? Infinity,
            failure: failures.of(index),
            art: BigPicture(press, picture),
            name: label,
            word: "Points",
            lines: [says, ...(max === null ? [() => left("left to spend")] : [])],
        });
    };

    // ---- Nothing pressed: both kinds of bought points to their max. ----
    const maxBoth = () =>
        bulk.run(() =>
            inTurn(async () => {
                const inOwnAction = captureGesture();
                const { active, root } = await placeOf(shownName.val);
                await inOwnAction(() =>
                    runBulkSet({
                        entries: BOUGHT,
                        getTargetValue: ({ max }) => max,
                        getValueState: ({ index }) => stats[index],
                        getPath: ({ index }) => `${root}[${index}]`,
                        character: active,
                    })
                );
                for (const { index } of BOUGHT) failures.of(index).val = "";
            })
        );
    const rest = PressRest({
        press,
        things: () => BOUGHT,
        stack: () => [CATEGORIES[3], CATEGORIES[4], CATEGORIES[2]],
        label: () => "Anvil points",
        picture: ({ picture }) => picture,
        where: () => left("left to spend"),
        tools: () => [
            ActionButton({
                label: "Max both bought",
                status: bulk.status,
                disabled: () =>
                    loading.val || Boolean(error.val) || BOUGHT.every((category) => statOf(category) === category.max),
                onClick: (e) => {
                    e.preventDefault();
                    return maxBoth();
                },
            }),
        ],
    });
    const side = PressSide({ press, list, name: "Anvil points", rest, detail });

    // ---- Reading ----
    const load = () =>
        run(async () => {
            const active = await readCharacterInPlay();
            const names = toIndexedArray(await gga("GetPlayersUsernames")).filter(
                (name) => typeof name === "string" && name
            );
            if (!names.includes(active)) throw new Error(NO_CHARACTER);
            const name = names.includes(selected.val) ? selected.val : active;
            // The game's paths take dots and brackets as steps, even inside a name.
            if (name !== active && /[.[\]]/.test(name)) throw new Error("This name can't be read. Play them first.");
            const [raw, inputs] = await Promise.all([
                name === active
                    ? gga("AnvilPAstats")
                    : readGgaEntries("PlayerDATABASE.h", [name], ["AnvilPAstats"]).then(
                          (entries) => (unwrapH(entries[name]) ?? {}).AnvilPAstats
                      ),
                name === active ? readFormulaInputs() : null,
                loadArt("page", ["Coins5"]),
                loadArt(
                    "item",
                    CATEGORIES.map(({ picture }) => picture)
                        .filter((key) => key.startsWith("item:"))
                        .map((key) => key.slice(5))
                ),
                selector.setCharacters(names),
            ]);
            const held = toIndexedArray(raw).map(Number);
            if (held.length < stats.length || !held.slice(0, stats.length).every(Number.isFinite))
                throw new Error("The anvil's points are missing. Refresh.");
            // Still the same character once the reads are in, so an edit saves for the one whose values it shows.
            await readCharacterInPlay(active);
            pictures.val = Boolean(art.get("item:Grasslands1"));
            shownName.val = name;
            tiles({
                key: "points",
                side,
                ids: CATEGORIES.map(({ index }) => String(index)),
                make: () => {
                    bought.replaceChildren(...BOUGHT.map(tile));
                    spent.replaceChildren(...SPENT.map(tile));
                },
            });
            selected.val = name;
            current.val = active;
            formulaInputs.val = inputs && { ...inputs, given: held[0] - unspent(held) };
            stats.forEach((state, i) => (state.val = held[i]));
        });
    // Only the player's own Refresh takes back what failed: a refused undo reads the page too, and its reason stays.
    const refresh = () => {
        failures.clear();
        rest.clear();
        return load();
    };
    const selector = createCharacterSelector({
        id: "anvil-character",
        selected,
        disabled: () => loading.val || inTurn.busy(),
        stay: () => CATEGORIES.some(({ index }) => failures.on(index)),
        onChange: (e) => {
            selected.val = e.target.value;
            return load();
        },
        // The game saves these from the character in play only.
        info: () =>
            !shownName.val || shownName.val === current.val
                ? ""
                : "Not in play. Switch to them in game before you close it, or changes are lost.",
    });
    load();

    return PressFrame({
        title: "Anvil",
        description: "Each character's anvil points: how many were bought, and what they went to.",
        reads: "the anvil",
        load: refresh,
        busy: inTurn.busy,
        toolbar: selector.node,
        state: { loading, error },
        pictures,
        className: "anvil-page",
        list,
        side,
    });
};

export default definePage({
    id: "w1.anvil",
    world: 1,
    system: "Anvil",
    description: "How the Anvil's points are spent on Bonus Exp, Speed and Capacity.",
    keywords: ["Smithing", "Production", "Points"],
    component: AnvilTab,
});

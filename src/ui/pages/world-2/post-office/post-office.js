/**
 * World 2 › Post Office: the points, and the boxes they go into.
 *
 * Box upgrades:
 *   PostOfficeInfo[3][i][0]                             -> points the character in play put in box i
 *   PlayerDATABASE.h[name].h.PostOfficeInfo[i][0]       -> another character's
 *
 * Points, the way the game adds them up while the Post Office is open: Delivery complete + Delivery streak + Bonus
 * points (OLA 347) + Bonus boxes (OLA 131) + the vials' box points (DNSM AlchVials BoxPoints), less what the boxes hold.
 * The page works the points left out itself and shows them beside the title, like the Anvil.
 *
 * Every box is its own picture; the pressed one's level is changed on the right. With none pressed: Set all, Max all and
 * Reset all (asks first) for the boxes the top bar's search shows.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { shownBySearch } from "../../../menu/pageSearch.js";
import { gga, readCList, readGgaEntries } from "../../../services/api.js";
import { art, loadArt } from "../../../services/gamePictures.js";
import { toIndexedArray } from "../../../utils/index.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { captureGesture } from "../../../services/changeLog.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { AmountLeft } from "../../../components/views/account/components/AccountPageChrome.js";
import { createCharacterSelector } from "../../../components/views/account/components/CharacterSelector.js";
import {
    pictureIn,
    PressHead,
    PressSide,
    PressTile,
    usePress,
} from "../../../components/views/account/components/PressPage.js";
import {
    BigPicture,
    BoxGrid,
    PressAllLine,
    PressAmount,
    PressFrame,
    PressLevel,
    PressList,
    PressPart,
    PressRest,
    SetAllLevels,
    useFailures,
    useTiles,
} from "../../../components/views/account/components/PressParts.js";
import {
    CHARACTER_CHANGED,
    cleanName,
    linesOf,
    NO_CHARACTER,
    oneAtATime,
    readCharacterInPlay,
    runBulkSet,
    toInt,
    unwrapH,
    useWriteStatus,
    largeFormatter,
    writeVerified,
} from "../../../components/views/account/accountShared.js";

const { div } = van.tags;

const POINTS = "points";
const POINTS_PICTURE = "item:DeliveryBox";
const POINTS_BOX = [40, 40];
const BOX = [88, 76];
const boxWord = (n) => `box${n === 1 ? "" : "es"}`;
const count = (raw) => toInt(raw ?? 0, { min: 0 });

const PostOfficeTab = () => {
    const inTurn = oneAtATime();
    const { loading, error, run } = useAccountLoad({ label: "Post Office", busy: inTurn.busy });
    const pictures = van.state(true);
    const current = van.state(""); // the character in play
    // Whose boxes show, once read; the row's pick can be ahead of it while the next one's are read.
    const selected = van.state("");
    const character = van.state("");
    const press = usePress({ whose: () => character.val });
    const failures = useFailures(press);
    const tiles = useTiles(press);
    const sources = [
        { label: "Delivery complete", path: "CurrenciesOwned.h.DeliveryBoxComplete", state: van.state(0) },
        { label: "Delivery streak", path: "CurrenciesOwned.h.DeliveryBoxStreak", state: van.state(0) },
        { label: "Bonus points", path: "OptionsListAccount[347]", state: van.state(0) },
        { label: "Bonus boxes", path: "OptionsListAccount[131]", state: van.state(0) },
    ];
    const vialPoints = van.state(0);
    // Every box: its number, name, most level and level.
    const boxes = van.state([]);

    // Points left follows the values as they save (a value is set once its save is read back).
    const pointsTotal = () => count(sources.reduce((sum, { state }) => sum + state.val, vialPoints.val));
    const pointsLeft = () => pointsTotal() - count(boxes.val.reduce((sum, { valueState }) => sum + valueState.val, 0));

    /** Where a character's boxes are now: another one may have come into play since the page read them. */
    const placeOf = async (name) => {
        const active = await readCharacterInPlay();
        if (!name) throw new Error(NO_CHARACTER);
        if (name !== character.val) throw new Error(CHARACTER_CHANGED);
        return { active, root: name === active ? "PostOfficeInfo[3]" : `PlayerDATABASE.h[${name}].h.PostOfficeInfo` };
    };
    /** Runs `write(root, active)` for a character's boxes, in the action that asked for it (its Undo stays with it). */
    const writeFor = (name, write) =>
        inTurn(async () => {
            const inOwnAction = captureGesture();
            const { active, root } = await placeOf(name);
            return inOwnAction(() => write(root, active));
        });

    // ---- The tiles ----
    // A max of 100,000 beside its level is wider than its box: short there, in full once pressed.
    const short = (n, max) => (max >= 10_000 ? largeFormatter(n) : n.toLocaleString("en-US"));
    const boxTile = (box) =>
        PressTile({
            press,
            id: box.id,
            name: box.name,
            note: () => `${short(box.valueState.val, box.max)} / ${short(box.max, box.max)}`,
            art: () => pictureIn(box.picture, BOX),
            failed: () => failures.on(box.id),
            bare: () => box.valueState.val === 0,
        });
    const pointsTile = PressTile({
        press,
        id: POINTS,
        name: "Points earned",
        note: () => pointsTotal().toLocaleString("en-US"),
        art: () => pictureIn(POINTS_PICTURE, POINTS_BOX),
        search: sources.map(({ label }) => label).join(" "),
        failed: () => failures.on(POINTS),
        small: true,
    });
    const grid = BoxGrid({ box: BOX });
    const shown = () => boxes.val.filter(({ id }) => shownBySearch(press.tiles.get(id)?.node));
    const list = PressList({
        line: PressAllLine(press, () => `Change all ${shown().length} ${boxWord(shown().length)}`),
        body: [BoxGrid({ box: POINTS_BOX, small: true }, pointsTile), PressPart({ title: "Boxes" }, grid)],
    });

    // ---- A pressed one ----
    const detail = (id) => {
        if (id === POINTS)
            return div(
                { class: "press-lines" },
                PressHead({
                    art: BigPicture(press, POINTS_PICTURE),
                    name: "Points earned",
                    lines: [
                        () => `${pointsLeft().toLocaleString("en-US")} of them left for the boxes`,
                        () =>
                            vialPoints.val ? `${vialPoints.val.toLocaleString("en-US")} more come from a vial.` : "",
                    ],
                }),
                ...sources.map(({ label, path, state }) =>
                    PressAmount({
                        thing: "Points",
                        label,
                        valueState: state,
                        write: (value) => writeVerified(path, value).then(() => value),
                        failure: failures.of(POINTS, label),
                    })
                )
            );
        const box = boxes.val.find((each) => each.id === id);
        // Of the character its tile is of, also when the next one couldn't be read.
        const own = character.val;
        return PressLevel({
            valueState: box.valueState,
            max: box.max,
            integerMode: "round",
            write: (value) =>
                writeFor(own, (root, active) =>
                    writeVerified(`${root}[${box.index}][0]`, value, { character: active })
                ).then(() => value),
            failure: failures.of(id),
            art: BigPicture(press, box.picture),
            name: box.name,
            lines: [() => `${pointsLeft().toLocaleString("en-US")} points left`],
        });
    };

    // ---- Nothing pressed: the boxes, or the ones the top bar's search shows ----
    const bulk = useWriteStatus();
    const saved = (result, all) => {
        if (result?.ok) for (const { id } of all) failures.of(id).val = "";
    };
    const setBoxes = (own, entries, valueOf) =>
        writeFor(own, (root, active) =>
            runBulkSet({
                character: active,
                entries,
                getTargetValue: valueOf,
                getValueState: ({ valueState }) => valueState,
                getPath: ({ index }) => `${root}[${index}][0]`,
            })
        );
    const writeBoxes = async (all, valueOf, own) => saved(await bulk.run(() => setBoxes(own, all, valueOf)), all);
    const rest = PressRest({
        press,
        things: shown,
        word: boxWord,
        picture: ({ picture }) => picture,
        where: () => `${shown().filter(({ valueState, max }) => valueState.val >= max).length} at max`,
        busy: () => bulk.status.val === "loading",
        fieldWord: "Level",
        tools: (ask) => {
            const filled = () => shown().filter(({ valueState }) => valueState.val > 0);
            // Reset takes points out of boxes, so it asks first. The answer is for the character asked about.
            const askReset = () => {
                const named = filled();
                const n = named.length;
                if (!n) return;
                const own = character.val;
                ask({
                    question: `Reset ${n} ${boxWord(n)} to 0?`,
                    confirmLabel: n === 1 ? "Reset it" : "Reset them",
                    from: resetAll,
                    lowers: () => filled().map(({ id }) => id),
                    again: askReset,
                    onConfirm: () => writeBoxes(named, () => 0, own),
                });
            };
            const resetAll = ActionButton({
                label: "Reset all",
                status: bulk.status,
                variant: "danger",
                disabled: () => loading.val || !filled().length,
                onClick: (e) => {
                    e.preventDefault();
                    askReset();
                },
            });
            return [
                SetAllLevels({
                    press,
                    ask,
                    bulk,
                    lines: shown,
                    word: boxWord,
                    disabled: () => !shown().length,
                    write: (plan) =>
                        setBoxes(
                            character.val,
                            plan.map(({ line, value }) => ({ ...line, value })),
                            ({ value }) => value
                        ),
                    onDone: saved,
                }),
                div(
                    { class: "press-buttons" },
                    ActionButton({
                        label: "Max all",
                        status: bulk.status,
                        disabled: () => loading.val || shown().every(({ valueState, max }) => valueState.val === max),
                        onClick: (e) => {
                            e.preventDefault();
                            return writeBoxes(shown(), ({ max }) => max, character.val);
                        },
                    }),
                    resetAll
                ),
            ];
        },
    });
    const side = PressSide({ press, list, name: "Post Office box", rest, detail });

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
            const [levels, rawCurrencies, options, fromVials, definitions] = await Promise.all([
                (name === active
                    ? gga("PostOfficeInfo[3]")
                    : readGgaEntries("PlayerDATABASE.h", [name], ["PostOfficeInfo"]).then(
                          (entries) => (unwrapH(entries[name]) ?? {}).PostOfficeInfo
                      )
                ).then((raw) => toIndexedArray(raw ?? [])),
                gga("CurrenciesOwned"),
                readGgaEntries("OptionsListAccount", ["131", "347"]),
                gga("DNSM.h.AlchVials.h.BoxPoints"),
                readCList("PostOffUpgradeInfo").then((raw) => toIndexedArray(raw ?? [])),
            ]);
            if (!levels.length) throw new Error("The boxes are missing. Refresh.");
            const all = definitions.map((raw, index) => {
                const row = toIndexedArray(raw ?? []);
                return {
                    index,
                    name: cleanName(row[0], `Box ${index + 1}`),
                    max: count(Math.floor(Number(row[15]))),
                    level: Number(toIndexedArray(levels[index] ?? [])[0] ?? 0),
                };
            });
            // Still the same character once the reads are in, so an edit saves for the one whose values it shows.
            await readCharacterInPlay(active);
            const currencies = rawCurrencies?.h ?? rawCurrencies ?? {};
            [currencies.DeliveryBoxComplete, currencies.DeliveryBoxStreak, options["347"], options["131"]].forEach(
                (held, i) => (sources[i].state.val = count(held))
            );
            vialPoints.val = count(fromVials);
            character.val = name;
            selected.val = name;
            current.val = active;
            const known = new Map(boxes.val.map((box) => [box.index, box]));
            for (const { index, level } of all) if (known.has(index)) known.get(index).valueState.val = level;
            // The values first: while a missing picture is on its way, the boxes already show this character's levels.
            await Promise.all([
                selector.setCharacters(names),
                loadArt("item", ["DeliveryBox"]),
                loadArt(
                    "post-box",
                    all.map(({ index }) => String(index))
                ),
            ]);
            pictures.val = all.some(({ index }) => art.get(`post-box:${index}`));
            tiles({
                key: all.map(({ name, max }) => [name, max]),
                side,
                ids: [POINTS, ...all.map(({ index }) => String(index))],
                make: () => {
                    boxes.val = all.map(({ level, ...each }) => ({
                        ...each,
                        id: String(each.index),
                        picture: `post-box:${each.index}`,
                        valueState: known.get(each.index)?.valueState ?? van.state(level),
                    }));
                    grid.replaceChildren(...boxes.val.map(boxTile));
                },
            });
        });
    // Only the player's own Refresh takes back what failed: a refused undo reads the page too, and its reason stays.
    const refresh = () => {
        failures.clear();
        rest.clear();
        return load();
    };
    const selector = createCharacterSelector({
        id: "post-office-character",
        selected,
        disabled: () => loading.val || inTurn.busy(),
        stay: () => boxes.val.some(({ id }) => failures.on(id)),
        onChange: (e) => {
            selected.val = e.target.value;
            return load();
        },
        // The game saves these from the character in play only.
        info: () =>
            !character.val || character.val === current.val
                ? ""
                : "Not in play. Switch to them in game before you close it, or changes are lost.",
    });
    load();

    return PressFrame({
        title: "Post Office",
        description: "Delivery points and each character's boxes. Points count only with the Post Office open.",
        total: AmountLeft({ value: pointsLeft }),
        reads: "the post office",
        load: refresh,
        busy: inTurn.busy,
        toolbar: selector.node,
        state: { loading, error },
        pictures,
        list,
        side,
    });
};

// Its lines, for the menu's search.
const lines = async () => linesOf(await readCList("PostOffUpgradeInfo"), ([name]) => [cleanName(name)]);

export default definePage({
    id: "w2.postoffice",
    world: 2,
    system: "Post Office",
    description: "Post Office box upgrades and the delivery points that pay for them.",
    keywords: ["Delivery boxes", "Points"],
    lines,
    component: PostOfficeTab,
});

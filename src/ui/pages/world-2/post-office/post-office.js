/**
 * World 2 › Post Office: the points, and the boxes they go into.
 *
 * Box upgrades:
 *   PostOfficeInfo[3][i][0] -> points spent in upgrade i (the character in play's own)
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
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { AmountLeft } from "../../../components/views/account/components/AccountPageChrome.js";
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
    cleanName,
    linesOf,
    NO_CHARACTER,
    readCharacterInPlay,
    runBulkSet,
    toInt,
    useWriteStatus,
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
    const { loading, error, run } = useAccountLoad({ label: "Post Office" });
    const pictures = van.state(true);
    // Whose boxes the page shows: saves go to them only while they are in play, and none go before a read.
    const character = van.state("");
    const getCharacter = () => {
        if (!character.val) throw new Error(NO_CHARACTER);
        return character.val;
    };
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

    // ---- The tiles ----
    const boxTile = (box) =>
        PressTile({
            press,
            id: box.id,
            name: box.name,
            note: () => `${box.valueState.val.toLocaleString("en-US")} / ${box.max.toLocaleString("en-US")}`,
            art: () => pictureIn(box.picture, BOX),
            failed: () => failures.on(box.id),
            bare: () => box.valueState.val === 0,
        });
    const pointsTile = PressTile({
        press,
        id: POINTS,
        name: "Points",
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
        body: [
            BoxGrid({ box: POINTS_BOX, small: true }, pointsTile),
            PressPart(
                {
                    title: "Boxes",
                    note: () => character.val,
                    hidden: () => boxes.val.length > 0 && !shown().length,
                },
                grid
            ),
        ],
    });

    // ---- A pressed one ----
    const detail = (id) => {
        if (id === POINTS)
            return div(
                { class: "press-lines" },
                PressHead({
                    art: BigPicture(press, POINTS_PICTURE),
                    name: "Points",
                    lines: [
                        () => `${pointsLeft().toLocaleString("en-US")} left for the boxes`,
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
        // The boxes are the character's own: the game writes only while that is still the one the tile was read of.
        const own = getCharacter();
        return PressLevel({
            valueState: box.valueState,
            max: box.max,
            integerMode: "round",
            write: (value) => writeVerified(box.path, value, { character: own }).then(() => value),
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
    const writeBoxes = async (all, valueOf, own) =>
        saved(
            await bulk.run(() =>
                runBulkSet({
                    character: own,
                    shownCharacter: () => character.val,
                    entries: all,
                    getTargetValue: valueOf,
                    getValueState: ({ valueState }) => valueState,
                    getPath: ({ path }) => path,
                })
            ),
            all
        );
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
            // Reset takes points out of boxes, so it asks first. The answer is for the character asked about: the game
            // refuses it once another one is in play.
            const askReset = () => {
                const named = filled();
                const n = named.length;
                if (!n) return;
                const own = getCharacter();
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
                        runBulkSet({
                            character: getCharacter(),
                            shownCharacter: () => character.val,
                            entries: plan,
                            getTargetValue: ({ value }) => value,
                            getValueState: ({ line }) => line.valueState,
                            getPath: ({ line }) => line.path,
                        }),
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
                            return writeBoxes(shown(), ({ max }) => max, getCharacter());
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
            const [levels, rawCurrencies, options, fromVials, definitions] = await Promise.all([
                gga("PostOfficeInfo[3]").then((raw) => toIndexedArray(raw ?? [])),
                gga("CurrenciesOwned"),
                readGgaEntries("OptionsListAccount", ["131", "347"]),
                gga("DNSM.h.AlchVials.h.BoxPoints"),
                readCList("PostOffUpgradeInfo").then((raw) => toIndexedArray(raw ?? [])),
            ]);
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
            character.val = active;
            const known = new Map(boxes.val.map((box) => [box.index, box]));
            for (const { index, level } of all) if (known.has(index)) known.get(index).valueState.val = level;
            // The values first: while a missing picture is on its way, the boxes already show this character's levels.
            await Promise.all([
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
                        path: `PostOfficeInfo[3][${each.index}][0]`,
                        valueState: known.get(each.index)?.valueState ?? van.state(level),
                    }));
                    grid.replaceChildren(...boxes.val.map(boxTile));
                },
            });
        });
    // Only the player's own Refresh takes back what failed: a refused undo reads the page too, and its reason stays.
    const refresh = () => {
        failures.clear();
        return load();
    };
    load();

    return PressFrame({
        title: "Post Office",
        description: "Delivery points and box upgrades. Points count only with the Post Office open.",
        total: AmountLeft({ value: pointsLeft }),
        reads: "the post office",
        load: refresh,
        busy: () => bulk.status.val === "loading",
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

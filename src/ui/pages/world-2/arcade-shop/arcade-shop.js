/**
 * World 2 › Arcade Shop: the balls and the upgrades, each its own picture in the game's order.
 *
 * Ball counts in OptionsListAccount:
 *   [74]  -> normal balls
 *   [75]  -> golden balls
 *   [324] -> cosmic balls
 *   [625] -> Omega balls
 *   [626] -> lifetime Omega ball drops
 *
 * Upgrade sources:
 *   cList.ArcadeShopInfo[i][0] -> the upgrade's bonus, which names it (BLANK rows skipped)
 *   ArcadeUpg[i]               -> current upgrade level
 *
 * Level rules:
 *   Allowed range is 0-102.
 *   Level 101 is COSMIC; level 102 is OMEGA.
 *
 * The pressed one's number is changed on the right. With none pressed: Set all, and every upgrade to 0, 100, cosmic or
 * omega; lowering asks first. The balls are never part of it.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { shownBySearch } from "../../../menu/pageSearch.js";
import { readCList, readGgaEntries } from "../../../services/api.js";
import { art, loadArt } from "../../../services/gamePictures.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import {
    ACCOUNT,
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
    bonusText,
    linesOf,
    readLevelDefinitions,
    runBulkSet,
    useWriteStatus,
    writeVerified,
} from "../../../components/views/account/accountShared.js";

const { div } = van.tags;

const LEVEL_MAX = 102;
const BALLS = [
    { index: 74, label: "Normal balls", picture: "normal" },
    { index: 75, label: "Golden balls", picture: "gold" },
    { index: 324, label: "Cosmic balls", picture: "cosmic" },
    { index: 625, label: "Omega balls", picture: "omega" },
    { index: 626, label: "Omega balls dropped", picture: "omega", says: "How many have ever dropped." },
];
// What every upgrade can be set to at once: nothing, the top normal level, then cosmic and omega.
const ALL_TO = [
    { level: 0, label: "Reset all", aim: "0" },
    { level: 100, label: "All to 100", aim: "level 100" },
    { level: 101, label: "All cosmic", aim: "Cosmic" },
    { level: 102, label: "All omega", aim: "Omega" },
];
const BOX = [64, 64];
const BALL_BOX = [40, 40];
const upgradeWord = (n) => `upgrade${n === 1 ? "" : "s"}`;
// The game's places for later upgrades ("Who knows") have an empty picture.
const pictureOf = ({ index, name }) => (/who knows/i.test(name) ? "" : `arcade:${index}`);
const levelWords = (level) => (level >= 102 ? "Omega" : level >= 101 ? "Cosmic" : level.toLocaleString("en-US"));

const ArcadeTab = () => {
    const { loading, error, run } = useAccountLoad({ label: "Arcade" });
    const pictures = van.state(true);
    const press = usePress({ whose: ACCOUNT });
    const failures = useFailures(press);
    const tiles = useTiles(press);
    const balls = BALLS.map((ball) => ({ ...ball, id: `ball-${ball.index}`, count: van.state(0) }));
    // Every upgrade: its number, name and level.
    const upgrades = van.state([]);

    // ---- The tiles ----
    const ballTile = (ball) =>
        PressTile({
            press,
            id: ball.id,
            name: ball.label,
            note: () => ball.count.val.toLocaleString("en-US"),
            art: () => pictureIn(`arcade-ball:${ball.picture}`, BALL_BOX),
            failed: () => failures.on(ball.id),
            small: true,
        });
    const upgradeTile = (upgrade) =>
        PressTile({
            press,
            id: upgrade.id,
            name: upgrade.name,
            note: () => levelWords(upgrade.valueState.val),
            art: () => pictureIn(upgrade.picture, BOX),
            failed: () => failures.on(upgrade.id),
            bare: () => upgrade.valueState.val === 0,
        });
    const grid = BoxGrid({ box: BOX, longWords: true });
    const shown = () => upgrades.val.filter(({ id }) => shownBySearch(press.tiles.get(id)?.node));
    const list = PressList({
        line: PressAllLine(press, () => `Change all ${shown().length} ${upgradeWord(shown().length)}`),
        body: [
            BoxGrid({ box: BALL_BOX, small: true, per: 5, atLeast: 118 }, ...balls.map(ballTile)),
            PressPart({ title: "Upgrades" }, grid),
        ],
    });

    // ---- A pressed one ----
    const detail = (id) => {
        const ball = balls.find((each) => each.id === id);
        if (ball)
            return div(
                { class: "press-lines" },
                PressHead({
                    art: BigPicture(press, `arcade-ball:${ball.picture}`),
                    name: ball.label,
                    lines: ball.says ? [ball.says] : [],
                }),
                PressAmount({
                    thing: ball.label,
                    label: "Amount",
                    valueState: ball.count,
                    write: (value) => writeVerified(`OptionsListAccount[${ball.index}]`, value).then(() => value),
                    failure: failures.of(id),
                })
            );
        const upgrade = upgrades.val.find((each) => each.id === id);
        return PressLevel({
            valueState: upgrade.valueState,
            max: LEVEL_MAX,
            writePath: upgrade.path,
            failure: failures.of(id),
            art: BigPicture(press, upgrade.picture),
            name: upgrade.name,
            lines: ["Up to level 100. 101 makes it cosmic, 102 omega."],
        });
    };

    // ---- Nothing pressed: the upgrades, or the ones the top bar's search shows ----
    const bulk = useWriteStatus();
    const saved = (result, all) => {
        if (result?.ok) for (const { id } of all) failures.of(id).val = "";
    };
    const writeAll = async (all, level) =>
        saved(
            await bulk.run(() =>
                runBulkSet({
                    entries: all,
                    getTargetValue: () => level,
                    getValueState: ({ valueState }) => valueState,
                    getPath: ({ path }) => path,
                })
            ),
            all
        );
    const levelButton = (ask, { level, label, aim }) => {
        const above = (all) => all.filter(({ valueState }) => valueState.val > level);
        // One press when it only raises; lowering (cosmic or omega back to 100, or to 0) asks first.
        const askOrWrite = (all) => {
            const n = above(all).length;
            if (!n) return writeAll(all, level);
            const verb = level === 0 ? "Reset" : "Lower";
            ask({
                question: `${verb} ${n} ${upgradeWord(n)} to ${aim}?`,
                confirmLabel: `${verb} ${n === 1 ? "it" : "them"}`,
                from: button,
                lowers: () => above(all),
                again: () => askOrWrite(all),
                onConfirm: () => writeAll(all, level),
            });
            return undefined;
        };
        const button = ActionButton({
            label,
            status: bulk.status,
            variant: level === 0 ? "danger" : "quiet",
            disabled: () => loading.val || shown().every(({ valueState }) => valueState.val === level),
            onClick: (e) => {
                e.preventDefault();
                return askOrWrite(shown());
            },
        });
        return button;
    };
    const rest = PressRest({
        press,
        things: shown,
        word: upgradeWord,
        picture: ({ picture }) => picture,
        where: () => `${shown().filter(({ valueState }) => valueState.val >= LEVEL_MAX).length} omega`,
        busy: () => bulk.status.val === "loading",
        fieldWord: "Level",
        tools: (ask) => [
            SetAllLevels({
                press,
                ask,
                bulk,
                lines: shown,
                word: upgradeWord,
                disabled: () => !shown().length,
                onDone: saved,
            }),
            div({ class: "press-buttons is-four" }, ...ALL_TO.map((to) => levelButton(ask, to))),
        ],
    });
    const side = PressSide({ press, list, name: "Arcade upgrade", rest, detail });

    // ---- Reading ----
    const load = () =>
        run(async () => {
            const [counts, read] = await Promise.all([
                readGgaEntries(
                    "OptionsListAccount",
                    BALLS.map(({ index }) => String(index))
                ),
                readLevelDefinitions({
                    levelsPath: "ArcadeUpg",
                    definitionsPath: "ArcadeShopInfo",
                    mapEntry: ({ definition, rawLevel, index }) => {
                        const rawName = String(definition[0] ?? "").trim();
                        if (!rawName || rawName.toUpperCase() === "BLANK") return null;
                        return { index, name: bonusText(rawName), level: Number(rawLevel ?? 0) };
                    },
                }),
                loadArt(
                    "arcade-ball",
                    BALLS.map(({ picture }) => picture)
                ),
            ]);
            const all = read.filter(Boolean).map((each) => ({ ...each, picture: pictureOf(each) }));
            await loadArt(
                "arcade",
                all.filter(({ picture }) => picture).map(({ index }) => String(index))
            );
            pictures.val = all.some(({ picture }) => art.get(picture));
            for (const { index, count } of balls) count.val = Number(counts[String(index)] ?? 0);
            const known = new Map(upgrades.val.map((upgrade) => [upgrade.index, upgrade]));
            for (const { index, level } of all) if (known.has(index)) known.get(index).valueState.val = level;
            tiles({
                key: all.map(({ index, name }) => [index, name]),
                side,
                ids: [...balls.map(({ id }) => id), ...all.map(({ index }) => String(index))],
                make: () => {
                    upgrades.val = all.map(({ level, ...each }) => ({
                        ...each,
                        id: String(each.index),
                        path: `ArcadeUpg[${each.index}]`,
                        max: LEVEL_MAX,
                        valueState: known.get(each.index)?.valueState ?? van.state(level),
                    }));
                    grid.replaceChildren(...upgrades.val.map(upgradeTile));
                },
            });
        });
    // Only the player's own Refresh takes back what failed: a refused undo reads the page too, and its reason stays.
    const refresh = () => {
        failures.clear();
        rest.clear();
        return load();
    };
    load();

    return PressFrame({
        title: "Arcade Shop",
        description: "Arcade balls and upgrade levels. Level 101 is cosmic, 102 omega.",
        reads: "the arcade",
        load: refresh,
        busy: () => bulk.status.val === "loading",
        state: { loading, error },
        pictures,
        list,
        side,
    });
};

// Its lines, for the menu's search.
const lines = async () =>
    linesOf(await readCList("ArcadeShopInfo"), ([name]) => String(name).toUpperCase() !== "BLANK" && [bonusText(name)]);

export default definePage({
    id: "w2.arcade",
    world: 2,
    system: "Arcade Shop",
    description: "Arcade balls and Arcade Shop upgrade levels.",
    keywords: ["Arcade", "Balls", "Cosmic", "Omega"],
    lines,
    component: ArcadeTab,
});

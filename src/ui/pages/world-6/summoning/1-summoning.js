/**
 * W6 - Summoning
 *
 * One page, the game's summoning screens as its tabs: Upgrades (the board, a group per essence colour), Essence and
 * Battles. One read of the game fills every tab. The summoning automation is its own page in the
 * Automation section (automation/summoning).
 *
 * Data sources:
 *   gga.Summon[0][n]               - board upgrade n's level (cList.SummonUPG: [2] colour, [3] name, [8] max level, 9999
 *                                    for none, [11] bonus)
 *   gga.Summon[2][c]               - essence of colour c (White to Teal)
 *   gga.OptionsListAccount[319]    - Endless Summoning wins
 *   gga.Summon[1]                  - the opponents beaten, by id (cList.SummonEnemies: [0] id, [4] name, [5] the bonus
 *                                    slot a win adds to, [6] the bonuses' words, [8] the ladder's step)
 *   gga.DNSM.h.SummWinBonus        - the game's cache of the win bonuses, cleared after a save so it rebuilds at once
 *
 * Pictures: SumUpgIc<n>, SummC<c + 1>, and each opponent as the monster it is.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { deleteGga, gga, readCList } from "../../../services/api.js";
import { loadArt } from "../../../services/gamePictures.js";
import { toIndexedArray } from "../../../utils/index.js";
import { ClampedLevelRow } from "../../../components/views/account/ClampedLevelRow.js";
import { SimpleNumberRow } from "../../../components/views/account/SimpleNumberRow.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { RowTitles } from "../../../components/views/account/components/AccountRow.js";
import { AccountSection } from "../../../components/views/account/components/AccountSection.js";
import { loadPictures, pictureRow, rowPictures } from "../../../components/views/account/components/GamePicture.js";
import { MobPicture } from "../../../components/views/account/components/MobPicture.js";
import { NumberList } from "../../../components/views/account/components/NumberList.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import { AccountToggleRow } from "../../../components/views/account/components/AccountToggleRow.js";
import { TabbedList, loadParts } from "../../../components/views/account/tabShared.js";
import {
    bonusText,
    cleanName,
    createIndexedStateGetter,
    createStaticRowReconciler,
    oneAtATime,
    writeVerified,
    toInt,
    toNum,
    linesOf,
} from "../../../components/views/account/accountShared.js";

const { div } = van.tags;

// The game's essence colours, in Summon[2] order (also the board's colour numbers and summoningSaving's order).
const COLOURS = ["White", "Green", "Yellow", "Blue", "Purple", "Red", "Cyan", "Teal"];
const NO_MAX = 9999;
// Most upgrades have no max, so no row has a Max button: the values line up down the list (+ stops at a max).

// ---- Upgrades ----------------------------------------------------------------------------------------------------

const UpgradesPart = ({ shown }) => {
    const pictures = rowPictures({ kind: "summon-upgrade", shown });
    let names = [];
    const getLevelState = createIndexedStateGetter(0);
    const nodes = COLOURS.map(() => div());
    const reconcilers = nodes.map(createStaticRowReconciler);
    const counts = COLOURS.map(() => van.state(0));

    const UpgradeRow = (upgrade) => {
        const info = [pictures.of(String(upgrade.n)), RowTitles({ bonus: upgrade.bonus, name: upgrade.name })];
        if (upgrade.max === null)
            return SimpleNumberRow({
                entry: {
                    name: upgrade.name,
                    path: `Summon[0][${upgrade.n}]`,
                    formatted: false,
                    info,
                    rowClass: () => `account-row--wide-controls ${pictures.rowClass()}`,
                },
                valueState: getLevelState(upgrade.n),
            });
        return ClampedLevelRow({
            valueState: getLevelState(upgrade.n),
            writePath: `Summon[0][${upgrade.n}]`,
            max: upgrade.max,
            integerMode: "round",
            name: upgrade.name,
            renderInfo: () => info,
            rowClass: pictures.rowClass,
        });
    };

    return {
        pictures: () => pictures.load(names),
        content: div(
            { class: "field-columns" },
            ...COLOURS.map((colour, c) =>
                div({ hidden: () => !counts[c].val }, AccountSection({ title: colour, body: nodes[c] }))
            )
        ),
        load: async () => {
            const [rawLevels, rawInfo] = await Promise.all([gga("Summon[0]"), readCList("SummonUPG")]);
            const levels = toIndexedArray(rawLevels ?? []);
            const upgrades = toIndexedArray(rawInfo ?? [])
                .map((raw, n) => {
                    const def = toIndexedArray(raw ?? []);
                    const max = toInt(def[8], { min: 0 });
                    return {
                        n,
                        raw: String(def[3] ?? "").trim(),
                        name: cleanName(def[3]),
                        colour: toInt(def[2], { min: 0 }),
                        bonus: bonusText(def[11]),
                        max: max && max < NO_MAX ? max : null,
                    };
                })
                .filter((upgrade) => upgrade.raw);
            // As the page shows them, a colour at a time, so the first strip is the top of the list.
            names = COLOURS.flatMap((_, c) => upgrades.filter((upgrade) => upgrade.colour === c)).map((upgrade) =>
                String(upgrade.n)
            );
            COLOURS.forEach((_, c) => {
                const own = upgrades.filter((upgrade) => upgrade.colour === c);
                reconcilers[c](own.map((upgrade) => `${upgrade.raw}:${upgrade.max}`).join("|"), () =>
                    own.map(UpgradeRow)
                );
                counts[c].val = own.length;
            });
            upgrades.forEach((upgrade) => (getLevelState(upgrade.n).val = toInt(levels[upgrade.n], { min: 0 })));
        },
    };
};

// ---- Essence -----------------------------------------------------------------------------------------------------

const EssencePart = ({ shown }) => {
    const list = NumberList();
    const pictures = rowPictures({ kind: "essence", shown });
    let icons = [];
    return {
        pictures: () => pictures.load(icons),
        content: list.node,
        load: async () => {
            const amounts = toIndexedArray((await gga("Summon[2]")) ?? []);
            icons = COLOURS.map((_, c) => String(c + 1));
            list.show(
                COLOURS.map((colour, c) => ({
                    key: colour,
                    name: `${colour} Essence`,
                    leading: () => pictures.of(String(c + 1)),
                    rowClass: () => `account-row--wide-controls ${pictures.rowClass()}`,
                    path: `Summon[2][${c}]`,
                    value: toNum(amounts[c], 0),
                    float: true,
                }))
            );
        },
    };
};

// ---- Battles -----------------------------------------------------------------------------------------------------

const ENDLESS_PATH = "OptionsListAccount[319]";
const WON_PATH = "Summon[1]";
// The game keeps the win bonuses in a scratch cache that it rebuilds only after a real win's chest, or on a fresh start.
// After a save here it goes, so the game works the bonuses out again from the new wins at once.
const WIN_BONUS_CACHE = "DNSM.h.SummWinBonus";
// The opponents of each colour, in the game's ladder (cList.SummonEnemies[8], easiest first): the first 9 are White's,
// the next 15 Green's, and so on.
const COLOUR_SIZES = [9, 15, 11, 14, 13, 13, 14, 18];
// The list's opponents that aren't on the colour ladder: the Rift and stone trials, the bosses and the gambits.
const OFF_LADDER = /^(rift|Crystal|mini|Boss|baba)|^slimeB$/;
// A win the game saves under another id.
const WON_AS = { poopD: ["poopD", "poopSmall"] };

// The opponents in the order they are fought.
const opponentsOf = (rawEnemies) => {
    const columns = toIndexedArray(rawEnemies ?? []).map((raw) => toIndexedArray(raw ?? []));
    const [ids = [], names = [], bonusSlots = [], bonuses = [], ladder = []] = [0, 4, 5, 6, 8].map(
        (column) => columns[column]
    );
    return ids
        .map((id, i) => ({
            id: String(id ?? ""),
            raw: String(names[i] ?? ""),
            name: cleanName(names[i]),
            // The game's bonus for a win ("<x_Total_DMG"): "<x" is its multiplier's mark.
            bonus: bonusText(String(bonuses[toInt(bonusSlots[i], { min: 1 }) - 1] ?? "").replace(/^</, "}")),
            step: Number(ladder[i]),
            i,
        }))
        .filter((opponent) => opponent.id && opponent.raw && opponent.raw !== "_" && Number.isFinite(opponent.step))
        .filter((opponent) => !OFF_LADDER.test(opponent.id))
        .sort((a, b) => a.step - b.step || a.i - b.i);
};

const BattlesPart = ({ shown }) => {
    const endless = NumberList();
    const won = van.state([]);
    const nodes = COLOURS.map(() => div());
    const reconcilers = nodes.map(createStaticRowReconciler);
    const counts = COLOURS.map(() => van.state(0));
    // The wins are one list in the game: a flip saves after the one before it, from the list the game holds now.
    const inTurn = oneAtATime();
    const isWon = (id) => (WON_AS[id] ?? [id]).some((saved) => won.val.includes(saved));

    // Each opponent as it stands in the game, alive while its row is pointed at (as on Breeding's mobs).
    let opponents = [];
    const pictureOf = new Map();
    const showPictures = async () => {
        const ids = opponents.map((opponent) => opponent.id);
        await loadPictures("mob", ids, shown);
        pictureOf.forEach((picture) => picture.retry());
        await loadArt("mob", ids);
        pictureOf.forEach((picture) => picture.retry());
    };

    const OpponentRow = (opponent) => {
        const picture = shown.val ? MobPicture(opponent.id) : null;
        if (picture) pictureOf.set(opponent.id, picture);
        return AccountToggleRow({
            info: [picture?.box, RowTitles({ bonus: opponent.bonus, name: opponent.name })],
            rowClass: pictureRow(shown),
            rowProps: picture ? { onmouseenter: picture.play, onmouseleave: picture.stop } : {},
            words: ["Won", ""],
            name: opponent.name,
            checked: () => isWon(opponent.id),
            write: (on) =>
                inTurn(async () => {
                    const now = toIndexedArray((await gga(WON_PATH)) ?? []);
                    const saved = WON_AS[opponent.id] ?? [opponent.id];
                    const next = on
                        ? now.some((id) => saved.includes(id))
                            ? now
                            : [...now, opponent.id]
                        : now.filter((id) => !saved.includes(id));
                    await writeVerified(WON_PATH, next);
                    won.val = next;
                    await deleteGga(WIN_BONUS_CACHE);
                }),
        });
    };

    const showRows = () => {
        let first = 0;
        COLOURS.forEach((_, c) => {
            const own = opponents.slice(first, first + COLOUR_SIZES[c]);
            first += COLOUR_SIZES[c];
            reconcilers[c](`${shown.val}|${own.map((opponent) => opponent.id).join("|")}`, () => own.map(OpponentRow));
            counts[c].val = own.length;
        });
    };
    // Whether the game hands pictures over is known only after the first read: the rows get their boxes then, before
    // anyone sees them.
    van.derive(showRows);

    return {
        pictures: showPictures,
        content: div(
            endless.node,
            ...COLOURS.map((colour, c) =>
                div({ hidden: () => !counts[c].val }, AccountSection({ title: colour, body: nodes[c] }))
            )
        ),
        // A reload waits for the flips queued or running (#470).
        busy: inTurn.busy,
        load: async () => {
            const [rawEndless, rawWon, rawEnemies] = await Promise.all([
                gga(ENDLESS_PATH),
                gga(WON_PATH),
                readCList("SummonEnemies"),
            ]);
            endless.show([
                {
                    key: "endless",
                    name: "Endless wins",
                    path: ENDLESS_PATH,
                    value: toInt(rawEndless, { min: 0 }),
                    formatted: false,
                    // A save clears the game's win bonuses, so they follow the new count at once.
                    afterWrite: () => deleteGga(WIN_BONUS_CACHE),
                },
            ]);
            won.val = toIndexedArray(rawWon ?? []);
            opponents = opponentsOf(rawEnemies);
            showRows();
        },
    };
};

// ---- The page ----------------------------------------------------------------------------------------------------

const TABS = [
    { id: "upgrades", label: "Upgrades", part: UpgradesPart, keywords: ["Summoning Upgrades", "Board", "Familiar"] },
    { id: "essence", label: "Essence", part: EssencePart, keywords: ["Summoning Essence"] },
    {
        id: "battles",
        label: "Battles",
        part: BattlesPart,
        keywords: ["Rounds", "Endless", "Summoning Battles", "Opponents", "Win bonuses"],
    },
];

const SummoningTab = () => {
    const parts = new Map();
    const busy = () => [...parts.values()].some((part) => part.busy?.());
    const { loading, error, run } = useAccountLoad({ label: "Summoning", busy });
    // The tabs' pictures come from different kinds: a tab's own are asked for once it's the open one.
    const activeId = van.state(TABS[0].id);
    const shown = van.state(false);
    const showPictures = () => parts.get(activeId.val).pictures();
    const load = () =>
        run(async () => {
            await loadParts(parts);
            await showPictures();
        });
    for (const tab of TABS) parts.set(tab.id, tab.part({ shown }));

    load();

    return PersistentAccountListPage({
        rootClass: "tab-container scroll-container summoning-tab",
        title: "Summoning",
        automation: { page: "automation.summoning" },
        description: "The board's upgrades, essence and battles.",
        actions: RefreshButton({ onRefresh: load, disabled: () => loading.val || busy() }),
        state: { loading, error },
        loadingText: "Reading summoning",
        errorTitle: "Couldn't read summoning",
        initialWrapperClass: "account-list",
        body: div(
            { class: "account-list account-list--tabbed" },
            TabbedList({
                name: "Summoning",
                activeId,
                onTab: () => void showPictures(),
                page: "w6.summoning",
                tabs: TABS.map((tab) => ({ id: tab.id, label: tab.label, content: parts.get(tab.id).content })),
                // A tab whose numbers include one without a max has Set all.
                setAll: { word: (n) => (n === 1 ? "line" : "lines"), placeholder: "Value" },
            })
        ),
    });
};

// Its lines, for the menu's search.
const lines = async () => {
    const [upgrades, enemies] = await Promise.all([readCList("SummonUPG"), readCList("SummonEnemies")]);
    return [
        ...linesOf(upgrades, (upgrade) => [cleanName(upgrade[3]), bonusText(upgrade[11])]),
        ...opponentsOf(enemies).map(({ name, bonus }) => [name, bonus]),
    ];
};

export default definePage({
    id: "w6.summoning",
    world: 6,
    system: "Summoning",
    description: "The board's upgrades, essence and battles.",
    // Each tab is found by its own name and words (tabs), and opens there.
    tabs: TABS.map(({ id, label, keywords }) => ({ id, label, keywords })),
    lines,
    component: SummoningTab,
});

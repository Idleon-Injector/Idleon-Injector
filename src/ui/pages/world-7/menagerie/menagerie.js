import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { gga, readCList, readComputed, readComputedMany } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { formatNumber, formattedStep, parseNumber } from "../../../utils/numberFormat.js";
import { EditableNumberRow } from "../../../components/views/account/EditableNumberRow.js";
import { AccountRow, RowTitles } from "../../../components/views/account/components/AccountRow.js";
import { StateSwitch } from "../../../components/views/account/components/StateSwitch.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { AccountSection } from "../../../components/views/account/components/AccountSection.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { tabPictures } from "../../../components/views/account/components/GamePicture.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import {
    bonusText,
    cleanName,
    createStaticRowReconciler,
    getOrCreateState,
    largeFormatter,
    largeParser,
    oneAtATime,
    useWriteStatus,
    writeManyVerified,
    writeVerified,
} from "../../../components/views/account/accountShared.js";
import { TabbedList, toolsPerTab } from "../../../components/views/account/tabShared.js";

const { div, span } = van.tags;

// The game's own pictures ("Mena" files): mission n is IconY<n>, unlock n IconO<n>, boost n IconP<n>, and the side
// jellies Jelly1 to Jelly6 in the order of their sections here. A cave's deposits have the cave's way in (cave "Door<c>").
const CAVES = 14;
const JELLIES = Array.from({ length: 6 }, (_, i) => `Jelly${i + 1}`);
const CAVE_DOORS = Array.from({ length: CAVES }, (_, i) => `Door${i}`);
const PANES = [
    { id: "overview", label: "Overview", keywords: ["Lumi balance", "Shell EXP", "Shell rank"] },
    { id: "unlocks", label: "Unlocks", keywords: ["Menagerie Unlocks"] },
    { id: "upgrades", label: "Boosts", keywords: ["Menagerie Boosts"] },
    { id: "missions", label: "Missions", keywords: ["Menagerie Missions"] },
    { id: "jellies", label: "Side jellies", keywords: ["Side Jellies", "Jellyfish"] },
];
const YELLOW_NAMES = [
    "Build rate bonus level",
    "Construction EXP bonus level",
    "Flaggy rate bonus level",
    "Lumi bonus level",
];

const description = (raw) =>
    cleanName(raw)
        .replace(/\u819b/g, "")
        .replace(/@/g, " ")
        .trim();
// An unlock's words, without a chance the game works out ("Mobs drop Omega Arcade Balls, 1 in $ chance").
const unlockText = (raw) => description(raw).replace(/,[^,]*\$[^,]*/, "");
const numericInput = (raw, integer) => {
    const value = parseNumber(raw);
    return Number.isFinite(value) && value >= 0 && (!integer || Number.isSafeInteger(value)) ? value : null;
};

const MenagerieTab = () => {
    // A write asked for while another runs waits its turn, then reads the game again. A reload waits for them.
    const inTurn = oneAtATime();
    const { loading, error, run } = useAccountLoad({ label: "Menagerie", busy: inTurn.busy });
    const saving = van.state(false);
    const lumiRate = van.state(0);
    const states = new Map();
    const missionProgress = new Map();
    const missionTargets = new Map();
    const lists = Object.fromEntries(PANES.map(({ id }) => [id, div()]));
    const reconcilers = Object.fromEntries(PANES.map(({ id }) => [id, createStaticRowReconciler(lists[id])]));
    const state = (path) => getOrCreateState(states, path);
    // Fields always stay usable, so a Refresh moves nothing; switches stay usable while a save runs (and while it reads
    // the game again after), and only a load of the page itself, or a failed one, holds them.
    const disabled = () => loading.val && !saving.val;
    const unlockCount = van.state(0);
    const openTab = van.state(PANES[0].id);
    const picturesOf = tabPictures(openTab);
    const ICON = { kind: "menagerie", size: 38 };
    const unlockPictures = picturesOf("unlocks", ICON);
    const boosts = picturesOf("upgrades", ICON);
    const missionPictures = picturesOf("missions", ICON);
    const jellies = picturesOf("jellies", ICON);
    const doors = picturesOf("jellies", { kind: "cave" });

    const load = async () =>
        run(async () => {
            const [rawMenagerie, green, rawMissions, rawUnlocks, rawUpgrades, rawCaves, rate] = await Promise.all([
                gga("Menagerie"),
                gga("Spelunk[17][28]"),
                readCList("Research[52]"),
                readCList("Research[56]"),
                readCList("Research[57]"),
                readCList("Spelunky[6]"),
                // Only shown beside the title, so the page opens without it: the game can't always work it out.
                readComputed("menagerie", "LumiGainRate", [0, 0]).catch(() => null),
            ]);
            const menagerie = toIndexedArray(rawMenagerie).map(toIndexedArray);
            const missions = toIndexedArray(rawMissions);
            const unlocks = toIndexedArray(rawUnlocks);
            const upgrades = toIndexedArray(rawUpgrades);
            const caves = toIndexedArray(rawCaves);
            // The lists come from the game and grow with it (v145 added a 34th mission). Row i of a list saves to
            // Menagerie[group][i], as the game reads it, so the page refuses a save without a slot for every row, or
            // without the fixed slots the other rows write to; an uninitialized save fails here too. A list shorter
            // than v145's (34 missions, 25 unlocks, 25 boosts) has moved or gone, so the page refuses it too.
            if (
                missions.length < 34 ||
                unlocks.length < 25 ||
                upgrades.length < 25 ||
                menagerie.length < 8 ||
                menagerie[0].length < 16 ||
                menagerie[1].length < missions.length ||
                menagerie[2].length < unlocks.length ||
                menagerie[3].length < upgrades.length ||
                menagerie[4].length < 14 ||
                menagerie[5].length < 9 ||
                menagerie[6].length < 17 ||
                menagerie[7].length < 17
            ) {
                throw new Error("The game's Menagerie isn't what the injector knows.");
            }
            const [progress, targets] = await Promise.all([
                readComputedMany(
                    "menagerie",
                    "MissionProg",
                    missions.map((_, i) => [i, 0])
                ),
                readComputedMany(
                    "menagerie",
                    "Cost",
                    missions.map((_, i) => [0, i])
                ),
            ]);
            unlockCount.val = unlocks.length;
            for (let group = 0; group < 8; group++) {
                menagerie[group].forEach((value, index) => {
                    state(`Menagerie[${group}][${index}]`).val = Number(value);
                });
            }
            state("Spelunk[17][28]").val = Number(green);
            lumiRate.val = rate;
            for (let i = 0; i < missions.length; i++) {
                getOrCreateState(missionProgress, i, "Unavailable").val = progress[i]?.ok
                    ? progress[i].value
                    : "Unavailable";
                getOrCreateState(missionTargets, i, "Unavailable").val = targets[i]?.ok
                    ? targets[i].value
                    : "Unavailable";
            }

            const icons = (letter, list) => list.map((_, i) => `Icon${letter}${i}`);
            await Promise.all([
                unlockPictures.load(icons("O", unlocks)),
                boosts.load(icons("P", upgrades)),
                missionPictures.load(icons("Y", missions)),
                jellies.load(JELLIES),
                doors.load(CAVE_DOORS),
            ]);
            reconcilers.overview("overview", () => [
                numberRow("Lumi balance", "Menagerie[0][0]", { integer: false, formatted: true }),
                numberRow("Unspent Shell EXP", "Menagerie[0][1]", { integer: false, formatted: true }),
                numberRow("Shell rank", "Menagerie[0][2]", { formatted: true }),
            ]);
            reconcilers.unlocks(JSON.stringify(unlocks), () =>
                unlocks.map((text, i) =>
                    toggleRow(unlockText(text), `Menagerie[2][${i}]`, unlockPictures.of(`IconO${i}`))
                )
            );
            reconcilers.upgrades(JSON.stringify(upgrades), () =>
                upgrades.map((text, i) =>
                    numberRow(bonusText(description(text)), `Menagerie[3][${i}]`, { picture: boosts.of(`IconP${i}`) })
                )
            );
            reconcilers.missions(JSON.stringify(missions), () => missions.map((text, i) => missionRow(text, i)));
            reconcilers.jellies(JSON.stringify(caves), () => [
                AccountSection({
                    title: "Purple / Pink Jellyfish",
                    body: [
                        numberRow("Shell purchase count", "Menagerie[0][3]", { picture: jellies.of("Jelly1") }),
                        numberRow("Lumi bonus level", "Menagerie[0][4]", { picture: jellies.of("Jelly1") }),
                    ],
                }),
                AccountSection({
                    title: "Blue Jellyfish",
                    body: numberRow("Deposited ladles", "Menagerie[0][5]", {
                        integer: false,
                        picture: jellies.of("Jelly2"),
                    }),
                }),
                AccountSection({
                    title: "Red Jellyfish",
                    note: "A reading uses up all rest days; deposits stay",
                    body: [
                        numberRow("Accumulated rest days", "Menagerie[0][6]", { picture: jellies.of("Jelly3") }),
                        ...Array.from({ length: CAVES }, (_, i) =>
                            numberRow(
                                `${/^Name\d*$/i.test(String(caves[i])) ? `Cave ${i + 1}` : cleanName(caves[i], `Cave ${i + 1}`)} deposited materials`,
                                `Menagerie[4][${i}]`,
                                { integer: false, picture: doors.of(CAVE_DOORS[i]) }
                            )
                        ),
                    ],
                }),
                AccountSection({
                    title: "Silver Jellyfish",
                    body: [
                        numberRow("Miscellaneous Obol multiplier level", "Menagerie[0][9]", {
                            note: "Normal cap: 100",
                            picture: jellies.of("Jelly4"),
                        }),
                        numberRow("Obol auto-trash rate level", "Menagerie[0][10]", {
                            note: "Normal cap: 190",
                            picture: jellies.of("Jelly4"),
                        }),
                    ],
                }),
                AccountSection({
                    title: "Yellow Jellyfish",
                    body: [
                        ...YELLOW_NAMES.map((name, i) =>
                            numberRow(name, `Menagerie[0][${11 + i}]`, { picture: jellies.of("Jelly5") })
                        ),
                        numberRow("Accumulated build progress", "Menagerie[0][15]", {
                            integer: false,
                            picture: jellies.of("Jelly5"),
                        }),
                    ],
                }),
                AccountSection({
                    title: "Green Jellyfish",
                    note: "Collect the nametag in the game at 12",
                    body: numberRow("Spelunking progress", "Spelunk[17][28]", { picture: jellies.of("Jelly6") }),
                }),
            ]);
        });

    const save = (task) =>
        inTurn(async () => {
            saving.val = true;
            try {
                return await task();
            } finally {
                await load();
                saving.val = false;
            }
        });

    const numberRow = (name, path, { integer = true, note = null, formatted = false, picture = null } = {}) =>
        EditableNumberRow({
            valueState: state(path),
            normalize: (raw) => numericInput(raw, integer),
            write: (next) => save(() => writeVerified(path, next)),
            renderInfo: () => [
                picture,
                note ? RowTitles({ bonus: name, name: note }) : span({ class: "account-row__name" }, name),
            ],
            rowClass: () => (picture ? jellies.rowClass() : ""),
            adjustInput: (raw, delta, current) => {
                const value = numericInput(raw, integer) ?? current;
                return Math.max(0, value + delta * (formatted ? formattedStep(value) : 1));
            },
            controlsClass: "account-row__controls--xl",
            inputMode: integer ? "int" : "float",
            inputProps: {
                "aria-label": name,
                ...(formatted ? { formatter: largeFormatter, parser: largeParser } : {}),
            },
            // A line of its tab's Set all, written where it lives.
            setAll: {
                path,
                refuse: (value) => (integer && !Number.isSafeInteger(value) ? "whole numbers only" : null),
            },
        });

    // Saves on flip, then reads the game again; a failed save says why on the switch.
    const toggleRow = (name, path, picture) => {
        const { status, run: write } = useWriteStatus();
        return AccountRow({
            status,
            info: [picture, span({ class: "account-row__name" }, name)],
            controls: StateSwitch({
                checked: () => state(path).val >= 1,
                words: ["Unlocked", ""],
                name,
                disabled,
                status, // nothing else on the row reads out saving and saved
                onFlip: (on) => {
                    // "All N unlocks saved." no longer holds once one changes.
                    bulkMessage.val = "";
                    return write(() => save(() => writeVerified(path, on ? 1 : 0)));
                },
            }),
        });
    };

    const missionRow = (text, index) =>
        EditableNumberRow({
            valueState: state(`Menagerie[1][${index}]`),
            normalize: (raw) => numericInput(raw, true),
            write: (next) => save(() => writeVerified(`Menagerie[1][${index}]`, next)),
            // The mission, then how far it is: a count toward its goal, not a cap, so "of", never a slash.
            renderInfo: () => [
                missionPictures.of(`IconY${index}`),
                RowTitles({
                    bonus: span(() =>
                        description(text).replace(
                            /[{$]/g,
                            `${index === 20 || index === 24 ? "10^" : ""}${formatNumber(missionTargets.get(index).val)}`
                        )
                    ),
                    name: span(
                        () =>
                            `${formatNumber(missionProgress.get(index).val)} of ${formatNumber(missionTargets.get(index).val)}${index === 20 || index === 24 ? " (log10)" : ""}`
                    ),
                }),
            ],
            rowClass: missionPictures.rowClass,
            adjustInput: (raw, delta, current) => Math.max(0, (numericInput(raw, true) ?? current) + delta),
            controlsClass: "account-row__controls--xl",
            inputProps: { "aria-label": `Mission ${index + 1} completions` },
            setAll: {
                path: `Menagerie[1][${index}]`,
                refuse: (value) => (Number.isSafeInteger(value) ? null : "whole numbers only"),
            },
        });

    const bulk = useWriteStatus();
    const bulkMessage = van.state("");
    const allSaved = () => `All ${unlockCount.val} unlocks saved.`;
    const unlockAll = ActionButton({
        label: () => (bulk.status.val === "loading" ? "Unlocking…" : "Unlock all"),
        status: bulk.status,
        disabled,
        onClick: () => {
            bulkMessage.val = "Saving…";
            void bulk.run(
                () =>
                    save(() =>
                        writeManyVerified(
                            Array.from({ length: unlockCount.val }, (_, i) => ({
                                path: `Menagerie[2][${i}]`,
                                value: 1,
                            }))
                        )
                    ),
                {
                    onSuccess: () => {
                        bulkMessage.val = allSaved();
                    },
                    onError: (error) => {
                        bulkMessage.val = error.message;
                    },
                }
            );
        },
    });

    // Unlock all only raises, so it runs on one press; its result is read out (the switches show it).
    const unlockTools = () =>
        div(
            { class: "tabbed-list__tool-group" },
            unlockAll,
            span({ class: "account-write-feedback", role: "status" }, () =>
                bulkMessage.val === allSaved() &&
                Array.from({ length: unlockCount.val }, (_, i) => state(`Menagerie[2][${i}]`).val).some(
                    (value) => !(value >= 1)
                )
                    ? ""
                    : bulkMessage.val
            )
        );

    load();
    return PersistentAccountListPage({
        rootClass: "tab-container scroll-container",
        title: "Menagerie",
        description: "Unlocks, boosts, missions and side jellies. The game's normal caps don't apply here.",
        // What the game makes of it, read only, beside the title.
        total: () =>
            lumiRate.val === null
                ? span({ class: "amount-left" }, "Couldn't read Lumi per hour")
                : span(
                      { class: "amount-left" },
                      span({ class: "amount-left__value" }, formatNumber(lumiRate.val)),
                      " Lumi per hour"
                  ),
        actions: RefreshButton({ onRefresh: load, disabled: () => loading.val || saving.val || inTurn.busy() }),
        state: { loading, error },
        loadingText: "Reading the menagerie",
        errorTitle: "Couldn't read the menagerie",
        initialWrapperClass: "account-list",
        body: div(
            { class: "account-list account-list--tabbed" },
            TabbedList({
                name: "Menagerie",
                page: "w7.menagerie",
                activeId: openTab,
                wrap: true,
                tabs: PANES.map(({ id, label }) => ({ id, label, content: lists[id] })),
                tools: toolsPerTab({ unlocks: unlockTools }),
                toolsOn: (id) => id === "unlocks",
                toolsLabel: (activeId) => (activeId.val === "unlocks" ? `All ${unlockCount.val} unlocks` : ""),
                setAll: {
                    word: (n) => (n === 1 ? "line" : "lines"),
                    placeholder: "Value",
                    // Its one write skips save(), so the page reads the game after it, worked or not: the Lumi
                    // rate and the missions' targets and progress follow what it wrote (#321).
                    onDone: () => void save(() => null),
                },
            })
        ),
    });
};

// Its lines, for the menu's search.
const lines = async () => {
    const [unlocks, boosts] = await Promise.all([readCList("Research[56]"), readCList("Research[57]")]);
    return [
        ...toIndexedArray(unlocks ?? []).map((text) => [unlockText(text)]),
        ...toIndexedArray(boosts ?? []).map((text) => [bonusText(description(text))]),
    ];
};

export default definePage({
    id: "w7.menagerie",
    world: 7,
    system: "Menagerie",
    description: "Menagerie progress: unlocks, boosts, missions and side jellies.",
    keywords: ["Luminous Menagerie"],
    tabs: PANES,
    lines,
    component: MenagerieTab,
});

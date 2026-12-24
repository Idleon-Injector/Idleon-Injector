/**
 * W3 - Trapping Tab
 *
 * Data sources:
 *   gga.GetPlayersUsernames                              - all character names
 *   readCharacterInPlay()                                - the character in play; rejects at character select
 *   gga.PlayerDATABASE.h[playerName].h.PldTraps         - stored traps per character
 *   gga.PlacedTraps                                      - live traps for currently selected character
 *
 * Trap row shape (t):
 *   t[0] map
 *   t[1] x position
 *   t[2] current elapsed progress
 *   t[3] critter
 *   t[4] qty reward
 *   t[5] trap type
 *   t[6] completion time
 *   t[7] exp reward
 *   t[8] rare chance
 *
 * The character is picked under the title; its traps are a table: Qty, EXP and Rare in columns, Finish at the line's
 * end. Finish all sits in the tray and finishes the picked character's traps the top bar's search shows.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { gga, readGgaEntries } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { formatNumber } from "../../../utils/numberFormat.js";
import {
    EditableFieldsRow,
    StackedNumberField,
    ValueTableHead,
} from "../../../components/views/account/EditableFieldsRow.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import { ListPanel } from "../../../components/views/account/tabShared.js";
import { registerSetAllLine } from "../../../components/views/account/EditableNumberRow.js";
import { createCharacterSelector } from "../../../components/views/account/components/CharacterSelector.js";
import { rowPictures } from "../../../components/views/account/components/GamePicture.js";
import { isSearching, shownBySearch } from "../../../menu/pageSearch.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { saveFailureReason } from "../../../components/views/account/autoSave.js";
import { Said, useSaid } from "../../../components/inPlace.js";
import {
    adjustFormattedIntInput,
    cleanName,
    createStaticRowReconciler,
    getOrCreateState,
    joinClasses,
    readCharacterInPlay,
    resolveFormattedIntInput,
    toInt,
    unwrapH,
    useWriteStatus,
    writeVerified,
} from "../../../components/views/account/accountShared.js";

const { div, p, span } = van.tags;

// The columns Set all can set, picked in the tray, and where each lives in a trap.
const COLUMNS = [
    { value: "qty", label: "Qty" },
    { value: "exp", label: "EXP" },
    { value: "rare", label: "Rare" },
];
const FIELD_INDEX = { qty: 4, exp: 7, rare: 8 };

const trapStateKey = (playerName, trapIndex, field) => `${playerName}:${trapIndex}:${field}`;
const trapBasePath = (playerName, trapIndex) => `PlayerDATABASE.h[${playerName}].h.PldTraps[${trapIndex}]`;
const trapShapeSignature = (snapshot) =>
    `${snapshot.currentPlayer}::${snapshot.players
        .map(
            (player) =>
                `${player.playerName}:${player.traps
                    .map((trap) => `${trap.trapIndex}:${trap.critterId}:${trap.map}`)
                    .join(",")}`
        )
        .join("|")}`;

const progressLabel = (elapsed, completion) => {
    const done = toInt(elapsed, 0);
    const total = Math.max(0, toInt(completion, 0));
    const pct = total > 0 ? Math.min(100, Math.max(0, Math.round((done / total) * 100))) : 0;
    return `${formatNumber(done)} / ${formatNumber(total)} done (${pct}%)`;
};

const resolveCritterName = (critterId, itemDefs, monsterDefs) => {
    const raw = critterId ?? "";
    const key = String(raw);
    if (!key) return "Unknown Critter";

    const itemDef = unwrapH(itemDefs[key] ?? itemDefs[raw]);
    const itemName = itemDef?.Name ?? itemDef?.displayName ?? itemDef?.name;
    if (itemName) return cleanName(itemName, key);

    const mobDef = unwrapH(monsterDefs[key] ?? monsterDefs[raw]);
    const mobName = mobDef?.Name ?? mobDef?.displayName ?? mobDef?.name;
    if (mobName) return cleanName(mobName, key);

    return cleanName(raw, key) || key;
};

const parseTrapRows = (rawTraps) =>
    toIndexedArray(rawTraps ?? [])
        .map((rawTrap, trapIndex) => {
            const t = toIndexedArray(rawTrap ?? []);
            const mapValue = toInt(t[0], -1);
            if (mapValue === -1) return null;

            return {
                trapIndex,
                map: mapValue,
                xPos: toInt(t[1], 0),
                elapsed: toInt(t[2], 0),
                critterId: t[3],
                qty: toInt(t[4], 0),
                trapType: toInt(t[5], 0),
                completionTime: toInt(t[6], 0),
                exp: toInt(t[7], 0),
                rareChance: toInt(t[8], 0),
            };
        })
        .filter(Boolean);

const TrappingRow = ({ playerName, trap, getValueState, onWriteField, finishTrap, column, picked, pictures }) => {
    const qtyValue = getValueState(playerName, trap.trapIndex, "qty", toInt(trap.qty));
    const expValue = getValueState(playerName, trap.trapIndex, "exp", toInt(trap.exp));
    const rareValue = getValueState(playerName, trap.trapIndex, "rare", toInt(trap.rareChance));
    const elapsedValue = getValueState(playerName, trap.trapIndex, "elapsed", toInt(trap.elapsed));
    const completionValue = getValueState(playerName, trap.trapIndex, "completion", toInt(trap.completionTime));
    const finishStatus = useWriteStatus();
    // Why a Finish failed (another character in play, say) stays beside it until the next Finish works.
    const finishSaid = useSaid();
    const values = { qty: qtyValue, exp: expValue, rare: rareValue };

    const row = EditableFieldsRow({
        fields: [
            { key: "qty", valueState: qtyValue },
            { key: "exp", valueState: expValue },
            { key: "rare", valueState: rareValue },
        ],
        normalize: ({ qty, exp, rare }) => {
            const nextQty = resolveFormattedIntInput(qty, null, { min: 0 });
            const nextExp = resolveFormattedIntInput(exp, null, { min: 0 });
            const nextRare = resolveFormattedIntInput(rare, null, { min: 0 });
            if (nextQty === null || nextExp === null || nextRare === null) return null;
            return { qty: nextQty, exp: nextExp, rare: nextRare };
        },
        // Only the values the player changed are written (as ValueTableRow does), so a Set all that lands on another
        // column meanwhile keeps its value; the others show what the page holds once the save ends.
        write: async (next) => {
            const changed = Object.keys(values).filter((key) => next[key] !== values[key].val);
            for (const key of changed) await onWriteField(playerName, trap.trapIndex, FIELD_INDEX[key], next[key]);
            return Object.fromEntries(
                Object.keys(values).map((key) => [key, changed.includes(key) ? next[key] : values[key].val])
            );
        },
        // The critter, then how far the trap is, small and muted under it.
        info: [
            pictures.of(String(trap.critterId ?? "")),
            span(
                { class: "account-row__titles" },
                span({ class: "account-row__name" }, trap.critterName),
                span({ class: "trap-row__progress" }, () => progressLabel(elapsedValue.val, completionValue.val))
            ),
        ],
        rowClass: "trap-row value-row",
        renderControls: ({ draftStates, getDraftValue, setFieldFocused, resetDraft }) =>
            div(
                { class: "value-cells" },
                StackedNumberField({
                    field: {
                        key: "qty",
                        label: "Qty",
                        formatted: true,
                        rootClass: "value-cell column--field",
                        labelClass: "value-cell__label",
                        inputProps: { "aria-label": `${trap.critterName} qty` },
                        adjustDraft: (raw, delta) => adjustFormattedIntInput(raw, delta, qtyValue.val, { min: 0 }),
                    },
                    draftStates,
                    getDraftValue,
                    setFieldFocused,
                    resetDraft,
                }),
                StackedNumberField({
                    field: {
                        key: "exp",
                        label: "EXP",
                        formatted: true,
                        rootClass: "value-cell column--field",
                        labelClass: "value-cell__label",
                        inputProps: { "aria-label": `${trap.critterName} EXP` },
                        adjustDraft: (raw, delta) => adjustFormattedIntInput(raw, delta, expValue.val, { min: 0 }),
                    },
                    draftStates,
                    getDraftValue,
                    setFieldFocused,
                    resetDraft,
                }),
                StackedNumberField({
                    field: {
                        key: "rare",
                        label: "Rare",
                        formatted: true,
                        rootClass: "value-cell column--field",
                        labelClass: "value-cell__label",
                        inputProps: { "aria-label": `${trap.critterName} rare` },
                        adjustDraft: (raw, delta) => adjustFormattedIntInput(raw, delta, rareValue.val, { min: 0 }),
                    },
                    draftStates,
                    getDraftValue,
                    setFieldFocused,
                    resetDraft,
                }),
                // Finish closes the line, in the table's last column.
                ActionButton({
                    label: "Finish",
                    status: finishStatus.status,
                    className: "trap-row__finish-btn",
                    disabled: () => elapsedValue.val >= completionValue.val,
                    onClick: async (e) => {
                        e.preventDefault();
                        const { ok, error } = await finishStatus.run(() => finishTrap(playerName, trap));
                        if (ok) finishSaid.clear();
                        else if (error) finishSaid.say("failed", saveFailureReason(error));
                    },
                })
            ),
        // Why a Finish failed (another character in play, say) stays beside the line until the next Finish works.
        renderExtraActions: () => Said({ said: finishSaid.said, kinds: ["failed"] }),
    });
    // A line of the picked character's Set all, in the column picked in the tray.
    registerSetAllLine(row, {
        row,
        get column() {
            return column.val;
        },
        get valueState() {
            return values[column.val];
        },
        cap: () => null,
        min: () => 0,
        // The character in play keeps a live copy too: each trap saves through its own write.
        path: () => null,
        get write() {
            const index = FIELD_INDEX[column.val];
            return (value) => onWriteField(playerName, trap.trapIndex, index, value);
        },
        unset: null,
        disabled: () => picked.val !== playerName,
    });
    return row;
};

const TrappingTab = () => {
    const { loading, error, run } = useAccountLoad({ label: "Trapping" });
    const finishAllStatus = useWriteStatus();
    const finishAllSaid = useSaid();
    const valueStates = new Map();
    const critterNameById = new Map();
    const pictures = rowPictures({ kind: "item" });
    const playersNode = div();
    const selected = van.state("");
    const column = van.state(COLUMNS[0].value);
    const characterSelector = createCharacterSelector({
        id: "traps-character",
        selected,
        disabled: () => loading.val,
        onChange: (event) => (selected.val = event.target.value),
        info: () => (selected.val && selected.val === latestSnapshot.val.currentPlayer ? "In play" : ""),
    });
    // Each trap's row, so Finish all acts on the picked character's traps the search shows.
    const rowOf = new Map();
    // A state, so the tray's count, Finish all and "In play" follow a Refresh, not only another pick (#269).
    const latestSnapshot = van.state({ currentPlayer: "", players: [] });
    const reconcilePlayerPanels = createStaticRowReconciler(playersNode);

    const getValueState = (playerName, trapIndex, field, initialValue = 0) =>
        getOrCreateState(valueStates, trapStateKey(playerName, trapIndex, field), initialValue);

    const setTrapStatesFromSnapshot = (snapshot) => {
        for (const player of snapshot.players) {
            for (const trap of player.traps) {
                getValueState(player.playerName, trap.trapIndex, "qty", 0).val = toInt(trap.qty);
                getValueState(player.playerName, trap.trapIndex, "exp", 0).val = toInt(trap.exp);
                getValueState(player.playerName, trap.trapIndex, "rare", 0).val = toInt(trap.rareChance);
                getValueState(player.playerName, trap.trapIndex, "elapsed", 0).val = toInt(trap.elapsed);
                getValueState(player.playerName, trap.trapIndex, "completion", 0).val = toInt(trap.completionTime);
            }
        }
    };

    const reconcilePlayers = (snapshot) => {
        setTrapStatesFromSnapshot(snapshot);

        if (!snapshot.players.some((player) => player.playerName === selected.val))
            selected.val = snapshot.currentPlayer || snapshot.players[0]?.playerName || "";
        reconcilePlayerPanels(trapShapeSignature(snapshot), () => {
            rowOf.clear();
            // Every character's traps stay mounted (they keep their saves and Undo); the picked one shows.
            return snapshot.players.map((player) =>
                div(
                    {
                        class: () =>
                            joinClasses(
                                "account-page-pane",
                                selected.val !== player.playerName && "account-page-pane--hidden"
                            ),
                    },
                    player.traps.length
                        ? [
                              ValueTableHead({ name: "Critter", columns: ["Qty", "EXP", "Rare", ""] }),
                              ...player.traps.map((trap) => {
                                  const row = TrappingRow({
                                      playerName: player.playerName,
                                      trap,
                                      getValueState,
                                      onWriteField,
                                      finishTrap,
                                      column,
                                      picked: selected,
                                      pictures,
                                  });
                                  rowOf.set(`${player.playerName}:${trap.trapIndex}`, row);
                                  return row;
                              }),
                          ]
                        : p({ class: "trap-empty" }, "No traps placed.")
                )
            );
        });
        // Last, so the count reads the new rows.
        latestSnapshot.val = snapshot;
    };

    // PlacedTraps holds the traps of the character in play now, so a save asks the game who that is first.
    const onWriteField = async (playerName, trapIndex, fieldIndex, value) => {
        const inPlay = await readCharacterInPlay(latestSnapshot.val.currentPlayer);
        if (playerName === inPlay) {
            // The game refuses it if another character is in play by the time it writes.
            await writeVerified(`PlacedTraps[${trapIndex}][${fieldIndex}]`, value, { character: inPlay });
        }

        const dbPath = `${trapBasePath(playerName, trapIndex)}[${fieldIndex}]`;
        return writeVerified(dbPath, value);
    };

    // One trap done: its progress set to its completion time.
    const finishTrap = async (playerName, trap) => {
        const finishAt = toInt(
            getValueState(playerName, trap.trapIndex, "completion", 0).val,
            toInt(trap.completionTime)
        );
        const verifiedElapsed = await onWriteField(playerName, trap.trapIndex, 2, finishAt);
        getValueState(playerName, trap.trapIndex, "elapsed", 0).val = verifiedElapsed;
    };

    const trapsOf = (playerName) =>
        latestSnapshot.val.players.find((player) => player.playerName === playerName)?.traps ?? [];
    // The open tab's traps Finish all acts on: every one, or those the top bar's search shows.
    const trapsShown = (playerName) =>
        trapsOf(playerName).filter((trap) => shownBySearch(rowOf.get(`${playerName}:${trap.trapIndex}`)));
    const trapWord = (n) => `trap${n === 1 ? "" : "s"}`;

    // Finishing only moves progress forward, so it runs on one press.
    const finishAllTraps = async (playerName) => {
        const traps = trapsShown(playerName).filter(
            (trap) =>
                getValueState(playerName, trap.trapIndex, "elapsed", 0).val <
                getValueState(playerName, trap.trapIndex, "completion", 0).val
        );
        if (!traps.length) return;
        await finishAllStatus.run(
            async () => {
                for (const trap of traps) {
                    try {
                        await finishTrap(playerName, trap);
                    } catch (error) {
                        throw new Error(`${playerName} #${trap.trapIndex + 1}: ${saveFailureReason(error)}`);
                    }
                }
            },
            {
                onSuccess: () => finishAllSaid.clear(),
                onError: (error) => finishAllSaid.say("failed", error.message),
            }
        );
    };

    const loadCritterNames = async (critterIds) => {
        const missingCritterIds = critterIds.filter((critterId) => !critterNameById.has(critterId));
        if (!missingCritterIds.length) return;

        const [itemDefs, monsterDefs] = await Promise.all([
            readGgaEntries("ItemDefinitionsGET.h", missingCritterIds, ["Name", "displayName", "name"]),
            readGgaEntries("MonsterDefinitionsGET.h", missingCritterIds, ["Name", "displayName", "name"]),
        ]);

        for (const critterId of missingCritterIds) {
            critterNameById.set(critterId, resolveCritterName(critterId, itemDefs, monsterDefs));
        }
    };

    const load = async () =>
        run(async () => {
            const [rawNames, currentPlayer] = await Promise.all([gga("GetPlayersUsernames"), readCharacterInPlay()]);
            const playerNames = toIndexedArray(rawNames ?? []).filter(
                (name) => typeof name === "string" && name.trim().length > 0 && !name.startsWith("__")
            );

            const [playerEntries, liveTraps] = await Promise.all([
                playerNames.length ? readGgaEntries("PlayerDATABASE.h", playerNames, ["PldTraps"]) : {},
                currentPlayer ? gga("PlacedTraps") : [],
            ]);

            const playersWithRawTraps = playerNames.map((playerName) => {
                const playerNode = unwrapH(playerEntries[playerName]) || {};
                const rawTraps = playerName === currentPlayer ? liveTraps : playerNode.PldTraps;
                return { playerName, traps: parseTrapRows(rawTraps) };
            });
            const critterIds = [
                ...new Set(
                    playersWithRawTraps
                        .flatMap((player) => player.traps.map((trap) => String(trap.critterId ?? "")))
                        .filter(Boolean)
                ),
            ];
            await Promise.all([
                loadCritterNames(critterIds),
                pictures.load(critterIds),
                characterSelector.setCharacters(playersWithRawTraps.map((player) => player.playerName)),
            ]);

            reconcilePlayers({
                currentPlayer,
                players: playersWithRawTraps.map((player) => ({
                    playerName: player.playerName,
                    traps: player.traps.map((trap) => ({
                        ...trap,
                        critterName: critterNameById.get(String(trap.critterId ?? "")) ?? "Unknown Critter",
                    })),
                })),
            });
        });

    load();

    return PersistentAccountListPage({
        rootClass: "tab-container scroll-container traps-tab",
        title: "Traps",
        automation: { page: "automation.traps" },
        description: "Each character's placed traps. Rare chance tops out at 100.",
        actions: RefreshButton({ onRefresh: load, disabled: () => loading.val }),
        toolbar: characterSelector.node,
        state: { loading, error },
        loadingText: "Reading traps",
        errorTitle: "Couldn't read traps",
        initialWrapperClass: "account-list",
        body: div(
            { class: "account-list account-list--tabbed traps-list" },
            ListPanel({
                body: playersNode,
                tools: () => [
                    div(
                        { class: "tabbed-list__tool-group" },
                        ActionButton({
                            label: "Finish all",
                            status: finishAllStatus.status,
                            disabled: () => loading.val || !trapsShown(selected.val).length,
                            onClick: (e) => {
                                e.preventDefault();
                                return finishAllTraps(selected.val);
                            },
                        })
                    ),
                    // Why Finish all failed stays beside it until the next one works.
                    Said({ said: finishAllSaid.said, kinds: ["failed"] }),
                ],
                toolsLabel: () => {
                    const n = trapsShown(selected.val).length;
                    return isSearching() ? `${n} matching ${trapWord(n)}` : `All ${n} ${trapWord(n)}`;
                },
                // A question is about the picked character's traps: another pick asks again.
                setAll: { word: trapWord, columns: COLUMNS, column, askedFor: () => selected.val },
            })
        ),
    });
};

export default definePage({
    id: "w3.traps",
    world: 3,
    system: "Traps",
    description: "Placed traps for each character.",
    keywords: ["Trapping", "Critters"],
    component: TrappingTab,
});

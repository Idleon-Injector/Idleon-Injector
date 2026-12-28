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
 * The character is picked under the title; its traps are tiles that say how far each is. A pressed one shows on the right
 * with its Amount, EXP and Rare and with Finish; with none pressed the same place sets one of the three for all of them or
 * finishes them all (the ones the top bar's search shows).
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { gga, readGgaEntries } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { saveFailureReason } from "../../../components/views/account/autoSave.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { createCharacterSelector } from "../../../components/views/account/components/CharacterSelector.js";
import { PressRun, usePressLevels } from "../../../components/views/account/components/PressLevels.js";
import { PressHead } from "../../../components/views/account/components/PressPage.js";
import { PressAmount, BigPicture, SetAllLevels } from "../../../components/views/account/components/PressParts.js";
import { StepPicker } from "../../../components/views/account/components/StepPicker.js";
import {
    cleanName,
    getOrCreateState,
    readCharacterInPlay,
    toInt,
    unwrapH,
    useWriteStatus,
    writeManyVerified,
    writeVerified,
} from "../../../components/views/account/accountShared.js";

const { div } = van.tags;

// A trap's numbers a player can change, and where each lives in a trap.
const FIELDS = [
    { value: "qty", label: "Amount", index: 4 },
    { value: "exp", label: "EXP", index: 7 },
    { value: "rare", label: "Rare", index: 8 },
];
const ELAPSED = 2;
// What tells a trap from another in the same place: its map, its x position, its critter and its completion time.
const SAME_TRAP = [0, 1, 3, 6];
const ACROSS = [4, 3];

const trapBasePath = (playerName, trapIndex) => `PlayerDATABASE.h[${playerName}].h.PldTraps[${trapIndex}]`;
const trapWord = (n) => `trap${n === 1 ? "" : "s"}`;

/** A trap's seconds still to go, in the two biggest units ("3h 12m left"). */
export const timeLeft = (seconds) => {
    const units = [
        [Math.floor(seconds / 86400), "d"],
        [Math.floor(seconds / 3600) % 24, "h"],
        [Math.floor(seconds / 60) % 60, "m"],
        [Math.floor(seconds) % 60, "s"],
    ];
    const first = units.findIndex(([n]) => n > 0);
    const said = units.slice(first, first + 2).filter(([n]) => n > 0);
    return `${said.map(([n, unit]) => n + unit).join(" ")} left`;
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
                elapsed: toInt(t[2], 0),
                critterId: t[3],
                qty: toInt(t[4], 0),
                completion: toInt(t[6], 0),
                exp: toInt(t[7], 0),
                rare: toInt(t[8], 0),
            };
        })
        .filter(Boolean);

const TrappingTab = () => {
    const bulk = useWriteStatus();
    const { loading, error, run } = useAccountLoad({ label: "Trapping", busy: () => bulk.status.val === "loading" });
    const critterNameById = new Map();
    // Each trap's numbers, by its id and the number's name.
    const values = new Map();
    const valueOf = (id, field) => getOrCreateState(values, `${id}:${field}`, 0);
    const selected = van.state("");
    const inPlay = van.state("");
    const field = van.state(FIELDS[0].value);
    const fieldNow = () => FIELDS.find(({ value }) => value === field.val);
    const characterSelector = createCharacterSelector({
        id: "traps-character",
        selected,
        disabled: () => loading.val || bulk.status.val === "loading",
        onChange: (event) => (selected.val = event.target.value),
        info: () => (selected.val && selected.val === inPlay.val ? "In play" : ""),
    });

    // PlacedTraps holds the traps of the character in play now, so a save asks the game who that is first.
    // `stood`: the trap as the game has it, for its time: that runs on, so its Undo puts it back while the same trap is
    // there.
    const writeField = async ({ player, trapIndex, name, picture }, fieldIndex, value, stood = null) => {
        const number = FIELDS.find(({ index }) => index === fieldIndex);
        // Finishing sets the time gone by to all it takes: History says how far it was.
        const says = number
            ? { name: `${name} · ${number.label}`, picture }
            : { name, picture, word: (gone) => (gone >= value ? "Done" : `${Math.floor((gone / value) * 100)}%`) };
        const save = (base, options) => {
            const path = `${base}[${fieldIndex}]`;
            if (!stood) return writeVerified(path, value, { ...options, says });
            const still = SAME_TRAP.map((part) => ({ path: `${base}[${part}]`, value: stood[part] }));
            return writeManyVerified([{ path, value, says, runs: true, still }], options);
        };
        const playing = await readCharacterInPlay(inPlay.val);
        if (player === playing) {
            // The game refuses it if another character is in play by the time it writes.
            await save(`PlacedTraps[${trapIndex}]`, { character: playing });
        }
        await save(trapBasePath(player, trapIndex));
        return value;
    };

    const isDone = ({ index }) => valueOf(index, "elapsed").val >= valueOf(index, "completion").val;
    const percent = ({ index }) => {
        const total = valueOf(index, "completion").val;
        return total > 0 ? Math.min(99, Math.max(0, Math.floor((valueOf(index, "elapsed").val / total) * 100))) : 0;
    };
    const progress = (trap) =>
        isDone(trap)
            ? "Done"
            : `${percent(trap)}% · ${timeLeft(valueOf(trap.index, "completion").val - valueOf(trap.index, "elapsed").val)}`;

    // One trap done: its progress set to its completion time, the one it has now. Another trap may stand there since the
    // page read it (collected and placed again): then the page reads the game again too.
    const finishTrap = async (trap) => {
        const { player, trapIndex } = trap;
        const isLive = player === (await readCharacterInPlay(inPlay.val));
        const stood = toIndexedArray(
            (await gga(isLive ? `PlacedTraps[${trapIndex}]` : trapBasePath(player, trapIndex))) ?? []
        );
        const [now] = parseTrapRows([stood]);
        if (!now) throw new Error("No trap there now. Refresh.");
        const isAnother =
            String(now.critterId ?? "") !== trap.critter || now.completion !== valueOf(trap.index, "completion").val;
        const elapsed = await writeField(trap, ELAPSED, now.completion, stood);
        valueOf(trap.index, "completion").val = now.completion;
        valueOf(trap.index, "elapsed").val = elapsed;
        traps.failures.of(trap.index, "finish").val = "";
        if (isAnother) void load();
    };
    // Finishing only moves progress forward, so it runs on one press.
    const finishAll = () => {
        const todo = traps.shown().filter((trap) => !isDone(trap));
        if (!todo.length) return undefined;
        return bulk.run(async () => {
            for (const trap of todo) {
                try {
                    await finishTrap(trap);
                } catch (caught) {
                    // Said on the trap it stopped at too.
                    traps.failures.of(trap.index, "finish").val = saveFailureReason(caught);
                    throw caught;
                }
            }
        });
    };

    const unread = () => loading.val || Boolean(error.val);
    const tools = (ask, press) => [
        div(
            { class: "tabbed-list__tool-group" },
            StepPicker({
                name: "What to set",
                steps: FIELDS,
                picked: () => field.val,
                onPick: (value) => (field.val = value),
            })
        ),
        SetAllLevels({
            press,
            ask,
            word: trapWord,
            bulk,
            disabled: () => unread() || !traps.shown().length,
            lines: () => {
                const { value, index } = fieldNow();
                return traps.shown().map((trap) => ({
                    index: trap.index,
                    field: value,
                    valueState: valueOf(trap.index, value),
                    max: null,
                    // The character in play keeps a live copy too: each trap saves through its own write.
                    path: null,
                    write: (next) => writeField(trap, index, next),
                }));
            },
            onDone: (result, all) => {
                if (result?.ok) for (const line of all) traps.failures.of(line.index, line.field).val = "";
            },
        }),
        div(
            { class: "press-buttons" },
            ActionButton({
                label: "Finish all",
                status: bulk.status,
                disabled: () => unread() || !traps.shown().some((trap) => !isDone(trap)),
                onClick: (e) => {
                    e.preventDefault();
                    return finishAll();
                },
            })
        ),
    ];
    const traps = usePressLevels({
        one: "Trap",
        word: trapWord,
        across: ACROSS,
        state: { loading, error },
        reload: () => load(),
        bulk,
        part: { page: "w3.traps", picked: selected },
        tools,
        fieldWord: "",
        where: () => `${traps.shown().filter(isDone).length} done`,
        note: (trap) => (isDone(trap) ? "Done" : `${percent(trap)}%`),
        bare: () => false,
        detail: (trap) =>
            div(
                { class: "press-lines" },
                PressHead({ art: BigPicture(traps.press, trap.picture), name: trap.name }),
                ...FIELDS.map(({ value, label, index }) =>
                    PressAmount({
                        thing: trap.name,
                        label,
                        valueState: valueOf(trap.index, value),
                        write: (next) => writeField(trap, index, next),
                        failure: traps.failures.of(trap.index, value),
                    })
                ),
                PressRun({
                    thing: trap.name,
                    label: "Progress",
                    note: () => progress(trap),
                    button: "Finish",
                    disabled: () => isDone(trap),
                    failure: traps.failures.of(trap.index, "finish"),
                    run: () => finishTrap(trap),
                })
            ),
    });

    const loadCritterNames = async (critterIds) => {
        const missing = critterIds.filter((critterId) => !critterNameById.has(critterId));
        if (!missing.length) return;
        const [itemDefs, monsterDefs] = await Promise.all([
            readGgaEntries("ItemDefinitionsGET.h", missing, ["Name", "displayName", "name"]),
            readGgaEntries("MonsterDefinitionsGET.h", missing, ["Name", "displayName", "name"]),
        ]);
        for (const critterId of missing)
            critterNameById.set(critterId, resolveCritterName(critterId, itemDefs, monsterDefs));
    };

    const load = () =>
        run(async () => {
            const [rawNames, playing] = await Promise.all([gga("GetPlayersUsernames"), readCharacterInPlay()]);
            const names = toIndexedArray(rawNames ?? []).filter(
                (name) => typeof name === "string" && name.trim().length > 0 && !name.startsWith("__")
            );
            const [entries, liveTraps] = await Promise.all([
                names.length ? readGgaEntries("PlayerDATABASE.h", names, ["PldTraps"]) : {},
                playing ? gga("PlacedTraps") : [],
            ]);
            const players = names.map((player) => ({
                player,
                traps: parseTrapRows(player === playing ? liveTraps : unwrapH(entries[player])?.PldTraps),
            }));
            const critterIds = [
                ...new Set(
                    players.flatMap((each) => each.traps.map((trap) => String(trap.critterId ?? ""))).filter(Boolean)
                ),
            ];
            await Promise.all([loadCritterNames(critterIds), characterSelector.setCharacters(names)]);

            for (const { player, traps: own } of players)
                for (const trap of own)
                    for (const key of ["qty", "exp", "rare", "elapsed", "completion"])
                        valueOf(`${player}:${trap.trapIndex}`, key).val = trap[key];
            inPlay.val = playing;
            if (!names.includes(selected.val)) selected.val = playing || names[0] || "";
            await traps.show(
                players.map(({ player, traps: own }) => ({
                    id: player,
                    title: player,
                    empty: "No traps placed.",
                    things: own.map(({ trapIndex, critterId, map }) => ({
                        index: `${player}:${trapIndex}`,
                        player,
                        trapIndex,
                        map,
                        critter: String(critterId ?? ""),
                        name: critterNameById.get(String(critterId ?? "")) ?? "Unknown Critter",
                        picture: `item:${critterId ?? ""}`,
                        level: 0,
                        max: null,
                    })),
                }))
            );
        });
    load();

    return traps.page({
        title: "Traps",
        automation: { page: "automation.traps" },
        description: "Each character's placed traps. Rare chance tops out at 100.",
        toolbar: characterSelector.node,
        reads: "traps",
        className: "press-tall-4",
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

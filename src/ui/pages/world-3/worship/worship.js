/**
 * W3 - Worship Tab
 *
 * Data sources:
 *   gga.GetPlayersUsernames                          - all character names
 *   gga.PlayerDATABASE.h[charName].h.PlayerStuff[0] - stored worship charge for charName
 *   gga.PlayerStuff[0]                               - active character live current worship charge
 *   readCharacterInPlay()                            - active character name; rejects at character select
 *   gga.TotemInfo[0][trialIndex]                     - max wave achieved for worship trialIndex
 *   Soul<trialIndex + 1>                             - the soul the totem gives, the game's picture on its panel
 *
 * Important write rule:
 *   If the character in play equals the target character name, write to
 *   gga.PlayerStuff[0] instead of the PlayerDATABASE entry to avoid snap-back.
 *
 * Max charge (x._customBlock_SkillStats("WorshipChargeMax")) isn't shown: charge saves above it, so it isn't a cap.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { gga, readGgaEntries } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { ClampedLevelRow } from "../../../components/views/account/ClampedLevelRow.js";
import { AccountSection } from "../../../components/views/account/components/AccountSection.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { rowPictures } from "../../../components/views/account/components/GamePicture.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import { ListPanel } from "../../../components/views/account/tabShared.js";
import {
    createStaticRowReconciler,
    getOrCreateState,
    readCharacterInPlay,
    toInt,
    writeVerified,
} from "../../../components/views/account/accountShared.js";

const { div, span } = van.tags;

const WORSHIP_TOTEM_NAMES = [
    "Goblin Gorefest",
    "Wakawaka War",
    "Acorn Assault",
    "Frosty Firefight",
    "Clash of Cans",
    "Citric Conflict",
    "Breezy Battle",
    "Pufferblob Brawl",
];

const WorshipChargeRow = ({ playerName, chargeState, activeCharacterNameRef, writeCharge }) => {
    const isActiveCharacter = () =>
        typeof activeCharacterNameRef.val === "string" &&
        activeCharacterNameRef.val.length > 0 &&
        activeCharacterNameRef.val === playerName;

    return ClampedLevelRow({
        valueState: chargeState,
        max: Infinity,
        integerMode: "round",
        invalidFallback: 0,
        write: async (nextCharge) => writeCharge(playerName, nextCharge),
        name: playerName,
        // Max charge isn't a limit here (charge saves above it), so it gets no slash; the row only says which is active.
        renderBadge: () => (isActiveCharacter() ? "Active" : ""),
    });
};

const soulOf = (index) => `Soul${index + 1}`;

const WorshipWaveRow = ({ index, name, waveState, writeWave, pictures }) =>
    ClampedLevelRow({
        valueState: waveState,
        max: Infinity,
        integerMode: "round",
        invalidFallback: 0,
        write: async (nextWave) => writeWave(index, nextWave),
        renderInfo: () => [pictures.of(soulOf(index)), span({ class: "account-row__name" }, name)],
        rowClass: pictures.rowClass,
    });

const WorshipTab = () => {
    const { loading, error, run } = useAccountLoad({ label: "Worship" });
    const activeCharacterNameRef = van.state(null);

    const chargeStatesByName = new Map();
    const waveStatesByIndex = new Map();

    const getChargeState = (playerName) => getOrCreateState(chargeStatesByName, playerName);
    const getWaveState = (index) => getOrCreateState(waveStatesByIndex, index);

    const writeCharge = async (playerName, nextCharge) => {
        // PlayerStuff holds the charge of the character in play now, so a save asks the game who that is first.
        const inPlay = await readCharacterInPlay(activeCharacterNameRef.val);
        const isActiveCharacter = typeof inPlay === "string" && inPlay.length > 0 && inPlay === playerName;

        const writePath = isActiveCharacter ? "PlayerStuff[0]" : `PlayerDATABASE.h[${playerName}].h.PlayerStuff[0]`;

        return writeVerified(writePath, nextCharge);
    };

    const writeWave = async (waveIndex, nextWave) => {
        const writePath = `TotemInfo[0][${waveIndex}]`;
        return writeVerified(writePath, nextWave);
    };

    const chargeRowsNode = div();
    const reconcilePlayerRows = createStaticRowReconciler(chargeRowsNode);

    const reconcileChargeRows = (players) =>
        reconcilePlayerRows(players.map((player) => player.playerName).join("|"), () =>
            players.map((player) =>
                WorshipChargeRow({
                    playerName: player.playerName,
                    chargeState: getChargeState(player.playerName),
                    activeCharacterNameRef,
                    writeCharge,
                })
            )
        );

    const pictures = rowPictures({ kind: "item" });
    const waveRowsNode = div(
        ...WORSHIP_TOTEM_NAMES.map((name, index) =>
            WorshipWaveRow({
                index,
                name,
                waveState: getWaveState(index),
                writeWave,
                pictures,
            })
        )
    );

    const load = async () =>
        run(async () => {
            const rawNames = await gga("GetPlayersUsernames");
            const playerNames = toIndexedArray(rawNames ?? []).filter(
                (name) => typeof name === "string" && name.trim().length > 0 && !name.startsWith("__")
            );

            const [playerEntries, activeCharacterName, activeLiveCharge, rawTotemInfo0] = await Promise.all([
                playerNames.length
                    ? readGgaEntries("PlayerDATABASE.h", playerNames, ["PlayerStuff"])
                    : Promise.resolve({}),
                readCharacterInPlay(),
                gga("PlayerStuff[0]"),
                gga("TotemInfo[0]"),
                pictures.load(WORSHIP_TOTEM_NAMES.map((_, index) => soulOf(index))),
            ]);

            const nextActiveCharacterName = activeCharacterName;
            const players = playerNames.map((playerName) => ({ playerName }));

            activeCharacterNameRef.val = nextActiveCharacterName;
            reconcileChargeRows(players);

            for (const playerName of playerNames) {
                const playerStuff = toIndexedArray(playerEntries?.[playerName]?.PlayerStuff ?? []);
                const storedCharge = toInt(playerStuff[0], { min: 0 });
                const charge =
                    typeof nextActiveCharacterName === "string" &&
                    nextActiveCharacterName.length > 0 &&
                    nextActiveCharacterName === playerName
                        ? toInt(activeLiveCharge, { min: 0 })
                        : storedCharge;

                getChargeState(playerName).val = charge;
            }

            const totemWaves = toIndexedArray(rawTotemInfo0 ?? []);
            for (let i = 0; i < WORSHIP_TOTEM_NAMES.length; i++) {
                getWaveState(i).val = toInt(totemWaves[i], { min: 0 });
            }
        });

    load();

    // Two kinds of rows in one list, like the Anvil's: each character's charge, then each totem's best wave.
    const body = div(
        { class: "account-list account-list--tabbed" },
        ListPanel({
            setAll: { word: (n) => (n === 1 ? "line" : "lines"), placeholder: "Value" },
            className: "field-columns",
            body: [
                AccountSection({ title: "Charge", body: chargeRowsNode }),
                AccountSection({ title: "Totems", body: waveRowsNode }),
            ],
        })
    );

    return PersistentAccountListPage({
        rootClass: "tab-container scroll-container",
        title: "Worship",
        description: "Each character's worship charge and each totem's best wave.",
        actions: RefreshButton({ onRefresh: load, disabled: () => loading.val }),
        state: { loading, error },
        loadingText: "Reading worship",
        errorTitle: "Couldn't read worship",
        initialWrapperClass: "account-list",
        body,
    });
};

export default definePage({
    id: "w3.worship",
    world: 3,
    system: "Worship",
    description: "Worship charge per character and the best wave of each totem.",
    keywords: ["Totems", "Charge"],
    component: WorshipTab,
});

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
 *
 * Two kinds of things in one grid: each character's charge, then each totem's best wave. A pressed one shows on the right
 * with its number; with none pressed the same place sets the charge or the best wave of all (components/PressLevels.js).
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { gga, readGgaEntries } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { readClasses } from "../../../components/views/account/components/CharacterSelector.js";
import { usePressLevels } from "../../../components/views/account/components/PressLevels.js";
import { PressHead } from "../../../components/views/account/components/PressPage.js";
import { PressAmount, BigPicture } from "../../../components/views/account/components/PressParts.js";
import { StepPicker } from "../../../components/views/account/components/StepPicker.js";
import {
    readCharacterInPlay,
    toInt,
    useWriteStatus,
    writeVerified,
} from "../../../components/views/account/accountShared.js";

const { div } = van.tags;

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

const KINDS = [
    { value: "charge", label: "Charge", words: ["character", "characters"], set: ["charge", "charges"] },
    { value: "wave", label: "Best wave", words: ["totem", "totems"], set: ["best wave", "best waves"] },
];
// The white figure for a character whose class can't be read (CharacterSelector.js).
const FIGURE = "1";
const ACROSS = [5, 4, 3];

const WorshipTab = () => {
    const bulk = useWriteStatus();
    const { loading, error, run } = useAccountLoad({ label: "Worship", busy: () => bulk.status.val === "loading" });
    const inPlayRef = van.state(null);
    const kind = van.state(KINDS[0].value);

    const writeCharge = async (name, charge) => {
        // PlayerStuff holds the charge of the character in play now, so a save asks the game who that is first.
        const inPlay = await readCharacterInPlay(inPlayRef.val);
        const live = typeof inPlay === "string" && inPlay.length > 0 && inPlay === name;
        const says = { name, word: (now) => `${Number(now ?? 0).toLocaleString("en-US")} charge` };
        // The game checks again that they are still in play as it writes.
        return live
            ? writeVerified("PlayerStuff[0]", charge, { character: inPlay, says })
            : writeVerified(`PlayerDATABASE.h[${name}].h.PlayerStuff[0]`, charge, { says });
    };
    const save = (thing, value) =>
        thing.kind === "charge"
            ? writeCharge(thing.name, value)
            : writeVerified(`TotemInfo[0][${thing.totem}]`, value, {
                  says: { name: thing.name, picture: thing.picture, word: (wave) => `Wave ${wave ?? 0}` },
              });

    const load = () =>
        run(async () => {
            const names = toIndexedArray((await gga("GetPlayersUsernames")) ?? []).filter(
                (name) => typeof name === "string" && name.trim().length > 0 && !name.startsWith("__")
            );
            const [entries, inPlay, liveCharge, rawWaves, classes] = await Promise.all([
                names.length ? readGgaEntries("PlayerDATABASE.h", names, ["PlayerStuff"]) : {},
                readCharacterInPlay(),
                gga("PlayerStuff[0]"),
                gga("TotemInfo[0]"),
                // Only a picture and a word under the name: without them the names still say who.
                readClasses(names).catch(() => ({})),
            ]);
            inPlayRef.val = inPlay;
            const waves = toIndexedArray(rawWaves ?? []);
            const charges = names.map((name) => ({
                index: `charge:${name}`,
                kind: "charge",
                name,
                lines: [classes[name]?.label].filter(Boolean),
                picture: `class:${classes[name]?.number ?? FIGURE}`,
                level: toInt(name === inPlay ? liveCharge : toIndexedArray(entries?.[name]?.PlayerStuff ?? [])[0], {
                    min: 0,
                }),
                max: null,
            }));
            const totems = WORSHIP_TOTEM_NAMES.map((name, totem) => ({
                index: `wave:${totem}`,
                kind: "wave",
                totem,
                name,
                // The soul the totem gives, the game's picture on its panel.
                picture: `item:Soul${totem + 1}`,
                level: toInt(waves[totem], { min: 0 }),
                max: null,
            }));
            await worship.show([
                { title: "Charge", things: charges },
                { title: "Totems", things: totems },
            ]);
        });
    const worship = usePressLevels({
        one: "Worship",
        word: (n) => KINDS.find(({ value }) => value === kind.val).words[n === 1 ? 0 : 1],
        // Each saves through its own write: the character in play keeps its charge elsewhere.
        path: null,
        across: ACROSS,
        note: (thing, level) =>
            thing.kind === "charge"
                ? `${level.toLocaleString("en-US")} charge`
                : `Wave ${level.toLocaleString("en-US")}`,
        setAll: {
            word: () => KINDS.find(({ value }) => value === kind.val).label,
            write: save,
            // It lowers charges and waves, not characters and their levels.
            isLevel: false,
            sets: (n) => KINDS.find(({ value }) => value === kind.val).set[n === 1 ? 0 : 1],
            of: (thing) => thing.kind === kind.val,
            pick: div(
                { class: "tabbed-list__tool-group" },
                StepPicker({
                    name: "What to set",
                    steps: KINDS,
                    picked: () => kind.val,
                    onPick: (value) => (kind.val = value),
                })
            ),
        },
        state: { loading, error },
        reload: () => load(),
        bulk,
        detail: (thing) =>
            div(
                { class: "press-lines" },
                PressHead({ art: BigPicture(worship.press, thing.picture), name: thing.name, lines: thing.lines }),
                PressAmount({
                    thing: thing.name,
                    label: thing.kind === "charge" ? "Charge" : "Best wave",
                    valueState: worship.levels(thing.index),
                    write: (value) => save(thing, value),
                    failure: worship.failures.of(thing.index),
                })
            ),
    });
    load();

    return worship.page({
        title: "Worship",
        description: "Each character's worship charge and each totem's best wave.",
        reads: "worship",
        className: "press-tall-2",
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

/**
 * W3 - Equinox Tab
 *
 * Data sources:
 *   gga.Dream[0]                           - current bar fill value
 *   gga.Dream[2]                           - first upgrade level (controls visible cloud count)
 *   gga.Dream[i+2]                         - level of upgrade i
 *   cList.DreamUpg[i][0]       - name of upgrade i
 *   cList.DreamChallenge[i][0] - cloud name (underscore-separated)
 *   cList.DreamChallenge[i][1] - cloud required progress (string int)
 *   gga.WeeklyBoss.h.d_i                   - current cloud progress (-1 = not active)
 *   gga.OptionsListAccount[320]            - Pingy penguins, a past limited gem shop buy: the bar fills 10% faster
 *                                            per penguin, and that many walk around one map
 *
 * Computed via events(579)._customBlock_Dreamstuff:
 *   readComputed("dream", "BarFillReq", [0])   - bar fill requirement
 *   readComputed("dream", "BarFillRate", [0])  - fill rate
 *   readComputed("dream", "UpgUnlocked", [0])  - number of unlocked upgrades
 *   readComputed("dream", "UpgMaxLV", [i])     - max level for upgrade i
 *
 * The bar and the penguins are a line of tiles, then the clouds showing now, each named by what it asks for, then the
 * upgrades, seven to a line as on the game's own screen. A pressed one shows on the right with its number and Fill bar or Complete; with none
 * pressed the same place sets or maxes the upgrades (components/PressLevels.js).
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { readComputed, readComputedMany, gga, readCList } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { LevelNote, PressRun, usePressLevels } from "../../../components/views/account/components/PressLevels.js";
import { PressHead } from "../../../components/views/account/components/PressPage.js";
import { PressAmount, BigPicture, SetAllLevels } from "../../../components/views/account/components/PressParts.js";
import {
    cleanName,
    getOrCreateState,
    toInt,
    toNum,
    useWriteStatus,
    writeManyVerified,
    writeVerified,
    linesOf,
} from "../../../components/views/account/accountShared.js";

const { div } = van.tags;

const ACROSS = [7, 6, 5, 4, 3];
// The game shows five clouds at most, one for each level of the first upgrade.
const CLOUDS = 5;
const CLOUDS_ACROSS = [5, 3, 2];
// How big the game's cloud is.
const CLOUD = [205, 125];
// The clouds from this one on are drawn in their second colour.
const SECOND_CLOUD = 36;
const fmtInt = (value) => toInt(value, { mode: "floor" }).toLocaleString("en-US");
const upgradeWord = (n) => `upgrade${n === 1 ? "" : "s"}`;

// An upgrade's description up to its first full stop: what it does, in the game's words, with the game's own numbers
// ("Defeating a Random Event boss lowers Meal upgrade cost by -20%"); the rest is detail and jokes.
const firstSentence = (raw) =>
    cleanName(String(raw ?? "").split(/(?<=[.!?])(?<!_Mr\.)_/)[0])
        .replace(/\s*@.*$/, "")
        // The game's mark before a number ("{5% Drop Rate").
        .replace(/\{/g, "")
        .replace(/\.$/, "");

// The clouds not claimed yet, the first five: how many of them show is the first upgrade's level.
const nextClouds = (challenges, weeklyBoss) =>
    challenges
        .map((_, i) => i)
        .filter((i) => toNum(weeklyBoss[`d_${i}`]) !== -1)
        .slice(0, CLOUDS);

const buildStaticMeta = async () => {
    const [rawDreamUpg, rawDreamChallenge] = await Promise.all([readCList("DreamUpg"), readCList("DreamChallenge")]);

    return {
        dreamUpgArr: toIndexedArray(rawDreamUpg ?? []),
        dreamChallengeArr: toIndexedArray(rawDreamChallenge ?? []),
    };
};

const EquinoxTab = () => {
    const bulk = useWriteStatus();
    const { loading, error, run } = useAccountLoad({ label: "Equinox", busy: () => bulk.status.val === "loading" });
    const bar = van.state(0);
    const barReq = van.state(0);
    const barRate = van.state(0);
    const penguins = van.state(0);
    const rateError = van.state(false);
    // How many clouds show, and how far each is.
    const cloudCount = van.state(0);
    const cloudProgress = new Map();
    const progressOf = ({ cloud }) => getOrCreateState(cloudProgress, cloud, 0);
    // Penguin counts saved: a load that read the count and rate before a save landed leaves the saved ones shown.
    let penguinSaves = 0;
    let staticMeta = null;

    // An upgrade's level changes what the bar needs, and the first one how many clouds show.
    const refreshAfterUpgrade = async () => {
        try {
            const [firstLevel, req] = await Promise.all([gga("Dream[2]"), readComputed("dream", "BarFillReq", [0])]);
            cloudCount.val = toInt(firstLevel, { mode: "floor" });
            barReq.val = toInt(req, { mode: "floor" });
        } catch (caught) {
            console.warn("[EquinoxTab] refreshAfterUpgrade failed", caught);
        }
    };
    // The penguins change how fast the bar fills: read the rate again. The count is saved either way; a failed read says
    // so under their name.
    const refreshFillRate = async () => {
        penguinSaves++;
        try {
            barRate.val = toInt(await readComputed("dream", "BarFillRate", [0]), { mode: "floor" });
            rateError.val = false;
        } catch (caught) {
            console.warn("[EquinoxTab] refreshFillRate failed", caught);
            rateError.val = true;
        }
    };

    const pathOf = ({ upgrade }) => `Dream[${upgrade + 2}]`;
    const isUpgrade = ({ kind }) => kind === "upgrade";
    const upgrades = () => equinox.shown().filter(isUpgrade);
    const unread = () => loading.val || Boolean(error.val);
    const saveUpgrade = async (thing, level) => {
        const saved = await writeVerified(pathOf(thing), level);
        await refreshAfterUpgrade();
        return saved;
    };
    const tools = (ask, press) => [
        SetAllLevels({
            press,
            ask,
            word: upgradeWord,
            bulk,
            disabled: () => unread() || !upgrades().length,
            lines: () =>
                upgrades().map((thing) => ({
                    index: thing.index,
                    valueState: equinox.levels(thing.index),
                    max: thing.max,
                    path: pathOf(thing),
                })),
            onDone: (result, all) => {
                if (result?.ok) for (const { index } of all) equinox.failures.of(index).val = "";
                return refreshAfterUpgrade();
            },
        }),
        ActionButton({
            label: "Max all",
            status: bulk.status,
            disabled: () => unread() || !upgrades().length,
            onClick: async (e) => {
                e.preventDefault();
                await equinox.setLevels(upgrades(), ({ max }) => max);
                await refreshAfterUpgrade();
            },
        }),
    ];

    const DETAILS = {
        bar: (thing) => [
            PressRun({
                thing: thing.name,
                label: "Progress",
                note: () => `${fmtInt(bar.val)} / ${fmtInt(barReq.val)}`,
                button: "Fill bar",
                disabled: () => !barReq.val || bar.val >= barReq.val,
                failure: equinox.failures.of(thing.index),
                run: async () => {
                    const req = barReq.val;
                    await writeVerified("Dream[0]", req, {
                        says: { word: (held) => `${Math.floor((toNum(held) / req) * 100)}% full` },
                    });
                    bar.val = req;
                },
            }),
        ],
        // The penguins from a past limited gem shop sale. The game sets no max, so neither does the field.
        penguins: (thing) => [
            PressAmount({
                thing: thing.name,
                label: "Owned",
                valueState: penguins,
                write: async (count) => {
                    const saved = await writeVerified("OptionsListAccount[320]", count);
                    await refreshFillRate();
                    return saved;
                },
                failure: equinox.failures.of(thing.index),
            }),
        ],
        cloud: (thing) => [
            PressRun({
                thing: thing.name,
                label: "Progress",
                note: () => `${fmtInt(progressOf(thing).val)} / ${fmtInt(thing.required)}`,
                button: "Complete",
                disabled: () => progressOf(thing).val >= thing.required,
                failure: equinox.failures.of(thing.index),
                run: async () => {
                    const path = `WeeklyBoss.h.d_${thing.cloud}`;
                    // Claimed in the game since the page read it (-1): completing it again would give its reward twice.
                    if (Number(await gga(path)) === -1) {
                        void load();
                        return { cancelled: true };
                    }
                    const says = {
                        word: (held) =>
                            toNum(held) >= thing.required
                                ? "Complete"
                                : `${fmtInt(toNum(held))} / ${fmtInt(thing.required)}`,
                    };
                    // The save holds no progress for a cloud nothing was done on yet: Undo puts back 0.
                    await writeManyVerified([{ path, value: thing.required, says, missing: 0 }]);
                    progressOf(thing).val = thing.required;
                },
            }),
        ],
    };
    const NOTES = {
        bar: () => (bar.val >= barReq.val ? "Full" : `${Math.floor((bar.val / barReq.val) * 100)}% full`),
        penguins: () => `${fmtInt(penguins.val)} owned`,
        cloud: (thing) =>
            progressOf(thing).val >= thing.required
                ? "Complete"
                : LevelNote(toInt(progressOf(thing).val, { mode: "floor" }), thing.required),
        upgrade: ({ max }, level) => LevelNote(level, max),
    };
    const equinox = usePressLevels({
        one: "Equinox",
        word: upgradeWord,
        path: pathOf,
        fresh: async () => {
            const held = toIndexedArray(await gga("Dream"));
            return Object.fromEntries(upgrades().map((thing) => [thing.index, held[thing.upgrade + 2]]));
        },
        across: ACROSS,
        from: 118, // "Liquidvestment"
        state: { loading, error },
        reload: () => load(),
        bulk,
        tools,
        acts: isUpgrade,
        fieldWord: "Level",
        note: (thing, level) => NOTES[thing.kind](thing, level),
        bare: (thing, level) => isUpgrade(thing) && level === 0,
        hidden: (thing) => thing.kind === "cloud" && thing.slot >= cloudCount.val,
        row: (thing) => ({ integerMode: "floor", write: (level) => saveUpgrade(thing, level) }),
        detail: (thing) =>
            isUpgrade(thing)
                ? null
                : div(
                      { class: "press-lines" },
                      PressHead({
                          art: BigPicture(equinox.press, thing.picture, thing.kind === "cloud" ? 0.5 : null),
                          name: thing.number ?? thing.name,
                          lines:
                              thing.kind === "bar" ? [() => `Fills ${fmtInt(barRate.val)} an hour`] : linesFor(thing),
                      }),
                      ...DETAILS[thing.kind](thing)
                  ),
    });
    // A count that saved but whose new fill rate couldn't be read: the next read that works clears it.
    const linesFor = ({ kind, lines }) =>
        kind === "penguins"
            ? [...lines, () => (rateError.val ? "Couldn't read the new fill rate. Refresh to try again." : "")]
            : lines;

    const load = () =>
        run(async () => {
            const savesBefore = penguinSaves;
            const [meta, rawDream, rawWeeklyBoss, req, rate, unlocked, rawPenguins] = await Promise.all([
                staticMeta ?? buildStaticMeta(),
                gga("Dream"),
                gga("WeeklyBoss.h"),
                readComputed("dream", "BarFillReq", [0]),
                readComputed("dream", "BarFillRate", [0]),
                readComputed("dream", "UpgUnlocked", [0]),
                gga("OptionsListAccount[320]"),
            ]);
            staticMeta = meta;
            const dream = toIndexedArray(rawDream ?? []);
            const weeklyBoss = rawWeeklyBoss ?? {};
            const count = toInt(unlocked, { mode: "floor" });
            const maxes = await readComputedMany(
                "dream",
                "UpgMaxLV",
                Array.from({ length: count }, (_, index) => [index])
            );
            const upgradeThings = Array.from({ length: count }, (_, upgrade) => {
                if (!maxes[upgrade]?.ok) throw new Error(`UpgMaxLV failed for upgrade ${upgrade}`);
                const definition = toIndexedArray(meta.dreamUpgArr[upgrade] ?? []);
                return {
                    index: `upgrade:${upgrade}`,
                    kind: "upgrade",
                    upgrade,
                    name: cleanName(definition[0], `Upgrade ${upgrade + 1}`),
                    lines: [firstSentence(definition[1])].filter(Boolean),
                    picture: `dream:Upg${upgrade}`,
                    level: toInt(dream[upgrade + 2], { mode: "floor" }),
                    max: toInt(maxes[upgrade].value, { mode: "floor" }),
                };
            });
            const clouds = nextClouds(meta.dreamChallengeArr, weeklyBoss).map((cloud, slot) => {
                const row = toIndexedArray(meta.dreamChallengeArr[cloud] ?? []);
                const task = firstSentence(row[0]);
                // The game's own number for it: past the dreams it counts its Nightmares from 1.
                const number = cloud < SECOND_CLOUD ? `Dream #${cloud + 1}` : `Nightmare ${cloud - SECOND_CLOUD + 1}`;
                return {
                    index: `cloud:${cloud}`,
                    kind: "cloud",
                    cloud,
                    slot,
                    // What it asks for, as the game writes it on the cloud; where it's counted is said on the right.
                    name: task.replace(/,? as shown in .*$/, "") || number,
                    number,
                    lines: [task, cleanName(row[2])].filter(Boolean),
                    search: `${number} ${task}`,
                    picture: `dream:${cloud < SECOND_CLOUD ? "Cloud" : "Cloud2"}`,
                    required: toInt(row[1], { mode: "floor" }),
                    level: 0,
                    max: null,
                };
            });

            // An account that never bought one holds 0 or nothing. A count may be text ("3"), as the game reads the slot
            // through its number conversion; anything but a whole count from 0 is a broken read.
            const stored = rawPenguins ?? 0;
            const owned = Number(stored);
            if (
                !["number", "string"].includes(typeof stored) ||
                String(stored).trim() === "" ||
                !Number.isInteger(owned) ||
                owned < 0
            )
                throw new Error(`Unexpected Pingy penguin count: ${JSON.stringify(rawPenguins)}`);
            bar.val = toInt(dream[0], { mode: "floor" });
            barReq.val = toInt(req, { mode: "floor" });
            if (penguinSaves === savesBefore) {
                barRate.val = toInt(rate, { mode: "floor" });
                penguins.val = owned;
                rateError.val = false;
            }
            cloudCount.val = toInt(dream[2], { mode: "floor" });
            for (const thing of clouds)
                progressOf(thing).val = toInt(weeklyBoss[`d_${thing.cloud}`] ?? 0, { mode: "floor" });
            const own = { level: 0, max: null };
            await equinox.show([
                {
                    title: "Bar",
                    note: () => "",
                    things: [
                        // The mirror the bar belongs to, as it stands in the game's town.
                        { ...own, index: "bar", kind: "bar", name: "Dream bar", picture: "town:Mirror" },
                        {
                            ...own,
                            index: "penguins",
                            kind: "penguins",
                            name: "Pingy penguins",
                            lines: ["The bar fills 10% faster with each"],
                            picture: "mob:penguin",
                        },
                    ],
                },
                {
                    title: "Clouds",
                    note: () => (cloudCount.val > 0 ? "" : "None showing. Equinox Dreams opens more."),
                    across: CLOUDS_ACROSS,
                    whole: CLOUD,
                    things: clouds,
                },
                { title: "Upgrades", things: upgradeThings },
            ]);
        });
    load();

    return equinox.page({
        title: "Equinox",
        description: "The dream bar, the clouds showing now and upgrade levels. Claim a cloud's reward in the game.",
        reads: "the equinox",
    });
};

// Its lines, for the menu's search: the upgrades the page shows, those unlocked.
const lines = async () => {
    const [upgrades, unlocked] = await Promise.all([readCList("DreamUpg"), readComputed("dream", "UpgUnlocked", [0])]);
    return linesOf(
        upgrades,
        (upgrade, i) => i < toInt(unlocked, { mode: "floor" }) && [cleanName(upgrade[0]), firstSentence(upgrade[1])]
    );
};

export default definePage({
    id: "w3.equinox",
    world: 3,
    system: "Equinox",
    description: "Equinox bar, Pingy penguins, upgrade levels and cloud challenges.",
    // The penguins were a limited gem shop item, so search finds them by the shop's words too.
    keywords: ["Dream", "Clouds", "Fill bar", "Pingy", "Pengy", "Penguin", "Penguins", "Limited", "Gem shop", "FOMO"],
    lines,
    linesChange: true,
    component: EquinoxTab,
});

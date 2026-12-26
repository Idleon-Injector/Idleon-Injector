import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { fetchCheatStates, gga, readCList, readComputed } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { askAtField } from "../../../components/inPlace.js";
import { saveFailureReason } from "../../../components/views/account/autoSave.js";
import { PagePicture } from "../../../components/PagePicture.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import {
    bonusText,
    cleanName,
    oneAtATime,
    useWriteStatus,
    writeVerified,
} from "../../../components/views/account/accountShared.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { WarningBanner } from "../../../components/views/account/components/AccountPageChrome.js";
import {
    ACCOUNT,
    PressGrid,
    PressHead,
    PressSide,
    PressTile,
    usePress,
} from "../../../components/views/account/components/PressPage.js";
import {
    PressAllLine,
    PressField,
    PressFrame,
    PressList,
    PressPart,
} from "../../../components/views/account/components/PressParts.js";

const { div, p, span } = van.tags;
const PROGRESS_PATH = "OptionsListAccount[369]";
const ENTRIES_PATH = "OptionsListAccount[370]";
const CACHE_PATH = "DNSM.h.EmperorBon";
// Emperor tries from the gem shop (a past limited buy): each is +1 try a day and +6 to the tries saved up.
const TRIES_PATH = "OptionsListAccount[382]";
// Above 1617 completed showdowns, the next fight's base HP becomes Infinity.
const PROGRESS_LIMIT = 1617;
// The game's placeholder rewards ("+{%_something_World_7ish").
const isPlaceholder = (description) => cleanName(description).includes("something World 7ish");

const baseRewards = (progress, metadata) => {
    const totals = metadata.amounts.map(() => 0);
    for (let index = 0; index < progress; index++) {
        const reward = metadata.mapping[index % metadata.mapping.length];
        totals[reward] += metadata.amounts[reward];
    }
    return totals;
};

const rewardText = (template, amount) => {
    const mult = Math.round((1 + amount / 100) * 10000) / 10000;
    return cleanName(
        template
            .replace(/}/g, String(mult))
            .replace(/{/g, String(amount))
            .replace(/\$/g, String(amount === 0 ? 0 : Math.floor(((amount + 4) / (amount + 100)) * 1000) / 10))
    );
};

// The game has no pictures for the rewards: each shows the sign of the place it belongs to, found by its words.
const SIGNS = [
    [/Ninja/, "Sneaking"],
    [/Bones/, "Grimoire"],
    [/Farming/, "Farming"],
    [/Opals/, "Hole"],
    [/Dust/, "Compass"],
    [/Equinox/, "Equinox"],
    [/Tachyons/, "Tesseract"],
    [/Gaming/, "Gaming"],
    [/Summoning/, "Summoning"],
    [/Drop Rate/, "Item drops"],
];
const signOf = (description) => SIGNS.find(([match]) => match.test(cleanName(description)))?.[1] ?? "Emperor";

/** "4x Ninja Stealth" as its name and what stands before it: ["Ninja Stealth", "4x"]. */
const nameAndAmount = (text) => {
    const [, amount, name] = text.match(/^(\+?[\d.,]+[x%]?(?: cheaper)?) (.+)$/) ?? [null, "", text];
    return [name, amount];
};

/** The Emperor's rewards as pictures, and beside them what they come from: the showdowns won, the entries, the tries. */
const EmperorTab = () => {
    const inTurn = oneAtATime();
    const { loading, error, run } = useAccountLoad({ label: "Emperor", busy: inTurn.busy });
    const press = usePress({ whose: ACCOUNT });
    const snapshot = van.state(null);
    const progress = van.state(0);
    const entries = van.state(0);
    const tries = van.state(0);
    const repair = useWriteStatus();
    const notFixed = van.state(""); // why Fix failed, until its next press

    const cacheMatches = (current) =>
        current.cache.length === current.baseRewards.length &&
        current.baseRewards.every((value, index) => current.cache[index] === value);

    const readSnapshot = async () => {
        const [rawProgress, rawCounter, rawMetadata, rawCapacity, rawDaily, cheats, rawCache, rawTries] =
            await Promise.all([
                gga(PROGRESS_PATH),
                gga(ENTRIES_PATH),
                readCList("EmperorBon"),
                readComputed("thingies", "MaxEmperorAttemptStack", [0, 0]),
                readComputed("thingies", "DailyEmperorTries", [0, 0]),
                fetchCheatStates(),
                gga(CACHE_PATH),
                gga(TRIES_PATH),
            ]);
        const progress = Number(rawProgress);
        const counter = Number(rawCounter);
        const capacity = Number(rawCapacity) + 1;
        const daily = Number(rawDaily);
        const definitions = toIndexedArray(rawMetadata);
        const metadata = {
            descriptions: toIndexedArray(definitions[0]),
            amounts: toIndexedArray(definitions[1]).map(Number),
            mapping: toIndexedArray(definitions[2]).map(Number),
        };
        if (
            rawProgress === null ||
            rawProgress === undefined ||
            String(rawProgress).trim() === "" ||
            !Number.isSafeInteger(progress) ||
            progress < 0
        ) {
            throw new Error("Couldn't read the showdowns won. Refresh to try again.");
        }
        if (
            [rawCounter, rawCapacity, rawDaily].some(
                (value) => value === null || value === undefined || String(value).trim() === ""
            ) ||
            !Number.isSafeInteger(counter) ||
            !Number.isSafeInteger(capacity) ||
            capacity < 1 ||
            !Number.isSafeInteger(daily) ||
            daily < 0 ||
            typeof cheats?.data?.w6?.emperor !== "boolean"
        ) {
            throw new Error("Couldn't read the entries. Refresh to try again.");
        }
        if (
            metadata.descriptions.length !== 12 ||
            metadata.descriptions.some((value) => typeof value !== "string") ||
            metadata.amounts.length !== 12 ||
            metadata.amounts.some((value) => !Number.isFinite(value) || value < 0) ||
            metadata.mapping.length !== 48 ||
            metadata.mapping.some((value) => !Number.isInteger(value) || value < 0 || value >= 12)
        ) {
            throw new Error("Couldn't read the rewards. Refresh to try again.");
        }
        const rewards = baseRewards(progress, metadata);
        return {
            progress,
            counter,
            remaining: 1 - counter,
            capacity,
            daily,
            cheatEnabled: cheats.data.w6.emperor,
            metadata,
            baseRewards: rewards,
            cache: toIndexedArray(rawCache).map(Number),
            tries: Math.max(0, Math.floor(Number(rawTries) || 0)),
        };
    };

    // ---- The rewards ----
    const rewardNow = (index) =>
        nameAndAmount(rewardText(snapshot.val.metadata.descriptions[index], snapshot.val.baseRewards[index]));
    const grid = PressGrid({ class: "", className: "emperor-rewards" });
    let shown = "";
    // The tiles are made again only when the game's rewards are others.
    const showRewards = ({ metadata }) => {
        const key = JSON.stringify(metadata.descriptions);
        if (key === shown) return;
        shown = key;
        side.forget();
        grid.replaceChildren(
            ...metadata.descriptions.flatMap((description, index) =>
                isPlaceholder(description)
                    ? []
                    : [
                          PressTile({
                              press,
                              id: String(index),
                              name: rewardNow(index)[0],
                              note: () => rewardNow(index)[1],
                              drawn: PagePicture(signOf(description), 84),
                          }),
                      ]
            )
        );
    };
    /** The next showdowns that give a reward, by their number. */
    const nextFor = (index, count = 3) => {
        const { progress: won, metadata } = snapshot.val;
        const found = [];
        if (!metadata.mapping.includes(index)) return found;
        for (let at = won; found.length < count; at++)
            if (metadata.mapping[at % metadata.mapping.length] === index) found.push(at + 1);
        return found;
    };
    const detail = (id) => {
        const index = Number(id);
        const { descriptions, amounts } = snapshot.val.metadata;
        return PressHead({
            art: PagePicture(signOf(descriptions[index]), 128),
            name: rewardNow(index)[0],
            lines: [
                () => `${rewardNow(index)[1]} so far`,
                () => {
                    const [one, two, three] = nextFor(index);
                    const each = nameAndAmount(rewardText(descriptions[index], amounts[index]))[1];
                    return one ? `${each} each. The next ones come from showdowns ${one}, ${two} and ${three}.` : "";
                },
            ],
        });
    };

    // ---- Reading and saving ----
    const showSnapshot = (current) => {
        snapshot.val = current;
        progress.val = current.progress;
        entries.val = current.remaining;
        tries.val = current.tries;
        showRewards(current);
    };
    const load = () => run(async () => showSnapshot(await readSnapshot()));
    /** A save on what the game holds now, after the page's other saves: `write(fresh)` returns the value it saved. */
    const save = (write) => inTurn(async () => write(await readSnapshot()));

    // A decrease asks at the field first (#77): Enter again within a few seconds saves it. Reset asked on its button.
    const askAtProgress = askAtField(() => progressRow.querySelector(".number-input-wrapper"));
    /** `count`: what the player typed, or null for what the game holds (Fix: its rewards again). */
    const saveProgress = (count, { asked = false } = {}) =>
        save(async (before) => {
            const next = count ?? before.progress;
            if (next < before.progress && !asked)
                askAtProgress(`lower showdowns won from ${before.progress} to ${next}: their rewards go too`);
            const totals = baseRewards(next, before.metadata);
            await writeVerified(PROGRESS_PATH, next);
            await writeVerified(CACHE_PATH, totals, {
                says: next === before.progress ? { name: "Showdown rewards" } : { beside: true },
            });
            const actual = await readSnapshot();
            showSnapshot(actual);
            if (actual.progress !== next || !cacheMatches(actual))
                throw new Error("The showdowns changed while saving. Try again.");
            return next;
        });
    const saveEntries = (next) =>
        save(async (before) => {
            if (before.cheatEnabled) throw new Error("Turn off the w6 emperor cheat first.");
            if (next > before.capacity) throw new Error(`max ${before.capacity}`);
            await writeVerified(ENTRIES_PATH, 1 - next, { says: { word: (used) => String(1 - (used ?? 0)) } });
            const actual = await readSnapshot();
            showSnapshot(actual);
            if (actual.remaining !== next) throw new Error("The entries changed while saving. Try again.");
            return next;
        });

    // ---- The right side: with no reward pressed, the numbers they come from. ----
    const cheatOn = () => Boolean(snapshot.val?.cheatEnabled);
    const progressRow = PressField({
        thing: "Emperor",
        label: "Showdowns won",
        valueState: progress,
        integerMode: "floor",
        max: PROGRESS_LIMIT,
        // The limit is where the next fight breaks, nothing to fill up to: no "/ 1617" and no Max.
        cap: null,
        write: (next) => saveProgress(next),
        renderExtraActions: ({ run }) =>
            ActionButton({
                label: "Reset",
                variant: "danger",
                disabled: () => !progress.val,
                confirm: () => `set ${progress.val} showdowns won to 0. Their rewards go too.`,
                onClick: () => run(() => saveProgress(0, { asked: true })),
            }),
    });
    const entriesRow = PressField({
        thing: "Emperor",
        label: "Entries",
        valueState: entries,
        integerMode: "floor",
        max: () => snapshot.val?.capacity,
        write: saveEntries,
        inputProps: { disabled: cheatOn },
    });
    // The game sets no max. The entries' cap and what comes back a day follow, so a save reads the game again.
    const triesRow = PressField({
        thing: "Emperor",
        label: "Emperor tries",
        valueState: tries,
        integerMode: "floor",
        write: (count) =>
            save(async () => {
                const verified = await writeVerified(TRIES_PATH, count);
                showSnapshot(await readSnapshot());
                return verified;
            }),
    });
    const nextReward = () => {
        if (!snapshot.val) return "";
        const { progress: won, metadata } = snapshot.val;
        const index = metadata.mapping[won % metadata.mapping.length];
        const description = metadata.descriptions[index];
        return isPlaceholder(description) ? "" : `Next: ${rewardText(description, metadata.amounts[index])}`;
    };
    const about = (text) => p({ class: "emperor-about" }, text);
    const rest = div(
        { class: "press-lines emperor-numbers" },
        PressHead({ art: PagePicture("Emperor", 128), name: "Emperor", lines: [nextReward] }),
        progressRow,
        entriesRow,
        about(() => (snapshot.val ? `${snapshot.val.daily} more a day` : "")),
        triesRow,
        about("+1 entry a day each")
    );
    const list = PressList({
        line: PressAllLine(press, "Showdowns and entries"),
        body: PressPart({ title: "Rewards" }, grid),
    });
    const side = PressSide({ press, list, name: "Emperor", rest, detail });

    // Only while something is off: the cheat, a count the page can't keep to, or rewards that don't fit the showdowns.
    const notices = () => {
        const current = snapshot.val;
        if (!current) return div();
        const outOfDate = !cacheMatches(current);
        return div(
            { class: "emperor-notices" },
            current.cheatEnabled
                ? WarningBanner(span({ role: "status" }, "The w6 emperor cheat is on. Turn it off to edit entries."))
                : null,
            current.progress > PROGRESS_LIMIT
                ? WarningBanner(span({ role: "status" }, `Showdowns won can be set to ${PROGRESS_LIMIT} at most.`))
                : null,
            outOfDate
                ? WarningBanner(
                      span({ role: "status" }, "The game's rewards don't fit the showdowns won.", () =>
                          span({ class: "emperor-not-fixed" }, notFixed.val && ` ${notFixed.val}`)
                      ),
                      // A Fix with no answer may have saved: its Undo stands at the end of this line.
                      div(
                          { class: "emperor-fix", "data-undo-at-end": "" },
                          ActionButton({
                              label: "Fix",
                              status: repair.status,
                              onClick: async () => {
                                  notFixed.val = "";
                                  const { ok, error } = await repair.run(() => saveProgress(null));
                                  if (!ok) notFixed.val = saveFailureReason(error);
                              },
                          })
                      )
                  )
                : null
        );
    };

    load();
    return PressFrame({
        title: "Emperor",
        description: "Showdowns won, entries and their rewards. No fight loot is given.",
        reads: "the emperor",
        load,
        busy: inTurn.busy,
        state: { loading, error },
        pictures: van.state(true),
        topNotices: notices,
        list,
        side,
    });
};

// Its lines, for the menu's search.
const lines = async () =>
    toIndexedArray(toIndexedArray(await readCList("EmperorBon"))[0])
        .filter((reward) => !isPlaceholder(reward))
        // The row's number stands before it ("1.3x Ninja Stealth", "+15% Equinox Bar Fill Rate").
        .map((reward) => [bonusText(reward).replace(/ %$/, "")]);

export default definePage({
    id: "w6.emperor",
    world: 6,
    system: "Emperor",
    description: "Showdowns won, entries and their rewards.",
    keywords: ["Emperor Fights", "Emperor Entries", "Emperor tries", "FOMO Tickets", "Limited", "Gem shop", "FOMO"],
    lines,
    component: EmperorTab,
});

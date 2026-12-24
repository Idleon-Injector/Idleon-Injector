/**
 * Account - Clickers: Bubba, as his screen in the game shows him: on a line of its own what he has now (meat, happiness,
 * pats, spare coins), and under it his upgrades, attributes, gifts, dice and smoked meats as the game's pictures
 * (PressPage.js). A pressed one shows on the right with its numbers, switches or gifts. With none pressed the same place
 * sets a whole group: the upgrades' levels or free levels, the attributes, the dice or the meats.
 *
 * Reads/writes gga.Bubba: [0] the run's values, [1] upgrade levels, [2] free upgrade levels, [3] Charisma attributes,
 * [4] dice, [5] smoked meats. Every write runs in turn; an upgrade's write clears the game's cached level total
 * (DNSM.h.Bubba_LVzAll), or it keeps the old sum.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { isSearching, shownBySearch } from "../../../menu/pageSearch.js";
import { deleteGga, gga, readCList } from "../../../services/api.js";
import { captureGesture } from "../../../services/changeLog.js";
import { art, loadArt, NOTHING } from "../../../services/gamePictures.js";
import { toIndexedArray } from "../../../utils/index.js";
import { formattedStep, noCommas } from "../../../utils/numberFormat.js";
import { EditableNumberRow } from "../../../components/views/account/EditableNumberRow.js";
import { SetAllTool, trayLabel } from "../../../components/views/account/BulkActionBar.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import {
    bonusText,
    getOrCreateState,
    joinClasses,
    largeParser,
    linesOf,
    realMax,
    resolveNumberInput,
    runBulkSet,
    useWriteStatus,
    writeVerified,
} from "../../../components/views/account/accountShared.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { amountText, FULL_BELOW, fullText } from "../../../components/views/account/components/ClickerPage.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import {
    bigBox,
    failedFlip,
    pictureIn,
    notSaved,
    PressAll,
    PressChoices,
    PressGrid,
    PressHead,
    PressSide,
    PressSwitch,
    PressTile,
    stackBox,
    stepFor,
    usePress,
} from "../../../components/views/account/components/PressPage.js";
import { ListPanel, ToolsTray } from "../../../components/views/account/tabShared.js";

const { div, h2, img, span } = van.tags;

// Upgrades the game gives no free levels.
const NO_FREE_LEVELS = new Set([3, 8, 9, 10, 12, 14, 16]);
const ATTRIBUTE_MAX = 120;
const DIE_MAX = 20;
/** Where the run's values stand in Bubba[0]. */
const RUN = {
    meat: 0,
    happiness: 1,
    gifts: [2, 3],
    made: 4,
    pats: 5,
    levelling: 6,
    progress: 8,
    coins: 9,
    smoked: 14,
    emulsified: 15,
};

// An upgrade's line in the game's words: its first sentence (the rest are how to use it), without the numbers' marks.
const bubbaLine = (text) => {
    const first = String(text ?? "")
        .split("_@_")[0]
        .split(/(?<=[.!?])_/)[0];
    return bonusText(first).replace(/\s%(?=\s)/g, "");
};
const words = (name) => String(name).replace(/_/g, " ");
/** His mood in the game, from 0 to 4: the face it draws beside his happiness. */
const moodOf = (happiness) => Math.floor(Math.min(4, 1.5 * Math.log10(Math.max(1, happiness / 30 + 1))));

const range = (n, of) => Array.from({ length: n }, (_, i) => of(i));
const PICTURES = [
    ...range(28, (i) => `clicker:Bubba${i}`),
    ...range(6, (i) => `clicker:Attribute${i}`),
    "clicker:MeatSlices",
    "clicker:Pats",
    ...range(5, (i) => `bubba:HappyIcon${i}`),
    ...range(5, (i) => `bubba:Smokedmeat${i}`),
    ...range(6, (i) => `bubba:Gift${i}`),
    ...range(DIE_MAX, (i) => `bubba:Dice${i + 1}`),
];
const loadPictures = () => {
    const byKind = {};
    for (const key of PICTURES) (byKind[key.split(":")[0]] ??= []).push(key.split(":")[1]);
    return Promise.all(Object.entries(byKind).map(([kind, names]) => loadArt(kind, names)));
};
const SIGN = [64, 46];
// The happiest face has its bubbles all around it.
const FACE = [88, 46];
const CHOICE = [76, 46];
const GIFT = [70, 70];

/** The page's things from the game's lists, and what each one's numbers are. */
const createThings = ({ upgrades, traits, gifts, smokeBonuses }, valueOf) => {
    if (
        upgrades.length !== 28 ||
        traits.length !== 6 ||
        gifts.length !== 6 ||
        smokeBonuses.length !== 5 ||
        upgrades.some((entry) => !entry[0] || !Number.isFinite(Number(entry[4])) || Number(entry[4]) < 0)
    ) {
        throw new Error("The game's Bubba lists changed. Refresh after an update.");
    }
    const field = (group, index, label, options = {}) => ({
        path: `Bubba[${group}][${index}]`,
        label,
        min: 0,
        max: null,
        ...options,
    });
    const now = (index, label, options) => field(0, index, label, { float: true, running: true, ...options });
    const run = (index) => valueOf(`Bubba[0][${index}]`);

    const values = [
        {
            id: "meat",
            name: "Meat Slices",
            picture: () => "clicker:MeatSlices",
            note: () => amountText(run(RUN.meat)),
            fields: [now(RUN.meat, "Now"), now(RUN.made, "Made this run")],
        },
        {
            id: "happiness",
            name: "Happiness",
            picture: () => `bubba:HappyIcon${moodOf(run(RUN.happiness))}`,
            note: () => amountText(run(RUN.happiness)),
            fields: [now(RUN.happiness, "Now")],
        },
        {
            id: "pats",
            name: "Pats this hour",
            picture: () => "clicker:Pats",
            note: () => amountText(run(RUN.pats)),
            lines: ["Down to −50 after a Megaflesh milestone."],
            fields: [field(0, RUN.pats, "Used", { min: -50 })],
        },
        {
            id: "coins",
            name: "Spare Coins",
            // The game writes his coins as words, without a picture: the upgrade's own stands for them.
            picture: () => "clicker:Bubba21",
            note: () => amountText(range(4, (i) => run(RUN.coins + i)).reduce((sum, n) => sum + n, 0)),
            lines: ["Opens with Spare Coins."],
            fields: ["Pennies", "Nickels", "Quarters", "Dollars"].map((name, i) =>
                field(0, RUN.coins + i, name, { running: true })
            ),
        },
    ];

    const level = upgrades.map((entry, i) => {
        const [paid, free] = [`Bubba[1][${i}]`, `Bubba[2][${i}]`];
        const getsFree = !NO_FREE_LEVELS.has(i);
        return {
            id: `upgrade-${i}`,
            name: words(entry[0]),
            picture: () => `clicker:Bubba${i}`,
            note: () => `Lv ${amountText(valueOf(paid))}${valueOf(free) ? ` + ${amountText(valueOf(free))}` : ""}`,
            lines: [bubbaLine(entry[7])],
            fields: [
                // 999 is the game's "no max" for a purchase.
                field(1, i, "Level", { max: realMax(entry[4]), group: "level" }),
                getsFree && field(2, i, "Free levels", { group: "free" }),
            ].filter(Boolean),
        };
    });

    const is = (index, i) => run(index) === i + 1;
    const charisma = traits.map((name, i) => ({
        id: `attribute-${i}`,
        name: words(name),
        search: "Charisma attribute",
        picture: () => `clicker:Attribute${i}`,
        note: () =>
            span(
                `Lv ${amountText(valueOf(`Bubba[3][${i}]`))}`,
                is(RUN.levelling, i) ? span({ class: "bubba-doing bubba-doing--levelling" }, "levelling") : null,
                is(RUN.emulsified, i) ? span({ class: "bubba-doing" }, "emulsified") : null
            ),
        lines: ["Opens with the Charisma upgrade."],
        fields: [field(3, i, "Level", { max: ATTRIBUTE_MAX, group: "charisma" })],
        switches: [
            { label: "Levelling now", path: `Bubba[0][${RUN.levelling}]`, value: i + 1, note: "One at a time." },
            {
                label: "Emulsified",
                path: `Bubba[0][${RUN.emulsified}]`,
                value: i + 1,
                note: "One at a time. Needs 6 Megaflesh.",
            },
        ],
        // The one progress bar is the levelling one's, and so is why its save failed.
        last: { ...now(RUN.progress, "Progress"), key: `progress ${i}`, hidden: () => !is(RUN.levelling, i) },
    }));

    const slots = RUN.gifts.map((index, i) => {
        const gift = () => run(index);
        return {
            id: `gift-${i}`,
            name: () => (gift() ? words(gifts[gift() - 1]) : "No gift"),
            search: `Gift slot ${i + 1}`,
            picture: () => (gift() ? `bubba:Gift${gift() - 1}` : "clicker:Bubba9"),
            note: () => `Slot ${i + 1}`,
            bare: () => !gift(),
            lines: [`Gift slot ${i + 1}`, i ? "Needs 3 Megaflesh." : "Opens with Fun Gifts."],
            fields: [],
            gift: { path: `Bubba[0][${index}]`, other: `Bubba[0][${RUN.gifts[1 - i]}]`, names: gifts.map(words) },
        };
    });

    const dice = range(8, (i) => {
        const path = `Bubba[4][${i}]`;
        return {
            id: `die-${i}`,
            name: `Die ${i + 1}`,
            // One that isn't rolled stands back, on its first side.
            picture: () => `bubba:Dice${Math.min(DIE_MAX, Math.max(1, valueOf(path)))}`,
            note: () => (valueOf(path) ? amountText(valueOf(path)) : "Not rolled"),
            bare: () => !valueOf(path),
            lines: ["Opens with Dice Roll. At 0 it isn't rolled."],
            fields: [field(4, i, "Roll", { max: DIE_MAX, group: "dice" })],
        };
    });

    const smoked = [
        ...smokeBonuses.map((bonus, i) => ({
            id: `smoked-${i}`,
            name: `Meat ${i + 1}`,
            full: `Smoked Meat ${i + 1}`,
            search: "Smoked Meat",
            picture: () => `bubba:Smokedmeat${i}`,
            note: () => amountText(valueOf(`Bubba[5][${i}]`)),
            lines: [`+${bonus}% per meat.`],
            fields: [field(5, i, "Count", { group: "smoked" })],
        })),
        {
            id: "smoker",
            name: "Smoker",
            picture: () => "clicker:Bubba15",
            note: () => `${amountText(run(RUN.smoked))} s`,
            lines: ["How long it has smoked, in seconds."],
            fields: [now(RUN.smoked, "Seconds")],
        },
    ];
    return { values, level, charisma, slots, dice, smoked };
};

/** What Set all sets at once: a group of the page's numbers, by the `group` of its fields. */
const GROUPS = [
    { id: "level", label: "Levels", picture: "clicker:Bubba0", word: ["upgrade", "upgrades"], field: "Level" },
    {
        id: "free",
        label: "Free levels",
        picture: "clicker:Bubba15",
        word: ["upgrade", "upgrades"],
        field: "Free levels",
        where: "that can get free levels",
    },
    {
        id: "charisma",
        label: "Charisma",
        picture: "clicker:Attribute2",
        word: ["attribute", "attributes"],
        field: "Level",
    },
    { id: "dice", label: "Dice", picture: "bubba:Dice20", word: ["die", "dice"], field: "Roll" },
    { id: "smoked", label: "Meats", picture: "bubba:Smokedmeat1", word: ["meat", "meats"], field: "Count" },
];

/** How big a thing is drawn on the right, in whole steps of the game's pixels, the same for all of its group. */
const bigScale = (picture, big) => {
    if (/Gift/.test(picture)) return 2;
    if (/Smokedmeat/.test(picture)) return big >= 5 ? 4 : 3;
    if (/Dice/.test(picture)) return big;
    if (/Attribute/.test(picture)) return big >= 5 ? 5 : 4;
    return /:Bubba/.test(picture) ? (big >= 5 ? 3 : 2) : null;
};

const BubbaTab = () => {
    const { loading, error, run } = useAccountLoad({ label: "Bubba" });
    const press = usePress();
    const pictures = van.state(false);
    const states = new Map();
    const stateOf = (path) => getOrCreateState(states, path, undefined);
    const valueOf = (path) => Number(stateOf(path).val ?? 0);
    const failures = new Map(); // a field's path (its `key` where several share one) -> why its last save failed
    const failureOf = (path) => getOrCreateState(failures, path, "");
    const flips = new Map();
    const flipOf = (thing, path) => getOrCreateState(flips, `${thing.id} ${path}`, null);

    // Every write waits for the one before it: a gift's check and an upgrade's cache clear see the game as it is.
    let writes = Promise.resolve();
    const inTurn = (task) => {
        const next = writes.then(task, task);
        writes = next.catch(() => {});
        return next;
    };
    // An upgrade write, then the game's cached level total cleared however it went (a failed batch may have landed
    // in part); the write's own error stands.
    const clearLevelTotal = () => deleteGga("DNSM.h.Bubba_LVzAll");
    const clearingTotal = async (task) => {
        let saved;
        try {
            saved = await task();
        } catch (error) {
            await clearLevelTotal().catch(() => {});
            throw error;
        }
        await clearLevelTotal();
        return saved;
    };
    const isUpgrade = (path) => /^Bubba\[[12]\]/.test(path);
    const save = (path, value) =>
        inTurn(async () => {
            const write = () => writeVerified(path, value);
            await (isUpgrade(path) ? clearingTotal(write) : write());
            return value;
        });
    // A role is one number for all six attributes: what a switch shows is the state, set once the game has it. Turned off,
    // it goes only while the game still has it on this one; otherwise the page shows which one has it now.
    const pick = async (path, value) => {
        await save(path, value);
        stateOf(path).val = value;
    };
    const unpick = (path, value) =>
        inTurn(async () => {
            let now = 0;
            await writeVerified(path, 0, { still: [{ path, value }] }).catch(async (error) => {
                if (error.changedSince) now = Number(await gga(path));
                if (!error.changedSince || now === value) throw error;
            });
            stateOf(path).val = now;
        });
    const isOff = () => loading.val || Boolean(error.val);

    // ---- The list ----
    const all = new Map(); // id -> thing
    const lines = []; // what Set all writes: { group, thing, valueState, max, min, path }
    // The picture's box in a tile, in the game's pixels times what the tile has room for.
    const wide = () => press.room.val.width >= 960;
    const content = div({ class: () => joinClasses("bubba-page__parts", wide() && "is-wide") });
    const upgradeBox = () => (wide() ? [116, 50] : [87, 38]);
    const boxed = {
        values: () => [SIGN, 1],
        level: () => [upgradeBox(), wide() ? 2 : 1.5],
        charisma: () => [GIFT, wide() ? 2 : 1.5],
        slots: () => [GIFT, 1],
        dice: () => [[50, 50], 2],
        smoked: () => [[wide() ? 116 : 87, 70], 1.5],
    };
    const tileArt = (thing, part) => {
        const [room, scale] = boxed[part]();
        const box = thing.id === "happiness" ? FACE : room;
        const picture = art.get(thing.picture());
        // The Smoker stands among the meats with its upgrade's picture, drawn as large as up there.
        const own = part === "smoked" && /:Bubba/.test(thing.picture()) ? boxed.level()[1] : scale;
        return pictureIn(thing.picture(), box, picture && picture.width * own > box[0] ? 1 : own);
    };
    const failedOf = (thing) =>
        [
            ...thing.fields.map(({ path }) => failureOf(path).val),
            thing.last && !thing.last.hidden() && failureOf(thing.last.key).val,
            thing.gift && failureOf(thing.gift.path).val,
            ...(thing.switches ?? []).map(({ path, value }) =>
                failedFlip(flipOf(thing, path), valueOf(path) === value)
            ),
        ].find(Boolean);
    // What the search finds a thing by: its words on the right too.
    const wordsOf = (thing, part) =>
        [
            thing.search,
            thing.full,
            ...[...thing.fields, thing.last, ...(thing.switches ?? [])].map((own) => own?.label),
            ...(part === "level" ? thing.lines : []),
        ]
            .filter(Boolean)
            .join(" ");
    const tileOf = (thing, part) => {
        thing.tile = PressTile({
            press,
            id: thing.id,
            name: thing.name,
            note: thing.note,
            art: () => tileArt(thing, part),
            search: wordsOf(thing, part),
            failed: () => notSaved(failedOf(thing)),
            bare: thing.bare,
            small: part === "values",
        });
        return thing.tile;
    };
    const partOf = (id, title, things) => {
        const change = PressAll(press, "Change all");
        change.addEventListener("click", () => (picked.val = id));
        return div(
            { class: `account-section press-part bubba-part bubba-part--${id}` },
            div(
                { class: "account-section__header" },
                h2({ class: "account-section__title" }, title),
                GROUPS.some((group) => group.id === id) ? change : null
            ),
            PressGrid({}, ...things.map((thing) => tileOf(thing, id)))
        );
    };

    let signature = "";
    const show = (lists) => {
        const now = JSON.stringify(lists);
        if (now === signature) return;
        const things = createThings(lists, valueOf);
        signature = now;
        side.forget();
        press.close();
        all.clear();
        lines.length = 0;
        for (const thing of Object.values(things).flat()) {
            all.set(thing.id, thing);
            for (const field of thing.fields)
                if (field.group) lines.push({ ...field, thing, valueState: stateOf(field.path) });
        }
        content.replaceChildren(
            PressGrid({ className: "bubba-values" }, ...things.values.map((thing) => tileOf(thing, "values"))),
            partOf("level", "Upgrades", things.level),
            div(
                { class: "bubba-pair" },
                partOf("charisma", "Charisma", things.charisma),
                partOf("slots", "Gifts", things.slots)
            ),
            partOf("dice", "Dice", things.dice),
            partOf("smoked", "Smoked Meat", things.smoked)
        );
        made.val++;
    };
    const made = van.state(0);

    const load = () =>
        run(async () => {
            await writes;
            const [raw, ...lists] = await Promise.all([
                gga("Bubba"),
                readCList("BubbaUpg"),
                readCList("Spelunky[36]"),
                readCList("Spelunky[39]"),
                readCList("Spelunky[34]"),
                loadPictures(),
            ]);
            const data = toIndexedArray(raw).map(toIndexedArray);
            const lengths = [20, 28, 28, 6, 8, 5];
            if (data.length !== lengths.length || data.some((values, index) => values.length !== lengths[index])) {
                throw new Error("Bubba's save isn't in the shape this page knows. Refresh after an update.");
            }
            const [upgrades, traits, gifts, smokeBonuses] = lists.slice(0, 4).map(toIndexedArray);
            const used = data.flatMap((values, group) =>
                values.flatMap((value, index) =>
                    group === 0 && !Object.values(RUN).flat().includes(index) && !(index > 9 && index < 13)
                        ? []
                        : [[`Bubba[${group}][${index}]`, Number(value)]]
                )
            );
            if (used.some(([, value]) => !Number.isFinite(value)))
                throw new Error("Bubba's save holds a value that isn't a number. Refresh.");
            for (const [path, value] of used) stateOf(path).val = value;
            pictures.val = Boolean(art.get("clicker:Bubba0"));
            show({ upgrades: upgrades.map(toIndexedArray), traits, gifts, smokeBonuses });
        });
    // Only the player's own Refresh takes back why a save failed.
    const refresh = () => {
        for (const failure of failures.values()) failure.val = "";
        for (const flip of flips.values()) flip.val = null;
        return load();
    };

    // ---- A pressed one ----
    const bigArt = (picture, box = bigBox(press)) => {
        const scale = bigScale(picture, press.sizes.val.big);
        const pic = art.get(picture);
        return pictureIn(picture, box, scale && pic ? Math.min(scale, stepFor([pic.width, pic.height], ...box)) : null);
    };
    const numberRow = (thing, field) => {
        const read = (raw, strict) =>
            resolveNumberInput(noCommas(raw), {
                formatted: true,
                float: field.float,
                min: field.min,
                max: field.max ?? Infinity,
                strict,
            });
        const row = EditableNumberRow({
            valueState: stateOf(field.path),
            normalize: (raw) => read(raw, true),
            disabled: isOff,
            write: (value) => save(field.path, value),
            renderInfo: () => span({ class: "press-field__word" }, field.label),
            rowClass: "press-values press-field",
            cap: field.max,
            more: false,
            failure: failureOf(field.key ?? field.path),
            inputMode: field.float ? "float" : "int",
            inputProps: {
                formatter: fullText,
                parser: (text) => largeParser(noCommas(text)),
                "aria-label": `${thing.full ?? thing.name} ${field.label.toLowerCase()}`,
            },
            adjustInput: (raw, delta, current) => {
                const from = read(raw, false) ?? current;
                const by = field.running ? formattedStep(from) : from < FULL_BELOW ? 1 : from / 100;
                return Math.max(field.min, Math.min(field.max ?? Infinity, from + delta * by));
            },
        });
        row.setAttribute("data-change-label", `${thing.full ?? thing.name} · ${field.label}`);
        if (field.hidden) van.derive(() => (row.hidden = field.hidden()));
        return row;
    };
    const switchRow = (thing, { label, path, value, note }) => {
        const write = useWriteStatus();
        return PressSwitch({
            label,
            thing: thing.name,
            note: () => note,
            checked: () => valueOf(path) === value,
            disabled: isOff,
            failed: flipOf(thing, path),
            onFlip: (on) => write.run(() => (on ? pick(path, value) : unpick(path, value))),
        });
    };
    const giftPick = ({ id, gift }) => {
        const write = useWriteStatus();
        const slot = id === "gift-0" ? "Gift slot 1" : "Gift slot 2";
        const failure = failureOf(gift.path);
        // Presses made while one saves wait their turn, and the newest decides.
        const set = async (next) => {
            const inAction = captureGesture();
            failure.val = "";
            const { ok, error } = await write.run(() =>
                inTurn(async () => {
                    const [held, other] = (await Promise.all([gga(gift.path), gga(gift.other)])).map(Number);
                    // The game's two gift slots never hold the same gift, after an Undo either.
                    if (next && other === next) throw new Error("The other slot has it. Pick another.");
                    const undoUnless = held
                        ? [{ path: gift.other, value: held, reason: "The other slot has it." }]
                        : null;
                    if (held !== next) await inAction(() => writeVerified(gift.path, next, { undoUnless }));
                    stateOf(gift.path).val = next;
                })
            );
            failure.val = ok ? "" : error.message;
        };
        return div(
            { class: "bubba-gifts", "data-change-label": slot },
            PressChoices({
                name: slot,
                options: gift.names.map((name, i) => ({
                    id: i + 1,
                    label: name,
                    art: img({ alt: "", src: () => pictureIn(`bubba:Gift${i}`, GIFT, 1) }),
                })),
                picked: () => valueOf(gift.path),
                disabled: (choice) => isOff() || valueOf(gift.other) === choice,
                onPick: set,
                again: true,
            }),
            div(
                { class: "bubba-gifts__none" },
                ActionButton({
                    label: "No gift",
                    disabled: () => isOff() || (!valueOf(gift.path) && write.status.val !== "loading"),
                    onClick: (e) => {
                        e.preventDefault();
                        return set(0);
                    },
                }),
                span({ class: "bubba-gifts__said", role: "status" }, () => failure.val)
            )
        );
    };
    const detail = (id) => {
        const thing = all.get(id);
        const head = (name) =>
            PressHead({
                art: img({ alt: "", src: () => bigArt(thing.picture()) }),
                name,
                lines: thing.lines ?? [],
            });
        return div(
            { class: "press-lines" },
            // A gift slot's name is the gift in it.
            thing.gift ? () => head(thing.name()) : head(thing.full ?? thing.name),
            ...thing.fields.map((field) => numberRow(thing, field)),
            ...(thing.switches ?? []).map((flip) => switchRow(thing, flip)),
            thing.last ? numberRow(thing, thing.last) : null,
            thing.gift ? giftPick(thing) : null
        );
    };

    // ---- Nothing pressed: a whole group, or what the top bar's search shows of it. ----
    const bulk = useWriteStatus();
    const picked = van.state("level");
    const shownOf = (id) => (made.val, lines).filter((line) => line.group === id && shownBySearch(line.thing.tile));
    // A search that shows nothing of the picked group sets the first one it does show.
    const groupNow = () => {
        const own = GROUPS.find(({ id }) => id === picked.val);
        if (!isSearching() || shownOf(own.id).length) return own;
        return GROUPS.find(({ id }) => shownOf(id).length) ?? own;
    };
    const now = () => shownOf(groupNow().id);
    const word = (n) => groupNow().word[n === 1 ? 0 : 1];
    const writeAll = (plan) => {
        const write = () =>
            runBulkSet({
                entries: plan,
                getTargetValue: ({ value }) => value,
                getValueState: ({ line }) => line.valueState,
                getPath: ({ line }) => line.path,
            });
        return inTurn(() => (plan.some(({ line }) => isUpgrade(line.path)) ? clearingTotal(write) : write()));
    };
    const saved = (result, all) => {
        if (result?.ok) for (const { path } of all) failureOf(path).val = "";
    };
    const tray = ToolsTray({
        activeId: picked,
        busy: () => bulk.status.val === "loading",
        toolsLabel: () => trayLabel(now().length, word),
        tools: (_, ask) => {
            const amount = SetAllTool({
                ask,
                bulk,
                lines: now,
                word,
                write: writeAll,
                placeholder: "Same for all",
                disabled: () => isOff() || !now().length,
                onDone: saved,
            });
            // Enter in the field is its button.
            amount.addEventListener("keydown", (e) => {
                if (e.key !== "Enter" || e.target.tagName !== "INPUT") return;
                e.preventDefault();
                amount.querySelector(".account-btn").click();
            });
            const capped = () => now().filter(({ max }) => max !== null);
            return [
                div(
                    { class: "clicker-groups" },
                    PressChoices({
                        name: "Change all of",
                        options: GROUPS.map(({ id, label, picture }) => ({
                            id,
                            label,
                            art: img({
                                alt: "",
                                src: () => pictureIn(picture, CHOICE, /Attribute|Dice/.test(picture) ? 1.5 : 1),
                            }),
                        })),
                        picked: () => groupNow().id,
                        onPick: (id) => (picked.val = id),
                        disabled: (id) => isSearching() && !shownOf(id).length,
                    })
                ),
                span({ class: "press-values__label", "aria-hidden": "true" }, () => groupNow().field),
                amount,
                // Each to its own max; one above it comes down to it.
                ActionButton({
                    label: "Max all",
                    status: bulk.status,
                    disabled: () => isOff() || !capped().some(({ valueState, max }) => Number(valueState.val) !== max),
                    onClick: async (e) => {
                        e.preventDefault();
                        const all = capped();
                        saved(await bulk.run(() => writeAll(all.map((line) => ({ line, value: line.max })))), all);
                    },
                }),
                span({ class: "press-values__line", "data-undo-line": "" }),
            ];
        },
    });
    // A question is about the group it was asked for.
    van.derive(() => {
        void picked.val;
        tray.drop();
    });
    const stackAt = (i) => now()[i * 2]?.thing.picture() ?? now()[i]?.thing.picture();
    const rest = div(
        { class: "bubba-rest" },
        div(
            { class: "press-values press-values--all" },
            div(
                { class: "press-head__art press-stack", "aria-hidden": "true" },
                ...[2, 1, 0].map((i) =>
                    img({
                        alt: "",
                        hidden: () => !stackAt(i),
                        src: () => (stackAt(i) ? bigArt(stackAt(i), stackBox(press)) : NOTHING),
                    })
                )
            ),
            div(
                { class: "press-values__where", hidden: () => Boolean(tray.asking.val) || !groupNow().where },
                () => groupNow().where ?? ""
            ),
            tray.node
        )
    );

    const list = ListPanel({ body: [content] });
    const side = PressSide({ press, list, name: "Bubba", rest, detail });

    load();

    return PersistentAccountListPage({
        rootClass: "tab-container scroll-container press-page",
        title: "Bubba",
        automation: { page: "automation.clickers", tab: "bubba" },
        description: "Bubba's meat, upgrades, charisma, gifts and dice. Reopen Bubba to see it.",
        actions: RefreshButton({ onRefresh: refresh, disabled: () => loading.val || bulk.status.val === "loading" }),
        state: { loading, error },
        loadingText: "Reading Bubba",
        errorTitle: "Couldn't read Bubba",
        initialWrapperClass: "account-list",
        body: div(
            {
                class: () =>
                    joinClasses(
                        "account-list account-list--tabbed press-boxed clicker-page bubba-page",
                        !pictures.val && "no-pictures"
                    ),
            },
            list,
            side
        ),
    });
};

// Its lines, for the menu's search.
const lines = async () => linesOf(await readCList("BubbaUpg"), (upgrade) => [words(upgrade[0]), bubbaLine(upgrade[7])]);

export default definePage({
    id: "account.bubba",
    world: "account",
    system: "Clickers",
    tab: "Bubba",
    description: "Bubba's meat, upgrades, charisma, gifts, dice and smoked meat.",
    keywords: ["Bubba", "Clicker", "Charisma", "Gifts", "Dice", "Smoked Meat", "Spare Coins"],
    lines,
    component: BubbaTab,
});

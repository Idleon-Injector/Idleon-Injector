/**
 * W4 - Laboratory › Chips
 *
 * Data sources:
 *   gga.GetPlayersUsernames     - the characters, in the game's order (11 today; the page takes however many there are)
 *   gga.Lab[1 + c][s]           - the chip in character c's slot s (-1: empty), seven slots each
 *   gga.Lab[15][n]              - how many of chip n the account owns
 *   gga.Lv0[12]                 - the lab level of the character in play; the others' in PlayerDATABASE.h[name].h.Lv0
 *   cList.ChipDesc[n]           - [0] its name, [1] its bonus in the game's words, [9] "1": only once per character,
 *                                 [11] the number the game writes into the bonus
 *
 * As the game's lab screen shows it: a column for each character, its slots from top to bottom, and the chips the
 * account owns under them; on a narrow page each character is a line of slots. A pressed slot has its chip on the right
 * side, with every chip to put in its place; a pressed chip has how many of it there are.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { shownBySearch } from "../../../menu/pageSearch.js";
import { gga, readCList, readGgaEntries } from "../../../services/api.js";
import { captureGesture } from "../../../services/changeLog.js";
import { art, loadArt } from "../../../services/gamePictures.js";
import { toIndexedArray } from "../../../utils/index.js";
import { Icons } from "../../../assets/icons.js";
import { withTooltip } from "../../../components/Tooltip.js";
import { rowSaving, SaveState, saveStateClass, useAutoSave } from "../../../components/views/account/autoSave.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { GamePicture } from "../../../components/views/account/components/GamePicture.js";
import { ItemSlot, widthOf } from "../../../components/views/account/components/ItemSlot.js";
import { PickInPlace } from "../../../components/views/account/components/PickInPlace.js";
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
    PressBlank,
    PressFrame,
    PressLevel,
    PressList,
    PressPart,
    PressRest,
    SetAllLevels,
    useFailures,
} from "../../../components/views/account/components/PressParts.js";
import {
    bonusText,
    cleanName,
    createIndexedStateGetter,
    largeFormatter,
    linesOf,
    oneAtATime,
    toInt,
    unwrapH,
    useWriteStatus,
    writeVerified,
} from "../../../components/views/account/accountShared.js";

const { div, span, wbr } = van.tags;

const EMPTY = -1;
const LAB_LEVEL = 12; // its place in Lv0
// The lab level each slot opens at, as the game's lab screen has them.
const OPENS_AT = [5, 10, 15, 25, 35, 50, 75];
const SLOTS = OPENS_AT.map((_, slot) => slot);
const slotPath = (character, slot) => `Lab[${1 + character}][${slot}]`;
const slotsFrom = (raw) => SLOTS.map((slot) => toInt(toIndexedArray(raw ?? [])[slot] ?? EMPTY, { min: EMPTY }));

// What a chip gives, with its number, as the game writes it. "*Can Only Equip 1 per player*" is said where it matters.
const chipBonus = (def) => bonusText(String(def[1] ?? "").replace(/_*\*[^*]*\*_*/g, " "), def[11] ?? null);

// How the characters lie at the page's own width and height (chips.css, data-fit and data-size): the lab's columns while
// each has COLUMN px, smaller when its slots and the chips under them wouldn't show at once, else a line per character.
// The pictures' sizes are dials set by eye (GamePicture).
const COLUMN = 72;
const LAB = {
    full: { from: 850, box: 56, size: 46, most: 53 },
    mid: { from: 800, box: 52, size: 42, most: 48 },
    small: { from: 0, box: 44, size: 36, most: 41 },
};
const LINES = {
    line: { box: 48, size: 39, most: 45 },
    phone: { box: 40, size: 34, most: 39 },
};
/** The chips the account owns, two lines of eleven where there is room. */
const OWNED = { per: 11, box: [48, 48], atLeast: 92, longWords: true };
const chipWord = (n) => (n === 1 ? "chip" : "chips");
const ownedId = (index) => `chip:${index}`;
const fitOf = (width, columns) => (width >= 720 && width / columns >= COLUMN ? "lab" : width >= 520 ? "line" : "phone");

// A name in a narrow column breaks between its words ("Lumi_", "Cultist", "12"), not in the middle of one that fits.
const nameParts = (name) =>
    name.split(/(?<=_)|(?<=[a-z])(?=[A-Z0-9])/).flatMap((part, i) => (i ? [wbr(), part] : [part]));

const ChipsTab = () => {
    // Slot writes queued or running. An Undo's reload waits for them, so it can't put an older chip back.
    const busy = van.state(0);
    const { loading, error, pending, reload, run } = useAccountLoad({ label: "Lab chips", busy: () => busy.val > 0 });
    // Slot saves write one at a time, in the order asked, each under its own slot's History action (as the 3D Printer).
    const queue = oneAtATime();
    const inTurn = (task) => {
        const inAction = captureGesture();
        busy.val++;
        return queue(() => task(inAction)).finally(() => busy.val--);
    };
    const cannotWrite = () => loading.val || Boolean(error.val) || pending.val;

    const pictures = van.state(true); // whether the game hands its pictures over
    const fit = van.state("lab");
    const size = van.state("full");
    const tight = van.state(false); // columns so narrow that the names in them are a step smaller
    const said = van.state(""); // what a slot said that went with its characters
    let lost = false; // a save was refused as the characters changed
    const bulk = useWriteStatus();
    const press = usePress({ want: (ids) => loadArt("chip", ids), whose: ACCOUNT });
    const failures = useFailures(press);
    const states = new Map();
    const ownedOf = createIndexedStateGetter(0);
    const chipList = van.state([]);
    let chips = new Map();
    let names = [];
    const levels = van.state([]);
    const chipOf = (id) => chips.get(id);
    const nameOf = (id) => chipOf(id)?.name ?? `Chip ${id + 1}`;
    const isLab = () => fit.val === "lab";
    const slotSize = () => (isLab() ? LAB[size.val] : LINES[fit.val]);
    // Unknown (the game has no level for that character): not locked.
    const isLocked = ({ character, slot }) => (levels.val[character] ?? Infinity) < OPENS_AT[slot];
    const opensAt = ({ slot }) => `Opens at lab level ${OPENS_AT[slot]}`;

    const stateOf = (character, slot) => {
        const key = `${character}:${slot}`;
        if (states.has(key)) return states.get(key);
        const state = { key, character, slot, chip: van.state(EMPTY), draft: EMPTY, refused: van.state(false) };
        states.set(key, state);
        state.write = useAutoSave({
            capture: () => state.draft,
            prepare: (next = state.draft) =>
                next === state.chip.val
                    ? { unchanged: true }
                    : { write: () => inTurn((act) => writeSlot(state, next, act)) },
        });
        return state;
    };

    // The character's slots are read again first: it is still that character, and the chips it has now.
    const writeSlot = async (state, next, inAction) => {
        const { character, slot } = state;
        try {
            const [rawNames, rawSlots] = await Promise.all([gga("GetPlayersUsernames"), gga(`Lab[${1 + character}]`)]);
            if (String(toIndexedArray(rawNames)[character]) !== names[character]) {
                lost = true;
                throw new Error("the characters changed");
            }
            const held = slotsFrom(rawSlots);
            SLOTS.forEach((each) => (stateOf(character, each).chip.val = held[each]));
            if (chipOf(next)?.once && held.some((chip, each) => each !== slot && chip === next))
                throw new Error("one per character");
            // Undo keeps to one per character as well.
            const undoUnless = chipOf(held[slot])?.once
                ? SLOTS.filter((each) => each !== slot).map((each) => ({
                      path: slotPath(character, each),
                      value: held[slot],
                      reason: "one per character",
                  }))
                : null;
            if (held[slot] !== next)
                await inAction(() => writeVerified(slotPath(character, slot), next, { undoUnless }));
            state.chip.val = next;
            return next;
        } catch (caughtError) {
            reload(); // the slot shows what the game holds
            throw caughtError;
        }
    };
    const put = (state, chip) => {
        if (cannotWrite()) return;
        state.refused.val = false;
        state.draft = chip;
        return state.write.save();
    };
    // The game takes some chips only once per character.
    const refuses = (state, id) =>
        Boolean(chipOf(id)?.once) &&
        state.chip.val !== id &&
        SLOTS.some((slot) => stateOf(state.character, slot).chip.val === id);

    // ── The characters and their slots ───────────────────────────────────────

    const says = (state) => {
        const id = state.chip.val;
        const chip = id === EMPTY ? "" : [chipOf(id)?.bonus, nameOf(id)].filter(Boolean).join(" · ");
        return [chip, isLocked(state) && opensAt(state)].filter(Boolean).join(" · ") || "Empty";
    };
    // Why its last save failed, once it's closed.
    const failure = ({ write }) => (write.status.val === "error" ? write.reason.val : "");

    // The arrow keys follow the slots as they lie: the lab's run down a column, a line's across. The page's own keys go
    // line by line, and take over under the last slot.
    const onSlotKey = (state) => (e) => {
        const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
        if (!by) return;
        const [across, down] = isLab() ? by : [by[1], by[0]];
        const next = states.get(`${state.character + across}:${state.slot + down}`);
        if (!next && e.key === "ArrowDown") return;
        e.preventDefault();
        e.stopPropagation();
        next?.node.focus();
    };

    const Slot = (state) => {
        const { character, slot } = state;
        state.node = ItemSlot({
            kind: "chip",
            item: () => (state.chip.val === EMPTY ? "" : String(state.chip.val)),
            name: () => nameOf(state.chip.val),
            picture: slotSize,
            state: () => (isLocked(state) ? "closed" : "open"),
            selected: () => press.open.val === state.key,
            props: {
                tabIndex: -1,
                "data-failed": () => String(Boolean(failure(state))),
                "data-search": () => `${names[character]} Slot ${slot + 1} ${says(state)}`,
                "aria-pressed": () => String(press.open.val === state.key),
                "aria-label": () =>
                    [names[character], `Slot ${slot + 1}`, says(state), failure(state)].filter(Boolean).join(", "),
                onkeydown: onSlotKey(state),
                onclick: (e) => {
                    said.val = "";
                    state.refused.val = false;
                    press.toggle(state.key);
                    if (e.detail === 0 && press.open.rawVal === state.key) press.enter?.();
                },
            },
        });
        withTooltip(
            state.node,
            () => [says(state), failure(state)].filter(Boolean).join(" · "),
            "top",
            () => press.open.val !== state.key && (says(state) !== "Empty" || Boolean(failure(state)))
        );
        // The menu's search opens what it found.
        state.node.addEventListener("searchfound", () => press.open.rawVal === state.key || press.toggle(state.key));
        const tile = { node: state.node, picture: "", near: van.state(true) };
        press.tiles.set(state.key, tile);
        press.watch(state.node, tile);
        return state.node;
    };

    const people = div({
        class: "chip-people",
        "data-fit": () => fit.val,
        "data-size": () => size.val,
        "data-tight": () => String(tight.val),
    });
    const Person = (name, character) =>
        div(
            { class: "chip-person", role: "group", "aria-label": name },
            div(
                {
                    class: () => {
                        const { character: at } = states.get(press.open.val) ?? {};
                        return `chip-person__name${at === undefined || at === character ? "" : " is-other"}`;
                    },
                },
                ...nameParts(name)
            ),
            div({ class: "chip-person__slots bare-slots" }, ...SLOTS.map((slot) => Slot(stateOf(character, slot))))
        );
    const SlotNames = () =>
        div(
            { class: "chip-slot-names", "aria-hidden": "true" },
            span(),
            ...SLOTS.map((slot) => span({ class: "chip-slot-name" }, `Slot ${slot + 1}`))
        );

    const OwnedTile = ({ index, name, bonus }) =>
        PressTile({
            press,
            id: ownedId(index),
            name,
            note: () => largeFormatter(ownedOf(index).val),
            picture: String(index),
            art: () => pictureIn(`chip:${index}`, OWNED.box, 1.25),
            search: bonus,
            failed: () => failures.on(ownedId(index)),
            bare: () => !ownedOf(index).val,
        });

    // ── The right side: the pressed slot, or the pressed chip ────────────────

    const SlotView = (state) => {
        const { character, slot } = state;
        const isEmpty = () => state.chip.val === EMPTY;
        const called = `${names[character]} · Slot ${slot + 1}`;
        const pick = PickInPlace({
            name: `${called} chip`,
            label: () => (isEmpty() ? "Empty" : nameOf(state.chip.val)),
            opener: () => (isEmpty() ? "Pick a chip" : "Change chip"),
            openerClass: "account-btn",
            placeholder: "Search chips",
            options: () =>
                chipList.val.map(({ index, name, bonus }) => ({
                    id: String(index),
                    label: name,
                    note: refuses(state, index) ? "One per character" : bonus,
                    art: () => GamePicture({ kind: "chip", name: String(index), shown: pictures, box: 40, size: 30 }),
                })),
            picked: () => String(state.chip.val),
            onPick: (id) => {
                if (refuses(state, Number(id))) return void (state.refused.val = true);
                return put(state, Number(id));
            },
            search: true,
            disabled: cannotWrite,
            startOpen: isEmpty(),
            panelClass: "press-items pick-in-place--pictures",
        });
        // No `write.handlers`: only a pick or Take out saves, never leaving the slot (#613).
        return div(
            { class: "press-lines", "data-change-label": called },
            PressHead({
                art: () =>
                    isEmpty()
                        ? PressBlank(isLocked(state) ? Icons.Lock : Icons.Plus)
                        : BigPicture(press, () => `chip:${state.chip.val}`),
                name: () => (isEmpty() ? "Empty" : nameOf(state.chip.val)),
                lines: [
                    () => (isEmpty() ? "" : (chipOf(state.chip.val)?.bonus ?? "")),
                    () => [called, isLocked(state) && opensAt(state)].filter(Boolean).join(" · "),
                ],
            }),
            div(
                { class: "press-room" },
                div(
                    { class: "press-acts", hidden: pick.isOpen },
                    pick.opener,
                    ActionButton({
                        // A function: the menu's search can't lead to it (page-parts.mjs), it shows only with a slot open.
                        label: () => "Take out",
                        variant: "danger",
                        disabled: () => cannotWrite() || isEmpty(),
                        onClick: (e) => {
                            e.preventDefault();
                            return put(state, EMPTY);
                        },
                    })
                ),
                pick.panel,
                div(
                    {
                        class: () => `press-outcome ${saveStateClass(state.write.status.val, state.write.undo)}`,
                        hidden: pick.isOpen,
                    },
                    SaveState({ ...state.write, className: "save-state--inline" }),
                    span({ role: "status" }, () => (state.refused.val ? "One per character" : ""))
                )
            )
        );
    };
    const detail = (id) => {
        const slot = states.get(id);
        if (slot) return SlotView(slot);
        const chip = chipOf(Number(id.split(":")[1]));
        return PressLevel({
            art: BigPicture(press, id),
            name: chip.name,
            lines: [chip.bonus],
            word: "Owned",
            valueState: ownedOf(chip.index),
            writePath: `Lab[15][${chip.index}]`,
            max: Infinity,
            integerMode: "trunc",
            failure: failures.of(id),
        });
    };

    // ── Nothing pressed: how many of each chip ───────────────────────────────

    const ownedLines = () =>
        chipList.val
            .map(({ index }) => ({
                row: ownedId(index),
                id: ownedId(index),
                valueState: ownedOf(index),
                path: `Lab[15][${index}]`,
                max: null,
            }))
            .filter(({ id }) => shownBySearch(press.tiles.get(id)?.node));
    const rest = PressRest({
        press,
        things: ownedLines,
        word: chipWord,
        picture: ({ id }) => id,
        fieldWord: "Owned",
        busy: () => bulk.status.val === "loading",
        tools: (ask) => [
            SetAllLevels({
                press,
                ask,
                bulk,
                lines: ownedLines,
                word: chipWord,
                isLevel: () => false,
                disabled: () => loading.val || !ownedLines().length,
                onDone: (result, all) => {
                    if (result?.ok) all.forEach(({ id }) => failures.saved(id));
                },
            }),
        ],
    });
    const owned = div();
    const list = PressList({
        line: PressAllLine(press),
        body: div(
            { class: "chip-body" },
            div({ class: "chip-said", role: "status" }, said),
            people,
            PressPart({ title: "Owned" }, owned)
        ),
    });
    const side = PressSide({ press, list, name: "Chip", rest, detail });

    // ── Reading the game ─────────────────────────────────────────────────────

    let identity = "";
    const load = () => {
        // Not while something saves: the read could be the older one.
        // The first read always runs, or the page would wait for one for ever.
        if (names.length && (busy.val || rowSaving())) return;
        return run(async () => {
            const [rawNames, rawLab, rawChips, inPlay, myLevels] = await Promise.all([
                gga("GetPlayersUsernames"),
                gga("Lab"),
                readCList("ChipDesc"),
                gga("UserInfo[0]"),
                gga("Lv0"),
            ]);
            const lab = toIndexedArray(rawLab ?? []);
            const nextNames = toIndexedArray(rawNames ?? []).map(String);
            const saves = await readGgaEntries("PlayerDATABASE.h", nextNames, ["Lv0"]);
            const nextChips = toIndexedArray(rawChips ?? [])
                .map((raw, index) => {
                    const def = toIndexedArray(raw ?? []);
                    const name = cleanName(def[0]);
                    return name && { index, name, bonus: chipBonus(def), once: Number(def[9]) === 1 };
                })
                .filter(Boolean);
            const ids = nextChips.map(({ index }) => String(index));
            await loadArt("chip", ids);
            pictures.val = ids.some((id) => art.get(`chip:${id}`));
            levels.val = nextNames.map((name) => {
                const level = toIndexedArray((name === inPlay ? myLevels : unwrapH(saves?.[name])?.Lv0) ?? [])[
                    LAB_LEVEL
                ];
                return level === undefined ? undefined : toInt(level);
            });
            const nextIdentity = JSON.stringify([nextNames, nextChips]);
            if (nextIdentity !== identity) {
                identity = nextIdentity;
                said.val = lost ? "Not saved, the characters changed" : "";
                lost = false;
                press.close();
                side.forget();
                press.tiles.clear();
                states.clear();
                names = nextNames;
                chips = new Map(nextChips.map((chip) => [chip.index, chip]));
                chipList.val = nextChips;
                // The slots' names and the characters.
                people.style.setProperty("--columns", String(names.length + 1));
                people.replaceChildren(SlotNames(), ...names.map(Person));
                owned.replaceChildren(BoxGrid(OWNED, ...nextChips.map(OwnedTile)));
                measure();
            }
            const ownedNow = toIndexedArray(lab[15] ?? []);
            nextChips.forEach(({ index }) => (ownedOf(index).val = toInt(ownedNow[index], { min: 0 })));
            names.forEach((_, character) =>
                slotsFrom(lab[1 + character]).forEach((chip, slot) => (stateOf(character, slot).chip.val = chip))
            );
        });
    };

    let width = 0;
    const measure = () => {
        if (!width) return;
        fit.val = fitOf(width, names.length + 1);
        // The room under the title, not the list's own height, which follows what's in it.
        const height = root.getBoundingClientRect().bottom - people.getBoundingClientRect().top;
        size.val = Object.keys(LAB).find((key) => height >= LAB[key].from);
        tight.val = width / (names.length + 1) < 100;
    };
    // Only the player's own Refresh takes back what failed.
    const refresh = () => {
        said.val = "";
        failures.clear();
        rest.clear();
        return load();
    };
    const root = PressFrame({
        title: "Chips",
        description: "Every character's chips, and the ones you own.",
        reads: "the chips",
        load: refresh,
        busy: () => busy.val > 0 || rowSaving() || bulk.status.val === "loading",
        state: { loading, error },
        pictures,
        className: "chips-page",
        list,
        side,
    });
    const resized = new ResizeObserver(() => {
        width = people.clientWidth && widthOf(people);
        measure();
    });
    resized.observe(root);
    resized.observe(people);
    load();
    return root;
};

// Its lines, for the menu's search.
const lines = async () => linesOf(await readCList("ChipDesc"), (chip) => [cleanName(chip[0]), chipBonus(chip)]);

export default definePage({
    id: "w4.lab.chips",
    world: 4,
    system: "Laboratory",
    tab: "Chips",
    description: "Lab chip amounts and the chips each character has equipped.",
    keywords: ["Lab", "Chip slots"],
    lines,
    component: ChipsTab,
});

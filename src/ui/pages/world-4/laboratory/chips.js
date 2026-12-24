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
 * account owns under them. Pressing a slot opens it: its line lies over the owned chips' head, and pressing one of them
 * puts that chip in. On a narrow page each character is a line of slots, with the open one's line and the chips to pick
 * right under it.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { searchHits } from "../../../menu/pageSearch.js";
import { gga, readCList, readGgaEntries } from "../../../services/api.js";
import { captureGesture } from "../../../services/changeLog.js";
import { toIndexedArray } from "../../../utils/index.js";
import { hideTooltip, withTooltip } from "../../../components/Tooltip.js";
import { ClampedLevelRow } from "../../../components/views/account/ClampedLevelRow.js";
import { rowSaving, SaveState, saveStateClass, useAutoSave } from "../../../components/views/account/autoSave.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { AccountRow, RowTitles } from "../../../components/views/account/components/AccountRow.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { GamePicture, loadPictures } from "../../../components/views/account/components/GamePicture.js";
import { ItemSlot, scrollerOf, widthOf } from "../../../components/views/account/components/ItemSlot.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import { ListPanel } from "../../../components/views/account/tabShared.js";
import {
    bonusText,
    cleanName,
    createIndexedStateGetter,
    linesOf,
    oneAtATime,
    toInt,
    unwrapH,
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

// How the page lies at its own width and height (chips.css, data-fit and data-size): the lab's columns while each has
// COLUMN px, smaller when its slots and the chips under them wouldn't show at once, else a line per character. The
// pictures' sizes are dials set by eye (GamePicture).
const COLUMN = 72;
const LAB = {
    full: { from: 765, slot: { box: 56, size: 46, most: 53 }, pick: { box: 48, size: 40, most: 46 } },
    mid: { from: 709, slot: { box: 52, size: 42, most: 48 }, pick: { box: 48, size: 40, most: 46 } },
    small: { from: 0, slot: { box: 44, size: 36, most: 41 }, pick: { box: 42, size: 34, most: 39 } },
};
const LINES = {
    line: { slot: { box: 48, size: 39, most: 45 }, pick: { box: 48, size: 38, most: 44 } },
    phone: { slot: { box: 40, size: 34, most: 39 }, pick: { box: 46, size: 36, most: 42 } },
};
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

    const shown = van.state(false); // whether the game hands its pictures over
    const fit = van.state("lab");
    const size = van.state("full");
    const tight = van.state(false); // columns so narrow that the names in them are a step smaller
    const open = van.state(""); // the slot being changed ("3:1"), "" for none
    const refused = van.state(false); // the chip pressed last is one this character already has, and may have only once
    const said = van.state(""); // what a slot said that went with its characters
    let lost = false; // a save was refused as the characters changed
    const states = new Map();
    const ownedOf = createIndexedStateGetter(0);
    let chips = new Map();
    let names = [];
    const levels = van.state([]);
    const chipOf = (id) => chips.get(id);
    const nameOf = (id) => chipOf(id)?.name ?? `Chip ${id + 1}`;
    const openState = () => states.get(open.val) ?? null;
    const isLab = () => fit.val === "lab";
    const sizes = () => (isLab() ? LAB[size.val] : LINES[fit.val]);
    // Unknown (the game has no level for that character): not locked.
    const isLocked = ({ character, slot }) => (levels.val[character] ?? Infinity) < OPENS_AT[slot];
    const opensAt = ({ slot }) => `Opens at lab level ${OPENS_AT[slot]}`;

    const stateOf = (character, slot) => {
        const key = `${character}:${slot}`;
        if (states.has(key)) return states.get(key);
        const state = { key, character, slot, chip: van.state(EMPTY), draft: EMPTY };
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
        refused.val = false;
        state.draft = chip;
        return state.write.save();
    };
    // The game takes some chips only once per character.
    const refuses = (id) => {
        const state = openState();
        if (!state || !chipOf(id)?.once || state.chip.val === id) return false;
        return SLOTS.some((slot) => stateOf(state.character, slot).chip.val === id);
    };

    // ── The characters and their slots ───────────────────────────────────────

    const says = (state) => {
        const id = state.chip.val;
        const chip = id === EMPTY ? "" : [chipOf(id)?.bonus, nameOf(id)].filter(Boolean).join(" · ");
        return [chip, isLocked(state) && opensAt(state)].filter(Boolean).join(" · ") || "Empty";
    };
    // Why its last save failed, once it's closed.
    const failure = ({ write }) => (write.status.val === "error" ? write.reason.val : "");

    // Tab reaches one of a group (the slots, the chips), the one used last; the arrow keys move through the others.
    const roving = () => {
        let stop = null;
        return (node) => {
            if (stop) stop.tabIndex = -1;
            stop = node;
            node.tabIndex = 0;
            return node;
        };
    };
    const moveTab = roving();
    let tabSlot = null;
    const stopAt = (node) => (tabSlot = moveTab(node));
    const onSlotKey = (state) => (e) => {
        const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
        if (!by) return;
        e.preventDefault();
        // The lab's slots run down a column, a line's across.
        const [across, down] = isLab() ? by : [by[1], by[0]];
        states.get(`${state.character + across}:${state.slot + down}`)?.node.focus();
    };
    // Tab needs a slot the page's search shows.
    van.derive(() => {
        const hits = searchHits.val;
        requestAnimationFrame(() => {
            if (!hits || !tabSlot || hits.has(tabSlot)) return;
            const first = [...states.values()].find(({ node }) => hits.has(node));
            if (first) stopAt(first.node);
        });
    });

    const Slot = (state) => {
        const { character, slot } = state;
        state.node = ItemSlot({
            kind: "chip",
            item: () => (state.chip.val === EMPTY ? "" : String(state.chip.val)),
            name: () => nameOf(state.chip.val),
            picture: () => sizes().slot,
            state: () => (isLocked(state) ? "closed" : "open"),
            selected: () => open.val === state.key,
            props: {
                tabIndex: -1,
                "data-failed": () => String(Boolean(failure(state))),
                "data-search": () => `${names[character]} Slot ${slot + 1} ${says(state)}`,
                "aria-expanded": () => String(open.val === state.key),
                "aria-label": () =>
                    [names[character], `Slot ${slot + 1}`, says(state), failure(state)].filter(Boolean).join(", "),
                onclick: (e) => press(state, e),
                onfocus: (e) => stopAt(e.currentTarget),
                onkeydown: onSlotKey(state),
            },
        });
        withTooltip(
            state.node,
            () => [says(state), failure(state)].filter(Boolean).join(" · "),
            "top",
            () => open.val !== state.key && (says(state) !== "Empty" || Boolean(failure(state)))
        );
        return state.node;
    };

    const people = div({ class: "chip-people" });
    const Person = (name, character) =>
        div(
            { class: "chip-person", role: "group", "aria-label": name },
            div(
                {
                    class: () =>
                        `chip-person__name${open.val && openState()?.character !== character ? " is-other" : ""}`,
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

    // ── The chips: owned, and to put in the open slot ────────────────────────

    // Every chip as a slot of its own. `keys`: the arrow keys move through the group it stands in.
    const chipPicks = () => {
        const nodes = [];
        const stop = roving();
        const onkeydown = (e) => {
            const row = nodes.filter(
                (node) => node.getBoundingClientRect().top === nodes[0].getBoundingClientRect().top
            );
            const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -row.length, ArrowDown: row.length }[e.key];
            if (!by) return;
            e.preventDefault();
            nodes[nodes.indexOf(e.currentTarget) + by]?.focus();
        };
        const Pick = (chip, idle = null) => {
            const words = `${chip.bonus} · ${chip.name}`;
            const target = () => (idle && !isLab() ? null : openState());
            const isRefused = () => Boolean(target()) && refuses(chip.index);
            const node = ItemSlot({
                kind: "chip",
                item: () => String(chip.index),
                name: () => chip.name,
                picture: () => sizes().pick,
                selected: () => target()?.chip.val === chip.index,
                props: {
                    tabIndex: -1,
                    "aria-label": () => (isRefused() ? `${words}, one per character` : words),
                    "aria-disabled": () => String(isRefused()),
                    "data-search": words,
                    // History names what it changed: the slot.
                    "data-change-label": () => {
                        const state = target();
                        return state ? `${names[state.character]} · Slot ${state.slot + 1}` : "";
                    },
                    onclick: () => {
                        const state = target();
                        if (!state) return idle?.(node);
                        if (isRefused()) return void (refused.val = true);
                        return put(state, chip.index);
                    },
                    onfocus: (e) => stop(e.currentTarget),
                    onkeydown,
                },
            });
            withTooltip(node, () => (isRefused() ? `${chip.name} · one per character` : words), "top");
            nodes.push(node);
            if (nodes.length === 1) stop(node);
            return node;
        };
        return { Pick, nodes };
    };

    // What the account owns. With no slot open, pressing a chip goes to its amount.
    const ownedTiles = div({ class: "chip-tiles bare-slots" });
    const toAmount = (node) => node.closest(".chip-tile").querySelector("input").focus();
    const OwnedTile = (chip, Pick) =>
        ClampedLevelRow({
            valueState: ownedOf(chip.index),
            writePath: `Lab[15][${chip.index}]`,
            max: Infinity,
            integerMode: "trunc",
            name: chip.name,
            renderInfo: () => [
                Pick(chip, toAmount),
                span({ class: "account-row__name" }, chip.name),
                span({ class: "chip-tile__bonus" }, chip.bonus),
            ],
            rowClass: "chip-tile number-fits number-fits--tile",
        });
    const owned = ListPanel({
        className: "chip-owned",
        setAll: { word: (n) => (n === 1 ? "chip" : "chips"), placeholder: "Amount" },
        toolsLabel: () => "Owned",
        body: ownedTiles,
    });

    // ── The open slot ────────────────────────────────────────────────────────

    const OpenRow = (state) => {
        const { character, slot } = state;
        const isEmpty = () => state.chip.val === EMPTY;
        return AccountRow({
            rowClass: () =>
                `chip-row ${isEmpty() ? "is-empty " : ""}${saveStateClass(state.write.status.val, state.write.undo)}`,
            // No `write.handlers`: only a pick or Take out saves, never leaving the row (#613).
            rowProps: { hidden: () => open.val !== state.key },
            info: [
                GamePicture({
                    kind: "chip",
                    name: () => (isEmpty() ? "" : String(state.chip.val)),
                    shown,
                    ...LAB.full.pick,
                }),
                RowTitles({
                    bonus: () => (isEmpty() ? "Empty" : (chipOf(state.chip.val)?.bonus ?? nameOf(state.chip.val))),
                    name: () =>
                        [
                            names[character],
                            `Slot ${slot + 1}`,
                            !isEmpty() && nameOf(state.chip.val),
                            isLocked(state) && `Locked until lab level ${OPENS_AT[slot]}`,
                        ]
                            .filter(Boolean)
                            .join(" · "),
                }),
            ],
            controls: [
                SaveState(state.write),
                span({ class: "chip-row__hint", role: "status" }, () =>
                    refused.val ? "One per character" : "Pick a chip below"
                ),
                ActionButton({
                    // A function: the menu's search can't lead to it (page-parts.mjs), it shows only with a slot open.
                    label: () => "Take out",
                    variant: "danger",
                    className: "chip-row__out",
                    disabled: () => cannotWrite() || isEmpty(),
                    onClick: (e) => {
                        e.preventDefault();
                        return put(state, EMPTY);
                    },
                }),
            ],
        });
    };
    // The open slot's line, and the chips to pick on a narrow page (the lab's are the owned ones under it). A line is
    // made the first time its slot opens and kept, so its save and Undo stay with it.
    const openRows = div({ class: "chip-open__rows" });
    const morePicks = div({ class: "chip-picks bare-slots", hidden: () => isLab() });
    const opened = div({ class: "chip-open", hidden: () => !open.val }, openRows, morePicks);
    const under = div({ class: "chip-under" }, opened, owned);
    const saidLine = div({ class: "chip-said", role: "status" }, said);
    // Where it lies: over the owned chips' head, or under the open slot's character.
    const placeOpened = () => {
        const top = isLab() ? under : people;
        if (saidLine !== top.firstChild) top.insertBefore(saidLine, top.firstChild);
        const home = isLab() ? under : (people.querySelectorAll(".chip-person")[openState()?.character] ?? under);
        if (opened.parentElement === home) return;
        if (home === under) under.insertBefore(opened, owned);
        else home.append(opened);
    };

    let picksOf = { lab: [], narrow: [] };
    const press = (state, e) => {
        const { key, node } = state;
        const opening = open.val !== key;
        const before = node.getBoundingClientRect().top;
        hideTooltip(node);
        refused.val = false;
        said.val = "";
        if (opening && !state.row) openRows.append((state.row = OpenRow(state)));
        open.val = opening ? key : "";
        placeOpened();
        // It has opened by then.
        setTimeout(() => {
            // A line that closed further up doesn't move this slot out from under the pointer.
            const scroller = scrollerOf(node);
            if (scroller) scroller.scrollTop += node.getBoundingClientRect().top - before;
            if (open.val !== key) return;
            const picks = isLab() ? picksOf.lab : picksOf.narrow;
            if (e.detail === 0)
                (picks.find((pick) => pick.classList.contains("is-open")) ?? picks[0])?.focus({ preventScroll: true });
            requestAnimationFrame(() => (isLab() ? under : opened).scrollIntoView({ block: "nearest" }));
        });
    };
    // Escape closes the slot and goes back to it. On the document, as an Undo that goes away takes the focus with it;
    // in a field it takes back what was typed.
    const onEscape = (e) => {
        if (e.key !== "Escape" || e.defaultPrevented || e.target.tagName === "INPUT" || !root.offsetParent) return;
        // The page's own cheats panel closes on its own Escape.
        if (e.target !== document.body && (!root.contains(e.target) || e.target.closest(".system-cheats"))) return;
        openState().node.focus({ preventScroll: true });
        open.val = "";
    };
    van.derive(() => {
        document.removeEventListener("keydown", onEscape);
        if (open.val) document.addEventListener("keydown", onEscape);
    });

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
            await loadPictures(
                "chip",
                nextChips.map(({ index }) => String(index)),
                shown
            );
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
                open.val = "";
                placeOpened();
                states.clear();
                openRows.replaceChildren();
                names = nextNames;
                chips = new Map(nextChips.map((chip) => [chip.index, chip]));
                // The slots' names and the characters; the owned chips are never wider than eleven a line.
                body.style.setProperty("--columns", String(names.length + 1));
                body.style.setProperty("--tracks", String(Math.max(names.length + 1, 11)));
                people.replaceChildren(SlotNames(), ...names.map(Person));
                const [inLab, inLine] = [chipPicks(), chipPicks()];
                ownedTiles.replaceChildren(...nextChips.map((chip) => OwnedTile(chip, inLab.Pick)));
                morePicks.replaceChildren(...nextChips.map((chip) => inLine.Pick(chip)));
                picksOf = { lab: inLab.nodes, narrow: inLine.nodes };
                const first = states.get("0:0");
                if (first) stopAt(first.node);
                measure();
                if (said.val) requestAnimationFrame(() => saidLine.scrollIntoView({ block: "nearest" }));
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
        const height = root.getBoundingClientRect().bottom - body.getBoundingClientRect().top;
        size.val = Object.keys(LAB).find((key) => height >= LAB[key].from);
        tight.val = width / (names.length + 1) < 100;
        placeOpened();
    };
    const body = div(
        {
            class: "account-list chips",
            "data-fit": () => fit.val,
            "data-size": () => size.val,
            "data-tight": () => String(tight.val),
            "data-open": () => String(Boolean(open.val)),
        },
        people,
        under
    );
    const root = PersistentAccountListPage({
        rootClass: "tab-container scroll-container chips-page",
        title: "Chips",
        description: "Every character's chips, and the ones you own. Press a slot to change it.",
        actions: RefreshButton({
            onRefresh: () => {
                said.val = "";
                return load();
            },
            disabled: () => loading.val || busy.val > 0 || rowSaving(),
        }),
        state: { loading, error },
        loadingText: "Reading the chips",
        errorTitle: "Couldn't read the chips",
        initialWrapperClass: "account-list",
        body,
    });
    const resized = new ResizeObserver(() => {
        width = body.clientWidth && widthOf(body);
        measure();
    });
    resized.observe(root);
    resized.observe(body);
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

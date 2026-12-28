/**
 * Account - Player: Attire Rack (#89, ported from VoidKitten's #3)
 *
 * Two tabs, both of the game's own pictures (PressPage). Outfit bonuses: an outfit whose bonuses are given is clear, the
 * others dim; a pressed one says what it gives, with a switch that gives it as if worn, and with none pressed All on and
 * All off stand there (All off asks). The choice is cheatConfig.wide.attire.outfits ("all" once every outfit is on, so
 * outfits a game update adds count too), saved to config.custom.js and the session on each click, as the Pets page saves
 * its pets. `wide attire` is on, now and at every start (a startup cheat), while any outfit is chosen. As on Pets, the
 * page shows the saved choice even while the cheat is off, and a flip edits that choice.
 *
 * Appearance: the attire each character wears, slot 15 of its first equipment row (EquipmentOrder, EquipmentQuantity
 * and EquipmentMap), on the live copy of the character in play and on its PlayerDATABASE copy. Each change is one
 * saved action Undo can put back. The characters stand in a grid as what they wear (PressPage): a pressed one's attire is
 * picked on the right; with none pressed the same place gives everyone one outfit, asking there before it replaces what
 * they wear. With every change, and after its undo, the injector has the game work out the stats of the character in play
 * again (the `wide attirestats` command); one that failed runs again from here.
 *
 * Reads: readComputed("attire", "status") (the outfits and each character's attire), the config and the cheat states.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import {
    executeCheatAction,
    fetchCheatStates,
    fetchConfig,
    readComputed,
    saveConfigPart,
    startupWith,
} from "../../../services/api.js";
import { currentPlace, reloadPlace } from "../../../services/changeLog.js";
import { art, artReady, loadArt, NOTHING } from "../../../services/gamePictures.js";
import { useSaid } from "../../../components/inPlace.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import {
    buildNodes,
    getOrCreateState,
    itemBonusText,
    oneAtATime,
    resolveValue,
    useWriteStatus,
    writeManyVerified,
} from "../../../components/views/account/accountShared.js";
import { ignoreHeldKey, SaveState, saveStateClass, useAutoSave } from "../../../components/views/account/autoSave.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { classesOf } from "../../../components/views/account/components/CharacterSelector.js";
import {
    failedFlip,
    notSaved,
    paintAt,
    PressAll,
    PressChoices,
    PressGrid,
    PressHead,
    PressSide,
    PressSwitch,
    PressTile,
    tileSwitch,
    usePress,
} from "../../../components/views/account/components/PressPage.js";
import { TabbedList, ToolsTray } from "../../../components/views/account/tabShared.js";
import { offerUndo } from "../../../components/views/account/UndoAllOffer.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import { readCanvas } from "../../../utils/index.js";

const { div, img, span } = van.tags;

// The attire slot, relative to a character's live copy (the top-level keys) or its PlayerDATABASE entry.
const ORDER_PATH = "EquipmentOrder[0][15]";
const QUANTITY_PATH = "EquipmentQuantity[0][15]";
const MAP_PATH = "EquipmentMap[0][15].h";
// The path resolver splits names at dots and brackets, so such a character's entry can't be addressed.
const ADDRESSABLE = /^[^.[\]]+$/;
const NO_ATTIRE = "Blank";
const ATTIRE_CHEAT = "wide attire";
const STATS_CHEAT = "wide attirestats";
/**
 * What goes along with every change of attire: the injector runs it once the attire landed, and again after its Undo.
 * Also for a saved character: it may be the one in play by the time of the Undo.
 */
const WITH_STATS = { cheat: STATS_CHEAT };

const words = (key) => String(key).replace(/_/g, " ");
// What an outfit gives of the four stats, those it gives alike together ("+10 STR, AGI, WIS, LUK"), then the others.
const FOUR = ["STR", "AGI", "WIS", "LUK"];
const statLines = ({ stats }) => {
    const amounts = [...new Set(FOUR.map((key) => stats[key]).filter(Boolean))];
    const others = Object.entries(stats).filter(([key, value]) => value && !FOUR.includes(key));
    return [
        ...amounts.map((amount) => `+${amount} ${FOUR.filter((key) => stats[key] === amount).join(", ")}`),
        ...others.map(([key, value]) => `+${value} ${words(key)}`),
    ];
};

/*
 * What a character wears, as the game draws it (never saved anywhere). An outfit's picture is 72 px of 36 game pixels;
 * no attire is the game's own bare figure, cut out of a class's icon and drawn at the same pixel size.
 */
const GAME_PIXELS = 36;
const FIGURE = "ClassIcons1";
const cellOf = (pic) => {
    const cell = readCanvas(pic.width, pic.height, "cell");
    cell.getContext("2d").drawImage(pic.image, pic.x, 0, pic.width, pic.height, 0, 0, pic.width, pic.height);
    return cell;
};
const figure = (pic) => {
    const cell = cellOf(pic);
    const { data } = cell.getContext("2d").getImageData(0, 0, pic.width, pic.height);
    const [xs, ys] = [[], []];
    for (let i = 3; i < data.length; i += 4) {
        if (data[i] <= 8) continue;
        xs.push(((i - 3) / 4) % pic.width);
        ys.push(Math.floor((i - 3) / 4 / pic.width));
    }
    const [left, top] = [Math.min(...xs), Math.min(...ys)];
    const [width, height] = [Math.max(...xs) - left + 1, Math.max(...ys) - top + 1];
    // The icon is drawn several screen pixels to a game pixel.
    const step = Math.max(1, Math.round(Math.max(width, height) / 34));
    const out = readCanvas(GAME_PIXELS * step, GAME_PIXELS * step, "source");
    const at = [Math.round((out.width - width) / 2), Math.round((out.height - height) / 2)];
    out.getContext("2d").drawImage(cell, left, top, width, height, ...at, width, height);
    return out;
};
/** `item` as worn, as an image URL `size` px wide; NOTHING while it's on its way or without a picture. */
const attireAt = (item, size) => {
    const key = item === NO_ATTIRE ? `page:${FIGURE}` : `item:${item}`;
    const pic = art.get(key);
    if (!pic) return (void artReady.val, NOTHING);
    return paintAt(key, size, size, () => (item === NO_ATTIRE ? figure(pic) : cellOf(pic)));
};
const AttireArt = (item, size) =>
    img({
        alt: "",
        class: () => (resolveValue(item) === NO_ATTIRE ? "is-bare" : ""),
        src: () => attireAt(resolveValue(item), size()),
    });

/** The characters' pictures as big as all of them fit the list's room, up to five times the game's size. */
const fitTiles = ({ width, height }, n) => {
    const most = width > 900 ? 4 : 6;
    for (const size of [180, 144, 126, 108, 90]) {
        const gap = size > 108 ? 14 : 8;
        const columns = Math.max(1, Math.min(most, Math.floor((width + gap) / (Math.max(size + 24, 112) + gap))));
        const lines = Math.ceil(n / columns);
        if (size === 90 || lines * (size + 72 + gap) - gap <= height - 12) return { size, columns, gap };
    }
    return null;
};

/** How big an outfit is in the grid, five to a line, and on the right (`big`: what the right side gives a small picture). */
const outfitTile = ({ narrow, sheet }) => (sheet.val ? 72 : narrow.val ? 108 : 144);
const outfitBig = (big) => GAME_PIXELS * Math.max(3, big - 1);

/** The writes that put `item` in a character's attire slot: its live copy while in play, and its saved copy. */
// Only the copies that don't hold `item` yet: after a write that landed in part, the copy that has it keeps its upgrades
// (an undo may have put them back) and the other one is written.
const slotWrites = (character, item) =>
    [
        character.active && character.item !== item ? "" : null,
        character.saved && character.savedItem !== item ? `PlayerDATABASE.h[${character.name}].h.` : null,
    ]
        .filter((root) => root !== null)
        .flatMap((root) => [
            { path: `${root}${ORDER_PATH}`, value: item, says: { name: "Attire", words: [[NO_ATTIRE, "No attire"]] } },
            { path: `${root}${QUANTITY_PATH}`, value: item === NO_ATTIRE ? 0 : 1, says: { beside: true } },
            // The old attire's upgrades don't belong to the new one.
            { path: `${root}${MAP_PATH}`, value: {}, says: { beside: true } },
        ]);

const changeable = (character) => character.available && ADDRESSABLE.test(character.name);

const AttireRackPage = () => {
    const { loading, error, run: runLoad } = useAccountLoad({ label: "Attire Rack" });
    const choiceWrite = useWriteStatus();
    // The switches' own saves, so their result doesn't light up All on or All off.
    const cardWrite = useWriteStatus();
    const choiceSaving = () => choiceWrite.status.val === "loading" || cardWrite.status.val === "loading";
    const bulkWrite = useWriteStatus();
    const choiceSaid = useSaid();
    const bulkSaid = useSaid();
    const outfits = van.state([]);
    const chosen = van.state(new Set());
    const allChosen = van.state(false);
    const enabled = van.state(false);
    const atStart = van.state(false);
    const current = van.state("");
    // Character name -> { character, item, draft, write }.
    const rowStates = new Map();
    const activeTab = van.state("bonuses");
    const press = usePress();
    // Busy while an outfit choice saves, so assistive technology hears the list is updating.
    const outfitGrid = PressGrid({ className: "attire-outfits", "aria-busy": () => choiceSaving() });
    // Outfit id -> its switch's last failed save, for its picture in the grid.
    const flips = new Map();
    const flipOf = (id) => getOrCreateState(flips, id, null);
    const forgetFlips = () => flips.forEach((failed) => (failed.val = null));
    const classes = van.state({});
    const names = van.state([]);
    const fit = van.derive(() => fitTiles(press.room.val, names.val.length || 1));
    const grid = PressGrid({
        className: "attire-grid",
        style: () => `--columns: ${fit.val.columns}; --tile: ${fit.val.size}px; --tile-gap: ${fit.val.gap}px`,
    });
    // Whether the game hands its pictures over; without them the names stand alone.
    const drawn = van.state(false);

    const busy = () => loading.val || choiceSaving() || bulkWrite.status.val === "loading";
    // Given now: while the cheat is off none is, whatever choice waits for it.
    const isGiven = (id) => enabled.val && chosen.val.has(id);
    const wornNow = () => rowStates.get(current.val)?.item.val;

    // --- Outfit bonuses ---

    // A choice saved since this read began is newer than what it read: the read drops its answer.
    let choiceSaves = 0;
    const inTurn = oneAtATime();
    // The outfits a config gives: "all", or the known ids of its comma-separated list.
    const chosenIn = (config) => {
        const saved = config?.cheatConfig?.wide?.attire?.outfits ?? "all";
        const ids = outfits.val.map(({ id }) => id);
        if (saved === "all") return new Set(ids);
        return new Set(
            String(saved)
                .split(",")
                .map((id) => id.trim())
                .filter((id) => ids.includes(id))
        );
    };
    // Of two reads with no save between them (the read after a failed save, then a Refresh), the newer one wins.
    let choiceReads = 0;
    let shownChoice = 0;
    const readChoice = async (read = fetchConfig()) => {
        const saves = choiceSaves;
        const mine = ++choiceReads;
        const [config, cheatStates] = await Promise.all([read, fetchCheatStates()]);
        if (saves !== choiceSaves || mine < shownChoice) return;
        shownChoice = mine;
        enabled.val = Boolean(cheatStates?.data?.wide?.attire);
        atStart.val = (config?.startupCheats ?? []).includes(ATTIRE_CHEAT);
        allChosen.val = (config?.cheatConfig?.wide?.attire?.outfits ?? "all") === "all";
        chosen.val = chosenIn(config);
    };

    // `plan(config)`: what to save, { value, atStart, on }: the choice, whether it's on at start, and the cheat now. From
    // the config as it is in the save's turn, so a choice saved from Raw settings meanwhile isn't overwritten. `write`:
    // the status it runs under (the cards have their own). One runs at a time, its cheat switch and read-back included:
    // an older flip's late answer can't turn the cheat back or put its older choice on the cards after a newer one.
    // Answers what `run` does; with `failed`, that gets the failure instead, and the button and tray say nothing.
    const saveChoice = (plan, write, failed = null) =>
        inTurn(() =>
            write.run(async () => {
                choiceSaid.clear();
                try {
                    await readChoice();
                    let saved;
                    const { result, config } = await saveConfigPart((now) => {
                        saved = plan(now);
                        return {
                            cheatConfig: { wide: { attire: { outfits: saved.value } } },
                            startupCheats: startupWith(now.startupCheats, ATTIRE_CHEAT, saved.atStart),
                        };
                    });
                    if (result.message.includes("kept its old settings")) throw new Error(result.message);
                    await executeCheatAction(ATTIRE_CHEAT, saved.on);
                    choiceSaves++;
                    await readChoice(config);
                } catch (caught) {
                    // Part of it may have landed (the session took the choice): the cards show what is saved now, and a
                    // read started before it (a reload) is older than this one. A switch says why it failed for as long
                    // as the game holds what it holds then, so it's read before the switch hears of it.
                    choiceSaves++;
                    await readChoice().catch(() => {});
                    if (!failed) throw caught;
                    failed(caught);
                    return { cancelled: true };
                }
            })
        );
    const choiceNow = (now) => ({
        value: now.cheatConfig?.wide?.attire?.outfits ?? "all",
        atStart: (now.startupCheats ?? []).includes(ATTIRE_CHEAT),
        on: enabled.rawVal,
    });
    // `next(chosen)`: the outfits to give, from the saved ones. Chosen outfits also turn the cheat on at every start;
    // none takes it off that list.
    const choose = (next) => (now) => {
        const ids = outfits.val.map(({ id }) => id);
        const wanted = next(chosenIn(now));
        const all = ids.length && ids.every((id) => wanted.has(id));
        const value = all ? "all" : ids.filter((id) => wanted.has(id)).join(",");
        return { value, atStart: value !== "", on: value !== "" };
    };
    // All on and All off: every outfit at once, with an Undo beside the button (`from`). A failure is said on the line
    // over them (Refresh takes it back), so the tray and the button say none.
    const chooseAll = async (next, from) => {
        let was;
        let set;
        let refused = null;
        await saveChoice(
            (now) => {
                was = choiceNow(now);
                return (set = choose(next)(now));
            },
            choiceWrite,
            (caught) => (refused = caught)
        );
        if (refused) return choiceSaid.say("failed", refused.message);
        // Every one is saved, whatever its own last flip said.
        forgetFlips();
        offerUndo(from, async () => {
            let kept = null;
            await saveChoice(
                (now) => {
                    const held = choiceNow(now);
                    if (Object.keys(set).some((key) => held[key] !== set[key])) throw new Error("changed since");
                    return was;
                },
                cardWrite,
                (caught) => (kept = caught)
            );
            if (kept) throw kept;
        });
    };

    // All off takes every bonus away, now and at start, so it asks in the tray first.
    const clearChoice = (from, ask) => {
        choiceSaid.clear();
        const n = chosen.val.size;
        return ask({
            question: !enabled.val
                ? "Stop giving outfit bonuses at start?"
                : n === outfits.val.length
                  ? "Stop giving every outfit bonus, now and at start?"
                  : `Stop giving ${n} outfit bonus${n === 1 ? "" : "es"}, now and at start?`,
            confirmLabel: n === 1 ? "Turn it off" : "Turn them off",
            from,
            lowers: () => [...chosen.val],
            again: () => clearChoice(from, ask),
            onConfirm: () => chooseAll(() => new Set(), from),
        });
    };

    // A switch's flip: on gives the outfit's bonus, off stops it, from the choice as it is saved when the save runs. While
    // none is given it joins the choice that waits, and all of it is given: nothing chosen before is lost.
    const flipOutfit = (id, on) =>
        saveChoice(
            (now) =>
                enabled.rawVal || on
                    ? choose((given) => {
                          if (on) given.add(id);
                          else given.delete(id);
                          return given;
                      })(now)
                    : choiceNow(now),
            cardWrite
        );
    /** Gives the choice that waits, now and at start. Why it couldn't stands on the line of the outfit it was pressed on. */
    const turnOn = async (id) => {
        let refused = null;
        await saveChoice(
            (now) => ({ ...choiceNow(now), atStart: true, on: true }),
            choiceWrite,
            (caught) => {
                refused = caught;
            }
        );
        if (refused) flipOf(id).val = { reason: refused.message, on: isGiven(id) };
        else forgetFlips();
    };
    const waiting = () => {
        const ids = [...chosen.val];
        if (ids.length === outfits.val.length) return `all ${ids.length}`;
        return ids.length === 1 ? outfits.val.find(({ id }) => id === ids[0]).name : `the ${ids.length} chosen`;
    };

    /** Whether an outfit gives its bonuses: its picture's circle, and its switch on the right. */
    const switchOf = ({ id, name }) => ({
        thing: name,
        checked: () => isGiven(id),
        disabled: () => loading.val,
        failed: flipOf(id),
        onFlip: (on) => flipOutfit(id, on),
    });

    // An outfit in the grid: the first thing it gives under its name.
    const renderOutfit = (outfit) => {
        const gives = [...outfit.bonuses.map(itemBonusText), ...statLines(outfit)];
        return PressTile({
            press,
            id: outfit.id,
            name: outfit.name,
            // Given is clear and not given dim, which only a screen reader needs in words, or a page without pictures.
            note: () =>
                span(
                    span({ class: "attire-outfit__on" }, isGiven(outfit.id) ? "On" : "Off", gives.length ? " · " : ""),
                    gives[0] ?? ""
                ),
            art: () => attireAt(outfit.id, outfitTile(press)),
            search: gives.join(" "),
            failed: () =>
                notSaved(failedFlip(flipOf(outfit.id), isGiven(outfit.id)), enabled.val ? "Not saved" : "Not given"),
            bare: () => !isGiven(outfit.id),
            // While none is given and others wait, one press would give them all: Turn on, on the right, says so.
            ...tileSwitch({
                ...switchOf(outfit),
                shut: () => !enabled.val && [...chosen.val].some((id) => id !== outfit.id),
            }),
        });
    };

    // A pressed one: its bonuses, then its stats, and a switch that gives them as if worn.
    const outfitDetail = (outfit) => {
        // Off, with a choice that waits: said here, with the way back beside it (as on the Ballot).
        const paused = () => !enabled.val && chosen.val.size > 0 && wornNow() !== outfit.id;
        const turn = ActionButton({
            label: "Turn on",
            status: choiceWrite.status,
            disabled: () => busy(),
            buttonProps: { hidden: () => !paused(), onkeydown: ignoreHeldKey },
            onClick: async (e) => {
                e.preventDefault();
                await turnOn(outfit.id);
                // The button goes with what it was for: the keys stay on the line.
                if (!paused() && [turn, document.body].includes(document.activeElement))
                    turn.closest(".press-switch").querySelector("input").focus({ preventScroll: true });
            },
        });
        return div(
            { class: "press-lines attire-outfit" },
            PressHead({
                art: AttireArt(outfit.id, () => outfitBig(press.sizes.val.big)),
                name: outfit.name,
                lines: [
                    ...outfit.bonuses.map((bonus) => span({ class: "attire-outfit__bonus" }, itemBonusText(bonus))),
                    ...statLines(outfit),
                ],
            }),
            PressSwitch({
                ...switchOf(outfit),
                label: "Give its bonuses",
                note: () => {
                    // Worn, the game gives its bonuses itself, whatever the menu does.
                    if (wornNow() === outfit.id) return `${current.val} wears it now.`;
                    if (paused()) return `No outfit is given. Turn on gives ${waiting()}.`;
                    return "As if worn. Not in dungeons.";
                },
                action: turn,
            })
        );
    };

    // None pressed: all of them. How many bonuses are on, or that the cheat giving them is off, or why a change failed.
    const choiceLine = () => {
        if (choiceSaid.said.val) return choiceSaid.said.val.text;
        if (!enabled.val || !chosen.val.size) return "None is given";
        return allChosen.val ? `${chosen.val.size} on, new ones too` : `${chosen.val.size} on`;
    };
    // All on only gives, so it runs on one press; All off takes them away, so it asks.
    const outfitTray = ToolsTray({
        activeId: van.state(""),
        busy,
        toolsLabel: () => `All ${outfits.val.length} outfit${outfits.val.length === 1 ? "" : "s"}`,
        tools: (_, ask) => [
            ActionButton({
                label: "All on",
                status: choiceWrite.status,
                disabled: () => busy() || !outfits.val.length || (allChosen.val && enabled.val),
                onClick: (e) => {
                    e.preventDefault();
                    return chooseAll(() => new Set(outfits.val.map(({ id }) => id)), e.currentTarget);
                },
            }),
            ActionButton({
                label: "All off",
                variant: "danger",
                status: choiceWrite.status,
                disabled: () => busy() || (!enabled.val && !atStart.val),
                onClick: (e) => {
                    e.preventDefault();
                    clearChoice(e.currentTarget, ask);
                },
            }),
        ],
    });
    const allOutfits = div(
        {
            class: "press-values press-values--all press-pair attire-all-outfits",
            hidden: () => activeTab.val !== "bonuses",
        },
        div(
            { class: "press-head__art press-stack", "aria-hidden": "true" },
            ...[2, 1, 0].map((i) =>
                img({
                    alt: "",
                    hidden: () => !outfits.val[i],
                    src: () =>
                        outfits.val[i] ? attireAt(outfits.val[i].id, 0.8 * GAME_PIXELS * press.sizes.val.big) : NOTHING,
                })
            )
        ),
        div(
            {
                class: () => `press-values__where${choiceSaid.said.val ? " is-said" : ""}`,
                hidden: () => Boolean(outfitTray.asking.val),
            },
            choiceLine
        ),
        outfitTray.node
    );

    // --- Appearance ---

    // The game holds `item` now: the shown pick goes along, unless it's one of the player's own not saved yet. Leaving a
    // character saves a pick that differs, so one left behind here would write the old outfit back.
    const nowWears = (state, item) => {
        if (state.draft.val === state.item.val) state.draft.val = item;
        state.item.val = item;
    };

    // Shows what the game holds. A pick still saving keeps its draft.
    let listed = "";
    const show = (status) => {
        current.val = status.current;
        outfits.val = status.outfits;
        for (const character of status.characters) {
            if (!rowStates.has(character.name)) {
                const state = {
                    character: van.state(character),
                    item: van.state(character.item),
                    draft: van.state(character.item),
                };
                state.write = useAutoSave({
                    // A stat update owed for the character in play is a change still to save (it shows the pick).
                    // A failed pick whose other copy still lacks it is also one (the live copy took it, the
                    // saved one didn't). ponytail: only after a failure, so a saved copy the game hasn't caught up
                    // with yet isn't written each time the player leaves the field.
                    prepare: () =>
                        state.draft.val === state.item.val &&
                        !(owed.has(character.name) && state.character.val.active) &&
                        !(state.write.status.val === "error" && slotWrites(state.character.val, state.draft.val).length)
                            ? { unchanged: true }
                            : { write: () => wear(character.name, state.draft.val) },
                    revert: () => (state.draft.val = state.item.val),
                });
                rowStates.set(character.name, state);
            }
            const state = rowStates.get(character.name);
            nowWears(state, character.item);
            state.character.val = character;
        }
        for (const name of rowStates.keys())
            if (!status.characters.some((character) => character.name === name)) rowStates.delete(name);
        const ids = status.outfits.map(({ id }) => id);
        const roster = status.characters.map(({ name }) => name);
        const now = JSON.stringify([roster, ids]);
        if (now !== listed) {
            listed = now;
            // What the right side keeps is about the characters and outfits there were.
            side.forget();
            everyone.replaceChildren(...buildNodes(everyoneChoices));
            if (![...roster, ...ids].includes(press.open.rawVal)) press.close();
            outfitGrid.replaceChildren(...status.outfits.map(renderOutfit));
            grid.replaceChildren(...roster.map(renderCharacter));
        }
        names.val = roster;
    };

    // Two row saves can read at once: a read that answers after a newer one was shown is older, so it isn't shown.
    let statusReads = 0;
    let shownRead = 0;
    const readStatus = async (beforeShown = null) => {
        const mine = ++statusReads;
        const status = await readComputed("attire", "status");
        if (!status || !Array.isArray(status.outfits)) throw new Error("The game didn't send its outfits");
        await beforeShown?.(status);
        if (mine > shownRead) {
            shownRead = mine;
            show(status);
        }
        return status;
    };

    // Characters whose attire changed while in play and whose stat update is still to run: it failed, or it runs now,
    // or their write failed after it may have landed. Each one's update runs again from its row, from Give everyone or
    // from Refresh, while it is in play.
    const owed = new Set();
    // Each owed update, and each write that owes one, is newer than the last for its character: an older update that
    // answers late neither clears a newer debt nor says its own failure once a newer update worked.
    let statsRuns = 0;
    const latestRun = new Map();
    const owe = (name, run = ++statsRuns) => {
        owed.add(name);
        latestRun.set(name, run);
        return run;
    };
    // The line a refused stat update left above the rows (after an undo or Give everyone), with the character it was
    // for; it goes once that character's update runs, as does the reason in its row (another failure there, such as a
    // refused undo, stays).
    const owedLine = van.state(null);
    const sayOwed = (name, caught) => {
        bulkSaid.say("failed", caught.message);
        owedLine.val = { name, said: bulkSaid.said.val, why: caught.message };
    };
    // The update goes along with a change (WITH_STATS), so a lost connection doesn't stop it: `ran` is that change's run
    // and how its update went (`after`). Without it the update runs from here.
    const updateStats = async (name, ran) => {
        if (ran && ran.run < (latestRun.get(name) ?? 0)) return;
        const wasOwed = owed.has(name);
        const run = owe(name, ran?.run);
        try {
            if (!ran?.after) await executeCheatAction(STATS_CHEAT);
            else if (!ran.after.ok) throw new Error(ran.after.error);
        } catch (caught) {
            // A newer update that worked already cleared the debt: this failure is no longer true.
            if (owed.has(name)) throw caught;
            return;
        }
        if (latestRun.get(name) !== run) return;
        owed.delete(name);
        if (owedLine.val?.name === name) {
            if (bulkSaid.said.val === owedLine.val.said) bulkSaid.clear();
            owedLine.val = null;
        }
        const state = rowStates.get(name);
        if (wasOwed && state?.write.status.val === "error" && !slotWrites(state.character.val, state.draft.val).length)
            state.write.cancel();
    };

    // After attire changed: the game works out the stats of the character in play again when that one changed.
    // The game is read again however it ends, so the row and the worn badge show what landed; a read that fails after
    // a change that worked is said, as the page may still show the old attire.
    const afterChange = async (changed, ran) => {
        let failed = null;
        try {
            const inPlay = changed.find((character) => character.active);
            if (inPlay) await updateStats(inPlay.name, ran);
        } catch (caught) {
            failed = caught;
        }
        try {
            await readStatus();
        } catch (caught) {
            failed ??= new Error(`saved, but the page couldn't read the game again: ${caught.message}`);
        }
        if (failed) throw failed;
    };

    // One character's pick, saved at once. Returns { cancelled: true } when the game already has it and no stat
    // update is owed. Only the copies that lack the pick are written, under the character in play when they were
    // planned (#109): the game writes nothing if another one is in play by then, and the refusal says who is.
    const wear = async (name, item) => {
        const status = await readStatus();
        const character = status.characters.find((entry) => entry.name === name);
        if (!character || !changeable(character)) throw new Error("can't change this character here");
        const writes = slotWrites(character, item);
        if (!writes.length) {
            if (!(character.active && owed.has(name))) return { cancelled: true };
            return updateStats(name);
        }
        // A write that failed may have landed in part: the stat update is owed, and the row shows what the game holds.
        const run = ++statsRuns;
        const { after } = await writeManyVerified(writes, {
            character: status.current,
            after: WITH_STATS,
        }).catch(async (caught) => {
            if (character.active) owe(name);
            await readStatus().catch(() => {});
            throw caught;
        });
        // The game holds it now, whatever the stat update or the next read says. A newer pick made meanwhile stays.
        rowStates.get(name).item.val = item;
        await afterChange([character], { run, after });
    };

    // The attire a pick can give: none, or an outfit the game lists.
    const attireChoices = () => [
        { id: NO_ATTIRE, label: "No attire" },
        ...outfits.val.map((outfit) => ({ id: outfit.id, label: outfit.name })),
    ];
    const attirePicks = () =>
        attireChoices().map(({ id, label }) => ({
            id,
            label,
            art: AttireArt(id, () => GAME_PIXELS * press.sizes.val.choice),
        }));
    // Attire the outfit list doesn't know (EquipmentGown0, say) is an unlisted outfit, and can't be picked again.
    const attireName = (item) =>
        item === NO_ATTIRE
            ? "No attire"
            : (outfits.val.find((outfit) => outfit.id === item)?.name ?? "Unlisted outfit");

    // A character in the grid: what it wears, its name, and the attire's name with "In play" for the one in play.
    const renderCharacter = (name) => {
        const state = rowStates.get(name);
        return PressTile({
            press,
            id: name,
            name,
            // In play stands on a line of its own where the attire's name would push it out.
            note: () =>
                [attireName(state.draft.val), state.character.val.active && "In play"]
                    .filter(Boolean)
                    .join(fit.val.size < 180 ? "\n" : " · "),
            art: () => attireAt(state.draft.val, fit.val.size),
            bare: () => state.draft.val === NO_ATTIRE,
            // An attire that landed with only its stats owed is worn: that's another failure.
            failed: () => {
                const wrong = state.write.status.val === "error";
                if (wrong && state.draft.val !== state.item.val) return notSaved(state.write.reason.val);
                return owedLine.val?.name === name || (wrong && owed.has(name)) ? "Stats not updated" : "";
            },
        });
    };

    // A pressed character: its class and attire, and the outfits to pick from. A pick saves at once.
    const characterDetail = (name) => {
        const state = rowStates.get(name);
        const wears = () =>
            [
                attireName(state.draft.val),
                !state.character.val.available
                    ? "No attire slot to change"
                    : !changeable(state.character.val)
                      ? "This name can't be changed from here"
                      : null,
            ]
                .filter(Boolean)
                .join(" · ");
        return div(
            {
                class: () => `attire-values ${saveStateClass(state.write.status.val, state.write.undo)}`,
                ...state.write.handlers,
                "data-change-label": `${name} attire`,
            },
            PressHead({
                art: AttireArt(state.draft, () => GAME_PIXELS * press.sizes.val.big),
                name,
                lines: [() => classes.val[name] ?? "", wears],
            }),
            div(
                { class: "attire-values__line" },
                // An undo's or Give everyone's stat update that failed, here too while this character is open.
                span(
                    {
                        class: "attire-values__owed",
                        hidden: () =>
                            owedLine.val?.name !== name || ["loading", "error"].includes(state.write.status.val),
                    },
                    () => owedLine.val?.why ?? ""
                ),
                SaveState(state.write)
            ),
            PressChoices({
                name: `Attire for ${name}`,
                options: attirePicks(),
                picked: () => state.draft.val,
                onPick: (id) => {
                    state.draft.val = id;
                    void state.write.save();
                },
                again: true,
                disabled: () => !changeable(state.character.val),
            })
        );
    };

    // Everyone has `item`, the ones who wore it before too: a pick of their own that didn't save is over, or leaving
    // that character would still write it.
    const everyoneWears = (characters, item) => {
        for (const { name } of characters.filter(changeable)) {
            const state = rowStates.get(name);
            if (state.write.status.val === "error" && state.draft.val !== state.item.val) state.write.cancel();
            nowWears(state, item);
        }
    };

    // Everyone gets one outfit: picked in the tray, then asked about there, since it replaces what they wear.
    const askGiveEveryone = async (item, ask, from) => {
        if (busy()) return;
        bulkSaid.clear();
        let targets;
        let inPlay;
        try {
            const { characters, current } = await readStatus();
            inPlay = current;
            targets = characters.filter((character) => changeable(character) && slotWrites(character, item).length);
            if (!targets.length) everyoneWears(characters, item);
        } catch (caught) {
            bulkSaid.say("failed", caught.message);
            return;
        }
        if (!targets.length) {
            if (owed.has(inPlay))
                return bulkWrite.run(() => updateStats(inPlay), { onError: (caught) => sayOwed(inPlay, caught) });
            bulkSaid.say("refused", `Everyone already wears ${attireName(item)}.`);
            return;
        }
        const names = () => targets.map((character) => character.name);
        const n = targets.length;
        ask({
            question: `Give ${n} character${n === 1 ? "" : "s"} ${attireName(item)}? What they wear now isn't stored.`,
            confirmLabel: n === 1 ? "Give it" : "Give them",
            from,
            lowers: names,
            again: () => askGiveEveryone(item, ask, from),
            onConfirm: () => giveEveryone(item, names(), inPlay, () => askGiveEveryone(item, ask, from)),
        });
    };

    // Its failure is said on the tray's line by its own words (bulkSaid), which go once an owed stat update runs (a
    // Refresh, a pick), so it isn't left as the tray tool's failure, which only its next try would clear.
    // The attire is read again on the answer: a character given the outfit meanwhile is left alone, and one more to
    // change than the question named, another character in play, or no one left to change goes back to the question.
    const giveEveryone = async (item, asked, inPlay, askAgain) => {
        let wrote = false;
        let again = false;
        const result = await bulkWrite.run(async () => {
            try {
                const { characters, current } = await readStatus();
                const targets = characters.filter(
                    (character) => changeable(character) && slotWrites(character, item).length
                );
                if (
                    current !== inPlay ||
                    !targets.length ||
                    targets.some((character) => !asked.includes(character.name))
                ) {
                    again = true;
                    return { cancelled: true };
                }
                const run = ++statsRuns;
                const { after } = await writeManyVerified(
                    targets.flatMap((character) => slotWrites(character, item)),
                    { character: inPlay, after: WITH_STATS }
                ).catch((caught) => {
                    if (targets.some((character) => character.active)) owe(inPlay);
                    throw caught;
                });
                wrote = true;
                everyoneWears(characters, item);
                await afterChange(targets, { run, after });
            } catch (caught) {
                // Everyone has the outfit and only the stat update failed: the line goes once one runs.
                if (wrote && owed.has(inPlay)) sayOwed(inPlay, caught);
                else bulkSaid.say("failed", caught.message);
                void readStatus().catch(() => {});
                return { cancelled: true };
            }
        });
        // Asked once the write status is free again (the question's tool is busy while it runs).
        if (again) await askAgain();
        return result;
    };

    // Nothing pressed: "Give everyone", the outfits to pick from; the one everyone wears is the picked one.
    const everyone = div({ class: "attire-everyone", "data-change-label": "Everyone's attire" });
    let askEveryone = null;
    const worn = () => {
        const items = names.val.map((name) => rowStates.get(name)?.item.val);
        return new Set(items).size === 1 ? items[0] : null;
    };
    const everyoneChoices = () =>
        PressChoices({
            name: "Give everyone",
            className: "is-for-all",
            options: attirePicks(),
            picked: worn,
            onPick: (id, from) => void askGiveEveryone(id, askEveryone, from),
            again: true,
            disabled: busy,
        });
    const tray = ToolsTray({
        activeId: van.state(""),
        busy,
        toolsLabel: () => `All ${names.val.length} character${names.val.length === 1 ? "" : "s"}`,
        tools: (activeId, ask) => {
            askEveryone = ask;
            return [div({ class: "attire-values__line", "data-undo-line": "" }), everyone];
        },
    });
    const everyoneRest = div(
        { class: "press-values--all attire-values", hidden: () => activeTab.val !== "appearance" },
        div(
            { class: "press-head__art press-stack", "aria-hidden": "true" },
            ...[2, 1, 0].map((i) =>
                img({
                    alt: "",
                    hidden: () => !names.val[i],
                    src: () =>
                        names.val[i]
                            ? attireAt(rowStates.get(names.val[i]).draft.val, 0.8 * GAME_PIXELS * press.sizes.val.big)
                            : NOTHING,
                })
            )
        ),
        div(
            {
                class: () => `press-values__where${bulkSaid.said.val ? " is-said" : ""}`,
                hidden: () => Boolean(tray.asking.val),
            },
            () => bulkSaid.said.val?.text ?? "Give everyone"
        ),
        tray.node
    );

    // An undo of a change made here (from its row, Undo all or History) puts old attire back, and the injector has the
    // stats of the character in play worked out again: how that went is said here.
    const place = currentPlace();
    let undone = reloadPlace.rawVal;
    van.derive(() => {
        const target = reloadPlace.val;
        if (!target || target === undone) return;
        undone = target;
        if (target.unsure || target.view !== place.view || target.page !== place.page) return;
        // The character the update runs for owes it, though another may be in play by the time it fails.
        const name = current.rawVal;
        const { after } = target;
        void updateStats(name, after && { run: ++statsRuns, after }).catch((caught) =>
            sayOwed(name, new Error(`Undone, but the stats weren't worked out again: ${caught.message}`))
        );
    });

    // Refresh also runs the stat update the character in play still owes (Refresh is where a player tries again).
    const load = () =>
        runLoad(async () => {
            const { current: inPlay } = await readStatus(({ outfits, characters }) =>
                Promise.all([
                    loadArt("page", [FIGURE]),
                    loadArt("item", [
                        ...new Set(
                            [...outfits.map(({ id }) => id), ...characters.map(({ item }) => item)].filter(
                                (item) => item !== NO_ATTIRE
                            )
                        ),
                    ]),
                ]).then(() => (drawn.val = outfits.some(({ id }) => art.get(`item:${id}`))))
            );
            // A class is only a reminder under the name; without it the names still pick.
            void classesOf(names.val).then(
                (read) => (classes.val = read),
                () => {}
            );
            if (owed.has(inPlay)) await updateStats(inPlay).catch(() => {});
            await readChoice();
        });
    const list = TabbedList({
        name: "Attire Rack",
        page: "account.attire-rack",
        activeId: activeTab,
        busy,
        onTab: press.close,
        tabs: [
            {
                id: "bonuses",
                label: "Outfit bonuses",
                content: [
                    div(
                        { class: "press-line", hidden: () => !press.sheet.val },
                        // The right side says it beside the outfits; a sheet covers them, so here it says so too.
                        div({ class: "attire-all__on" }, () => choiceLine()),
                        PressAll(press)
                    ),
                    outfitGrid,
                ],
            },
            {
                id: "appearance",
                label: "Appearance",
                content: [
                    div({ class: "press-line", hidden: () => !press.sheet.val }, PressAll(press, "Give everyone")),
                    grid,
                ],
            },
        ],
    });
    const side = PressSide({
        press,
        list,
        name: () => (activeTab.val === "bonuses" ? "Outfit" : "Character"),
        rest: div(allOutfits, everyoneRest),
        detail: (id) => {
            const outfit = outfits.val.find((entry) => entry.id === id);
            return outfit ? outfitDetail(outfit) : characterDetail(id);
        },
    });
    load();
    // Only the player's own Refresh takes back what failed: a refused undo reads the page too, and its reason stays.
    const refresh = () => {
        forgetFlips();
        choiceSaid.clear();
        return load();
    };

    return PersistentAccountListPage({
        rootClass: "tab-container scroll-container press-page",
        title: "Attire Rack",
        description: "Outfit bonuses as if worn, and the attire each character wears. No bonus in dungeons.",
        actions: RefreshButton({ onRefresh: refresh, disabled: busy }),
        state: { loading, error },
        loadingText: "Reading the attire rack",
        errorTitle: "Couldn't read the attire rack",
        initialWrapperClass: "account-list",
        body: div(
            {
                class: () => `account-list account-list--tabbed attire-page${drawn.val ? "" : " no-pictures"}`,
            },
            list,
            side
        ),
    });
};

export default definePage({
    id: "account.attire-rack",
    world: "account",
    system: "Player",
    tab: "Attire Rack",
    description: "Outfit bonuses from every outfit, and the attire each character wears.",
    keywords: ["Attire Rack", "Character appearance", "Outfit bonuses", "Outfits", "wide attire"],
    component: AttireRackPage,
});

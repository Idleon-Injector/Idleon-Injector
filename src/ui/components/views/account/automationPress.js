/**
 * The one way every automation page looks (Automation › ...): the things it can buy or do as pictures on the left, in
 * colour while they are switched on, with the level and where it stops under the name. A pressed one shows on the right
 * (PressPage.js): its own switch, its stop-at, "Save for it" and what it pays with. With none pressed the same place has
 * the automation's own switch and what it is doing, its settings, what changes all of its things, and what it did last.
 * "Choose" there makes every tile a switch until "Done" (usePress' `choosing`): ten things are ten clicks, none opens.
 * Where the right side is a sheet the automation's switch stands over the list instead, so it is always in sight.
 *
 * Only how it looks is here: what an automation buys, saves and skips is automation.js' and the game side's.
 *
 *     const page = useAutomationPress();
 *     const grid = page.group("vault");                          // a grid of its things; its `ids` are the shown ones'
 *     const tab = useAutomationTab({ ..., shownIn: [grid.node], read: async () => {
 *         await page.ready(data.upgrades.map(({ id }) => `vault:${id}`));   // the first pictures, before the tiles
 *         picks.sync(...);
 *         grid.show(data.upgrades.map(({ id, name }) => upgrade.thing({ id, name, picture, level, max, ... })));
 *     } });
 *     const picks = createAutomationPicks(...);
 *     const upgrade = pickThings({ picks, tab });                 // use upgrade.picks for usePicksBulk
 *     return AutomationPress({ page, views: [{ tab, bulk, word, settings, things, body }], ... });
 */

import van from "../../../vendor/van-1.6.0.js";
import { art, artReady, loadArt, NOTHING } from "../../../services/gamePictures.js";
import { pageDrawing, picturesReady, wantPicture } from "../../../services/pagePictures.js";
import { aboutOf } from "../../../menu/automations.js";
import { ago, formatNumber } from "../../../utils/numberFormat.js";
import { isSearching, shownBySearch } from "../../../menu/pageSearch.js";
import { NumberInput } from "../../NumberInput.js";
import { Said, announce } from "../../inPlace.js";
import { joinClasses, resolveValue, useWriteStatus } from "./accountShared.js";
import { ignoreHeldKey, SaveState, saveFailureReason, saveStateClass } from "./autoSave.js";
import {
    AutomationRow,
    SAVE_FOR_IT,
    SAVING_DETAIL,
    fileBehindNotice,
    lastPressWins,
    parseStopAt,
    stepBy,
    switchAutomation,
    pressAutomation,
    inTurn,
    useQueuedField,
    useSettingField,
    useStillWaiting,
} from "./automation.js";
import { trayLabel } from "./BulkActionBar.js";
import { AccountRow } from "./components/AccountRow.js";
import { ActionButton } from "./components/ActionButton.js";
import {
    ACCOUNT,
    bigBox,
    failedFlip,
    notSaved,
    paintAt,
    pictureIn,
    PressAll,
    PressHead,
    PressSide,
    PressSwitch,
    PressTile,
    stepFor,
    usePress,
} from "./components/PressPage.js";
import { BoxGrid, PressFrame, PressList, PressRest } from "./components/PressParts.js";
import { StepPicker } from "./components/StepPicker.js";
import { TabbedList } from "./tabShared.js";
import { readCanvas } from "../../../utils/index.js";

const { button, div, h2, img, p, span } = van.tags;

/** The room for a thing's picture: as tall for all of them, and as wide as its tile allows up to this. */
const TILE = [116, 72];
const SMALL = [40, 40];
const LONG_WORD = /[^\s-]{11}/;
/** The grid's narrowest tile (press-page.css, automation-press.css) and the room between two. */
const NARROWEST = 80;
const GAP = 2;
/** Parts of three tiles (automation-press.css) stand beside one another: a part's narrowest (less where that makes two of
 *  them), and the room between two. */
const THREES = [250, 300];
const THREES_GAP = 32;
/** How wide a tile is in a list of `width` px: eight to a line, fewer where they would be too narrow. */
const tileWidth = (width, { three = false, most = 8 } = {}) => {
    if (three) {
        const least = Math.max(THREES[0], Math.min(THREES[1], (width - THREES_GAP) / 2));
        const parts = Math.max(1, Math.floor((width + THREES_GAP) / (least + THREES_GAP)));
        return ((width - THREES_GAP * (parts - 1)) / parts - 2 * GAP) / 3;
    }
    const across = Math.min(most, Math.max(1, Math.floor((width + GAP) / (NARROWEST + GAP))));
    return (width - GAP * (across - 1)) / across;
};

// A place's own picture ("place:Alchemy", services/pagePictures.js) beside the game's by kind and name.
const PLACE = "place:";
const placeAt = (key, size) => {
    const name = key.slice(PLACE.length);
    const drawn = pageDrawing(name, size);
    if (!drawn) wantPicture(name, size);
    return drawn;
};

// Three of one picture ("pile:page:DG_Gift0"): two behind, one in front.
const PILE = "pile:";
const pileIn = (key, [width, height]) => {
    const pic = art.get(key);
    if (!pic) return (void artReady.val, NOTHING);
    const across = Math.round(pic.width * 1.7);
    const tall = Math.round(pic.height * 1.35);
    const step = Math.min(stepFor([across, tall], width, height), width / across, height / tall);
    return paintAt(`${PILE}${key}|${step}`, width, height, () => {
        const own = readCanvas(Math.round(width / step), Math.round(height / step), "source");
        const [left, top] = [(own.width - across) >> 1, (own.height - tall) >> 1];
        const pen = own.getContext("2d");
        for (const [x, y] of [
            [0, 0],
            [across - pic.width, 0],
            [(across - pic.width) >> 1, tall - pic.height],
        ])
            pen.drawImage(pic.image, pic.x, 0, pic.width, pic.height, left + x, top + y, pic.width, pic.height);
        return own;
    });
};

/** A thing's picture in the middle of a box of `[width, height]` px, as an image URL. */
const drawIn = (key, box, scale = null) => {
    if (!key) return NOTHING;
    if (key.startsWith(PILE)) return pileIn(key.slice(PILE.length), box);
    if (!key.startsWith(PLACE)) return pictureIn(key, box, scale);
    void picturesReady.val;
    const drawn = placeAt(key, Math.min(...box));
    if (!drawn) return NOTHING;
    return paintAt(key, ...box, () => {
        const ratio = window.devicePixelRatio || 1;
        const own = readCanvas(...box.map((side) => Math.round(side * ratio)), "source");
        own.getContext("2d").drawImage(
            drawn,
            Math.round((own.width - drawn.width) / 2),
            Math.round((own.height - drawn.height) / 2)
        );
        return own;
    });
};
const BigPicture = (press, key, scale = null) =>
    img({ alt: "", src: () => drawIn(resolveValue(key), bigBox(press), scale) });

// "kind:name" pictures, asked a kind at a time.
const loadKeys = (keys) => {
    const byKind = {};
    for (const name of keys.filter((one) => !one.startsWith(PLACE))) {
        const key = name.replace(PILE, "");
        const at = key.indexOf(":");
        (byKind[key.slice(0, at)] ??= []).push(key.slice(at + 1));
    }
    return Promise.all(Object.entries(byKind).map(([kind, names]) => loadArt(kind, names)));
};

/**
 * What is wrong with a thing, for its tile: its switch's last failed flip and its field's, "" for nothing. A failure only
 * at the config file goes once a save writes the file.
 */
const useTrouble = (isOn, fileBehind) => {
    const flip = van.state(null);
    const field = van.state(null); // the open detail's queued field
    const lacks = van.state(false);
    const refused = van.state(""); // what "Turn on" couldn't do
    van.derive(() => {
        if (fileBehind() || !lacks.rawVal) return;
        lacks.val = false;
        flip.val = null;
    });
    return {
        flip,
        field,
        refused,
        /** Keeps what a flip came to: returns it. */
        keep: (outcome) => {
            lacks.val = Boolean(outcome?.error?.fileOnly);
            return outcome;
        },
        says: () =>
            notSaved(
                failedFlip(flip, isOn()) ||
                    (field.val?.status.val === "error" ? field.val.reason.val || "not saved" : "")
            ),
        clear: () => {
            flip.val = null;
            refused.val = "";
        },
    };
};

/**
 * A thing's press while the player chooses: on or off at once, saved after what was asked before it. `isOn` says what its
 * tile shows, with what still waits to be saved (Enable all too). Pressed again meanwhile, only the newest one says that
 * it failed (`flip`, as its switch does, on its tile).
 */
const useFlip = ({ name, isOn, flip, save }) => {
    const { run } = useWriteStatus();
    let presses = 0;
    return async () => {
        const mine = ++presses;
        const on = !isOn();
        flip.val = null;
        announce(`${name}: ${on ? "on" : "off"}`);
        const { error } = await run(() => save(on));
        if (mine !== presses || !error) return;
        flip.val = { reason: saveFailureReason(error), action: error.action, on: isOn(), took: isOn() === on };
        announce(`${name}: not saved, ${flip.val.reason}`);
    };
};

/**
 * A page's things and its pressed one. `box` is the most room a picture gets, `scale` its step where it isn't by size.
 * `whose`: usePress', where the page shows one character's things: another one's end an open question.
 */
export const useAutomationPress = ({ box = TILE, scale = null, whose = ACCOUNT } = {}) => {
    const things = new Map(); // tile id -> thing
    const pictures = van.state(false);
    const press = usePress({ want: loadKeys, whose });
    const made = van.state(0); // goes up as tiles are made: a page whose groups follow the game counts them again
    // Whether its things go on and off from their pictures: AutomationPress says.
    const page = { press, pictures, side: null, canFlip: false };
    /** What `now` says, held while the player flips tiles: what comes and goes with a switch would move them away. */
    page.held = (now) => {
        let last;
        return () => (press.still() ? (last ??= now()) : (last = now()));
    };
    /** Every thing on the page now. */
    page.all = () => (void made.val, [...things.values()]);
    // A thing that is a switch itself (onPress) has nothing to open.
    page.detail = (tile) => things.get(tile).detail?.(page) ?? div();

    // A thing whose picture follows a setting (a sushi of the tier typed) shows others than its tile was made with.
    const loadFollowing = () => {
        void made.val;
        const now = [...things.values()].filter(({ picture }) => typeof picture === "function");
        return loadKeys(now.map(({ picture }) => picture()).filter(Boolean));
    };
    van.derive(() => void loadFollowing());

    /** The first pictures before the tiles show, so none gains its room later; after that they come as they are neared. */
    page.ready = async (keys) => {
        const wanted = keys.filter(Boolean);
        const look = () =>
            (pictures.val ||= wanted.some((key) =>
                key.startsWith(PLACE) ? placeAt(key, SMALL[0]) : art.get(key.replace(PILE, ""))
            ));
        if (wanted.every((key) => key.startsWith(PLACE)))
            return void van.derive(() => (void picturesReady.val, look()));
        if (things.size) return void Promise.all([press.again(), loadFollowing()]).then(look);
        await loadKeys(wanted.slice(0, 40));
        look();
    };

    /**
     * A grid of things: { id, name, picture ("kind:name", or a function), note, bare, trouble, search, detail(page),
     * onTile(node), scale (its own step), whole (never cut), draw(box) (its picture's URL, where it is several), onPress (it is a switch itself) and flip (on or off while the
     * player chooses): PressTile's }. `three`: its part holds three, beside other such parts; `nine`: it has nine, on one line where
     * there is room; `field`: nine to a line at any width, as a farm's plots; `five`: five across as on talent pages,
     * where a thing's zero-based slot counts empty places too. `words`: its tiles are their names alone, where the game has no picture of what they are (a kitchen's
     * Fire), and a thing's own picture stands on the right. `show(list)` makes the tiles again only when they are others, `ids` are the things' own ids.
     */
    page.group = (
        key,
        {
            small = false,
            three = false,
            nine = false,
            field = false,
            five = false,
            words = false,
            box: most = small ? SMALL : box,
            scale: step = scale,
        } = {}
    ) => {
        const across = field ? 9 : five ? 5 : 0;
        const tileWide = (width) =>
            across ? (width - (across - 1) * GAP) / across : tileWidth(width, { three, most: nine ? 9 : 8 });
        const ids = van.state([]);
        const pictureOf = (thing) => resolveValue(thing.picture) || null;
        const own = van.derive(() => {
            const { width } = press.room.val;
            if (small || !width) return most;
            const wide = Math.min(most[0], Math.floor(tileWide(width)) - 6);
            return [wide, across ? Math.round((most[1] * wide) / most[0]) : most[1]];
        });
        // One step for the whole grid, so its pictures are as big as in the game beside each other: the biggest one at
        // which nearly all of them fit. One that is bigger still takes its own.
        const scaleNow = van.derive(() => {
            if (step) return step;
            void artReady.val;
            const sizes = ids.val.map((id) => art.get(pictureOf(things.get(`${key}/${id}`) ?? {}))).filter(Boolean);
            const at = (side) =>
                sizes.map((pic) => pic[side]).sort((a, b) => a - b)[Math.floor((sizes.length - 1) * 0.9)];
            return sizes.length ? Math.max(1, stepFor([at("width"), at("height")], ...own.val)) : null;
        });
        const paint = (thing) => {
            const now = pictureOf(thing);
            if (!now || now.startsWith(PLACE) || now.startsWith(PILE)) return drawIn(now, own.val);
            const pic = art.get(now);
            const wanted = thing.scale ?? scaleNow.val;
            const [width, height] = own.val;
            const fits = pic ? stepFor([pic.width, pic.height], width, height) : wanted;
            // Bigger than its tile even at the game's size: its empty edge goes first (pictureIn's own).
            return pictureIn(now, own.val, fits < 1 ? null : wanted && Math.min(wanted, fits));
        };
        const node = BoxGrid({
            box: () => own.val,
            wraps: five,
            className: joinClasses(
                five && "auto-five",
                small ? "auto-small" : three ? "auto-three" : field ? "auto-plots" : nine && "auto-nine",
                words && "auto-words"
            ),
        });
        let signature = null;
        const tileOf = (thing) => {
            const tile = PressTile({
                press,
                id: thing.tile,
                name: thing.name,
                note: () => thing.note?.(tileWide(press.room.val.width)) ?? span(),
                picture: pictureOf(thing) ?? "",
                art: () => (thing.draw ? thing.draw(own.val) : paint(thing)),
                search: thing.search ?? "",
                failed: () => thing.trouble?.says() ?? "",
                bare: () => thing.bare?.() ?? false,
                mixed: thing.mixed,
                small,
                onPress: thing.onPress ?? null,
                flip: (page.canFlip && thing.flip) || null,
            });
            // A word too long for a narrow tile takes a smaller size instead of breaking.
            if (LONG_WORD.test(thing.name)) tile.setAttribute("data-long-word", "");
            thing.node = tile;
            thing.onTile?.(tile);
            return tile;
        };
        const show = (list) => {
            const now = JSON.stringify(list.map(({ id, name, slot }) => [id, name, slot]));
            if (now === signature) return;
            signature = now;
            const old = [...things.keys()].filter((tile) => tile.startsWith(`${key}/`));
            for (const tile of old) things.delete(tile);
            for (const thing of list) things.set((thing.tile = `${key}/${thing.id}`), thing);
            if (press.open.rawVal?.startsWith(`${key}/`) && !things.has(press.open.rawVal)) press.close();
            page.side.forget(old);
            const cells = [];
            for (const thing of list) {
                // Empty places are layout only. They can't be picked and search results close the gaps.
                while (five && cells.length < thing.slot)
                    cells.push(span({ "aria-hidden": "true", hidden: isSearching }));
                cells.push(tileOf(thing));
            }
            node.replaceChildren(...cells);
            ids.val = list.map(({ id }) => id);
            made.val++;
        };
        return { node, ids, show, things: () => ids.val.map((id) => things.get(`${key}/${id}`)).filter(Boolean) };
    };
    return page;
};

const plain = (n) => (n < 1e6 ? n.toLocaleString("en-US") : formatNumber(n));
/** Like the game's own panels, small amounts show whole: a cost rounded up, what is held rounded down. */
export const costText = (value) => formatNumber(value < 1000 ? Math.ceil(value) : value);
export const heldText = (value) => formatNumber(value < 1000 ? Math.floor(value) : value);

/**
 * The level a thing is at, and where the automation stops: "587, stops at 800" ("587 to 800" in a tile `width` px wide
 * that has no room for it, "48.9 to 75%"), "870, done" once it is there, or its max ("587 / 1,394"). At its end the
 * number steps back.
 */
export const levelNote = (level, { stopAt = null, max = null, width = Infinity, text = plain, word = "Lv" }) => {
    const end = stopAt === null || (max !== null && max < stopAt) ? max : stopAt;
    if (end === null) return span({ class: "auto-level is-short" }, `${word} `, span(text(level)));
    const [now, last] = [text(level), text(end)];
    const fits = (words) => `${now}${words}`.length * 7 < width;
    const short = end === stopAt && level < end && !fits(`, stops at ${last}`);
    const says = end !== stopAt ? ` / ${last}` : level >= end ? ", done" : short ? ` to ${last}` : `, stops at ${last}`;
    return span(
        { class: level >= end ? "auto-level" : "auto-level is-short" },
        span(short ? now.replace(/%$/, "") : now),
        says
    );
};

/* ---- The lines of a pressed thing, and of the automation itself ---- */

/**
 * A number on a line of its own: its word, the field with − and +, and under it `note`, where a save says how it went.
 * `mode` "any" by default, so `parse` sees what was typed: "int" drops the point of "1.2M" and it saves as 12M, and drops
 * "abc" whole, which is no limit.
 */
export const FieldLine = ({
    field,
    draft,
    parse,
    word,
    thing,
    placeholder = "",
    mode = "any",
    min = 0,
    max = Infinity,
    note,
    ...own
}) => {
    const step = (delta) => () => stepBy({ draft, parse, min, max }, delta);
    const row = AccountRow({
        rowClass: () =>
            joinClasses("press-values press-field auto-field", saveStateClass(field.status.val, field.save.undo)),
        rowProps: field.save.handlers,
        info: span({ class: "press-field__word" }, word),
        controls: [
            SaveState({ status: field.status, reason: field.reason, undo: field.save.undo }),
            NumberInput({
                mode,
                value: draft,
                placeholder,
                "aria-label": `${thing} ${word.toLowerCase()}`,
                onDecrement: step(-1),
                onIncrement: step(1),
                ...own,
            }),
            note ? p({ class: "auto-field__note" }, note) : null,
        ],
    });
    row.setAttribute("data-change-label", `${thing} · ${word}`);
    return row;
};

/**
 * One of a few on a line of its own: its word, the choices, and under it `note` or why it wasn't saved. The picked one
 * pressed again sends what the config file still lacks (`fileBehind`, `resave`).
 */
const PickLine = ({ word, thing, options, shown, save, fileBehind, resave, note = "", late = () => "" }) => {
    const reason = van.state("");
    let lacks = false; // the reason is only the config file's: it goes once a save writes the file
    van.derive(() => {
        if (fileBehind() || !lacks) return;
        lacks = false;
        reason.val = "";
    });
    const say = async (saving) => {
        reason.val = "";
        const { error } = (await saving) ?? {};
        lacks = Boolean(error?.fileOnly);
        if (error) reason.val = saveFailureReason(error);
    };
    const row = AccountRow({
        rowClass: joinClasses("press-switch auto-pick", options.length === 4 && "is-four"),
        info: [
            span({ class: "press-switch__word" }, word),
            div(
                { class: "press-switch__line", hidden: () => !note && !reason.val && !late() },
                p({ class: () => joinClasses("press-switch__note", reason.val && "is-failed"), role: "status" }, () =>
                    span(late() || reason.val || note)
                )
            ),
        ],
        controls: StepPicker({
            name: `${thing} ${word.toLowerCase()}`,
            steps: options,
            ...lastPressWins(shown, (next) => say(save(next))),
            onPickedAgain: () => fileBehind() && void say(resave()),
        }),
    });
    row.setAttribute("data-change-label", `${thing} · ${word}`);
    return row;
};

/**
 * An automation's number (createAutomationSetting), saved on Enter or on leaving it: `word` before the field, `note`
 * under it. The rest as useSettingField takes it; `empty` is what the empty field says ("None").
 */
export const SettingField = ({ word, thing, note = "", min, max, mode, empty = null, ...setting }) =>
    FieldLine({
        ...useSettingField({ ...setting, min, max, mode, empty }),
        word,
        thing,
        note,
        min,
        max: max ?? 100,
        mode,
        placeholder: empty ?? "",
    });

/** How much others may cost while it saves for one ("Save for it"); `of` names the list where there are several. */
export const SavingField = ({ setting, index = null, thing, of = "", note = SAVING_DETAIL }) =>
    SettingField({ setting, index, word: of ? `${of} %` : "Saving %", thing, note });

/** An automation's setting that is one of a few; the first is the default, also for anything else in the config. */
export const SettingPick = ({ setting, word, thing, options, note }) => {
    const { value } = setting.get();
    const save = useWriteStatus();
    const write = (task) => save.run(task);
    return PickLine({
        word,
        thing,
        note,
        options,
        shown: () => (options.find((option) => option.value === value.val) ?? options[0]).value,
        save: (next) => write(() => setting.set(null, next)),
        fileBehind: setting.fileBehind,
        resave: () => write(() => setting.resave()),
    });
};

/** An automation's setting that is on or off. */
export const SettingSwitch = ({ setting, word, thing, note = "" }) => {
    const { value } = setting.get();
    const save = useWriteStatus();
    const late = useStillWaiting();
    return PressSwitch({
        label: word,
        thing,
        note: () => late.notice.val ?? note,
        checked: () => Boolean(value.val),
        onFlip: (on) => save.run(() => setting.set(null, on, late.onLate)),
    });
};

/**
 * What a thing says while its automation is off, with the way out beside it (Ballot's): { note(), action, forRow(row) }.
 * `note` is "" while the automation runs.
 */
const useTurnOn = (tab, entry, trouble, wanted) => {
    const turning = useWriteStatus();
    const late = useStillWaiting();
    const name = () => entry.val?.label ?? "The automation";
    const off = () => Boolean(entry.val) && entry.val.on === false && wanted();
    let row = null;
    const action = ActionButton({
        label: "Turn on",
        status: turning.status,
        buttonProps: { hidden: () => !off(), onkeydown: ignoreHeldKey },
        onClick: async (e) => {
            e.preventDefault();
            trouble.refused.val = "";
            const { cheat, startup } = entry.val;
            const { ok, error } = await turning.run(() =>
                switchAutomation(cheat, true, late.onLate, startup, entry).finally(() => inTurn(tab.afterSave))
            );
            if (!ok)
                trouble.refused.val =
                    entry.val.on && !error.isOn ? `On now, but not at the next start: ${error.message}` : error.message;
            // The button goes with what it was for: the keys stay on the line.
            if (!off() && [action, document.body].includes(document.activeElement))
                (row.querySelector("input") ?? row).focus({ preventScroll: true });
        },
    });
    return {
        action,
        off,
        note: () => {
            if (late.notice.val) return late.notice.val;
            if (trouble.refused.val) return trouble.refused.val;
            if (entry.val?.on === null) return `Not known if ${name()} is on: press Refresh.`;
            return off() ? `${name()} is off.` : "";
        },
        forRow: (node) => (row = node),
    };
};

/**
 * The things an automation's list of picks holds (createAutomationPicks), each with its switch. The options stand for all
 * of them, and a thing can have its own in `thing({ ... })`:
 *
 * @param {object} opts
 * @param {ReturnType<typeof import("./automation.js").createAutomationPicks>} opts.picks
 * @param {ReturnType<typeof import("./automation.js").useAutomationTab>} opts.tab
 * @param {object} [opts.entry] its automation's entry (the tab's first)
 * @param {string} [opts.verb] its switch's word
 * @param {string|null} [opts.stopAt] the word of its number; null for a thing without one
 * @param {boolean} [opts.save] whether it has "Save for it"
 * @param {Array} [opts.selects] its picks: { field, title, options }, null for one it hasn't
 *
 * `thing` takes { id, name, label (its full name where the short one isn't enough), picture, scale, bonus(), facts (quiet
 * lines: functions), level(), max(), note(width) (in the level's place under the tile's name), shut() (it is locked), placeholder, waits() (why it
 * isn't bought now), search }. For switches sharing a queue with a group, `queueFlip(on)` queues each edit immediately.
 * @returns {{ thing: Function, picks: object, troubleOf: Function, clear: () => void }} `picks` for usePicksBulk: its Enable all takes back
 *   what a switch it covers couldn't save; `clear` is for the player's own Refresh.
 */
export const pickThings = ({
    picks,
    tab,
    entry = tab.entries[0],
    verb = "Buy it",
    stopAt = "Stop at level",
    save = false,
    selects = [],
}) => {
    const troubles = new Map();
    const troubleOf = (id) => {
        if (!troubles.has(id))
            troubles.set(
                id,
                useTrouble(() => picks.get(id).on.val, picks.fileBehind)
            );
        return troubles.get(id);
    };

    const detailOf = (own) => (page) => {
        const { id, label, name, picture, scale, bonus, facts = [], placeholder, waits = () => "" } = own;
        const shownName = label ?? name;
        const item = picks.get(id);
        const trouble = troubleOf(id);
        const field = useQueuedField({
            value: item.stopAt,
            draft: item.draft,
            parse: parseStopAt,
            write: (next) => picks.set(id, { stopAt: next }),
            resave: () => picks.resave(),
            fileBehind: picks.fileBehind,
        });
        trouble.field.val = field;
        // Alone on its page (Pets) the automation's own switch stands right over it and says that it is off.
        const turnOn = useTurnOn(tab, entry, trouble, () => item.on.val && !page.press.alone());
        // One of its writes may wait behind the thing's own save: a bulk change asked for meanwhile is newer.
        const write = (key, patch) => {
            const asks = picks.bulkAsks(id, key);
            return field.other(
                () => (picks.bulkAsks(id, key) === asks ? picks.set(id, patch) : Promise.resolve({ cancelled: true })),
                "switch"
            );
        };
        const word = "stopAt" in own ? own.stopAt : stopAt;
        // Without a number the wait for the game is said at the switch, or at the pick while a pick waits: the switch
        // may be hidden (Pets).
        const picking = van.state(0);
        const pick = (saving) => {
            picking.val++;
            return saving.finally(() => picking.val--);
        };
        const lateAt = (atPick) => (word === null && picking.val > 0 === atPick && field.late.val) || "";
        const row = PressSwitch({
            label: own.verb ?? verb,
            thing: shownName,
            note: () => lateAt(false) || turnOn.note() || (item.on.val && entry.val?.on ? waits() : ""),
            action: turnOn.action,
            checked: () => item.on.val,
            failed: trouble.flip,
            queueEach: Boolean(own.queueFlip),
            onFlip: async (on) => {
                if (own.queueFlip) return own.queueFlip(on);
                const outcome = trouble.keep(await write("on", { on }));
                if (outcome.ok && on) trouble.refused.val = "";
                return outcome;
            },
        });
        turnOn.forRow(row);
        const saved = picks.field(id, SAVE_FOR_IT);
        return div(
            { class: () => joinClasses("press-lines", item.on.val && entry.val?.on === false && "is-paused") },
            PressHead({
                art: picture ? BigPicture(page.press, picture, scale) : span(),
                name: shownName,
                lines: [bonus ?? "", ...facts].filter((line) => line !== ""),
            }),
            row,
            word === null
                ? null
                : FieldLine({
                      field,
                      draft: item.draft,
                      parse: parseStopAt,
                      word,
                      thing: shownName,
                      placeholder: placeholder ?? "No limit",
                  }),
            (own.save ?? save)
                ? PressSwitch({
                      label: "Save for it",
                      thing: shownName,
                      note: () => "Bought before the others, once there is enough",
                      checked: () => Boolean(saved.val),
                      onFlip: (on) => write(SAVE_FOR_IT, { [SAVE_FOR_IT]: on || null }),
                  })
                : null,
            ...(own.selects ?? selects).filter(Boolean).map(({ field: key, title, options }) => {
                const shown = picks.field(id, key);
                return PickLine({
                    word: title,
                    thing: shownName,
                    options,
                    shown: () => shown.val,
                    save: (next) => pick(write(key, { [key]: next })),
                    fileBehind: picks.fileBehind,
                    resave: () => pick(field.other(() => picks.resave(), "switch")),
                    late: () => lateAt(true),
                });
            }),
            page.notice()
        );
    };

    const thing = (own) => {
        const item = picks.get(own.id);
        const trouble = troubleOf(own.id);
        const says =
            own.note ??
            ((width) => levelNote(own.level(), { stopAt: item.stopAt.val, max: own.max?.() ?? null, width }));
        return {
            ...own,
            note: (width) =>
                !item.on.val ? span(own.offNote?.() ?? "Off") : own.shut?.() ? span("Locked") : says(width),
            bare: () => !item.on.val,
            trouble,
            flip: useFlip({
                name: own.label ?? own.name,
                isOn: () => item.on.rawVal,
                flip: trouble.flip,
                save: async (on) => {
                    // Newer than a flip on the right that still waits behind its stop-at's save.
                    picks.askedAll([own.id], "on");
                    await picks.set(own.id, { on }).catch((error) => {
                        trouble.keep({ error });
                        throw error;
                    });
                    if (on) trouble.refused.val = "";
                },
            }),
            // The page search's rows: Enable all acts only on the ones it shows.
            onTile: (node) => (item.row = node),
            detail: detailOf(own),
        };
    };
    return {
        thing,
        troubleOf,
        clear: () => troubles.forEach((trouble) => trouble.clear()),
        picks: {
            ...picks,
            setAll: async (ids, on, onLate) => {
                const saved = () => ids.forEach((id) => (troubleOf(id).flip.val = null));
                await picks.setAll(ids, on, onLate).catch((error) => {
                    if (error.fileOnly) saved();
                    throw error;
                });
                saved();
            },
        },
        /**
         * An upgrade as most reads give it: `state` holds { level, max, cost, unlocked, bonus }, `price(cost, upgrade)` says
         * what the next level costs and `locked(upgrade)` what unlocks it. The rest is `thing`'s.
         */
        upgrade: ({ state, price, locked = () => "Not unlocked yet", bonus = ({ bonus: text }) => text, ...own }) => {
            const now = () => state.val ?? {};
            const max = () => now().max ?? null;
            const full = () => max() !== null && now().level >= max();
            const isLocked = () => now().unlocked === false;
            const level = () => now().level ?? 0;
            const { stopAt: limit } = picks.get(own.id);
            return thing({
                level,
                max,
                shut: isLocked,
                bonus: () => bonus(now()) ?? "",
                facts: [
                    () => (isLocked() ? "" : `Level ${plain(level())}${max() === null ? "" : ` of ${plain(max())}`}`),
                    () => (isLocked() ? locked(now()) : full() ? "" : `Next level ${price(now().cost ?? 0, now())}`),
                    ...(own.more ?? []),
                ],
                placeholder: () => (max() === null ? "No limit" : `Max ${max().toLocaleString("en-US")}`),
                waits: () => {
                    if (full()) return "At its max.";
                    if (limit.val !== null && level() >= limit.val) return "At its stop level.";
                    return isLocked() ? "Bought once it unlocks." : "";
                },
                search: bonus(now()),
                ...own,
            });
        },
    };
};

/* ---- What isn't one of its picks ---- */

/**
 * A thing without a switch of its own: `facts` under its name when pressed (functions), then `lines()`. With `tab` it
 * says when the automation is off, with "Turn on" beside it.
 */
export const factThing = ({ facts, lines = () => [], tab = null, entry = tab?.entries[0], ...own }) => ({
    ...own,
    detail: (page) =>
        div(
            { class: "press-lines" },
            PressHead({
                art: BigPicture(page.press, own.picture, own.scale),
                name: own.label ?? own.name,
                lines: facts,
            }),
            tab ? OffLine(tab, entry) : null,
            ...lines(),
            page.notice()
        ),
});

// "Refinery is off." and "Turn on" on a line of their own, which keeps its room once it was there: nothing moves up
// under the press.
const OffLine = (tab, entry) => {
    const { note, action, off, forRow } = useTurnOn(tab, entry, { refused: van.state("") }, () => true);
    const kept = van.state(off());
    van.derive(() => off() && (kept.val = true));
    const row = div(
        { class: "auto-off", tabindex: "-1", hidden: () => !kept.val },
        p({ class: "press-switch__note", role: "status" }, () => span(note())),
        action
    );
    forRow(row);
    return row;
};

/**
 * What an automation pays with (an essence, a coin): how much there is under its name; pressed, what the automation does
 * with it and how much others may cost while it saves (`setting`, where each has its own). `label` is its full name,
 * `owned()` its amount in words, `doing()` that line; `tab` as `factThing` takes it.
 */
export const currencyThing = ({ owned, doing, setting = null, index = null, ...own }) =>
    factThing({
        note: () => span(owned()),
        facts: [() => `${owned()} owned`, doing],
        lines: () => (setting ? [SavingField({ setting, index, thing: own.label ?? own.name })] : []),
        ...own,
    });

/**
 * What an automation is doing now with something it pays with, in the same words on every page, "" while it is off (its
 * own switch says that). `on`: something that costs it is switched on.
 */
export const doingLine = ({ entry, waiting = null, on, goal = null }) => {
    if (!entry.val?.on) return "";
    if (waiting) return waiting;
    if (!on) return "Nothing switched on";
    return goal ? `Saving for ${goal.name}, ${costText(goal.cost)}` : "Buying cheapest first";
};

/** Whose picture an automation wears (menu/automations.js). */
export const automationPicture = (cheat) => {
    const { place, picture = place } = aboutOf(cheat);
    return `${PLACE}${picture}`;
};

/**
 * An automation as a thing of its own (another one that belongs to the page, or each on the Overview): in colour while it
 * runs; pressed, its switch where every page has it, then `lines()` (its settings, the way to its page) and what it did.
 */
export const automationThing = ({ entry, onSwitched, note = null, lines = () => [], ...own }) => {
    const { cheat } = entry.val;
    const flip = van.state(null);
    return {
        id: cheat,
        name: entry.val.label ?? cheat,
        picture: automationPicture(cheat),
        note: note ?? (() => span(entry.val.on === null ? "Unknown" : entry.val.on ? "On" : "Off")),
        bare: () => !entry.val.on,
        trouble: {
            says: () =>
                // Switched, and only its start at launch not saved: what the other tiles say.
                notSaved(failedFlip(flip, entry.val.on), flip.val?.took ? "Not saved" : "Not switched") ||
                (entry.val.on && entry.val.failed ? "Problem" : ""),
        },
        flip: useFlip({
            name: entry.val.label ?? cheat,
            isOn: () => Boolean(entry.rawVal.on),
            flip,
            save: (on) => pressAutomation(entry, on).finally(() => Promise.resolve(onSwitched?.()).catch(() => {})),
        }),
        detail: (page) =>
            div(
                { class: "press-lines" },
                PressHead({
                    art: BigPicture(page.press, automationPicture(cheat)),
                    name: entry.val.label ?? cheat,
                    lines: [`${aboutOf(cheat).does}.`],
                }),
                div({ class: "auto-main" }, AutomationRow({ entry, onSwitched })),
                ...lines(),
                page.notice(),
                LastDone([entry])
            ),
        ...own,
    };
};

/* ---- The page ---- */

/** "Choose", beside Enable all and Disable all: "Done" while every tile is a switch. */
const ChooseButton = ({ press, choose, disabled }) =>
    ActionButton({
        label: () => (press.choosing.val ? "Done" : "Choose"),
        variant: () => (press.choosing.val ? "main" : "quiet"),
        className: "auto-choose",
        tooltip: () => (press.choosing.rawVal ? "" : CHOOSE_DOES),
        disabled: () => !press.choosing.val && disabled(),
        buttonProps: { "aria-label": () => (press.choosing.val ? "Done" : `Choose: ${CHOOSE_DOES}`) },
        onClick: choose,
    });
const CHOOSE_DOES = "Turn things on and off with one click";

/** A grid with its name over it and a quiet line at its end (what a currency is being saved for). */
export const GroupPart = ({ title, note = null, hidden = () => false }, ...grids) =>
    div(
        { class: "account-section press-part", hidden },
        div(
            { class: "account-section__header" },
            h2({ class: "account-section__title" }, title),
            note ? span({ class: "auto-doing" }, note) : null
        ),
        ...grids
    );

// The last things the automations did (core/automations.js keeps three of each until the game closes), each said once.
const LastDone = (entries) => {
    const rows = van.derive(() =>
        JSON.stringify(
            resolveValue(entries)
                .flatMap((entry) => entry.val?.did ?? [])
                .sort((a, b) => b.time - a.time)
                .filter(({ what }, i, all) => all.findIndex((other) => other.what === what) === i)
                .slice(0, 3)
                .map(({ what, time }) => [what, ago(time)])
        )
    );
    return div(
        { class: "auto-did", hidden: () => rows.val === "[]" },
        div({ class: "auto-did__title" }, "Last done"),
        () =>
            div(
                ...JSON.parse(rows.val).map(([done, when]) =>
                    div({ class: "auto-did__line" }, span(done), span({ class: "auto-did__when" }, when))
                )
            )
    );
};

/**
 * An automation page. A view is one automation (or two that belong together) with its settings and its things; a page
 * whose tabs are automations of their own (Clickers) has a view per tab, with the tab's `id`.
 *
 * @param {object} opts
 * @param {ReturnType<typeof useAutomationPress>} opts.page
 * @param {{ id?: string, tab: object, bulk?: object, word?: (n: number) => string, title?: string | (() => string), things: () => object[],
 *   settings?: Node[], resave?: (onLate: Function) => Promise, said?: object, stack?: () => string[],
 *   where?: () => string }[]} opts.views
 *   `tab` is its useAutomationTab, `bulk` its Enable all and Disable all (usePicksBulk; without, its pictures have no
 *   circle either), `word` what its things are, or `title` where they
 *   aren't counted, `things` what stands on the left now, `resave` sends what the config file lacks again.
 * @param {*} [opts.body] the list, on a page without tabs
 * @param {{ id: string, label: string, body: * }[]} [opts.tabs]
 * @param {object} [opts.activeId] the open tab
 * @param {string} opts.what what it reads ("the vault")
 * @param {string} opts.name what a pressed thing is ("Vault upgrade")
 * @param {string} [opts.sheetWord] the button that opens the right side where it is a sheet
 * @param {boolean} [opts.single] a page of one thing (Pets) in one view without settings or tools of its own
 */
export const AutomationPress = ({
    page,
    views,
    body = null,
    tabs = null,
    activeId = van.state(tabs ? tabs[0].id : ""),
    id = null,
    wrap = false,
    what,
    name,
    clear = () => {},
    sheetWord = "Settings",
    single = false,
    className = "",
    ...frame
}) => {
    const { press } = page;
    // Without Enable all no click spends what doesn't come back (Gem shop, Outposts): neither does one on a circle.
    page.canFlip = views.some(({ bulk }) => bulk);
    const open = () => views.find((view) => view.id === activeId.val) ?? views[0];
    // The tiles are pressed next: what was open is let go, and a sheet leaves them.
    const choose = () => {
        const fromSheet = press.all.rawVal && document.activeElement?.closest(".press-side");
        // Escape may have left the keys, with their ring, on a tile the mouse pressed.
        const at = document.activeElement;
        if (at?.matches(".press-tile") && !at.closest("[data-keyboard]")) at.blur();
        press.close();
        if (press.choosing.rawVal) return press.doneChoosing();
        press.choosing.val = true;
        if (fromSheet) requestAnimationFrame(() => over.focus({ preventScroll: true })); // the keys were in it
    };

    for (const view of views) {
        const { tab, bulk = null, resave = null } = view;
        const behind = fileBehindNotice("It's lost at the next start.");
        // A save the file lacks, sent again: what was said before it worked goes with it.
        const resaved = van.state(null);
        const now = () => {
            const said = bulk?.said.val ?? behind.val;
            return said === resaved.val ? null : said;
        };
        const said = tab.waiting.over({
            get val() {
                return now();
            },
        });
        const resaving = useWriteStatus();
        const SaveAgain = () =>
            ActionButton({
                label: "Save again",
                status: resaving.status,
                buttonProps: { hidden: () => !resave || !behind.val || said.val?.kind !== "failed" },
                onClick: async (e) => {
                    e.preventDefault();
                    const before = bulk?.said.val ?? null;
                    const { ok } = await resaving.run(() => resave(tab.waiting.onLate));
                    if (ok) resaved.val = before;
                },
            });
        view.Notice = (here) =>
            div(
                { class: "auto-notice", hidden: () => !said.val || !here() },
                Said({ said, className: "said--line" }),
                SaveAgain()
            );
        // page.all() so that a grid made by a later read counts too.
        const shown = () => (page.all(), view.things()).filter(({ node }) => node && shownBySearch(node));
        const on = () => shown().filter((thing) => !thing.bare?.()).length;
        view.main = div({ class: "auto-main" }, tab.switches);
        const label = () => (view.title ? resolveValue(view.title) : trayLabel(shown().length, view.word));
        view.rest = PressRest({
            press,
            things: shown,
            label,
            artOf: ({ picture, scale }, room) => drawIn(resolveValue(picture), room, scale),
            // Three that are on, where any is.
            stack: () => {
                const pictured = shown().filter(({ picture }) => resolveValue(picture));
                const working = pictured.filter((thing) => !thing.bare?.());
                // Things that share one picture show it once.
                const looks = new Map();
                for (const thing of working.length ? working : pictured) {
                    const look = resolveValue(thing.picture);
                    if (!looks.has(look)) looks.set(look, thing);
                }
                return [...looks.values()];
            },
            tools: (ask) =>
                bulk
                    ? [
                          bulk.tools(
                              ask,
                              ChooseButton({ press, choose, disabled: () => !shown().some(({ flip }) => flip) })
                          ),
                      ].flat()
                    : [],
            activeId,
            className: "auto-rest",
            hidden: () => open() !== view,
        });
        const title = div(
            { class: "auto-rest__title" },
            label,
            div({ class: "press-values__where" }, view.where ?? (() => `${on()} on`))
        );
        // A question stands with its answers, over where the button was: a long sheet may not show the title then.
        view.rest.insertBefore(title, view.rest.children[1]);
        view.rest.insertBefore(view.main, view.rest.lastChild);
        if (view.settings?.length)
            view.rest.insertBefore(div({ class: "auto-settings" }, ...view.settings), view.rest.lastChild);
        view.rest.append(
            view.Notice(() => true),
            LastDone(tab.entries)
        );
    }
    // Under a pressed thing, what the part for all of them says, where nothing moves for it.
    page.notice = () => div(...views.map((view) => view.Notice(() => !press.sheet.val && open() === view)));

    // Where the right side is a sheet the switch stands over the list, before the button that opens the rest.
    const line = div(
        { class: "press-line auto-line", hidden: () => !press.sheet.val },
        ...views.map((view) => (view.over = div({ class: "auto-line__main", hidden: () => open() !== view }))),
        // One with nothing to set (Outposts) has only what it did last behind the button, so nothing before it did any.
        views.length === 1 && !views[0].bulk && !views[0].settings?.length
            ? PressAll(press, "Last done", () =>
                  resolveValue(views[0].tab.entries).some((entry) => entry.val?.did?.length)
              )
            : PressAll(press, sheetWord)
    );
    // One thing alone has no tile to press: beside the page it is open from the start (PressPage.js), with the
    // automation's own switch over its settings.
    const only = () => (single && page.all()[0]) || null;
    let stood = false;
    van.derive(() => {
        press.single.val = only() !== null;
        const alone = press.alone();
        if (alone && press.open.val !== only().tile) press.open.val = only().tile;
        // As a sheet it waits for its button like any other.
        else if (stood && !alone) press.close();
        stood = alone;
    });
    const mainInto = (box) => {
        const own = box.querySelector(".press-lines .press-switch");
        own?.parentNode.insertBefore(views[0].main, own);
    };
    const detail = (tile) => {
        const node = page.detail(tile);
        const thing = only();
        if (!thing) return node;
        const own = node.querySelector(".press-switch");
        // On, the thing's own switch says the same as the automation's. Once it was off it stays, as the way back.
        let wasOff = false;
        van.derive(() => {
            wasOff ||= Boolean(thing.bare?.());
            if (own) own.hidden = press.alone() && !wasOff;
        });
        if (press.alone()) mainInto(node);
        node.append(div({ hidden: () => !press.alone() }, LastDone(views[0].tab.entries)));
        return node;
    };
    van.derive(() => {
        const sheet = press.sheet.val;
        if (press.alone()) return void mainInto(page.side);
        for (const view of views)
            if (sheet) view.over.append(view.main);
            else view.rest.insertBefore(view.main, view.rest.children[3]);
    });
    const notices = div(...views.map((view) => view.Notice(() => press.sheet.val && open() === view)));
    // Until the first read ends the list and its side are hidden: that it still waits for the game is said over them.
    const read = van.state(false);
    let reading = false;
    van.derive(() => {
        const now = frame.state.loading.val;
        if (reading && !now) read.val = true;
        reading = now;
    });

    const list = tabs
        ? TabbedList({
              name: `Automation: ${what}`,
              activeId,
              page: id,
              wrap,
              onTab: press.close,
              tabs: tabs.map((tab) => ({ id: tab.id, label: tab.label, content: tab.body })),
          })
        : PressList({ body });
    // Over the tabs; under them where each tab is an automation of its own.
    list.querySelector(".tabbed-list__head")[views.length > 1 ? "append" : "prepend"](notices, line);

    // Beside a sheet "Done" stands over the tiles, at the thumb.
    const over = button(
        {
            type: "button",
            class: "account-btn btn-main auto-done",
            hidden: () => !press.choosing.val || !press.sheet.val,
            onclick: choose,
        },
        "Done"
    );
    list.append(over);
    press.doneChoosing = () => {
        // "Done" goes: the keys that were on it go on at the button beside the switch.
        if (document.activeElement === over && over.closest("[data-keyboard]"))
            line.querySelector(".press-all").focus({ preventScroll: true });
        press.choosing.val = false;
    };
    van.derive(() => {
        list.toggleAttribute("data-choosing", press.choosing.val);
        views.forEach(({ rest }) => rest.drop()); // Disable all's question goes with it: one Escape for both
    });
    // It stays on from tab to tab, but not on one with nothing to choose (Construction's Cogs), which has no "Done".
    van.derive(() => open().bulk || (press.choosing.val = false));

    const side = PressSide({
        press,
        list,
        name,
        rest: div(...views.map(({ rest }) => rest)),
        detail,
    });
    page.side = side;
    return PressFrame({
        reads: what,
        pictures: page.pictures,
        className: joinClasses("auto-press", className),
        list,
        side,
        topNotices: div(...views.map((view) => view.Notice(() => !read.val && open() === view))),
        ...frame,
        load: () => {
            clear();
            return frame.load();
        },
    });
};

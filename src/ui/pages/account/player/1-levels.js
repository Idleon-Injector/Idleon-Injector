/**
 * A character's levels and money (components/PressPage.js): each a small picture with its number, a pressed one on the
 * right. With nothing pressed the right side sets the 20 skill levels at once, never the main level (a ban risk) or money.
 */
import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { isSearching, shownBySearch } from "../../../menu/pageSearch.js";
import { gga, readCList, readComputed, readGgaEntries } from "../../../services/api.js";
import { art, loadArt, NOTHING } from "../../../services/gamePictures.js";
import { toIndexedArray } from "../../../utils/index.js";
import { formattedStep, parseNumber } from "../../../utils/numberFormat.js";
import { EditableNumberRow } from "../../../components/views/account/EditableNumberRow.js";
import { captureGesture } from "../../../services/changeLog.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import {
    CHARACTER_CHANGED,
    NO_CHARACTER,
    buildNodes,
    getOrCreateState,
    joinClasses,
    largeFormatter,
    largeParser,
    oneAtATime,
    readCharacterInPlay,
    unwrapH,
    writeManyVerified,
} from "../../../components/views/account/accountShared.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { SetAllTool, trayLabel } from "../../../components/views/account/BulkActionBar.js";
import { ToolsTray } from "../../../components/views/account/tabShared.js";
import { amountText } from "../../../components/views/account/components/ClickerPage.js";
import {
    bigBox,
    pictureIn,
    notSaved,
    PressAll,
    PressGrid,
    PressHead,
    PressSide,
    PressTile,
    stackBox,
    usePress,
} from "../../../components/views/account/components/PressPage.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import { createCharacterSelector } from "../../../components/views/account/components/CharacterSelector.js";

const { div, img, span } = van.tags;

const WARNING = "Raising it gets you shadowbanned.";
/** The game's gold coin, for money. */
const COIN = "Coins3";
/** A picture's box in its tile, and in one of two to a line on a phone: a class or a skill is 38 x 36 in the game. */
const TILE = [58, 54];
const PHONE_TILE = [44, 42];
const skillWord = (n) => `skill level${n === 1 ? "" : "s"}`;

const PlayerTab = () => {
    // A save asked for while another runs waits its turn, and reads the game again then. A reload waits for them all.
    const inTurn = oneAtATime();
    const { loading, error, run } = useAccountLoad({ label: "Player", busy: inTurn.busy });
    const selected = van.state("");
    const current = van.state("");
    const message = van.state("");
    const values = new Map();
    const failures = new Map();
    const failureOf = (index) => getOrCreateState(failures, index, "");
    const press = usePress();
    // Whether the game hands its pictures over; without them (no game yet) names and numbers stand alone.
    const pictures = van.state(false);
    const classPicture = van.state("");
    // The class for the main level, the skill's icon for its own.
    const pictureOf = (index) =>
        index === null ? `page:${COIN}` : `class:${index === 0 ? classPicture.val : 41 + index}`;
    // Fields stay enabled while a save runs, so focus stays where the player put it (AGENTS.md).
    const unavailable = () => loading.val || Boolean(error.val);
    const characterSelector = createCharacterSelector({
        id: "player-character",
        className: "picture-row--long-info",
        selected,
        disabled: () => loading.val || inTurn.busy(),
        // A save that failed says so over the rows: they stay.
        stay: () => Boolean(message.val),
        onChange: (event) => {
            selected.val = event.target.value;
            load();
        },
        // A character not in play keeps a change only once it is played (#28: the old caption didn't say so).
        info: () =>
            selected.val === current.val
                ? ""
                : "Not in play. Switch to them in game before you close it, or changes are lost.",
    });

    // The line clears when a save is asked for, not at its turn, so the warning of a failed save before it stays.
    // `changes`: [index, value] pairs, the index null for money; they save in one write (a row's, or Set all's).
    const setValues = (name, changes) => {
        message.val = "";
        return inTurn(() => saveValues(name, changes));
    };
    const saveValues = async (name, changes) => {
        if (unavailable()) throw new Error("Couldn't read the character. Refresh.");
        // Its write joins its own row's action after the reads below, though another row's save waits meanwhile:
        // so the row offers Undo.
        const inOwnAction = captureGesture();
        try {
            const active = await readCharacterInPlay(current.val);
            if (name !== selected.val) throw new Error(CHARACTER_CHANGED);
            const root = name === active ? "" : `PlayerDATABASE.h[${name}].h.`;
            const fieldOf = (index) => (index === null ? "Money" : `Lv0[${index}]`);
            const before = await Promise.all(changes.map(([index]) => gga(`${root}${fieldOf(index)}`)));
            const changed = changes.filter(([, next], i) => before[i] !== next);
            // The game already holds it (it moved on since the read): the rows show what it holds.
            if (!changed.length) {
                changes.forEach(([index], i) => (getOrCreateState(values, index).val = before[i]));
                return { cancelled: true };
            }
            const writes = [];
            for (const [index, next] of changed) {
                if (index !== null) {
                    const required = await readComputed("player", "expRequired", [index, next]);
                    if (!Number.isFinite(required)) throw new Error("The game sent a bad XP need. Refresh.");
                    writes.push({ path: `${root}Exp0[${index}]`, value: 0 });
                    writes.push({ path: `${root}ExpReq0[${index}]`, value: required });
                }
                writes.push({ path: `${root}${fieldOf(index)}`, value: next });
            }
            // The game writes only while `active` is still in play, checked as it writes.
            await inOwnAction(() => writeManyVerified(writes, { character: active }));
            return changes.length === 1 ? changes[0][1] : changes;
        } catch (caught) {
            // Those three say it all: nothing was saved. One nobody knows the end of says itself that it may have been.
            const isWhole = caught.noAnswer || [CHARACTER_CHANGED, NO_CHARACTER].includes(caught.message);
            const rest = caught.unsure ? "Refresh." : "Some values may have saved; Refresh shows them.";
            message.val = isWhole ? caught.message : `${caught.message} ${rest}`;
            throw caught;
        }
    };

    /** What the shown character has: money (index null), the main level (0) and the skills (1 to 20). */
    const things = van.state([]);
    const tileBox = () => (press.room.val.width < 480 ? PHONE_TILE : TILE);
    const idOf = (index) => (index === null ? "money" : String(index));
    const thingTile = ({ index, title }) =>
        PressTile({
            press,
            id: idOf(index),
            name: title,
            note: () => (index === null ? amountText : String)(getOrCreateState(values, index).val ?? 0),
            art: () => pictureIn(pictureOf(index), tileBox()),
            failed: () => notSaved(failureOf(index).val),
            small: true,
            warning: index === 0 ? WARNING : "",
        });

    // ---- A pressed one. ----
    const detail = (id) => {
        const { index, title } = things.val.find((thing) => idOf(thing.index) === id);
        // The character its tile is of: a save never lands on one picked after, also when that one couldn't be read.
        const name = shownName;
        const money = index === null;
        const word = money ? "Count" : "Level";
        return EditableNumberRow({
            valueState: getOrCreateState(values, index),
            disabled: unavailable,
            normalize: (raw) => {
                if (String(raw).trim() === "") return null;
                const next = money ? parseNumber(String(raw)) : Number(raw);
                const lowest = money ? 0 : 1;
                if (Number.isFinite(next) && next < lowest) throw new Error(`Lowest is ${lowest}.`);
                return Number.isFinite(next) && (money || Number.isSafeInteger(next)) ? next : null;
            },
            write: (next) => setValues(name, [[index, next]]),
            failure: failureOf(index),
            renderInfo: () =>
                PressHead({
                    art: img({ alt: "", src: () => pictureIn(pictureOf(index), bigBox(press)) }),
                    name: title,
                    warning: index === 0 ? WARNING : "",
                }),
            renderExtraActions: () => span({ class: "press-values__label", "aria-hidden": "true" }, word),
            rowClass: "press-values",
            more: false,
            inputMode: money ? "float" : "int",
            inputProps: { "aria-label": title, ...(money ? { formatter: largeFormatter, parser: largeParser } : {}) },
            adjustInput: money
                ? (raw, delta, current) => {
                      const base = parseNumber(String(raw)) ?? current;
                      return Math.max(0, base + delta * formattedStep(base));
                  }
                : undefined,
        });
    };

    // ---- Nothing pressed: the skills, or the ones the top bar's search shows. ----
    const skills = () =>
        things.val.filter(
            ({ index }) => index > 0 && (!isSearching() || shownBySearch(press.tiles.get(idOf(index))?.node))
        );
    // Every level in one write, then each tile shows its level.
    const setAllLevels = async (plan) => {
        const saved = await setValues(
            selected.val,
            plan.map(({ line, value }) => [line.index, value])
        );
        if (saved?.cancelled) return;
        plan.forEach(({ line, value }) => (line.valueState.val = value));
    };
    const tray = ToolsTray({
        activeId: van.state(""),
        toolsLabel: () => trayLabel(skills().length, skillWord),
        tools: (_, ask) => [
            span({ class: "press-values__label", "aria-hidden": "true" }, "Level"),
            SetAllTool({
                ask,
                // A skill level is 1 or more, and a whole number.
                lines: () =>
                    skills().map(({ index }) => ({
                        index,
                        valueState: getOrCreateState(values, index),
                        max: null,
                        min: 1,
                        refuse: (value) => (Number.isSafeInteger(value) ? null : "whole numbers only"),
                    })),
                word: skillWord,
                write: setAllLevels,
                placeholder: "Same for all",
                disabled: () => unavailable() || !skills().length,
                askedFor: () => selected.val,
                onDone: (result, all) => {
                    if (result?.ok) for (const { index } of all) failureOf(index).val = "";
                },
            }),
            span({ class: "press-values__line", "data-undo-line": "" }),
        ],
    });
    const rest = div(
        { class: "press-values press-values--all" },
        div(
            { class: "press-head__art press-stack", "aria-hidden": "true" },
            ...[2, 1, 0].map((i) =>
                img({
                    alt: "",
                    hidden: () => !skills()[i],
                    src: () => (skills()[i] ? pictureIn(pictureOf(skills()[i].index), stackBox(press)) : NOTHING),
                })
            )
        ),
        tray.node
    );

    // ---- The list: money and the main level, then the skills. ----
    const thingGrid = (className) =>
        PressGrid({ className, style: () => `--art-w: ${tileBox()[0]}; --art-h: ${tileBox()[1]}` });
    const own = thingGrid("levels-grid");
    const grid = thingGrid("levels-grid levels-grid--skills");
    const list = div(
        { class: () => `tabbed-list no-tabs has-tools${isSearching() ? " is-searching" : ""}` },
        div(
            { class: "tabbed-list__body" },
            own,
            div(
                { class: "press-line", hidden: () => !press.sheet.val },
                PressAll(press, () => `Change all ${skills().length} ${skillWord(skills().length)}`)
            ),
            grid
        )
    );
    const side = PressSide({ press, list, name: "Level", rest, detail });
    let shown = "";
    let shownName = "";
    // Tiles stay for the same character and skills; for another character what was typed goes, and the pressed one shows
    // that character's.
    const showThings = (name, next) => {
        const key = JSON.stringify([name, next.map(({ index, title }) => [index, title])]);
        if (key === shown) return;
        shown = key;
        shownName = name;
        for (const failure of failures.values()) failure.val = "";
        things.val = next;
        if (!next.some(({ index }) => idOf(index) === press.open.rawVal)) press.close();
        side.forget();
        tray.drop();
        own.replaceChildren(...buildNodes(() => next.filter(({ index }) => !index).map(thingTile)));
        grid.replaceChildren(...buildNodes(() => next.filter(({ index }) => index).map(thingTile)));
    };

    // Refresh also takes back why a save failed (ClickerPage's does too). The reading after an Undo doesn't: it says why there.
    const refresh = () => {
        for (const failure of failures.values()) failure.val = "";
        return load();
    };
    const load = async () => {
        if (inTurn.busy()) return;
        // Cleared by the player's own load only: the read again after a save that landed in part keeps its warning.
        message.val = "";
        await run(async () => {
            const active = await readCharacterInPlay();
            const [rawNames, rawSkills] = await Promise.all([gga("GetPlayersUsernames"), readCList("SkillNames")]);
            const names = toIndexedArray(rawNames).filter((name) => typeof name === "string" && name.length > 0);
            if (!names.includes(active)) throw new Error(NO_CHARACTER);
            if (!names.includes(selected.val)) selected.val = active;
            const name = selected.val;
            // The shared resolver treats dots and brackets as separators, even inside a name.
            if (/[.[\]]/.test(name))
                throw new Error("This character name cannot be addressed by the game path editor.");
            let levels;
            let money;
            let playerClass;
            if (name === active) {
                [levels, money, playerClass] = await Promise.all([gga("Lv0"), gga("Money"), gga("CharacterClass")]);
            } else {
                const entries = await readGgaEntries("PlayerDATABASE.h", [name], ["Lv0", "Money", "CharacterClass"]);
                ({ Lv0: levels, Money: money, CharacterClass: playerClass } = unwrapH(entries[name]) ?? {});
            }
            levels = toIndexedArray(levels);
            if (!levels.length || !Number.isFinite(money) || !levels.every(Number.isFinite)) {
                throw new Error("Player data is incomplete. Refresh after entering the game.");
            }
            const picture = Number.isFinite(playerClass) ? String(playerClass) : "";
            await Promise.all([
                characterSelector.setCharacters(names),
                loadArt("class", [picture, ...levels.slice(1, 21).map((_, i) => String(42 + i))].filter(Boolean)),
                loadArt("page", [COIN]),
            ]);
            await readCharacterInPlay(active);
            current.val = active;
            classPicture.val = picture;
            pictures.val = Boolean(art.get("class:42"));
            const fields = [
                { index: 0, title: "Main level", value: levels[0] },
                { index: null, title: "Money", value: money },
            ];
            toIndexedArray(rawSkills)
                .slice(0, 20)
                .forEach((skill, offset) => {
                    const index = offset + 1;
                    if (
                        typeof skill === "string" &&
                        /[a-z]/i.test(skill) &&
                        skill !== "Blank" &&
                        Number.isFinite(levels[index]) &&
                        levels[index] >= 0
                    ) {
                        fields.push({ index, title: `${skill.replace(/_/g, " ")} level`, value: levels[index] });
                    }
                });
            fields.forEach(({ index, value }) => {
                getOrCreateState(values, index).val = value;
            });
            showThings(name, fields);
        });
    };

    load();
    return PersistentAccountListPage({
        rootClass: "tab-container scroll-container press-page",
        title: "Levels",
        description: "A character's levels and money. A new level starts its XP at 0; talent points stay.",
        actions: RefreshButton({ onRefresh: refresh, disabled: () => loading.val || inTurn.busy() }),
        toolbar: characterSelector.node,
        state: { loading, error },
        loadingText: "Reading the character",
        errorTitle: "Couldn't read the character",
        initialWrapperClass: "account-list",
        body: div(
            {
                class: () =>
                    joinClasses(
                        "account-list account-list--tabbed levels-page press-boxed",
                        !pictures.val && "no-pictures"
                    ),
            },
            div({ class: "write-status", role: "status", "aria-live": "polite" }, message),
            list,
            side
        ),
    });
};

export default definePage({
    id: "account.player",
    world: "account",
    system: "Player",
    tab: "Levels",
    description: "Character levels and money.",
    keywords: ["Characters"],
    component: PlayerTab,
});

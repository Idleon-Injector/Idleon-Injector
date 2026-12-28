/**
 * Account › Ballot & Meritocracy (#5): both lists' bonuses as the game's own pictures, in colour while they count. The
 * game gives one of each list a week; `wide votebonus` ("Weekly bonuses") gives every switched-on one too. A pressed
 * bonus shows on the right (PressPage.js): the game's sentence and its own switch. With none pressed the same place has
 * the cheat's switch, and Enable all and Disable all for every bonus or the ones the top bar's search shows. What isn't
 * known (whether the cheat runs, or the Ballot's week before its menu loads) is said as such, never as "doesn't count".
 *
 * Reads readComputed("votebonus", "status") (each bonus in the game's words, and the week's one) and saves
 * cheatConfig.wide.votebonus, one { id: "ballot4", on } per bonus. Its default, { id: "all", on: true }, is every bonus
 * on, so the switches show that; the first save writes them out one by one.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { isSearching, shownBySearch } from "../../../menu/pageSearch.js";
import { fetchCheatStates, readComputed } from "../../../services/api.js";
import { art, loadArt, NOTHING } from "../../../services/gamePictures.js";
import { joinClasses, useWriteStatus } from "../../../components/views/account/accountShared.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import {
    bigBox,
    failedFlip,
    pictureIn,
    notSaved,
    PressAll,
    PressGrid,
    PressHead,
    PressSide,
    PressSwitch,
    PressTile,
    tileSwitch,
    stackBox,
    usePress,
} from "../../../components/views/account/components/PressPage.js";
import { ignoreHeldKey } from "../../../components/views/account/autoSave.js";
import { ToolsTray } from "../../../components/views/account/tabShared.js";
import { Said } from "../../../components/inPlace.js";
import {
    AutomationRow,
    createAutomationPicks,
    inTurn,
    showAutomation,
    switchAutomation,
    useAutomationTab,
    usePicksBulk,
    useStillWaiting,
} from "../../../components/views/account/automation.js";

const { div, h2, img, span } = van.tags;

const CHEAT = "wide votebonus";
// The switch for all of them, and one bonus's own.
const ALL = "Weekly bonuses";
const COUNT = "Count every week";
const LISTS = [
    { kind: "ballot", label: "Ballot" },
    { kind: "meritocracy", label: "Meritocracy" },
];
/**
 * The game has only a sentence for each bonus, so its short name is ours: by its place in the game's list, with words
 * of its sentence. A sentence without them is another bonus (a game update's), and stands in full until it is named here.
 */
const NAMES = {
    ballot: [
        ["Damage", "more damage"],
        ["Damage 2", "more damage"],
        ["All Stats", "STR AGI WIS and LUK"],
        ["Defence & Accuracy", "Defence and Accuracy"],
        ["Guild GP", "GP to your guild"],
        ["Kill per Kill", "Kill per Kill"],
        ["AFK Gains", "AFK gain"],
        ["Mining", "Mining EXP"],
        ["Fishing", "Fishing EXP"],
        ["Choppin'", "Choppin' EXP"],
        ["Catching", "Catching EXP"],
        ["3D Printer", "3D Printer"],
        ["Alchemy Liquids", "Alchemy liquids"],
        ["Cooking", "Cooking EXP"],
        ["Dungeon", "Dungeon Credit"],
        ["Class EXP", "Class EXP"],
        ["Eggs & Breeding", "Egg Incubation"],
        ["Sigil EXP", "Sigil EXP"],
        ["Construction", "Construction Build Rate"],
        ["Shrine EXP", "Shrine EXP"],
        ["Artifacts", "Artifact Find"],
        ["New Species", "New Species"],
        ["Gold Nuggets", "Gold Nuggets"],
        ["Divinity", "Divinity PTS"],
        ["Sailing", "Sailing Speed"],
        ["Sneaking", "Sneaking Stealth"],
        ["Golden Food", "Golden Food"],
        ["Drop Rate", "Drop Rate"],
        ["Summoning", "Summoning EXP"],
        ["Farming", "Farming EXP"],
        ["Trapping & Worship", "Trapping EXP"],
        ["Lab EXP", "Lab EXP"],
        ["Equinox Bar", "Equinox Bar"],
        ["Refinery", "Refinery Cycle"],
        ["Monster Cash", "cash earned from monsters"],
    ],
    meritocracy: [
        ["Everything", "everything in the game"],
        ["Gaming Bits", "Gaming Bits"],
        ["Double Snail Mail", "Double Snail Mail"],
        ["Kattlekruk", "Kattlekruk"],
        ["Shiny Critters", "Shiny Critters"],
        ["Damage", "Total Damage"],
        ["Jade", "Jade"],
        ["Monuments", "Monument Reward"],
        ["Palette Luck", "Palette Luck"],
        ["Bonus Ballot", "Bonus Ballot"],
        ["Skill EXP", "Skill EXP"],
        ["Ribbons", "Ribbons"],
        ["Orion & Poppy", "Orion and Poppy"],
        ["PO Boxes", "PO Boxes"],
        ["Stamp Costs", "Stamp Max LV"],
        ["Crystal Mobs", "Crystal Mobs"],
        ["Worship PTS", "Worship PTS"],
        ["Stamina", "Stamina Regeneration"],
        ["Killroy Skulls", "Killroy Skulls"],
        ["Masterclass AFK", "on a Masterclass"],
        ["Vials", "Vials"],
        ["Sigils", "Sigils"],
        ["Starsigns", "Starsigns"],
        ["Slab", "Slab"],
        ["Brain Coral", "Brain Coral"],
        ["Masterclass Drops", "Bones, Dust, and Tachyons"],
        ["Statues", "Statues"],
        ["Class EXP", "Class EXP"],
    ],
};
const nameOf = (kind, index, text) => {
    const [name, words] = NAMES[kind][index] ?? [];
    return words && text.includes(words) ? name : text;
};
// What it gives, out of its sentence: "+125.6%", "1.75x", "+89.7".
const gainOf = (text) => (text.match(/\+?\d[\d.,]*[A-Z]*[x%]/) ?? text.match(/\+\d[\d.,]*/) ?? [""])[0];

// "ballot4" has the Ballot's picture 4. The game has none for Meritocracy's first bonus: it gets the voting box.
const pictureOf = (kind, index) => (kind === "meritocracy" && index === 0 ? "town:Ballot2" : `${kind}:${index}`);
const loadPictures = (keys) => {
    const byKind = {};
    for (const key of keys) (byKind[key.split(":")[0]] ??= []).push(key.split(":")[1]);
    return Promise.all(Object.entries(byKind).map(([kind, names]) => loadArt(kind, names)));
};
const TILE = [52, 52];
/** The three behind one another with nothing pressed: far enough apart to be three pictures (the first two are the same). */
const STACK = [15, 7, 0];

const BallotMeritocracyPage = () => {
    // The cheat isn't an automation, so its entry is the page's: what the cheat states say, read with the page.
    const main = van.state(null);
    const mainNode = div({ class: "auto-main" });
    const bonuses = new Map(); // id -> { id, kind, name, picture, text, gain, gives, stands, failed, refused, tile }
    const ids = van.state([]);
    const pictures = van.state(false);
    const press = usePress({ want: loadPictures });
    const lists = LISTS.map(({ kind, label }) => ({
        kind,
        label,
        week: van.state(""),
        unknown: van.state(false),
        grid: PressGrid(),
    }));

    const isOn = ({ id }) => picks.get(id).on.val;
    /** Whether a bonus counts now: null while that isn't known. */
    const counts = (bonus) => {
        const byCheat = isOn(bonus) && (main.val ? main.val.on : false);
        if (bonus.gives.val || byCheat) return true;
        return bonus.gives.val === null || byCheat === null ? null : false;
    };

    const tileOf = (bonus) =>
        PressTile({
            press,
            id: bonus.id,
            name: bonus.name,
            // Colour or not says whether it counts; the words are for a screen reader, and for a page without pictures.
            note: () =>
                span(
                    { class: bonus.gives.val ? "votes-week" : "" },
                    bonus.gain.val,
                    counts(bonus)
                        ? ""
                        : span(
                              { class: "press-off" },
                              counts(bonus) === null ? " Not known if it counts" : " Doesn't count"
                          )
                ),
            picture: bonus.picture,
            art: () => pictureIn(bonus.picture, TILE, 2),
            search: bonus.text.val,
            failed: () => notSaved(failedFlip(bonus.failed, isOn(bonus))),
            bare: () => !counts(bonus),
            // While the cheat is off none counts, on or not: the right side says so, with the way back.
            ...tileSwitch({ ...switchOf(bonus), shut: () => main.val?.on === false }),
        });

    let signature = "";
    const show = (status) => {
        const read = LISTS.flatMap(({ kind }) =>
            status[kind].bonuses.map(({ id, text }, index) => {
                // The Ballot's is null before its menu loads. Its second bonus stands in for a winner out of reach.
                const { active, standIn } = status[kind];
                const stands = index === 1 && Boolean(standIn);
                const gives = active === null ? null : active === index || stands;
                return { id, kind, index, text, name: nameOf(kind, index, text), gives, stands };
            })
        );
        for (const { id, kind, index, text, name, gives, stands } of read) {
            if (!bonuses.has(id))
                bonuses.set(id, {
                    id,
                    kind,
                    picture: pictureOf(kind, index),
                    text: van.state(""),
                    gain: van.state(""),
                    gives: van.state(false),
                    stands: van.state(false),
                    failed: van.state(null),
                    refused: van.state(""), // what "Turn on" couldn't do
                });
            const bonus = bonuses.get(id);
            bonus.name = name;
            bonus.text.val = text;
            bonus.gain.val = gainOf(text);
            bonus.gives.val = gives;
            bonus.stands.val = stands;
        }
        for (const list of lists) {
            const own = read.filter(({ kind }) => kind === list.kind);
            list.unknown.val = status[list.kind].active === null;
            list.week.val = own.find(({ gives, stands }) => gives && !stands)?.name ?? "";
        }
        // An amount follows the multipliers, which the switches change: only other bonuses make the tiles again.
        const now = JSON.stringify(read.map(({ id, name }) => [id, name]));
        if (now === signature) return;
        signature = now;
        side.forget();
        if (!read.some(({ id }) => id === press.open.val)) press.close();
        for (const list of lists)
            list.grid.replaceChildren(
                ...read
                    .filter(({ kind }) => kind === list.kind)
                    // The page search's rows: Enable all acts only on the ones it shows.
                    .map(({ id }) => (picks.get(id).row = bonuses.get(id).tile = tileOf(bonuses.get(id))))
            );
        ids.val = read.map(({ id }) => id);
    };

    const tab = useAutomationTab({
        label: "Ballot & Meritocracy",
        cheats: [],
        read: async (_, cheatConfig) => {
            const [status, states] = await Promise.all([readComputed("votebonus", "status"), fetchCheatStates()]);
            showAutomation(main, {
                cheat: CHEAT,
                label: ALL,
                on: Boolean(states?.data?.wide?.votebonus),
                startup: true,
                status: "Every bonus that is on counts every week.",
                whenOff: "Only this week's bonuses count.",
            });
            if (!mainNode.firstChild)
                mainNode.append(
                    AutomationRow({
                        entry: main,
                        // Queued, so it reads after every save asked for before it (a bonus save already calls
                        // tab.afterSave in turn).
                        onSwitched: () => {
                            for (const { refused } of bonuses.values()) refused.val = "";
                            return inTurn(tab.afterSave, tab.waiting.onLate);
                        },
                        what: "cheat",
                    })
                );
            if (!ids.val.length) {
                // The first list's are asked before it shows; the rest come as they get near the screen.
                const first = status.ballot.bonuses.map((_, index) => pictureOf("ballot", index));
                await loadPictures(first);
                pictures.val = first.some((key) => art.get(key));
            } else
                void press.again().then(() => {
                    pictures.val ||= [...bonuses.values()].some(({ picture }) => art.get(picture));
                });
            ids.val = LISTS.flatMap(({ kind }) => status[kind].bonuses.map(({ id }) => id));
            picks.sync(cheatConfig.wide.votebonus);
            show(status);
        },
    });
    // Switching a bonus on switches the cheat on too (now and at start), in the same save; after every save the page
    // reads the game again.
    const picks = createAutomationPicks("votebonus", {
        path: ["wide", "votebonus"],
        cheat: CHEAT,
        entry: main,
        afterSave: tab.afterSave,
        item: "a bonus",
        // Nothing picked yet ({ id: "all", on: true }): every bonus the last read listed is on.
        fromConfig: (held) =>
            held.some(({ id, on }) => id === "all" && on) ? ids.val.map((id) => ({ id, on: true })) : held,
    });

    /** A save that worked wrote every pick to the file: a bonus that lacked only that is saved now. */
    const written = () => {
        for (const bonus of bonuses.values()) {
            if (bonus.fileLacks) bonus.failed.val = null;
            bonus.fileLacks = false;
        }
    };

    /** Whether a bonus counts every week: its picture's circle, and its switch on the right (`onLate`: useStillWaiting's). */
    const switchOf = (bonus, onLate = null) => ({
        thing: bonus.name,
        checked: () => isOn(bonus),
        failed: bonus.failed,
        onFlip: async (on) => {
            const saved = await useWriteStatus().run(() => picks.set(bonus.id, { on }, onLate));
            bonus.fileLacks = Boolean(saved.error?.fileOnly);
            if (saved.ok) written();
            // Switching one on puts the cheat on too, now and at start.
            if (saved.ok && on) bonus.refused.val = "";
            return saved;
        },
    });

    // ---- A pressed bonus ----
    const detail = (id) => {
        const bonus = bonuses.get(id);
        const late = useStillWaiting();
        // While the cheat is off no bonus counts, whatever its own switch says: said here, with the way out beside it.
        const paused = () => Boolean(main.val) && main.val.on === false && !bonus.gives.val;
        const turning = useWriteStatus();
        const turnOn = ActionButton({
            label: "Turn on",
            status: turning.status,
            buttonProps: { hidden: () => !paused(), onkeydown: ignoreHeldKey },
            onClick: async (e) => {
                e.preventDefault();
                bonus.refused.val = "";
                const { ok, error } = await turning.run(() =>
                    switchAutomation(CHEAT, true, late.onLate, true, main).finally(() => inTurn(tab.afterSave))
                );
                if (!ok)
                    bonus.refused.val = main.val.on
                        ? `On now, but not at the next start: ${error.message}`
                        : error.message;
                // The button goes with what it was for: the keys stay on the line.
                if (!paused() && [turnOn, document.body].includes(document.activeElement))
                    row.querySelector("input").focus({ preventScroll: true });
            },
        });
        const note = () => {
            if (late.notice.val) return late.notice.val;
            if (bonus.refused.val) return bonus.refused.val;
            if (bonus.stands.val) return "It counts now: this week's one needs a world you haven't reached.";
            if (bonus.gives.val) return "This week's bonus: it counts either way.";
            if (main.val.on === null) return `Not known if ${ALL.toLowerCase()} are on: press Refresh.`;
            if (!paused()) return "";
            return bonus.gives.val === null
                ? `${ALL} are off. This week's one isn't known yet.`
                : `${ALL} are off: nothing here counts.`;
        };
        const row = PressSwitch({
            ...switchOf(bonus, late.onLate),
            label: COUNT,
            note,
            action: turnOn,
        });
        const twin = [...bonuses.values()].find((other) => other !== bonus && other.text.val === bonus.text.val);
        return div(
            { class: () => joinClasses("press-lines", paused() && "is-paused") },
            PressHead({
                art: img({ alt: "", src: () => pictureIn(bonus.picture, bigBox(press)) }),
                name: bonus.name,
                lines: [() => bonus.text.val, twin ? "The game lists this one twice." : null].filter(Boolean),
            }),
            row,
            Notice(() => !press.sheet.val)
        );
    };

    // ---- Nothing pressed: every bonus, or the ones the top bar's search shows. ----
    // Once the game took it, no bonus it covered is "Not saved" any more.
    const setAll = async (covered, on, onLate) => {
        const saved = () => {
            for (const id of covered) bonuses.get(id).failed.val = null;
        };
        await picks.setAll(covered, on, onLate).catch((error) => {
            if (error.fileOnly) saved();
            throw error;
        });
        saved();
        written();
    };
    const bulk = usePicksBulk({
        targets: () => [[{ ...picks, setAll }, ids.val]],
        // With every bonus on it still has work while the cheat is off now or at start: switching it on.
        done: (on, total) => on === total && Boolean(main.val?.on) && tab.atStart(CHEAT),
        words: ["bonus", "bonuses"],
        waiting: tab.waiting,
        loading: () => tab.loading.val,
        retry: "It's lost at the next start.",
    });
    // The game has the picks and the file doesn't: this sends them once more as they are, which neither Enable all nor
    // Disable all does.
    const resaving = useWriteStatus();
    const resaved = van.state(null); // what was said before it worked
    const SaveAgain = () =>
        ActionButton({
            label: "Save again",
            status: resaving.status,
            buttonProps: { hidden: () => !(picks.fileBehind() && said.val?.kind === "failed") },
            onClick: async (e) => {
                e.preventDefault();
                const before = bulk.said.val;
                const { ok } = await resaving.run(() => picks.resave(tab.waiting.onLate));
                if (!ok) return;
                resaved.val = before;
                written();
            },
        });
    const shown = () =>
        ids.val.map((id) => bonuses.get(id)).filter((bonus) => bonus?.tile && shownBySearch(bonus.tile));
    const stacked = (at) => (isSearching() ? shown()[STACK.indexOf(at)] : shown()[at]);
    const said = tab.waiting.over({
        get val() {
            return bulk.said.val === resaved.val ? null : bulk.said.val;
        },
    });
    const countLine = () => {
        const now = shown().map(counts);
        const n = now.filter(Boolean).length;
        const words = `${n} ${n === 1 ? "counts" : "count"} now`;
        return now.includes(null) ? `At least ${words}` : words;
    };
    const tray = ToolsTray({ activeId: van.state(""), toolsLabel: bulk.label, tools: (_, ask) => bulk.tools(ask) });
    const rest = div(
        { class: "press-values press-values--all auto-rest" },
        div(
            { class: "press-head__art press-stack", "aria-hidden": "true" },
            ...STACK.map((at) =>
                img({
                    alt: "",
                    hidden: () => !stacked(at),
                    src: () => (stacked(at) ? pictureIn(stacked(at).picture, stackBox(press)) : NOTHING),
                })
            )
        ),
        div(
            { class: "auto-rest__title" },
            bulk.label,
            div(
                { class: () => joinClasses("press-values__where", said.val?.kind === "failed" && "is-said") },
                span({ role: "status" }, () => said.val?.text ?? countLine()),
                SaveAgain()
            )
        ),
        mainNode,
        tray.node
    );

    // What the part for all of them says, said too while a bonus stands in its place (under it, where nothing moves) or it
    // is a sheet (over the list).
    const Notice = (here) =>
        div(
            { class: "auto-notice", hidden: () => !said.val || !here() },
            Said({ said, className: "said--line" }),
            SaveAgain()
        );
    const list = div(
        { class: () => joinClasses("tabbed-list no-tabs has-tools", isSearching() && "is-searching") },
        div(
            { class: "tabbed-list__head" },
            Notice(() => press.sheet.val),
            div({ class: "press-line", hidden: () => !press.sheet.val }, PressAll(press))
        ),
        div(
            { class: "tabbed-list__body" },
            ...lists.map(({ label, week, unknown, grid }) =>
                div(
                    { class: "account-section press-part" },
                    div(
                        { class: "account-section__header" },
                        h2({ class: "account-section__title" }, label),
                        span({ class: "votes-now", hidden: () => !week.val && !unknown.val }, "This week ", () =>
                            span({ class: week.val ? "votes-now__name" : "" }, week.val || "isn't known yet")
                        )
                    ),
                    grid
                )
            )
        )
    );
    const side = PressSide({ press, list, name: "Bonus", rest, detail });

    tab.load();
    // The player's own Refresh takes back what failed.
    const refresh = () => {
        for (const { failed, refused } of bonuses.values()) {
            failed.val = null;
            refused.val = "";
        }
        return tab.load();
    };

    return PersistentAccountListPage({
        rootClass: "tab-container scroll-container press-page",
        title: "Ballot & Meritocracy",
        description: "The weekly bonuses, every week instead of one.",
        actions: RefreshButton({ onRefresh: refresh, disabled: () => tab.loading.val || bulk.busy() }),
        state: { loading: tab.loading, error: tab.error },
        loadingText: "Reading the bonuses",
        errorTitle: "Couldn't read the bonuses",
        initialWrapperClass: "account-list",
        body: div(
            {
                class: () =>
                    joinClasses(
                        "account-list account-list--tabbed press-boxed auto-press votes-page",
                        !pictures.val && "no-pictures"
                    ),
            },
            list,
            side
        ),
    });
};

// Its lines, for the menu's search.
const lines = async () => {
    const status = await readComputed("votebonus", "status");
    return LISTS.flatMap(({ kind }) =>
        status[kind].bonuses.map(({ text }, index) => [nameOf(kind, index, text), text])
    );
};

export default definePage({
    id: "account.votebonus",
    world: "account",
    system: "Ballot & Meritocracy",
    description: "Which weekly bonuses count every week.",
    keywords: ["Ballot", "Meritocracy", "Vote", "Bonus Ballot", "Guild GP", "Shiny", "wide votebonus"],
    lines,
    component: BallotMeritocracyPage,
});

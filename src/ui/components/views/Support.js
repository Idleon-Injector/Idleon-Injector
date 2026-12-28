/**
 * Support (#411): what the account check finds in the save, then three steps to get help from lumbot. The check is
 * read fresh each time the page opens and after each Fix; the help report reads the same check, so the two match.
 * Fix is offered only where the check says how (NaN, Infinity, an amount's fraction, a vial over 13, a stored item that
 * doesn't exist),
 * and the server copies the save first ("Before fix"), so History > Backups takes it back. Copy report builds the help report fresh on each press (the
 * server's /api/support-report) and puts it on the clipboard; Open Discord goes to #ask-lumbot; the player pastes it in
 * their thread. The report itself stays folded away under "See what's in it" (Lumi: shown in full it "makes the page
 * scary"), and opening it shows the exact text that gets pasted.
 */
import van from "../../vendor/van-1.6.0.js";
import store from "../../state/store.js";
import { VIEWS, IS_ELECTRON } from "../../state/constants.js";
import { Icons } from "../../assets/icons.js";
import { fetchAccountCheck, fetchSupportReport, fixAccountProblem } from "../../services/api.js";
import { copyToClipboard } from "../../utils/index.js";
import { AccountTabHeader } from "./account/components/AccountTabHeader.js";
import { RowTitles } from "./account/components/AccountRow.js";
import { Said, replay, useSaid } from "../inPlace.js";
import { clearCaches } from "./account/undo.js";
import { CHARACTER_CHANGED, NO_CHARACTER, cleanName, normalCase } from "./account/accountShared.js";
import { keyName } from "./saveKeyNames.js";

const { div, span, button, a, kbd, pre, h4, dl, dt, dd } = van.tags;

export const ASK_LUMBOT_URL = "https://discord.com/channels/1474771518071378127/1510616432675782697";
const COPIED_MS = 2500;

/** The menu's keys (App.js). */
const KEYS = [
    ["Search the menu", "Ctrl K"],
    ["Search this page", "/"],
    ["Cheats", "1"],
    ["Settings", "3"],
    ["Value search", "4"],
    ["DevTools", "5"],
];

/** Copy from a press that waited for the server: the old way first (it works in the game's frame), then the new one. */
const copyText = async (text) => {
    if (copyToClipboard(text)) return true;
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        return false;
    }
};

/** One step, the shared row: its number, what to do with a short line under it, and its control at the end. */
const Step = (n, bonus, name, ...controls) =>
    div(
        { class: "account-row support-step" },
        span({ class: "account-row__index" }, String(n)),
        div({ class: "account-row__info" }, RowTitles({ bonus, name })),
        div({ class: "account-row__controls" }, ...controls)
    );

const SLOT_WORDS = {
    inventory: "Inventory slot",
    chest: "Storage tab",
    equipment: "Equipment slot",
    tool: "Tool slot",
    food: "Food slot",
};
const STAMP_TABS = ["Combat", "Skills", "Misc"];
// What makes the game's windows disappear, by what the check says is wrong with it.
const WINDOW_LINES = {
    "is no monster": (whose) => `${whose} AFK target is broken`,
    "is no class": (whose) => `${whose} class is broken`,
    "is no storage tab": () => "The open storage tab doesn't exist",
    "is no players page": () => "The open Players page doesn't exist",
    "is no attack page": () => "The open attack page is broken",
    "is no whole number": () => "The minigame high score is broken",
    "is no server": () => "The server you play on doesn't exist",
    "is no language": () => "The game's language doesn't exist",
    "is no storage button": () => "A storage button is broken",
};
const LEVELS = new Set(["vial", "stamp"]);
// The check's limits in the page's words; a limit that only lumbot reads (a row's shape) isn't shown.
const HINTS = { "Item amounts are whole": "Amounts are whole numbers", "Should be a map": "" };

/** Where storage shows a slot: "Storage tab 3, slot 5", "Storage tab 3, slots 5 to 7". A tab holds 24. */
const storageSlot = (n, to) => {
    const at = (slot) => [Math.ceil(slot / 24), ((slot - 1) % 24) + 1];
    const [tab, first] = at(n);
    if (!to) return `Storage tab ${tab}, slot ${first}`;
    const [lastTab, last] = at(to);
    return tab === lastTab
        ? `Storage tab ${tab}, slots ${first} to ${last}`
        : `Storage tab ${tab}, slot ${first} to tab ${lastTab}, slot ${last}`;
};

/**
 * Where a problem is, in the player's words: the game's place for it when the check knows one ("Inventory slot 4
 * (Copper Ore)", "Copper Corona", "Stamp 6 in Combat", "Account option 199"), else the system's name ("Research").
 */
const placeWords = ({ path, place }) => {
    const [, owner, inside] = /^(?:PlayerDATABASE\.h\.([^.]+)\.(?:h\.)?)?(.*)$/.exec(path);
    if (!place) {
        // Which part of the system, so two problems in it don't read the same: "Research, part 9".
        const part = /^\w+\[(\d+)\]\[/.exec(inside)?.[1];
        const name = `${keyName(inside.split(/[.[]/)[0])}${part ? `, part ${Number(part) + 1}` : ""}`;
        return { text: `${name}${owner ? ` (${owner})` : ""}`, kind: null };
    }
    const numbers = place.to ? `${place.n} to ${place.to}` : `${place.n}`;
    const many = place.to ? "s" : "";
    let text;
    if (SLOT_WORDS[place.kind]) {
        const slots =
            place.kind === "chest" ? storageSlot(place.n, place.to) : `${SLOT_WORDS[place.kind]}${many} ${numbers}`;
        text = `${slots}${place.name ? ` (${cleanName(place.name)})` : ""}`;
        if (owner) text = `${owner}'s ${text[0].toLowerCase()}${text.slice(1)}`;
    } else if (place.kind === "vial") text = place.name ? normalCase(place.name) : `Vial${many} ${numbers}`;
    else if (place.kind === "stamp")
        text = place.name ? cleanName(place.name) : `Stamp${many} ${numbers} in ${STAMP_TABS[place.tab]}`;
    else if (place.kind === "character") text = place.name ?? `Characters ${numbers}`;
    else if (place.kind === "outpost") text = `The outpost on ${cleanName(place.name, `map ${place.n}`)}`;
    else text = `Account option ${numbers}`;
    return { text, kind: place.kind };
};

/** A problem as its row says it: what's wrong in plain words, and the game's limit under it. */
const problemWords = (problem) => {
    const { text, kind } = placeWords(problem);
    const many = problem.count > 1;
    const { what } = problem;
    const slot = Boolean(SLOT_WORDS[kind]);
    let line = `${text} ${what}`;
    if (WINDOW_LINES[what]) {
        const owner = /^PlayerDATABASE\.h\.([^.]+)\./.exec(problem.path)?.[1];
        line = WINDOW_LINES[what](owner ? `${owner}'s` : "Your");
    } else if (/^holds an item /.test(what))
        line = `${text}: ${many ? what.replace("holds an item", "items").replace("doesn't", "don't").replace("a picture", "pictures") : what.slice(6)}`;
    else if (many && what === "has nothing saved") line = `${text} have nothing saved`;
    else if (/^is (NaN|-?Infinity|not a number)$/.test(what)) {
        if (slot) line = `${text}: the amount${many ? "s are" : " is"} broken`;
        else if (LEVELS.has(kind)) line = `${text}: the level${many ? "s are" : " is"} broken`;
        else if (kind) line = `${text} is broken`;
        else line = many ? `${text}: ${problem.count} values are broken` : `${text}: a value is broken`;
    } else if (what === "has a fraction") line = `${text}: the amount${many ? "s have fractions" : " has a fraction"}`;
    else if (kind === "vial" && /^is \d/.test(what)) line = `${text} ${many ? "are" : "is"} level ${what.slice(3)}`;
    else if (what === "is below 0") line = `${text}: the amount${many ? "s are" : " is"} below 0`;
    else if (what === "is empty")
        line = slot
            ? `${text}: the amount${many ? "s are" : " is"} missing`
            : kind && kind !== "outpost" // one outpost, many values
              ? `${text} ${many ? "are" : "is"} empty`
              : `${text}: ${many ? `${problem.count} parts are` : "a part is"} empty`;
    else if (/^has \d+ rows$/.test(what)) line = `${text}: ${what.split(" ")[1]} saved`;
    else if (what === "is a list") line = `${text}: saved the wrong way`;
    const limit = /^A filled one/.test(problem.limit) ? "" : (HINTS[problem.limit] ?? problem.limit);
    return { line, hint: limit };
};

const hidesWindows = ({ limit }) => limit.startsWith("Makes the game's windows disappear");

/** A failed fix in a few words: the game's refusals in the menu's own lines, anything else as a retry. */
const fixFailure = (error) =>
    error?.message === NO_CHARACTER
        ? NO_CHARACTER
        : error?.message === CHARACTER_CHANGED
          ? CHARACTER_CHANGED
          : "Couldn't fix. Try again.";

/** The account check's panel: "Your save: 2 problems", a line per problem with Fix where it can, then the shadowban. */
const SaveCheck = () => {
    const check = van.state(null);
    const failed = van.state(false);
    const reading = van.state(false);
    const fixing = van.state(""); // the path a fix runs on
    const headSaid = useSaid(8000);
    const rowSaids = new Map(); // a failed fix stays on its row through the re-reads
    const rowSaid = (path) => rowSaids.get(path) ?? rowSaids.set(path, useSaid()).get(path);
    const fixButtons = new Map(); // each row's Fix as last drawn, by path: a re-read draws the rows again
    const heading = h4({ class: "support-check__title", tabindex: "-1" });
    let newest = 0;

    /** Read the check again; only the newest answer is shown. */
    const read = async () => {
        const ticket = ++newest;
        reading.val = true;
        try {
            const { check: found } = await fetchAccountCheck();
            if (ticket !== newest) return;
            check.val = found;
            failed.val = false;
        } catch {
            if (ticket === newest) failed.val = true;
        } finally {
            if (ticket === newest) reading.val = false;
        }
    };

    const fix = async (problem, pressed) => {
        if (fixing.val) return;
        const hadFocus = document.activeElement === pressed;
        const character = check.val.character;
        fixing.val = problem.path;
        headSaid.clear();
        rowSaid(problem.path).clear();
        // The values that landed change the totals the game keeps built from them. A failed fix may have landed some
        // too; clearing a total nothing changed only makes the game build it again.
        const clear = () => clearCaches(problem.fix.map((write) => write.path.replace(/^gga\./, "")));
        try {
            const answer = await fixAccountProblem(problem.path, character);
            const cleared = await clear();
            await read();
            // The game sets its windows up again on each map, once nothing stops that any more. The fix's own check says
            // so: the page's may still be the old one, while news of the check has it read once more.
            const left = (answer.check ?? check.val)?.problems;
            const windows = hidesWindows(problem) && !left?.some(hidesWindows);
            headSaid.say(
                "done",
                `${answer.before ? "Fixed." : "Already fixed."}${windows ? " Change maps to get the windows back." : ""}${cleared ? "" : " Totals may be off. Refresh."}${
                    answer.before ? " Undo it in History › Backups." : ""
                }`
            );
        } catch (error) {
            await clear();
            await read();
            const still = check.val?.problems.some((p) => p.path === problem.path);
            (still ? rowSaid(problem.path) : headSaid).say("failed", fixFailure(error));
        } finally {
            fixing.val = "";
        }
        // The re-read draws the rows again: focus goes back to the row's Fix when the row is still there (a failure),
        // or to the panel's title when it went. Focus the player moved elsewhere meanwhile stays there.
        if (hadFocus && (document.activeElement === document.body || !document.activeElement)) {
            const again = fixButtons.get(problem.path);
            (again?.isConnected ? again : heading).focus({ preventScroll: true });
        }
    };

    const Problem = (problem) => {
        const words = problemWords(problem);
        const said = rowSaid(problem.path);
        const fixButton =
            problem.fix &&
            button(
                {
                    type: "button",
                    class: "btn-quiet btn-sm support-fix",
                    "aria-busy": () => String(fixing.val === problem.path),
                    // Stays enabled while a fix runs, so focus stays put; a press meanwhile does nothing.
                    onclick: () => fix(problem, fixButton),
                    onmousedown: (e) => e.preventDefault(),
                },
                span({ class: "support-fix__face", "aria-hidden": () => String(fixing.val === problem.path) }, "Fix"),
                span(
                    { class: "support-fix__face", "aria-hidden": () => String(fixing.val !== problem.path) },
                    "Fixing…"
                )
            );
        if (fixButton) fixButtons.set(problem.path, fixButton);
        return div(
            {
                class: `account-row support-problem ${fixButton ? "support-problem--fix" : ""}`,
                "data-path": problem.path,
            },
            span({ class: "account-row__index support-problem__mark", "aria-hidden": "true" }, Icons.Warning()),
            div(
                { class: "account-row__info" },
                RowTitles({
                    bonus: words.line,
                    name: words.hint,
                    note: problem.switchTo ? `Play ${problem.switchTo} to fix it.` : null,
                })
            ),
            div(
                { class: "account-row__controls" },
                Said({ said: said.said, className: "support-said" }),
                fixButton || null
            )
        );
    };

    // Each opening reads the save again, and so does news of the check from elsewhere (the check at start, a report)
    // while the page is open, so the list is never an old one.
    van.derive(() => {
        void store.app.saveBroken;
        if (store.app.activeTab === VIEWS.SUPPORT.id) void read();
    });

    const count = () => {
        const { problems, total } = check.val;
        const listed = problems.reduce((n, p) => n + p.count, 0);
        const n = `${problems.length}${total > listed ? "+" : ""}`;
        return problems.length ? `${n} problem${n === "1" ? "" : "s"}` : "no problems";
    };

    return div(
        { class: "tabbed-list no-tabs is-short support-check" },
        div(
            { class: "support-check__head" },
            span(
                {
                    class: () => `support-check__icon ${check.val?.problems.length && !failed.val ? "is-broken" : ""}`,
                    "aria-hidden": "true",
                },
                () => (!check.val || failed.val ? span() : check.val.problems.length ? Icons.Warning() : Icons.Check())
            ),
            van.add(heading, () =>
                failed.val ? "Couldn't check your save." : check.val ? `Your save: ${count()}` : "Checking your save…"
            ),
            Said({ said: headSaid.said, className: "support-check__said" }),
            () =>
                failed.val
                    ? button(
                          {
                              type: "button",
                              class: "btn-quiet btn-sm support-check__again",
                              "aria-busy": () => String(reading.val),
                              onclick: () => !reading.val && read(),
                          },
                          () => (reading.val ? "Checking…" : "Check again")
                      )
                    : span()
        ),
        () =>
            div(
                { class: "tabbed-list__body support-check__body" },
                ...(check.val && !failed.val
                    ? [
                          ...check.val.problems.map(Problem),
                          check.val.shadowban &&
                              div(
                                  { class: "account-row support-problem support-problem--quiet" },
                                  span({ class: "account-row__index" }),
                                  div(
                                      { class: "account-row__info" },
                                      RowTitles({
                                          bonus: "Shadowban is on",
                                          name: check.val.shadowban.why.length
                                              ? `Kept on by: ${check.val.shadowban.why.join(", ")}`
                                              : "",
                                      })
                                  )
                              ),
                      ].filter(Boolean)
                    : [])
            )
    );
};

export const Support = () => {
    const text = van.state(""); // the last report built: what was copied, or what opening the fold made
    const building = van.state(false);
    const copied = van.state(false);
    const open = van.state(false);
    const copySaid = useSaid();
    const openSaid = useSaid();
    let copiedTimer = null;
    let newest = 0;

    /** A fresh report, or null when it couldn't be built (said at `say`). Only the newest answer is kept. */
    const build = async (say) => {
        const ticket = ++newest;
        building.val = true;
        try {
            const { text: made } = await fetchSupportReport();
            if (ticket !== newest) return null;
            text.val = made;
            return made;
        } catch {
            if (ticket === newest) say("failed", "Couldn't make the report. Try again.");
            return null;
        } finally {
            if (ticket === newest) building.val = false;
        }
    };

    const copyButton = button(
        {
            type: "button",
            class: () => `btn-main btn-sm support-copy ${copied.val ? "is-copied" : ""}`,
            disabled: building,
            "aria-busy": () => String(building.val),
            onclick: async () => {
                if (building.val) return;
                const pressedWithFocus = document.activeElement === copyButton;
                copySaid.clear();
                clearTimeout(copiedTimer);
                copied.val = false;
                const made = await build(copySaid.say);
                if (made === null) return;
                const had = document.activeElement;
                const ok = await copyText(made);
                // The old way's hidden field takes focus and leaves it on nothing: give it back, to the button when the
                // button lost it while greyed. Focus the player moved elsewhere meanwhile stays there.
                if (document.activeElement === document.body)
                    (had === document.body && pressedWithFocus ? copyButton : had)?.focus({ preventScroll: true });
                if (!ok) return copySaid.say("failed", "Couldn't copy. Try again.");
                copied.val = true;
                replay(copyButton, "confirmed");
                copiedTimer = setTimeout(() => (copied.val = false), COPIED_MS);
            },
        },
        // Both words keep their room, so the button never changes width.
        span({ class: "support-copy__face", "aria-hidden": () => String(copied.val) }, Icons.Copy(), "Copy report"),
        span({ class: "support-copy__face is-done", "aria-hidden": () => String(!copied.val) }, Icons.Check(), "Copied")
    );

    const discord = a(
        {
            class: "btn-quiet btn-sm support-open",
            href: ASK_LUMBOT_URL,
            target: "_blank",
            rel: "noopener",
            onclick: async (e) => {
                // The desktop app opens links through the injector, like the sidebar's.
                if (!IS_ELECTRON) return;
                e.preventDefault();
                openSaid.clear();
                const failed = await store.openExternalUrl(ASK_LUMBOT_URL);
                if (failed) openSaid.say("failed", "Couldn't open Discord. Try again.");
            },
        },
        "Open Discord",
        Icons.Arrow({ class: "support-open__arrow" })
    );

    const toggle = button(
        {
            type: "button",
            class: "support-peek",
            "aria-expanded": () => String(open.val),
            "aria-controls": "support-report-text",
            // Each opening builds the report again, so it shows what a copy would paste now, or why it couldn't.
            onclick: () => {
                open.val = !open.val;
                if (!open.val) return;
                text.val = "";
                if (!building.val) void build(() => {});
            },
        },
        Icons.Chevron({ dir: "down", class: "support-peek__chevron" }),
        "See what's in it"
    );

    return div(
        { id: VIEWS.SUPPORT.id, class: "tab-pane account-tab-layout" },
        div(
            { class: "account-sub-tab-content" },
            div(
                { class: "account-sub-tab-pane active history-pane support-page" },
                AccountTabHeader({ title: "Support", description: "Something broke? lumbot can look at it." }),
                div(
                    { class: "support-parts" },
                    div(
                        { class: "support-help" },
                        SaveCheck(),
                        div(
                            { class: "tabbed-list no-tabs is-short support-steps" },
                            div(
                                { class: "tabbed-list__body" },
                                Step(
                                    1,
                                    "Copy the report",
                                    "Nothing private in it.",
                                    Said({ said: copySaid.said, className: "support-said" }),
                                    copyButton
                                ),
                                Step(
                                    2,
                                    "Open Discord",
                                    "Go to #ask-lumbot.",
                                    Said({ said: openSaid.said, className: "support-said" }),
                                    discord
                                ),
                                Step(
                                    3,
                                    "Paste it in your lumbot thread",
                                    "Add what went wrong.",
                                    kbd({ class: "menu-bar__kbd support-kbd" }, "Ctrl V")
                                )
                            )
                        ),
                        div({ class: "support-peek-line" }, toggle),
                        div({ id: "support-report-text", class: "support-report", hidden: () => !open.val }, () =>
                            text.val
                                ? pre(
                                      { class: "support-report__text", tabindex: "0", "aria-label": "The report" },
                                      text.val
                                  )
                                : div(
                                      { class: "support-report__wait", role: "status" },
                                      building.val ? "Reading your save…" : "Couldn't make the report. Try again."
                                  )
                        )
                    ),
                    dl(
                        { class: "support-keys" },
                        ...KEYS.map(([what, key]) =>
                            div(
                                { class: "support-keys__row" },
                                dt(what),
                                dd(kbd({ class: "menu-bar__kbd support-kbd" }, key))
                            )
                        )
                    )
                )
            )
        )
    );
};

/**
 * Support (#411): three steps to get help from lumbot. Copy report builds the help report fresh on each press (the
 * server's /api/support-report) and puts it on the clipboard; Open Discord goes to #ask-lumbot; the player pastes it in
 * their thread. The report itself stays folded away under "See what's in it" (Lumi: shown in full it "makes the page
 * scary"), and opening it shows the exact text that gets pasted.
 */
import van from "../../vendor/van-1.6.0.js";
import store from "../../state/store.js";
import { VIEWS, IS_ELECTRON } from "../../state/constants.js";
import { Icons } from "../../assets/icons.js";
import { fetchSupportReport } from "../../services/api.js";
import { copyToClipboard } from "../../utils/index.js";
import { AccountTabHeader } from "./account/components/AccountTabHeader.js";
import { RowTitles } from "./account/components/AccountRow.js";
import { Said, replay, useSaid } from "../inPlace.js";

const { div, span, button, a, kbd, pre } = van.tags;

export const ASK_LUMBOT_URL = "https://discord.com/channels/1474771518071378127/1510616432675782697";
const COPIED_MS = 2500;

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
                        ? pre({ class: "support-report__text", tabindex: "0", "aria-label": "The report" }, text.val)
                        : div(
                              { class: "support-report__wait", role: "status" },
                              building.val ? "Reading your save…" : "Couldn't make the report. Try again."
                          )
                )
            )
        )
    );
};

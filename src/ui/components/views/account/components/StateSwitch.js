import van from "../../../../vendor/van-1.6.0.js";
import { captureGesture, lastUndone } from "../../../../services/changeLog.js";
import { SUCCESS_MS, isMaybeSaved, saveFailureReason } from "../autoSave.js";
import { joinClasses, resolveValue } from "../accountShared.js";

const { input, label, span } = van.tags;

// What one switch is saving, by the `failed` its page keeps for it: a tile's circle and the switch on the right are two
// ways to press the same one.
const inHand = new WeakMap();

/**
 * The saves of a switch's flips: `ask(on)` saves the newest one, `pending` what is asked for while saves run (null once
 * they settle). StateSwitch says the rest. `ask` resolves to false where a save that ran already takes the flip along.
 */
export const useFlips = ({ checked, onFlip, failed, queueEach = false }) => {
    if (!inHand.has(failed))
        inHand.set(failed, {
            pending: van.state(null),
            own: van.state(null),
            timer: null,
            saving: null,
            wanted: null,
        });
    const hand = inHand.get(failed);
    const { pending, own } = hand;
    const isOn = () => Boolean(resolveValue(checked));
    const ask = async (next) => {
        // The newest flip, with the click that made it (so its save is named after this switch even when it waits).
        hand.wanted = { on: next, inGesture: captureGesture() };
        pending.val = next;
        if (hand.saving && !queueEach) return false; // the save running now picks up the newest flip when it ends
        // A shared queue must receive each click now, before a later click on a different control.
        const mine = (hand.saving = {});
        let unread = false;
        try {
            while (hand.wanted !== null && (unread || hand.wanted.on !== isOn())) {
                const { on, inGesture } = hand.wanted;
                hand.wanted = null;
                failed.val = null;
                clearTimeout(hand.timer);
                own.val = "loading";
                let outcome;
                try {
                    outcome = await inGesture(() => onFlip(on));
                } catch (error) {
                    outcome = { ok: false, error };
                }
                if (hand.saving !== mine) return false;
                if (outcome?.ok === false && outcome.error)
                    failed.val = {
                        reason: saveFailureReason(outcome.error),
                        action: outcome.error.action,
                        on: isOn(),
                    };
                unread = Boolean(outcome?.error?.unread);
                own.val = outcome?.ok ? "success" : null;
                if (own.val === "success") hand.timer = setTimeout(() => (own.val = null), SUCCESS_MS);
            }
            // A newer flip the game already holds: the player took the failed one back, so it isn't said.
            if (hand.wanted !== null) failed.val = null;
        } finally {
            if (hand.saving === mine) {
                hand.saving = null;
                hand.wanted = null;
                pending.val = null;
            }
        }
        return true;
    };
    return { isOn, pending, own, ask };
};

/**
 * The one on/off control: a switch with the game's own word for the state beside it (Owned / Not owned,
 * Unlocked / Locked). It saves on flip; when the save is done, refused or failed, it shows what the game holds.
 *
 * It stays enabled while a save runs, so focus stays where the player put it. A flip made while it saves is kept:
 * once the save ends, the switch saves the newest flip if the game doesn't already hold it.
 *
 * A failed save says why in place of the words (the reason is read out too) until the next flip, or until the game
 * first holds something else (a bulk action or a refresh changed it) or that save is undone; `onFlip` reports one by throwing or by returning
 * `{ ok: false, error }` (what `useWriteStatus().run` and `useAutoSave` return). With `error.unread` (no answer, and the
 * game couldn't be read after it) what `checked` says may be old, so a flip made meanwhile is always saved.
 *
 * While saves run the box shows the newest flip asked for; once they settle, what the game holds. With `status` (the
 * row's save status) it also tells screen readers that it's saving and that the save landed; without it, the page
 * says that itself.
 *
 * @param {object} opts
 * @param {() => boolean|*} opts.checked whether the thing is on, as the game holds it
 * @param {[string, string]|(() => string)} opts.words the word for on and for off, or a function for more states
 * @param {string|(() => string)} opts.name what the switch is for, read out by assistive technology (the row's name)
 * @param {(next: boolean) => *} opts.onFlip saves the new state
 * @param {boolean} [opts.queueEach] onFlip already queues edits in order with other controls and checked includes pending edits
 * @param {*} [opts.disabled] when the game can't be written at all (still loading, failed to read); not while saving
 * @param {*} [opts.status] the row's save status ("loading", "success", "error"), to read out saving and saved
 * @param {boolean} [opts.ownStatus] read out saving and saved from its own saves instead, the saved for as long as the
 *   row's ✓ (with useAutoSave's run(task, "switch"), the row then says none of it); `onFlip` returns `{ ok }`
 * @param {boolean} [opts.rowField] the switch edits the row's draft (saved with the row's other fields), not by itself
 * @param {object} [opts.failed] a van.state(null) the page keeps for it, when its row can be replaced while it saves:
 *   the new row's switch then says the reason. Set to null, it's forgotten
 * @param {*} [opts.title] tooltip
 * @param {string} [opts.className]
 * @returns {HTMLElement}
 */
export const StateSwitch = ({
    checked,
    words,
    name,
    onFlip,
    queueEach = false,
    disabled = false,
    status = null,
    ownStatus = false,
    rowField = false,
    failed = van.state(null),
    title = null,
    className = "",
}) => {
    const { isOn, pending, own, ask } = useFlips({ checked, onFlip, failed, queueEach });
    // The last failed save's reason and the state the game held then. It goes for good the first time the game holds
    // something else, so a later change back doesn't bring an old failure back.
    const failure = () => {
        const record = failed.val;
        if (!record || record.gone) return "";
        const isUndone = Boolean(record.action) && lastUndone.val?.id === record.action;
        if (isUndone || record.on !== isOn()) record.gone = true;
        return record.gone ? "" : record.reason;
    };
    const box = input({
        type: "checkbox",
        role: "switch",
        "aria-label": name,
        ...(rowField ? { "data-row-field": "" } : {}),
        // The newest flip asked for while saves run, not the state in between.
        checked: () => (queueEach ? isOn() : (pending.val ?? isOn())),
        disabled: () => Boolean(resolveValue(disabled)),
        onchange: async (e) => {
            if (await ask(e.target.checked)) box.checked = isOn();
        },
    });
    return label(
        {
            class: () =>
                joinClasses(
                    "toggle-switch state-switch",
                    isOn() ? "is-on" : "",
                    failure() ? "is-failed" : "",
                    pending.val !== null ? "is-saving" : "",
                    className
                ),
            title: () => failure() || resolveValue(title) || "",
        },
        span({ class: "state-switch__words", "data-name": Array.isArray(words) ? words[0] : null }, () =>
            failure() ? failure() : typeof words === "function" ? words() : words[isOn() ? 0 : 1]
        ),
        span({ class: "account-write-feedback", role: "status" }, () => {
            // "It may have saved." says on its own what isn't known.
            if (failure()) return isMaybeSaved(failure()) ? failure() : `Not saved: ${failure()}`;
            const state = ownStatus ? own.val : resolveValue(status);
            return state === "loading" ? "Saving…" : state === "success" ? "Saved" : "";
        }),
        box,
        span({ class: "slider" })
    );
};

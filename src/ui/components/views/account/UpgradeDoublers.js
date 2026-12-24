import van from "../../../vendor/van-1.6.0.js";
import { gga, readCList, readComputed } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { joinClasses, oneAtATime, useWriteStatus, writeVerified } from "./accountShared.js";
import { ActionButton } from "./components/ActionButton.js";

const { span } = van.tags;

export const useUpgradeDoublers = ({ path, ownedMethod, eligiblePath }, loading) => {
    const selected = van.state([]);
    const eligible = van.state([]);
    const capacity = van.state(0);
    const ready = van.state(false);
    const lastIndex = van.state(null);
    const writeError = van.state("");
    const { status, run, clearStatus } = useWriteStatus({ errorMs: 0 });
    const disabled = (index) =>
        loading.val ||
        !ready.val ||
        status.val === "loading" ||
        !eligible.val.includes(index) ||
        (!selected.val.includes(index) && selected.val.length >= capacity.val);

    const load = async () => {
        ready.val = false;
        const [rawSelected, rawCapacity, rawEligible] = await Promise.all([
            gga(path),
            readComputed("menagerie", ownedMethod),
            readCList(eligiblePath),
        ]);
        const indices = toIndexedArray(rawSelected ?? []);
        const eligibleIndices = toIndexedArray(rawEligible ?? []).map(Number);
        const maxSelected = Number(rawCapacity);
        if (
            !Array.isArray(rawSelected) ||
            !indices.every((index) => Number.isSafeInteger(index) && index >= 0) ||
            !Array.isArray(rawEligible) ||
            !eligibleIndices.every((index) => Number.isSafeInteger(index) && index >= 0) ||
            !Number.isSafeInteger(maxSelected) ||
            maxSelected < 0
        ) {
            throw new Error("The game's doublers aren't what the injector knows.");
        }

        selected.val = indices;
        eligible.val = eligibleIndices;
        capacity.val = maxSelected;
        clearStatus();
        writeError.val = "";
        ready.val = true;
    };

    // From the list the game holds when its turn comes, one change after another: the player doubles in the game too.
    const inTurn = oneAtATime();
    const set = (index, on) => {
        lastIndex.val = index;
        writeError.val = "";
        return run(
            () =>
                inTurn(async () => {
                    const held = toIndexedArray((await gga(path)) ?? []);
                    if (held.includes(index) !== on) {
                        if (on && held.length >= capacity.val) {
                            selected.val = held;
                            throw new Error("No doubler left.");
                        }
                        const next = on ? [...held, index] : held.filter((current) => current !== index);
                        await writeVerified(path, next);
                        selected.val = next;
                    } else selected.val = held;
                }),
            {
                onError: (error) => {
                    writeError.val = error.message;
                },
            }
        );
    };
    const toggle = async (index) => {
        if (!disabled(index)) await set(index, !selected.val.includes(index));
    };

    /** An upgrade's Doubled switch on a press page (UpgradesPage's `switches`), none for one that can't be doubled. */
    const switchesOf = (index) =>
        eligible.val.includes(index)
            ? [
                  {
                      label: "Doubled",
                      note: () => `${selected.val.length} of ${capacity.val} used`,
                      checked: () => selected.val.includes(index),
                      disabled: () =>
                          !ready.val || (!selected.val.includes(index) && selected.val.length >= capacity.val),
                      onFlip: (on) => set(index, on),
                  },
              ]
            : [];

    return { selected, eligible, capacity, lastIndex, status, writeError, disabled, load, toggle, switchesOf };
};

/** A ClampedLevelRow's Max and 2×, beside its field; `rowClass` is a list's pictures' (rowPictures). */
export const doublerRow = (entry, doublers, rowClass) => ({
    rowClass: () => joinClasses("doubler-row", rowClass()),
    maxAction: entry.maxLevel === null ? null : true,
    renderExtraActions: () => UpgradeDoublerButton({ doublers, index: entry.index, name: entry.name }),
});

/**
 * A doubler is a setting on its line (DESIGN.md's row toggle, like Omni Jade): a quiet "2×" that is lavender while the
 * upgrade is doubled. Why a press didn't save is said before the button.
 */
export const UpgradeDoublerButton = ({ doublers, index, name }) => {
    const status = () => (doublers.lastIndex.val === index ? doublers.status.val : null);
    return span(
        { class: "row-toggle" },
        span({ class: "row-toggle__failure" }, () => (status() === "error" ? doublers.writeError.val : "")),
        ActionButton({
            label: "2×",
            status,
            className: "row-toggle__button",
            buttonProps: {
                hidden: () => !doublers.eligible.val.includes(index),
                "aria-label": `Double ${name}`,
                "aria-pressed": () => String(doublers.selected.val.includes(index)),
            },
            disabled: () => doublers.disabled(index),
            onClick: () => void doublers.toggle(index),
        }),
        span({ class: "account-write-feedback", role: "status" }, () => {
            if (status() === "loading") return `${name}: saving doubler.`;
            if (status() === "success") return `${name}: doubler saved.`;
            if (status() === "error") return `${name}: ${doublers.writeError.val}`;
            return "";
        })
    );
};

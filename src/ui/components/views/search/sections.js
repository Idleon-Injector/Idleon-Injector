import van from "../../../vendor/van-1.6.0.js";
import store from "../../../state/store.js";
import { copyToClipboard } from "../../../utils/index.js";
import { Loader } from "../../Loader.js";
import { EmptyState } from "../../EmptyState.js";
import { Sparkline, canGraph } from "../../Sparkline.js";
import { Icons } from "../../../assets/icons.js";
import {
    NEW_SCAN_TYPES,
    NEXT_SCAN_TYPES,
    getScanTypeLabel,
    getScanTypePlaceholder,
    isInputlessScanType,
    requiresSecondaryInput,
} from "./scanUtils.js";
import { formatDisplayValue, getMonitorHistory } from "./valueUtils.js";
import { createStaticRowReconciler } from "../account/accountShared.js";
import { PickInPlace } from "../account/components/PickInPlace.js";
import { Said, clickAgain, useSaid } from "../../inPlace.js";

const { div, input, button, span, label, details, summary } = van.tags;

/**
 * A group of the page's one panel (the keys, the scan, the results, the saved list): its name in the panel's group
 * style, a quiet count after it, and its own buttons at the right end.
 */
const GroupHead = (title, { meta = null, actions = [] } = {}) =>
    div(
        { class: "search-group__head" },
        span({ class: "search-group__title" }, title),
        meta ? span({ class: "search-group__meta" }, meta) : null,
        actions.length ? div({ class: "search-group__actions" }, ...actions) : null
    );

/** A field in the shared search look: the lens, then the words; `props` go on the input. */
const SearchField = (props, { lens = true } = {}) =>
    div(
        { class: `search-field${lens ? "" : " search-field--bare"}` },
        lens ? Icons.Search({ class: "search-field__icon" }) : null,
        input({ type: "text", ...props })
    );

const KeyCheckbox = ({ keyName, selectedKeys, onChange, isFavorite, onToggleFavorite }) => {
    const isChecked = () => selectedKeys.includes(keyName);
    const favorite = () => (typeof isFavorite === "function" ? isFavorite(keyName) : false);

    return label(
        { class: () => `key-checkbox ${isChecked() ? "checked" : ""}`, title: keyName },
        input({
            type: "checkbox",
            checked: isChecked,
            onchange: (e) => onChange(keyName, e.target.checked),
        }),
        span({ class: "key-checkbox-label" }, keyName),
        button(
            {
                type: "button",
                class: () => `key-favorite-btn ${favorite() ? "active" : ""}`,
                "aria-pressed": () => String(favorite()),
                "aria-label": () => (favorite() ? `Remove ${keyName} from favorites` : `Add ${keyName} to favorites`),
                onclick: (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onToggleFavorite(keyName);
                },
            },
            Icons.Star()
        )
    );
};

/**
 * The copy button's feedback (#77): its ✓ and "Copied" beside it, or why it couldn't copy.
 * `copyFeedback` is "success" for the 1.5 s the ✓ shows.
 */
const useCopy = (path) => {
    const copyFeedback = van.state(null);
    const { said, say } = useSaid(1500);
    const handleCopy = (e) => {
        e.stopPropagation();
        const success = copyToClipboard("bEngine.gameAttributes.h." + path);
        copyFeedback.val = success ? "success" : "error";
        say(success ? "done" : "failed", success ? "Copied" : "Couldn't copy");
        setTimeout(() => (copyFeedback.val = null), 1500);
    };
    return { copyFeedback, handleCopy, copySaid: Said({ said, className: "said--bare said--copy" }) };
};

/**
 * Why the value in the field wasn't written, under the field while it's open. `fieldProps` go on the field, so
 * screen readers hear it's invalid and why when they come back to it.
 */
let editErrors = 0;
const EditError = (isEditing, editState) => {
    const line = Said({
        said: van.derive(() => (isEditing() && editState.error ? { kind: "failed", text: editState.error } : null)),
        className: "said--under",
    });
    line.id = `search-edit-error-${++editErrors}`;
    const fieldProps = {
        "aria-invalid": () => String(Boolean(editState.error)),
        "aria-describedby": () => (editState.error ? line.id : ""),
    };
    return { line, fieldProps };
};

/** A list's own warning line (the scan hit its limit, the saved list didn't refresh); empty takes no room. */
const Note = (text) =>
    div({ class: "search-note", role: "status" }, () =>
        text() ? span({ class: "search-note__body" }, Icons.Warning({ class: "said__icon" }), text()) : span()
    );

/** The row's own buttons while its value is typed: write it (Enter) or put it away (Escape). */
const EditButtons = (onSave, onCancel) =>
    div(
        { class: "result-action-group account-row__controls is-editing" },
        button(
            {
                type: "button",
                class: "btn-quiet btn-icon btn-sm result-action-btn save-btn",
                title: "Save",
                "aria-label": "Save",
                onclick: onSave,
            },
            Icons.Check()
        ),
        button(
            {
                type: "button",
                class: "btn-quiet btn-icon btn-sm result-action-btn cancel-btn",
                title: "Cancel",
                "aria-label": "Cancel",
                onclick: onCancel,
            },
            Icons.Close()
        )
    );

/**
 * The field a value is typed into, in the row's own well, where the value was; Edit puts the cursor in it. It saves on
 * Enter or on leaving the field with a changed value, once; Escape and × put it away without a write, and moving to
 * the row's own ✓ or × keeps it open. `busy` says while its value is written (aria-busy). `sent.text` is the last text
 * saved, by Enter, ✓ or leaving, or the value it opened with, so leaving after ✓ doesn't write the same text again.
 */
const EditField = ({ path, editState, fieldProps, onSave, onCancel, busy, sent }) => {
    // Read after this render, so typing doesn't rebuild the field.
    sent.text = null;
    let putAway = false;
    const save = () => {
        sent.text = editState.draft;
        onSave();
    };
    const field = input({
        class: "result-edit-input",
        value: () => editState.draft,
        "aria-label": `New value for ${path}`,
        "aria-busy": () => String(busy()),
        ...fieldProps,
        oninput: (e) => {
            editState.draft = e.target.value;
            editState.error = "";
        },
        onclick: (e) => e.stopPropagation(),
        onkeydown: (e) => {
            e.stopPropagation();
            if (e.key === "Enter") save();
            if (e.key === "Escape") {
                putAway = true;
                onCancel();
            }
        },
        onfocusout: (e) => {
            if (putAway || sent.text === null || editState.path !== path || editState.draft === sent.text) return;
            if (e.relatedTarget?.closest?.(".result-action-group.is-editing")) return;
            save();
        },
    });
    // Once it is on the page: Enter or a click on Edit goes straight on to typing.
    setTimeout(() => {
        if (sent.text === null) sent.text = editState.draft;
        if (field.isConnected) field.focus?.({ preventScroll: true });
    }, 0);
    return field;
};

/**
 * The row's buttons, back after its editor closed (Enter, Escape, ✓ or ×). The editor took focus with it, so focus goes
 * to the row's Edit, and the keyboard carries on from the row it was on.
 */
const backToEdit = (closed, group) => {
    if (closed)
        setTimeout(() => {
            const at = document.activeElement;
            if ((!at || at === document.body) && group.isConnected) group.querySelector(".edit-btn")?.focus?.();
        }, 0);
    return group;
};

const CopyButton = (copyFeedback, handleCopy) =>
    button(
        {
            type: "button",
            class: () =>
                "btn-quiet btn-icon btn-sm result-action-btn copy-btn " +
                (copyFeedback.val === "success" ? "copied" : ""),
            title: "Copy full access path",
            "aria-label": "Copy full access path",
            onclick: handleCopy,
        },
        () => (copyFeedback.val === "success" ? Icons.Check() : Icons.Copy())
    );

// Returns { node, sync } like SavedResultItem: a written value reaches the row through sync(result), so an
// editor left open after a write keeps its field (and focus).
const ResultItem = ({ result: initialResult, ui, handlers }) => {
    const resultState = van.state(initialResult);
    const path = initialResult.path;
    const { copyFeedback, handleCopy, copySaid } = useCopy(path);

    const isEditing = () => ui.edit.path === path;
    let wasEditing = false;
    const sent = { text: null }; // what the editor saved last (EditField)
    const editError = EditError(isEditing, ui.edit);
    const isInSavedList = () => ui.savedResults.some((entry) => entry.path === path);

    const handleAddToList = (e) => {
        e.stopPropagation();
        if (e.currentTarget && typeof e.currentTarget.blur === "function") {
            e.currentTarget.blur();
        }

        if (isInSavedList()) {
            handlers.removeSavedResult(path);
            return;
        }

        handlers.addToSavedResults(resultState.val);
    };

    const handleStartEdit = (e) => {
        e.stopPropagation();
        handlers.startEdit(resultState.val);
    };

    const handleCancel = (e) => {
        e?.stopPropagation?.();
        handlers.cancelEdit();
    };

    const handleSave = (e) => {
        e?.stopPropagation?.();
        sent.text = ui.edit.draft;
        handlers.saveEdit();
    };

    // The row keeps its height; why a value wasn't written gets a line under it.
    const row = div(
        {
            class: () =>
                "search-result-item " +
                (copyFeedback.val === "success" ? "copied " : "") +
                (ui.writtenPath === path ? "is-confirmed" : ""),
        },
        span({ class: "result-path", title: path }, path),

        // The value and its field take one column, so nothing moves when the field opens.
        div({ class: "result-value-cell" }, () => {
            if (!isEditing()) {
                return span(
                    {
                        class: () => "result-value type-" + resultState.val.type,
                        title: () => resultState.val.formattedValue,
                    },
                    () => resultState.val.formattedValue
                );
            }

            return EditField({
                path,
                editState: ui.edit,
                fieldProps: editError.fieldProps,
                onSave: () => handlers.saveEdit(),
                onCancel: () => handlers.cancelEdit(),
                busy: () => ui.isSettingValue,
                sent,
            });
        }),

        copySaid,
        div({ class: "result-actions" }, () => {
            const editing = isEditing();
            const closed = wasEditing && !editing;
            wasEditing = editing;
            if (editing) return EditButtons(handleSave, handleCancel);

            return backToEdit(
                closed,
                div(
                    { class: "result-action-group account-row__controls" },
                    button(
                        {
                            type: "button",
                            class: "account-btn btn-quiet btn-sm result-action-btn edit-btn",
                            onclick: handleStartEdit,
                        },
                        "Edit"
                    ),
                    CopyButton(copyFeedback, handleCopy),
                    button(
                        {
                            type: "button",
                            class: () =>
                                "account-btn btn-quiet btn-sm result-action-btn row-toggle__button save-to-list-btn " +
                                (isInSavedList() ? "active" : ""),
                            "aria-pressed": () => String(isInSavedList()),
                            title: () => (isInSavedList() ? "Remove from saved list" : "Add to saved list"),
                            onclick: handleAddToList,
                        },
                        () => (isInSavedList() ? "Saved" : "Save")
                    )
                )
            );
        })
    );
    return {
        node: div({ class: "search-result-entry" }, row, editError.line),
        sync: (nextResult) => (resultState.val = nextResult),
    };
};

const SearchButton = ({
    isSearching,
    disabled,
    onClick,
    label = "Search",
    title = "",
    className = "",
    main = () => true,
}) =>
    button(
        {
            type: "button",
            class: () =>
                `${main() ? "btn-main" : "btn-quiet"} search-btn ${className} ${isSearching() ? "loading" : ""}`.trim(),
            onclick: onClick,
            disabled: () => isSearching() || disabled(),
            title,
        },
        () => (isSearching() ? "Scanning" : typeof label === "function" ? label() : label)
    );

const keyRows = (keys, ui, handlers) =>
    div(
        { class: "keys-grid" },
        ...keys.map((key) =>
            KeyCheckbox({
                keyName: key,
                selectedKeys: ui.selectedKeys,
                onChange: handlers.handleKeyChange,
                isFavorite: handlers.isFavoriteKey,
                onToggleFavorite: handlers.toggleFavoriteKey,
            })
        )
    );

// Without favorites (a new player has none) the rest of the list is the whole save: it stays open, named "All keys".
export const KeysSection = ({ ui, handlers }) => {
    const noFavorites = () => !ui.isLoading && handlers.getValidFavorites().length === 0;
    return div(
        { class: "search-keys-section search-group" },
        GroupHead("Search in"),
        div(
            { class: "search-keys-tools" },
            button(
                {
                    type: "button",
                    class: "account-btn btn-quiet btn-sm",
                    onclick: handlers.toggleAll,
                    "aria-label": () => (handlers.areAllSelected() ? "Pick none" : "Pick all"),
                },
                () => (handlers.areAllSelected() ? "None" : "All")
            ),
            button(
                {
                    type: "button",
                    class: "account-btn btn-quiet btn-sm",
                    onclick: () => handlers.selectKeys(handlers.getValidFavorites()),
                },
                "Favorites"
            ),
            button(
                {
                    type: "button",
                    class: "account-btn btn-quiet btn-sm",
                    onclick: handlers.clearSelection,
                    "aria-label": "Clear what's picked",
                },
                "Clear"
            )
        ),
        div(
            { class: "keys-content tabbed-list__body" },
            div({ class: "keys-group" }, div({ class: "keys-group-header" }, "Favorites"), () => {
                if (ui.isLoading) return div({ class: "keys-loading" }, "Reading the save");
                const validFavorites = handlers.getValidFavorites();
                if (validFavorites.length === 0) return div({ class: "keys-loading" }, "Star a key to keep it here.");
                return keyRows(validFavorites, ui, handlers);
            }),
            details(
                {
                    class: () => `keys-group expandable ${noFavorites() ? "is-whole" : ""}`,
                    open: () => ui.allKeysExpanded || noFavorites(),
                    ontoggle: (e) => (ui.allKeysExpanded = e.target.open),
                },
                summary(
                    {
                        class: "keys-group-header",
                        tabindex: () => (noFavorites() ? "-1" : "0"),
                        onclick: (e) => noFavorites() && e.preventDefault(),
                    },
                    Icons.Chevron({ dir: "right", class: "group-chevron" }),
                    () => (noFavorites() ? "All keys" : "Everything else"),
                    span({ class: "keys-group-count" }, () => String(handlers.getOtherKeys().length))
                ),
                div(
                    { class: "keys-expand-content" },
                    div(
                        { class: "keys-filter" },
                        SearchField({
                            class: "keys-filter-input",
                            placeholder: "Filter",
                            "aria-label": "Filter the list",
                            value: () => ui.allKeysFilter,
                            oninput: (e) => (ui.allKeysFilter = e.target.value),
                        })
                    ),
                    () => {
                        const keys = handlers.getOtherKeys();
                        return ui.allKeysFilter && keys.length === 0
                            ? div({ class: "keys-loading" }, "Nothing matches.")
                            : keyRows(keys, ui, handlers);
                    }
                )
            )
        ),
        div({ class: "keys-footer" }, () => span({ class: "selected-count" }, `${ui.selectedKeys.length} picked`))
    );
};

/** The scan's line: what a first scan looks for, and what a next scan does with the results. */
const ScanTypePicks = ({ ui, handlers }) => {
    const options = (types) => () => types.map((id) => ({ id, label: getScanTypeLabel(id) }));
    const pick = (name, types, current, onPick, disabled) =>
        PickInPlace({
            opener: () => getScanTypeLabel(current()),
            label: () => getScanTypeLabel(current()),
            options: options(types),
            picked: current,
            onPick,
            name,
            disabled,
            openerClass: "scan-type-pick",
            panelClass: "scan-type-list pick-in-place--columns",
        });
    const newPick = pick(
        "New scan",
        NEW_SCAN_TYPES,
        () => ui.scanTypeNew,
        (id) => handlers.handleNewScanTypeChange({ target: { value: id } }),
        () => ui.scan.active
    );
    const nextPick = pick(
        "Next scan",
        NEXT_SCAN_TYPES,
        () => ui.scanTypeNext,
        (id) => handlers.handleNextScanTypeChange({ target: { value: id } }),
        () => !ui.scan.active
    );
    // A scan that starts or a reset switches which pick is open to change; a list left open closes with it.
    van.derive(() => {
        void ui.scan.active;
        newPick.close();
        nextPick.close();
    });
    return div(
        { class: "character-picker scan-type-picker" },
        div(
            { class: "character-picker__line" },
            span({ class: "scan-type-group" }, span({ class: "character-picker__label" }, "New scan"), newPick.opener),
            span({ class: "scan-type-group" }, span({ class: "character-picker__label" }, "Next scan"), nextPick.opener)
        ),
        newPick.panel,
        nextPick.panel
    );
};

/** What the scan will look for, in a few plain words under the field. */
const scanHint = (ui) => {
    const activeScanType = ui.scan.active ? ui.scanTypeNext : ui.scanTypeNew;
    if (activeScanType === "unknown_initial_value") return "Takes every value, to narrow down with next scans.";
    if (activeScanType === "changed_value" || activeScanType === "unchanged_value")
        return "Compares with the last results.";
    if (isInputlessScanType(activeScanType)) return "Numbers only. Compares with the last results.";
    if (activeScanType === "increased_value_by" || activeScanType === "decreased_value_by")
        return "Numbers only. Compares with the last results.";
    if (activeScanType !== "exact_value") return "Numbers only. Text is skipped.";
    return (
        {
            number: "Finds this number, and decimals close to it.",
            range: "Finds the numbers in this range.",
            string: "Finds text that contains this.",
            boolean: "Finds true or false.",
            null: "Finds empty values.",
            undefined: "Finds values that aren't set.",
        }[ui.detectedType] ?? "A number, some text, or true or false."
    );
};

export const SearchInputSection = ({ ui, handlers }) =>
    div(
        { class: "search-input-section search-group" },
        GroupHead("Look for"),
        div(
            { class: "search-input-content" },
            ScanTypePicks({ ui, handlers }),
            () => {
                const activeScanType = ui.scan.active ? ui.scanTypeNext : ui.scanTypeNew;
                const showPrimaryInput = !isInputlessScanType(activeScanType);
                const showSecondaryInput = requiresSecondaryInput(activeScanType);

                return div(
                    { class: "search-input-row" },
                    div(
                        {
                            class: () => `scan-value-inputs ${showSecondaryInput ? "has-secondary" : ""}`.trim(),
                        },
                        showPrimaryInput
                            ? SearchField({
                                  class: "search-query-input",
                                  placeholder: getScanTypePlaceholder(activeScanType),
                                  "aria-label": getScanTypePlaceholder(activeScanType),
                                  value: () => ui.searchQuery,
                                  oninput: handlers.handleQueryInput,
                                  onkeydown: handlers.handleKeyDown,
                              })
                            : div({ class: "scan-inputless-note" }, "No value needed"),
                        showSecondaryInput
                            ? SearchField(
                                  {
                                      class: "search-query-input secondary-query-input",
                                      placeholder: "To",
                                      "aria-label": "To",
                                      value: () => ui.searchQuery2,
                                      oninput: handlers.handleQuery2Input,
                                      onkeydown: handlers.handleKeyDown,
                                  },
                                  { lens: false }
                              )
                            : null
                    ),
                    div(
                        { class: "search-btn-group" },
                        SearchButton({
                            isSearching: () => ui.scan.isSearching,
                            disabled: () => (ui.scan.active ? false : ui.selectedKeys.length === 0),
                            onClick: (e) => {
                                if (!ui.scan.active) return handlers.handleSearch("new");
                                // Starting over drops the results, which a later scan can't narrow back to: it asks
                                // in place first (#25).
                                const count = ui.scan.results.length;
                                const question = `drop ${count} result${count === 1 ? "" : "s"} and start over.`;
                                // The results it drops are what it touches: a Refresh to other results asks again.
                                const targets = ui.scan.results.map((result) => result.path);
                                if (count === 0 || clickAgain(e.currentTarget, question, { targets, event: e }))
                                    handlers.startNewScan();
                            },
                            label: () => (ui.scan.active ? "New scan" : "First scan"),
                            // The area's one main button: First scan until a scan runs, then Next scan.
                            main: () => !ui.scan.active,
                            title: () => (ui.scan.active ? "Start over with a first scan" : "Scan what's picked"),
                        }),
                        SearchButton({
                            isSearching: () => ui.scan.isSearching,
                            disabled: () => !ui.scan.active || ui.scan.scopeCount === 0,
                            onClick: () => handlers.handleSearch("next"),
                            label: "Next scan",
                            className: "next-search-btn",
                            main: () => ui.scan.active,
                            title: () =>
                                ui.scan.scopeCount
                                    ? `Scan the ${ui.scan.scopeCount} results again`
                                    : "Run a first scan first",
                        })
                    )
                );
            },
            // The scan's hint line: what it looks for, or why the scan didn't run (it pulses, #77).
            div({ class: "search-type-hint", role: "status" }, () =>
                ui.searchRefusal
                    ? span(
                          { class: "search-refusal", "data-refusal": ui.refusals },
                          Icons.Warning({ class: "said__icon" }),
                          ui.searchRefusal
                      )
                    : span({ class: "type-label" }, scanHint(ui))
            )
        )
    );

const formatCount = (n) => n.toLocaleString("en-US");
const countLine = (shown, total, applied) =>
    applied ? `${formatCount(shown)} of ${formatCount(total)}` : formatCount(total);

/** A list's filter, in the shared search look, with Clear while it holds words; hidden while the list is empty. */
const FilterRow = ({ value, onInput, onClear, hidden, label: name }) =>
    div(
        { class: "list-filter-row", hidden },
        SearchField({
            class: "list-filter-input",
            placeholder: "Filter by path or value",
            "aria-label": name,
            value,
            oninput: onInput,
        }),
        () =>
            value()
                ? button(
                      {
                          type: "button",
                          class: "account-btn btn-quiet btn-sm",
                          onclick: onClear,
                          "aria-label": `Clear ${name.toLowerCase()}`,
                      },
                      "Clear"
                  )
                : span()
    );

export const ResultsSection = ({ ui, handlers }) =>
    div(
        { class: "search-results-section search-group" },
        GroupHead("Results", {
            meta: () =>
                ui.scan.hasSearched && !ui.scan.isSearching
                    ? countLine(handlers.getFilteredResults().length, ui.scan.results.length, ui.resultsFilterApplied)
                    : "",
            actions: [
                button(
                    {
                        type: "button",
                        class: "account-btn btn-quiet btn-sm refresh-btn",
                        onclick: () => handlers.handleSearch(ui.scan.lastSearchMode),
                        disabled: () =>
                            ui.scan.isSearching ||
                            !ui.scan.hasSearched ||
                            (ui.scan.lastSearchMode === "next"
                                ? ui.scan.scopeCount === 0
                                : ui.selectedKeys.length === 0),
                        title: () =>
                            ui.scan.lastSearchMode === "next" ? "Run the next scan again" : "Run the first scan again",
                    },
                    "Refresh"
                ),
            ],
        }),
        div(
            { class: "results-content tabbed-list__body" },
            Note(() =>
                ui.truncated && !ui.scan.isSearching
                    ? "The scan stopped at its limit, so some matches are missing. Pick less or look for a closer value."
                    : ""
            ),
            FilterRow({
                value: () => ui.resultsFilter,
                onInput: handlers.handleResultsFilterInput,
                onClear: handlers.clearResultsFilter,
                hidden: () => ui.scan.isSearching || ui.scan.results.length === 0,
                label: "Filter results",
            }),
            ResultsList({ ui, handlers })
        )
    );

// The list is rebuilt only when the rows shown change; a written value reaches its row through sync(), so the
// rows (and an editor open in one) stay in place.
const ResultsList = ({ ui, handlers }) => {
    let rows = new Map();
    let list = null;
    let listKey = null;
    const forget = () => {
        rows = new Map();
        list = listKey = null;
    };

    return () => {
        if (ui.scan.isSearching) {
            forget();
            return Loader({ text: "Scanning" });
        }

        if (ui.scan.error || ui.error) {
            forget();
            return EmptyState({
                failed: true,
                title: ui.scan.error ? "Couldn't scan" : "Couldn't read the save",
                subtitle: ui.scan.error || ui.error,
            });
        }

        if (ui.scan.results.length === 0) {
            forget();
            if (ui.scan.hasSearched) {
                return EmptyState({
                    title: "No matches",
                    subtitle: "Try another value, or pick more to search in.",
                });
            }
            return EmptyState({
                title: "Search the save",
                subtitle: "Type a value and press First scan. Don't know it yet? Pick Unknown initial value.",
            });
        }

        const filteredResults = handlers.getFilteredResults();
        const visibleResults = filteredResults.slice(0, ui.displayLimit);
        const hasMore = filteredResults.length > ui.displayLimit;
        const remaining = filteredResults.length - ui.displayLimit;

        // Only the rows shown are kept, so a row is never reused after it left the page.
        const shown = new Map();
        for (const result of visibleResults) {
            const row = rows.get(result.path) ?? ResultItem({ result, ui, handlers });
            row.sync(result);
            shown.set(result.path, row);
        }
        rows = shown;

        const key = [filteredResults.length, remaining, ...shown.keys()].join("|");
        if (key === listKey) return list;
        listKey = key;
        list = div(
            { class: "results-list" },
            filteredResults.length === 0
                ? EmptyState({ title: "Nothing here matches", subtitle: "Try another filter." })
                : null,
            ...[...shown.values()].map((row) => row.node),
            hasMore
                ? button(
                      {
                          type: "button",
                          class: "account-btn btn-quiet btn-sm load-more-btn",
                          onclick: () => (ui.displayLimit += 50),
                      },
                      `Show more · ${formatCount(remaining)} left`
                  )
                : null
        );
        return list;
    };
};

// Returns { node, sync }: the node is cached and reused by SavedResultsSection's
// row reconciler, and sync(entry) pushes fresh entry data into the row's state
// so the DOM identity (and per-row copy feedback) survives list rebuilds.
const SavedResultItem = ({ entry: initialEntry, ui, handlers }) => {
    const entryState = van.state(initialEntry);
    const path = initialEntry.path;
    const { copyFeedback, handleCopy, copySaid } = useCopy(path);

    const isEditing = () => ui.savedEdit.path === path;
    let wasEditing = false;
    const sent = { text: null }; // what the editor saved last (EditField)
    const editError = EditError(isEditing, ui.savedEdit);

    const monitorData = () => store.monitors.get(path);
    const isMonitorEnabled = () => entryState.val.monitorEnabled === true;
    const isMonitored = () => isMonitorEnabled() && !!monitorData();
    const monitorError = () => (isMonitorEnabled() ? monitorData()?.error || null : null);
    const liveMonitorHistory = () => (isMonitorEnabled() ? getMonitorHistory(monitorData()) : []);
    const monitorHistory = () => {
        if (!isMonitorEnabled()) return [];

        const liveHistory = liveMonitorHistory();
        if (liveHistory.length > 0) return liveHistory;

        return Array.isArray(entryState.val.lastHistory) ? entryState.val.lastHistory : [];
    };
    const hasLiveValue = () => liveMonitorHistory().length > 0;
    const liveDisplayValue = () => {
        if (hasLiveValue()) return formatDisplayValue(getMonitorHistory(monitorData())[0]?.value);
        return entryState.val.formattedValue;
    };
    const liveStatusClass = () => {
        if (!isMonitorEnabled()) return "live-paused";
        if (monitorError()) return "live-error";
        return hasLiveValue() ? "live-active" : "live-pending";
    };

    const handleMonitor = (e) => {
        e.stopPropagation();
        if (e.currentTarget && typeof e.currentTarget.blur === "function") {
            e.currentTarget.blur();
        }

        handlers.toggleSavedMonitor(path, !isMonitorEnabled());
    };

    const handleStartEdit = (e) => {
        e.stopPropagation();
        handlers.startSavedEdit(entryState.val);
    };

    const handleCancel = (e) => {
        e?.stopPropagation?.();
        handlers.cancelSavedEdit();
    };

    const handleSave = (e) => {
        e?.stopPropagation?.();
        sent.text = ui.savedEdit.draft;
        handlers.saveSavedEdit();
    };

    const handleRemove = (e) => {
        e.stopPropagation();
        handlers.removeSavedResult(path);
    };

    const node = div(
        {
            class: () =>
                "search-result-item saved-result-item " +
                (isMonitorEnabled() ? "monitor-enabled " : "") +
                (isMonitored() ? "monitored " : "") +
                (copyFeedback.val === "success" ? "copied " : "") +
                (ui.writtenPath === path ? "is-confirmed " : "") +
                (isEditing() && ui.savedEdit.error ? "has-said" : ""),
        },
        span({ class: "result-path", title: path }, path),

        div({ class: "saved-result-body" }, () => {
            if (isEditing()) {
                return div(
                    { class: "result-value-cell" },
                    EditField({
                        path,
                        editState: ui.savedEdit,
                        fieldProps: editError.fieldProps,
                        onSave: () => handlers.saveSavedEdit(),
                        onCancel: () => handlers.cancelSavedEdit(),
                        busy: () => ui.isSettingValue,
                        sent,
                    })
                );
            }
            return div(
                { class: "saved-result-line" },
                span(
                    {
                        class: () => "result-value saved-live-value " + liveStatusClass(),
                        title: () => monitorError() || "",
                    },
                    liveDisplayValue
                ),
                div({ class: "saved-history" }, () => {
                    const history = monitorHistory();

                    if (!isMonitorEnabled() || history.length === 0) {
                        return span();
                    }

                    if (canGraph(history)) {
                        return div(
                            { class: "saved-history-content" },
                            Sparkline({ data: history, width: 136, height: 26 })
                        );
                    }

                    return div(
                        { class: "saved-history-list" },
                        ...history.slice(0, 10).map((h) =>
                            span(
                                {
                                    class: "saved-history-item",
                                    title: new Date(h.ts).toLocaleTimeString(),
                                },
                                formatDisplayValue(h.value)
                            )
                        )
                    );
                })
            );
        }),

        copySaid,
        div({ class: "result-actions" }, () => {
            const editing = isEditing();
            const closed = wasEditing && !editing;
            wasEditing = editing;
            if (editing) return EditButtons(handleSave, handleCancel);

            return backToEdit(
                closed,
                div(
                    { class: "result-action-group account-row__controls" },
                    button(
                        {
                            type: "button",
                            class: "account-btn btn-quiet btn-sm result-action-btn edit-btn",
                            onclick: handleStartEdit,
                        },
                        "Edit"
                    ),
                    button(
                        {
                            type: "button",
                            class: () =>
                                "account-btn btn-quiet btn-sm result-action-btn row-toggle__button monitor-btn " +
                                (isMonitorEnabled() ? "active" : ""),
                            "aria-pressed": () => String(isMonitorEnabled()),
                            title: () =>
                                monitorError()
                                    ? "Couldn't watch: " + monitorError()
                                    : isMonitorEnabled()
                                      ? "Stop watching"
                                      : "Watch the value change",
                            onclick: handleMonitor,
                        },
                        () => (isMonitorEnabled() ? "Watching" : "Watch")
                    ),
                    CopyButton(copyFeedback, handleCopy),
                    button(
                        {
                            type: "button",
                            class: "account-btn btn-danger btn-sm result-action-btn remove-btn",
                            onclick: handleRemove,
                        },
                        "Remove"
                    )
                )
            );
        }),
        editError.line
    );

    return { node, sync: (nextEntry) => (entryState.val = nextEntry) };
};

export const SavedResultsSection = ({ ui, handlers }) => {
    const rowCache = new Map();
    const listNode = div({ class: "saved-results-list" });
    const reconcile = createStaticRowReconciler(listNode);

    const getRow = (entry) => {
        const cached = rowCache.get(entry.path);
        if (cached) {
            cached.sync(entry);
            return cached;
        }
        const row = SavedResultItem({ entry, ui, handlers });
        rowCache.set(entry.path, row);
        return row;
    };

    const renderRows = () => {
        // Drop cached rows whose path is no longer saved.
        const savedPaths = new Set(ui.savedResults.map((e) => e.path));
        for (const key of [...rowCache.keys()]) {
            if (!savedPaths.has(key)) rowCache.delete(key);
        }

        if (ui.savedResults.length === 0) {
            reconcile("empty", [
                EmptyState({
                    title: "Nothing saved yet",
                    subtitle: "Press Save on a result to keep it here and watch it change.",
                }),
            ]);
            return;
        }

        const filtered = handlers.getFilteredSavedResults();
        if (filtered.length === 0) {
            reconcile("no-match", [EmptyState({ title: "Nothing here matches", subtitle: "Try another filter." })]);
            return;
        }

        // Rebuild the DOM only when the visible path set changes; a value-only
        // edit keeps the same signature and updates via each row's sync().
        const rows = filtered.map((entry) => getRow(entry).node);
        reconcile("rows:" + filtered.map((e) => e.path).join("|"), rows);
    };

    van.derive(() => {
        ui.savedResults;
        ui.savedFilterApplied;
        renderRows();
    });

    return div(
        { class: "saved-results-section search-group" },
        GroupHead("Saved list", {
            meta: () =>
                ui.savedResults.length
                    ? countLine(
                          handlers.getFilteredSavedResults().length,
                          ui.savedResults.length,
                          ui.savedFilterApplied
                      )
                    : "",
            actions: [
                button(
                    {
                        type: "button",
                        class: "account-btn btn-quiet btn-sm refresh-btn",
                        onclick: handlers.refreshSavedResults,
                        disabled: () => ui.isRefreshingSavedResults || ui.savedResults.length === 0,
                    },
                    "Refresh"
                ),
                button(
                    {
                        type: "button",
                        class: "account-btn btn-danger btn-sm",
                        // Clearing the list is a removal: it asks in place first (#25).
                        onclick: (e) => {
                            const count = ui.savedResults.length;
                            if (
                                !clickAgain(
                                    e.currentTarget,
                                    `clear all ${count} saved value${count === 1 ? "" : "s"}.`,
                                    { event: e }
                                )
                            )
                                return;
                            handlers.clearSavedResults();
                        },
                        disabled: () => ui.savedResults.length === 0,
                        "aria-label": "Clear saved list",
                    },
                    "Clear"
                ),
            ],
        }),
        div(
            { class: "saved-results-content tabbed-list__body" },
            Note(() => ui.savedRefreshError),
            FilterRow({
                value: () => ui.savedFilter,
                onInput: handlers.handleSavedFilterInput,
                onClear: handlers.clearSavedFilter,
                hidden: () => ui.savedResults.length === 0,
                label: "Filter saved list",
            }),
            listNode
        )
    );
};

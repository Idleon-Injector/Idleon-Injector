import {
    NEW_SCAN_TYPES,
    NEXT_SCAN_TYPES,
    isInputlessScanType,
    requiresSecondaryInput,
    requiresNumericInput,
    needsPreviousSnapshot,
    buildSnapshotFromResults,
    filterResultsByScanType,
} from "./scanUtils.js";

/**
 * Own scan transitions and baselines independently of rendering.
 * `state` is a plain or reactive output object initialized by this module.
 * The view may update displayed results after edits without changing the scan baseline.
 * `run` returns validation feedback or truncation feedback for the view to present.
 */
export const createScanSession = ({ search, state }) => {
    let scopePaths = [];
    let previousSnapshot = {};

    const reset = () => {
        scopePaths = [];
        previousSnapshot = {};
        Object.assign(state, {
            active: false,
            lastSearchMode: "new",
            results: [],
            scopeCount: 0,
            error: null,
            hasSearched: false,
        });
    };

    state.isSearching = false;
    reset();

    const run = async ({ mode = "new", scanType, query, query2, keys }) => {
        if (state.isSearching) return;

        const isNext = mode === "next";
        const allowedScanTypes = isNext ? NEXT_SCAN_TYPES : NEW_SCAN_TYPES;
        if (!allowedScanTypes.includes(scanType)) {
            return {
                validationError: isNext ? "Only for a first scan." : "Only for a next scan.",
            };
        }

        if (isNext) {
            if (scopePaths.length === 0) {
                return { validationError: "Run a first scan first." };
            }
        } else if (keys.length === 0) {
            return { validationError: "Pick something to search in." };
        }

        query = String(query ?? "");
        query2 = String(query2 ?? "");
        const queryTrimmed = query.trim();
        const query2Trimmed = query2.trim();
        const inputless = isInputlessScanType(scanType);

        if (scanType === "exact_value" && queryTrimmed === "") {
            return { validationError: "Type a value, or pick Unknown initial value." };
        }
        if (!inputless && scanType !== "exact_value" && queryTrimmed === "") {
            return { validationError: "Type a value." };
        }
        if (requiresNumericInput(scanType) && (queryTrimmed === "" || Number.isNaN(Number(queryTrimmed)))) {
            return { validationError: "Needs a number." };
        }
        if (requiresSecondaryInput(scanType)) {
            if (queryTrimmed === "" || query2Trimmed === "") {
                return { validationError: "Type both values." };
            }
            if (Number.isNaN(Number(queryTrimmed)) || Number.isNaN(Number(query2Trimmed))) {
                return { validationError: "Both values need to be numbers." };
            }
        }
        if (isNext && needsPreviousSnapshot(scanType) && Object.keys(previousSnapshot).length === 0) {
            return { validationError: "Run a scan first, to compare with." };
        }

        state.hasSearched = true;
        state.isSearching = true;
        state.error = null;
        state.lastSearchMode = mode;

        // Absolute predicates run game-side before its result cap; relative scans use our baseline.
        const qNum = Number(queryTrimmed);
        const q2Num = Number(query2Trimmed);
        let effectiveQuery = "";
        let compare = null;
        if (scanType === "exact_value") {
            effectiveQuery = query;
        } else if (scanType === "bigger_than") {
            compare = { op: "gt", value: qNum };
        } else if (scanType === "smaller_than") {
            compare = { op: "lt", value: qNum };
        } else if (scanType === "value_between") {
            effectiveQuery = `${Math.min(qNum, q2Num)}-${Math.max(qNum, q2Num)}`;
        }

        const options = {};
        if (isNext) options.withinPaths = [...scopePaths];
        if (compare) options.compare = compare;
        const requestOptions = Object.keys(options).length > 0 ? options : null;

        try {
            const data = await search(effectiveQuery, keys, requestOptions);
            const results = needsPreviousSnapshot(scanType)
                ? filterResultsByScanType(data.results || [], {
                      scanType,
                      query: inputless ? "" : query,
                      previousSnapshot,
                  })
                : data.results || [];

            state.results = results;
            scopePaths = results.map((result) => result.path);
            previousSnapshot = buildSnapshotFromResults(results);
            state.scopeCount = scopePaths.length;
            state.active = true;
            return { truncated: Boolean(data.truncated) };
        } catch (err) {
            state.error = err.message || "Try again.";
            if (!isNext) {
                scopePaths = [];
                previousSnapshot = {};
                state.results = [];
                state.scopeCount = 0;
                state.active = false;
            }
        } finally {
            state.isSearching = false;
        }
    };

    return { run, reset };
};

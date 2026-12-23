/**
 * What the page screenshots flag, and the summary that lists only the flagged shots. No browser here, so the
 * tests can feed it made-up shots.
 *
 * A shot: { name, errors: string[], misses: { [path]: error } (what the page asked the fake game for and didn't get),
 *           overflow: null | { viewport, boxes: [{ box, by, culprit }] },
 *           layout: string[] (the layout rules it breaks, see layout.mjs),
 *           diff: null (no baseline) | { ratio } | { sizeChanged: true, before, after } }
 */

/** Share of pixels that may differ from the baseline before a shot is flagged (text antialiasing, a caret). */
export const DIFF_THRESHOLD = 0.001;

/**
 * The pages the fake game can't fill yet, each with the errors that come from that and why: these are the only errors a
 * shot may have, and what shows there with its data isn't measured. Give the page its data (scripts/page-shots/data/) and
 * take it off; one that has its data and still stands here is flagged.
 */
export const NO_DATA = {
    "account/map": {
        errors: /\/game\/computed\/read|\[account-load\] Map load failed/,
        why: "the fake game has none of the worlds' maps (map.places)",
    },
    "account/player/wardrobe": {
        errors: /\/game\/computed\/read/,
        why: "the fake game has no worn attire to read (wardrobe.status)",
    },
};
const noDataOf = (name) => {
    const page = name.slice(name.indexOf("/") + 1);
    return Object.entries(NO_DATA).find(([path]) => page === path || page.startsWith(`${path}/`))?.[1] ?? null;
};

/** What went wrong while a shot's page loaded, was typed in and had its parts opened, without what NO_DATA names. */
export function errorsOf({ name, errors = [] }) {
    const known = noDataOf(name);
    if (known && !errors.length) return ["it has its data now: take it off NO_DATA (scripts/page-shots/report.mjs)"];
    return known ? errors.filter((error) => !known.errors.test(error)) : errors;
}

/**
 * The area a shot is in, from its path under the width folder: one of `names` it is (or is under, or a numbered
 * repeat of), else its first folder (a world).
 */
export const areaOf = (shot, names) =>
    names.find(
        (name) =>
            shot === name ||
            shot.startsWith(`${name}/`) ||
            (/^-\d+$/.test(shot.slice(name.length)) && shot.startsWith(name))
    ) ?? shot.split("/")[0];

/**
 * Why a shot needs a look, in plain words; empty when it doesn't. A page on NO_DATA errors because of that, so those
 * errors aren't flagged (the summary names it instead); its layout still is.
 */
export function flagsFor(shot, threshold = DIFF_THRESHOLD) {
    const flags = [];
    const errors = errorsOf(shot);
    if (errors.length) flags.push(`${errors.length} error${errors.length > 1 ? "s" : ""}, first: ${errors[0]}`);
    for (const { box, by, culprit } of shot.overflow?.boxes ?? []) {
        flags.push(
            `${box} is ${by}px too wide for the ${shot.overflow.viewport}px window${culprit ? ` (${culprit})` : ""}`
        );
    }
    flags.push(...(shot.layout ?? []));
    if (shot.diff?.sizeChanged) flags.push(`size changed from ${shot.diff.before} to ${shot.diff.after}`);
    else if (shot.diff && shot.diff.ratio > threshold) {
        flags.push(`${(shot.diff.ratio * 100).toFixed(2)}% of the pixels changed since the baseline`);
    }
    return flags;
}

/**
 * Flag every shot and write the summary. `baselineNames` are the shots the baseline has;
 * a name only one side has is new or gone (a page that moved shows as both).
 */
export function summarize(shots, baselineNames, threshold = DIFF_THRESHOLD) {
    const flagged = shots
        .map((shot) => ({ name: shot.name, flags: flagsFor(shot, threshold) }))
        .filter((s) => s.flags.length);
    const names = new Set(shots.map((shot) => shot.name));
    const hasBaseline = baselineNames.length > 0;
    const added = hasBaseline ? shots.filter((shot) => !shot.diff).map((shot) => shot.name) : [];
    const gone = baselineNames.filter((name) => !names.has(name));
    const unfed = shots.filter((shot) => noDataOf(shot.name)).map((shot) => shot.name);
    const lines = [`${shots.length} screenshot${shots.length === 1 ? "" : "s"}, ${flagged.length} flagged.`];
    if (!hasBaseline) lines.push("No baseline for these pages yet, so nothing was compared.");
    if (unfed.length) {
        lines.push(
            `${unfed.length} show a page the fake game has no data for (NO_DATA in report.mjs), so it was measured empty:`,
            ...unfed.map((name) => `  ${name}: ${noDataOf(name).why}`)
        );
    }
    if (flagged.length)
        lines.push("", "Flagged:", ...flagged.flatMap(({ name, flags }) => flags.map((f) => `  ${name}: ${f}`)));
    if (added.length) lines.push("", "New since the baseline:", ...added.map((name) => `  ${name}`));
    if (gone.length) lines.push("", "In the baseline but not found now:", ...gone.map((name) => `  ${name}`));
    return { flagged, added, gone, unfed, text: lines.join("\n") };
}

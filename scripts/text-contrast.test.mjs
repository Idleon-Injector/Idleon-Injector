// Every text colour meets WCAG AA (4.5:1) on the surface it sits on. A see-through surface is measured over the page.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const css = readFileSync(new URL("../src/ui/styles/_variables.css", import.meta.url), "utf8");
const token = (name) => {
    const value = css.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1].trim();
    assert.ok(value, `${name} is defined`);
    return value.startsWith("var(") ? token(value.slice(4, -1)) : value;
};
// A colour as [r, g, b, alpha]: a six-digit hex or rgba(). Any other form fails, or it would come out NaN and pass.
const channels = (value) => {
    const hex = value.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
    if (hex) return [...hex.slice(1).map((part) => parseInt(part, 16)), 1];
    const rgba = value.match(/^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/);
    assert.ok(rgba, `${value} is a colour this test can measure`);
    return rgba.slice(1).map(Number);
};
const over = (value, ground) => {
    const [r, g, b, alpha] = channels(value);
    return [r, g, b].map((c, i) => c * alpha + ground[i] * (1 - alpha));
};
const page = channels(token("--c-void")).slice(0, 3);
const luminance = (rgb) => {
    const [r, g, b] = rgb.map((part) => {
        const c = part / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (text, surface) => {
    const ground = over(token(surface), page);
    const [hi, lo] = [luminance(over(token(text), ground)), luminance(ground)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
};

const every = (texts, surfaces) => texts.flatMap((text) => surfaces.map((surface) => [text, surface]));
const surfaces = ["--c-void", "--c-panel", "--c-panel-hover", "--c-panel-dim", "--c-btn", "--c-here"];
const pairs = [
    ...every(
        ["--c-text-main", "--c-text-body", "--c-text-muted", "--c-text-faint", "--c-nav-text", "--c-accent"],
        surfaces
    ),
    ...every(["--c-success", "--c-warning", "--c-danger"], surfaces),
    ...every(["--c-text-main", "--c-text-body", "--c-text-muted"], ["--c-well-hover", "--c-btn-hover"]),
    ...every(["--c-text-muted", "--c-danger", "--c-warning"], ["--c-danger-tint", "--c-danger-flash"]),
    ...every(["--c-danger-soft-text"], ["--c-danger-flash"]),
    ...every(["--c-text-muted", "--c-warning"], ["--c-warning-tint"]),
    ...every(["--c-accent"], ["--c-accent-dim", "--c-accent-dim-solid"]),
    ...every(["--c-accent-ink"], ["--c-accent", "--c-accent-hover"]),
    // Names that identify a thing sit on rows.
    ...every(
        [
            ...["stone", "gold", "onyx", "zenith"].map((tier) => `--c-tier-${tier}`),
            ...["water", "nitrogen", "seawater", "mercury"].map((name) => `--c-liquid-${name}`),
        ],
        ["--c-void", "--c-panel-hover"]
    ),
];

test("every text colour meets WCAG AA on its surface", () => {
    const failing = pairs
        .map(([text, surface]) => [text, surface, ratio(text, surface)])
        .filter(([, , r]) => r < 4.5)
        .map(([text, surface, r]) => `${text} on ${surface}: ${r.toFixed(2)}`);
    assert.deepEqual(failing, []);
});

// Review of #146: a token in a form the test can't read measured NaN, which no ratio check rejects.
test("a colour the test can't measure fails it instead of passing", () => {
    assert.throws(() => channels("rgb(0 0 0 / 50%)"));
});

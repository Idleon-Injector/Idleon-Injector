// What a console window shows of the bytes written to it, for the console tests.
import assert from "node:assert/strict";

/**
 * What a window of `columns` x `rows` shows after the writes in `out`: its rows as text, and `at(row, text)`, the
 * colours of a text in a row (the last SGR it was written with). Follows only what the board writes: cursor moves,
 * erases, the scroll region and line feeds. Chinese, Japanese and emoji take two columns; a row wider than the window
 * fails the test, since the board counts one screen row for each of its own. A cell the console fills by itself gets the colours set at that moment.
 */
export function screenOf(out, { columns = 80, rows = 24 } = {}) {
    let sgr = "0";
    const blank = () => Array.from({ length: columns }, () => ({ c: " ", sgr }));
    const grid = Array.from({ length: rows }, blank);
    let [row, col, top, bottom, kept] = [0, 0, 0, rows - 1, [0, 0, "0"]];
    const tokens = /\x1b\[(\??)([\d;]*)([A-Za-z])|\x1b([78])|\x1b\].*?\x07|(\n)|([^\x1b])/gsu; // eslint-disable-line no-control-regex
    for (const [, priv, args, code, cursor, feed, c] of out.join("").matchAll(tokens)) {
        const [a = 0, b = 0] = (args ?? "").split(";").map(Number);
        if (cursor === "7") kept = [row, col, sgr];
        else if (cursor === "8") [row, col, sgr] = kept;
        else if (feed) {
            col = 0;
            if (row !== bottom) row = Math.min(row + 1, rows - 1);
            else grid.splice(bottom + 1, 0, blank()) && grid.splice(top, 1);
        } else if (c === "\r") col = 0;
        else if (c) {
            const two = /[\u3000-\uffef]|\p{Emoji_Presentation}/u.test(c);
            assert.ok(
                col + two < columns,
                `a row is wider than the window: ${grid[row].map((cell) => cell.c).join("")}`
            );
            grid[row][col++] = { c, sgr };
            if (two) grid[row][col++] = { c: "", sgr };
        } else if (priv) continue;
        else if (code === "m") sgr = args || "0";
        else if (code === "H") [row, col] = [(a || 1) - 1, (b || 1) - 1];
        else if (code === "G") col = (a || 1) - 1;
        else if (code === "A") row = Math.max(0, row - (a || 1));
        else if (code === "B") row = Math.min(rows - 1, row + (a || 1));
        else if (code === "r") [top, bottom, row, col] = [(a || 1) - 1, (b || rows) - 1, 0, 0];
        else if (code === "K") grid[row].splice(a === 2 ? 0 : col, columns, ...blank().slice(a === 2 ? 0 : col));
        else if (code === "J") grid.forEach((_, i) => (grid[i] = blank()));
    }
    const lines = grid.map((cells) =>
        cells
            .map((cell) => cell.c)
            .join("")
            .trimEnd()
    );
    const find = (text) => {
        const y = lines.findIndex((line) => line.includes(text));
        assert.notEqual(y, -1, `"${text}" is on the screen:\n${lines.join("\n")}`);
        return { y, x: lines[y].indexOf(text) };
    };
    return {
        lines,
        cursor: { row, col },
        text: lines.join("\n"),
        find,
        style: (text) => (({ y, x }) => grid[y][x].sgr)(find(text)),
        cells: grid.flat(),
    };
}

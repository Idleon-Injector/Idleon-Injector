// A fake of World 3's cog board: the construction menu's behavior works the rates out from the game's rules, its own way.
import assert from "node:assert/strict";

export const COG_MATRICES = [
    [[0, 1], [0, -1], [1, 0], [-1, 0]],
    [[1, 1], [1, -1], [-1, -1], [-1, 1]],
    [[-1, 0], [-2, 0], [-1, 1], [-1, -1], [-2, 1], [-2, -1]],
    [[1, 0], [2, 0], [1, 1], [1, -1], [2, 1], [2, -1]],
    [[0, -1], [0, -2], [-1, -1], [1, -1], [-1, -2], [1, -2]],
    [[0, 1], [0, 2], [1, 1], [-1, 1], [1, 2], [-1, 2]],
    [[0, 0]],
    [[0, 0]],
    [[2, 2], [2, -2], [-2, 2], [-2, -2]],
    [[0, 1], [0, -1], [1, 0], [-1, 0]],
    [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [1, -1], [-1, -1], [-1, 1], [0, 2], [0, -2], [2, 0], [-2, 0]],
]; // prettier-ignore
const PATTERNS = ["adjacent", "diagonal", "left", "right", "up", "down", "", "", "corners", "", "around"];

const number = (value) => Number(value) || 0;
const reaches = (pattern, from, to) => {
    const [x, y] = [(to % 12) - (from % 12), Math.floor(to / 12) - Math.floor(from / 12)];
    if (pattern === "row") return y === 0;
    if (pattern === "column") return x === 0;
    if (pattern === "everything") return true;
    return (COG_MATRICES[PATTERNS.indexOf(pattern)] ?? []).some(([column, row]) => column === x && row === y);
};
/** The menu's behavior; `exp()` is every character's own EXP. */
export function cogMenu(gga, exp) {
    return {
        _GenINFO: [],
        _customEvent_WorkbenchStuff2() {
            assert.equal(this._TRIGGEREDtext, "m");
            const name = (spot) => gga.CogOrder[spot];
            for (let spot = 0; spot < 96; spot++)
                if (name(spot).startsWith("CogZA0")) for (const key of "hef") delete gga.CogMap[spot].h[key];
            for (let spot = 0; spot < 84; spot++) {
                const square = [spot, spot + 1, spot + 12, spot + 13];
                if (spot % 12 === 11 || !square.every((part, i) => name(part) === `CogZA0${i}`)) continue;
                for (const part of square) Object.assign(gga.CogMap[part].h, { h: "everything", e: 1.25, f: 20 });
            }
            const spots = gga.CogMap.map((cog) => ({ ...cog.h }));
            const boosted = (spot, stat, boost) =>
                number(spots[spot][stat]) *
                (1 +
                    spots
                        .slice(0, 96)
                        .reduce(
                            (sum, cog, from) =>
                                sum + (from !== spot && reaches(cog.h, from, spot) ? number(cog[boost]) : 0),
                            0
                        ) /
                        100);
            const board = [...Array(96).keys()];
            const spread = board.reduce((sum, spot) => sum + number(spots[spot].d), 0);
            this._GenINFO[12] = [
                board.reduce((sum, spot) => sum + boosted(spot, "a", "e"), 0),
                spread,
                board.reduce((sum, spot) => sum + boosted(spot, "c", "g"), 0),
            ];
            this._GenINFO[8] = spots.map((cog, spot) => {
                if (!gga.CogOrder[spot].startsWith("Player_")) return { h: cog };
                cog.b = exp();
                let paid = (spot < 96 ? boosted(spot, "b", "f") : exp()) * (1 + spread / 100);
                if (paid < 1e6) paid = Math.floor(paid + 1e-9); // a hair up, so 1610 isn't 1609 from float sums
                gga.CogMap[spot].h.b = paid; // as the game does: the boosted EXP overwrites the character's own
                return { h: { ...cog, b: paid } };
            });
        },
    };
}

/** A board with `cogs` by spot ([name, stats]), the first `unlocked` spots open. */
export function setCogs(gga, cogs, unlocked = 96) {
    gga.CogOrder = Array.from({ length: 252 }, (_, spot) => cogs[spot]?.[0] ?? "Blank");
    gga.CogMap = Array.from({ length: 252 }, (_, spot) => ({ h: { ...cogs[spot]?.[1] } }));
    gga.FlagUnlock = Array.from({ length: 252 }, (_, spot) => (spot < unlocked ? -11 : 0));
}

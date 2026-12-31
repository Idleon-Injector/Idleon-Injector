// Research creates 80 groups of [x, y, assigned square, type]. When an override gave more
// magnifiers, the game wrote just the type for each extra one and advanced Research[7][7].
export const MAX_MAGNIFIERS = 80;
const END = MAX_MAGNIFIERS * 4;

/** Only the known overrun is safe to remove. A sparse array becomes explicit nulls after a save. */
export function checkMagnifiers(research, add) {
    const row = research[5];
    if (!Array.isArray(row) || row.length <= END || row.length % 4) return false;
    const count = row.length / 4;
    if (!Array.isArray(research[7]) || research[7][7] !== count) return false;
    for (let i = 0; i < row.length; i += 4) {
        if (![0, 1, 2].includes(row[i + 3])) return false;
        if (i < END) {
            if (!Number.isFinite(row[i]) || !Number.isFinite(row[i + 1])) return false;
            const square = row[i + 2];
            if (!Number.isInteger(square) || square < -1 || square >= 80) return false;
        } else if ([row[i], row[i + 1], row[i + 2]].some((v) => v !== null && v !== undefined)) return false;
    }
    const extra = count - MAX_MAGNIFIERS;
    add(
        `Research[5][${END}…${row.length - 1}]`,
        `has ${extra} incomplete magnifier${extra === 1 ? "" : "s"}`,
        `Fix backs up your save, removes the extra slots and resets the count from ${count} to ${MAX_MAGNIFIERS}. Your first ${MAX_MAGNIFIERS} stay as they are.`,
        [
            { path: "gga.Research[5]", expect: row.slice(), value: row.slice(0, END), together: true },
            { path: "gga.Research[7][7]", expect: count, value: MAX_MAGNIFIERS, together: true },
        ]
    );
    return true;
}

/** The Jelly upgrades' names, for World 7 > Jelly Operator and Automation > Jelly Operator. */

// The names too long for two lines under a picture; the right side and the search have them in full.
const SHORT_NAMES = [
    [/ Cell Cultivation$/, " Cell"],
    [/^Cells of Three, Better They Be!$/, "Cells of Three"],
];
export const shortJellyName = (name) => SHORT_NAMES.reduce((short, [long, own]) => short.replace(long, own), name);

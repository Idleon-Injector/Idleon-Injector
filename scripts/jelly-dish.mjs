// A small Jelly Operator dish for tests: the planner's state (readComputed("jelly", "state")), and the same dish as the
// game holds it.
// The game's cell shapes, upgrade shelf (id, levels, price growth, effect) and slot groups, enough of each.
const SHAPES = [
    "0",
    "0,1",
    "0,18,36",
    "0,1,-1,18,-18",
    "0,1,18,19",
    "0",
    "0,1,2,3,18,19,20,21,36,37,38,39,54,55,56,57",
    "-36,-19,-18,-17,-2,-1,0,1,2,17,18,19,36",
];
export const SHELF = [18, 23, 16, 13, 14, 28, 36, 29, 21, 26, 17, 30, 8, 35];
const EACH = { 13: 1, 16: 1, 14: 1, 28: 1, 36: 1, 29: 2, 18: 5, 21: 1, 23: 5, 26: 1, 17: 1, 30: 5, 8: 1, 35: 1 };
const TOP = { 35: 1, 14: 1, 16: 6, 28: 1, 36: 1 };
const LEVELS = { 13: 20, 14: 1, 16: 6, 18: 10, 21: 5, 23: 10, 26: 5, 28: 1, 29: 10, 36: 1, 17: 5, 30: 5, 8: 1, 35: 1 };

export const stateOf = (changes = {}) => {
    // The left five columns and the two columns by the obstruction are open.
    const slots = Array.from({ length: 180 }, (_, slot) => (slot % 18 < 7 ? 1 : 0));
    const layout = slots.map((open, slot) => (open && ![61, 62, 79, 80].includes(slot) && slot < 90 ? 0 : -1));
    return {
        boss: 5,
        bosses: 72,
        name: "Big_Rock",
        hp: 1e6,
        seconds: 30,
        killTicks: 10,
        running: false,
        operations: 3,
        dailyOperations: 3,
        blood: 1000,
        bestDps: 1000,
        bestBlood: 100,
        fever: 2,
        layout,
        slots,
        groups: [[7, 2, 10]],
        ownedGroups: [],
        groupsLeft: 0,
        shapes: SHAPES.map((shape) => shape.split(",").map(Number)),
        cellLevels: [10, 10, 5, 5, 0, 5, 1, 1],
        cellExp: Array(8).fill(0),
        expNeeded: [10, 10, 5, 5, 0, 5, 1, 1].map((level) => 20 * 1.3 ** level),
        cellsOwned: 8,
        virusLimit: 2,
        upgrades: SHELF.map((id) => ({
            id,
            name: `Upgrade ${id}`,
            level: LEVELS[id],
            max: TOP[id] ?? null,
            growth: 1.2,
            each: EACH[id],
            cost: 100,
            open: true,
        })),
        cellDamage: 1,
        cellSpeed: 1,
        bloodPerDamage: 0.001,
        expPerHit: 1,
        steroid: 1.7,
        organelleSpeed: 1.5,
        paletteDamage: 0,
        ...changes,
    };
};

/** The game's lists and saved values for `state`. */
export const fillGame = (gga, state) => {
    const lists = gga.CustomLists.h;
    lists.Research ??= [];
    lists.Research[44] = SHELF.map(String);
    lists.Research[45] = Array.from({ length: 72 }, () => "Big_Rock");
    lists.Research[49] = SHAPES;
    lists.Research[50] = ["7,2,10"];
    lists.JellyUPG = [];
    for (const { id, name, max, growth, each } of state.upgrades)
        lists.JellyUPG[id] = [name, String(max ?? 9999), String(growth), String(each), "1"];
    gga.Research ??= [];
    gga.Research[7] = [0, 0, 0, 0, 0, 0, 0, 0, 0, state.boss, state.operations, state.blood, 1000, state.fever, 100];
    gga.Research[14] = [...state.layout];
    gga.Research[15] = [...state.cellExp, 0];
    gga.Research[16] = [...state.cellLevels, 0];
    gga.Research[17] = Array.from({ length: 60 }, (_, id) => LEVELS[id] ?? 0);
    gga.Research[18] = [];
    gga.Spelunk ??= [];
    gga.Spelunk[53] = [];
    gga.Lv0 ??= [];
    gga.Lv0[20] = 100;
};

/** What _customBlock_JellyOperation answers for it: a value, or a function of its other arguments. */
export const jellyAnswers = (state) => ({
    BossHP: () => state.hp,
    BossTime: state.seconds,
    BossAtkCD: state.killTicks,
    DailyTries: state.dailyOperations,
    SlotUnlocked: (slot) => state.slots[slot],
    SlotPurchasesLeft: 0,
    CellExpREQ: (t) => state.expNeeded[t],
    UnitsOwned: 8,
    VirusesAllowed: 2,
    UpgCost: 100,
    UpgLvREQ: 1,
    CellDMG: 1,
    CellSPD: 1,
    CurrencyMulti: 0.001,
    EXPMulti: 1,
    RoidMulti: 1.7,
    OrganelleSPD: 1.5,
});

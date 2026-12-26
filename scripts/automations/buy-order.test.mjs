// The buying automations read as little as they can: what is open once per scan, a bubble's price only up to the first
// one that can be paid and again only after its own buy, Orion's and Poppy's prices once until one changes, the chest in
// one walk. This holds them to the plain way, which reads everything again for every
// buy: on generated accounts both buy the same things in the same order and leave the same money.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { importRepo, loadGame } from "../known-bugs/index.mjs";

mock.timers.enable({ apis: ["setInterval", "Date"] });
const { gga, context, cheat, state } = await loadGame();
const { belowStopAt, buyCheapestFirst, buyingLine } = await importRepo("src/cheats/helpers/automation/engine.js");

const ACCOUNTS = 40;
const TICKS = 3;
const list = (length, value) => Array.from({ length }, (_, i) => value(i));

/** The same numbers for the same seed, so a failing account can be run again. */
function dice(seed) {
    let state = seed * 2654435761;
    const next = () => {
        state = (state + 0x6d2b79f5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    return { chance: (p) => next() < p, below: (n) => Math.floor(next() * n) };
}

/** An array that writes down every change, in order. */
const watched = (values, log, name = "") =>
    new Proxy(values, {
        set(target, key, value) {
            if (target[key] !== value) log.push(`${name}${key}=${value}`);
            target[key] = value;
            return true;
        },
    });

const picksFor = (ids, { chance, below }) =>
    ids.map((id) => ({
        id: String(id),
        on: chance(0.8),
        save: chance(0.15),
        stopAt: chance(0.5) ? undefined : below(40) + (chance(0.1) ? 0.5 : 0),
    }));

/** Sets the account up twice from the same seed: the automation plays one, `plain` the other. */
async function samePurchases(cheatName, setUp, plain) {
    context["com.stencyl.Engine"].engine.scene = { name: "Town" };
    gga.CustomLists.h.MapName = Object.assign(Array(10).fill("Other"), { 3: "Town" });
    gga.CurrentMap = 3;
    gga.MenuType2 = 0;
    let buys = 0;
    for (let seed = 1; seed <= ACCOUNTS; seed++) {
        const automated = setUp(dice(seed));
        await cheat(cheatName, true);
        mock.timers.tick(1000 * TICKS);
        await cheat(cheatName, false);
        const got = [automated.log, automated.left()];

        const expected = setUp(dice(seed));
        for (let tick = 0; tick < TICKS; tick++) plain(state.cheatConfig.automation);
        assert.deepEqual(got, [expected.log, expected.left()], `account ${seed}`);
        buys += expected.log.length;
    }
    assert.ok(buys > ACCOUNTS * 5, `${buys} buys say something`);
}

test("a masterclass buys in the plain way's order, with unlocks and price cuts landing between buys", async () => {
    const ROWS = 40;
    let levels; // gga.Arcane itself, unwatched: quicker to add up
    const arcane = (kind, i) => {
        if (kind === "ArcaneUpgUNLOCKED") {
            const total = levels.reduce((sum, level) => sum + level, 0);
            return gga.CustomLists.h.ArcaneUpg.filter((row) => total >= row[6]).length;
        }
        // Upgrade 0 makes every other one cheaper, of any currency.
        if (kind === "ArcaneUpgCost") return (10 + 7 * i) * 1.3 ** gga.Arcane[i] * 0.9 ** gga.Arcane[0];
        return 0;
    };
    const setUp = (random) => {
        context["scripts.ActorEvents_579"]._customBlock_ArcaneType = arcane;
        gga.CustomLists.h.ArcaneUpg = list(ROWS, (i) => {
            const max = random.chance(0.3) ? 5 : 999999;
            return [`Upgrade_${i}`, "", "", String(random.below(4)), String(max), "", String(5 * i)];
        });
        const log = [];
        levels = list(ROWS, () => random.below(6));
        gga.Arcane = watched(levels, log);
        gga.DNSM = { h: {} };
        gga.OptionsListAccount = Array(500).fill(0);
        for (let c = 0; c < 4; c++) gga.OptionsListAccount[388 + c] = 10 ** random.below(7);
        const tesseract = picksFor([...Array(ROWS).keys()], random);
        state.updateCheatConfig({ automation: { tesseract, tesseractSaving: [0, 10, 50][random.below(3)] } });
        return { log, left: () => gga.OptionsListAccount.slice(388, 392) };
    };
    const plain = ({ tesseract, tesseractSaving }) => {
        const rows = gga.CustomLists.h.ArcaneUpg;
        const ola = gga.OptionsListAccount;
        const on = tesseract.filter((entry) => entry.on);
        for (const c of new Set(on.map(({ id }) => 388 + Number(rows[id][3]))))
            buyCheapestFirst(
                () =>
                    on.flatMap(({ id, stopAt, save }) => {
                        const i = Number(id);
                        if (388 + Number(rows[i][3]) !== c || i >= arcane("ArcaneUpgUNLOCKED")) return [];
                        if (gga.Arcane[i] >= Number(rows[i][4]) || !belowStopAt(gga.Arcane[i], stopAt)) return [];
                        const cost = arcane("ArcaneUpgCost", i);
                        const buy = () => {
                            ola[c] = Math.max(0.1, ola[c] - cost);
                            gga.Arcane[i]++;
                        };
                        return [{ cost, save, buy }];
                    }),
                () => ola[c],
                tesseractSaving
            );
    };
    await samePurchases("automation tesseract", setUp, plain);
});

// The game's buy ends with a recount into a new owned-items map. The automation keeps count itself, with it or without.
for (const recounts of [true, false])
    test(`bubbles rise in the plain way's order, the game's buy ${recounts ? "recounting" : "not recounting"} what is owned`, async () => {
        const ITEMS = ["Copper", "Oak", "Liquid1", "Liquid2", "Bug"];
        let store;
        // Raising 2:3 past 30 earns the achievement that makes every bubble cheaper, in the middle of a tick.
        const discount = () => (gga.AchieveReg[108] === -1 ? 0.2 : 1);
        const price = (c, b, slot) => {
            const item = gga.CustomLists.h.AlchemyDescription[c][b][5 + slot];
            const level = gga.CauldronInfo[c][b];
            return item.startsWith("Liquid")
                ? 1 + Math.floor(level / 20)
                : Math.round((3 + b) * 1.05 ** level * discount());
        };
        const spend = (c, b, onlyLiquids) =>
            gga.CustomLists.h.AlchemyDescription[c][b].slice(5, 9).forEach((item, slot) => {
                if (item !== "Blank" && (!onlyLiquids || item.startsWith("Liquid"))) store[item] -= price(c, b, slot);
            });
        const atoms = (c, b) => price(c, b, 0) / 1e7;
        const raise = (c, b, particles) => {
            if (particles) {
                gga.Divinity[39] -= atoms(c, b);
                gga.OptionsListAccount[135] -= 1;
            }
            spend(c, b, particles);
            gga.CauldronInfo[c][b]++;
            if (c === 2 && b === 3 && gga.CauldronInfo[c][b] > 30) gga.AchieveReg[108] = -1;
        };
        const menu = {
            _GenINFO: Array(100).fill(0),
            _ItemsAndStorageOWNED: { h: {} },
            _customEvent_PostOfficeIMG() {
                this._ItemsAndStorageOWNED = { h: { ...store } };
            },
            _customEvent_BubbleHoldDown() {
                raise(...this._GenINFO[39], this._TRIGGERtext2 === "bubbleParticle");
                if (recounts) this._customEvent_PostOfficeIMG();
            },
        };
        const setUp = (random) => {
            gga.PixelHelperActor = [];
            gga.PixelHelperActor[5] = { behaviors: { getBehavior: () => menu } };
            context["scripts.ActorEvents_189"]._customBlock_CauldronStats = (kind, c, b, slot) => price(c, b, slot);
            context["scripts.ActorEvents_579"]._customBlock_AtomCollider = (kind, b, first) => first / 1e7;
            gga.CustomLists.h.AlchemyDescription = list(4, (c) =>
                list(8, (b) => {
                    const slots = list(4, (slot) => (slot && random.chance(0.4) ? "Blank" : ITEMS[random.below(5)]));
                    return [`Bubble_${c}_${b}`, "1", "50", random.chance(0.6) ? "decay" : "add", "", ...slots];
                })
            );
            const log = [];
            const level = () =>
                random.chance(0.2) ? 0 : random.chance(0.2) ? 380 + random.below(20) : random.below(90);
            gga.CauldronInfo = list(4, (c) => watched(list(8, level), log, `${c}:`));
            gga.CauldronInfo[2][3] = 25 + random.below(6);
            store = Object.fromEntries(ITEMS.map((item) => [item, random.chance(0.2) ? 1e12 : random.below(3000)]));
            gga.AchieveReg = Array(120).fill(0);
            gga.Atoms = Array(9).fill(1);
            gga.Divinity = Object.assign(Array(40).fill(0), { 39: random.below(2000) });
            gga.OptionsListAccount = Object.assign(Array(500).fill(0), { 135: random.below(6) });
            const ids = list(4, (c) => list(8, (b) => `${c}:${b}`)).flat();
            const bubbles = picksFor(ids, random).map((entry) => ({
                ...entry,
                stopAt: entry.stopAt && entry.stopAt * 11,
                ...(random.chance(0.3) && { pay: "particles" }),
            }));
            bubbles.find(({ id }) => id === "2:3").on = true;
            const bubblesLinearLevel = random.chance(0.5) ? random.below(120) : null;
            state.updateCheatConfig({
                automation: { bubbles, bubblesTarget: 30 + random.below(70), bubblesLinearLevel },
            });
            return { log, left: () => [{ ...store }, gga.Divinity[39], gga.OptionsListAccount[135]] };
        };
        const plain = ({ bubbles, bubblesTarget, bubblesLinearLevel }) =>
            buyCheapestFirst(
                () =>
                    bubbles.flatMap(({ id, on, stopAt, pay }) => {
                        const [c, b] = id.split(":").map(Number);
                        const row = gga.CustomLists.h.AlchemyDescription[c][b];
                        const level = gga.CauldronInfo[c][b];
                        if (!on || !(level > 0)) return [];
                        const linear = row[3] !== "decay";
                        const goal = stopAt ?? (linear ? bubblesLinearLevel : null);
                        let done;
                        if (goal !== null) done = goal > 0 ? level / goal : 1;
                        else if (linear) return [];
                        else done = (100 * level) / (level + 50) / Math.min(bubblesTarget, 99.9);
                        if (done >= 1) return [];
                        const particles = pay === "particles";
                        const paid = row.slice(5, 9).every((item, slot) => {
                            if (item === "Blank" || (particles && !item.startsWith("Liquid"))) return true;
                            return store[item] >= price(c, b, slot);
                        });
                        const open =
                            price(c, b, 0) >= 1e8 && gga.OptionsListAccount[135] > 0 && gga.Divinity[39] >= atoms(c, b);
                        if (!paid || (particles && !open)) return [];
                        return [{ cost: done, buy: () => raise(c, b, particles) }];
                    }),
                () => Infinity
            );
        await samePurchases("automation bubbles", setUp, plain);
    });

// Orion's upgrades, Poppy's and the Tar Pit's: `money`, `levels` and `made` are places in OptionsListAccount.
const ORION = { list: "orion", letter: "a", money: 253, levels: 254, made: 263, rows: 9, first: 0, resets: [4, 8] };
const POPPY = { list: "poppy", letter: "b", money: 267, levels: 268, made: 280, rows: 12, first: 9, resets: [6, 11] };
const TARPIT = { list: "poppyTarpit", letter: "h", money: 296, levels: 297, rows: 8, first: 21, resets: [] };
for (const [name, shops] of [
    ["orion", [ORION]],
    ["poppy", [POPPY, TARPIT]],
])
    test(`${name} buys in the plain way's order, with price cuts and resets landing between buys`, async () => {
        let ola;
        // Row 3 makes its whole shop cheaper, and Tar Pit row 7 both of Poppy's.
        const cost = ({ levels }, i) =>
            ((4 + 3 * i) * 1.3 ** ola[levels + i]) / (1 + ola[levels + 3] / 5) / (1 + ola[304] / 5);
        const rate = () => 1 + ola[254];
        const pay = (shop, i) => {
            if (!(ola[shop.money] >= cost(shop, i))) return;
            ola[shop.money] -= cost(shop, i);
            ola[shop.levels + i]++;
            if (!shop.resets.includes(i)) return;
            ola[shop.money] = 5;
            ola[shop.made] = 0;
            for (let row = 0; row < shop.rows; row++) if (!shop.resets.includes(row)) ola[shop.levels + row] = 0;
        };
        const menu = {
            _GenINFO: Array(30).fill(0),
            _customEvent_OwlStuffz() {
                const shop = shops.find(({ letter }) => letter === this._TRIGGEREDtext[0]);
                pay(shop, Number(this._TRIGGEREDtext.slice(1)));
            },
        };
        let clock; // seconds, for the plain way
        let runStart;
        let lastMade;
        const setUp = (random) => {
            gga.PixelHelperActor = [];
            gga.PixelHelperActor[25] = { behaviors: { getBehavior: () => menu } };
            gga.CustomLists.h.Owlz = list(29, (row) => {
                const { first } = [TARPIT, POPPY, ORION].find((shop) => row >= shop.first);
                return [`Row_${row}`, "", "", String(15 * (row - first))];
            });
            const formulas = {
                OwlCost: (i) => cost(ORION, i),
                RooCost: (i) => cost(POPPY, i),
                RooCost_T: (i) => cost(TARPIT, i),
                OwlFeatherRate: rate,
                RooTarOwned: () => 6,
            };
            context["scripts.ActorEvents_579"]._customBlock_Summoning = (kind, i) =>
                /REQ/.test(kind) ? Infinity : (formulas[kind]?.(i) ?? 0);
            const log = [];
            const automation = {};
            const values = Array(500).fill(0);
            for (const shop of shops) {
                for (let row = 0; row < shop.rows; row++) values[shop.levels + row] = random.below(8);
                values[shop.money] = 10 ** random.below(6);
                if (shop.made) values[shop.made] = random.below(250);
                automation[shop.list] = picksFor([...Array(shop.rows).keys()], random);
                automation[`${shop.list}Saving`] = [0, 10, 50][random.below(3)];
            }
            ola = gga.OptionsListAccount = watched(values, log);
            clock = 0;
            runStart = null;
            lastMade = ola[263];
            state.updateCheatConfig({ automation });
            return { log, left: () => shops.map(({ money }) => ola[money]) };
        };
        // The reset that brings the next megafeather sooner, today's rate asked every time.
        const oneReset = (items, picks) => {
            if (ola[263] < lastMade) runStart = clock;
            lastMade = ola[263];
            const restart = items.find(({ id }) => id === 4);
            const mega = picks.find(({ id }) => id === "8");
            if (!restart || !mega.on || !belowStopAt(ola[262], mega.stopAt)) return items;
            const megaCost = cost(ORION, 8);
            const megaWait = Math.max(0, megaCost - ola[253], 120 - ola[263]) / rate();
            const run = Math.max(ola[263] / rate(), runStart === null ? 0 : clock - runStart);
            const restartWait = Math.max(0, restart.cost - ola[253]) / rate() + (run + megaWait) / 3;
            const save = restart.save || mega.save;
            const others = items.filter(({ id }) => id !== 4 && id !== 8);
            if (restartWait < megaWait) return [...others, { ...restart, save }];
            const open = items.find(({ id }) => id === 8);
            if (open) return [...others, { ...open, save }];
            return save ? [...others, { cost: megaCost, save, waits: true }] : others;
        };
        const plain = (automation) => {
            clock++;
            for (const shop of shops) {
                const picks = automation[shop.list];
                buyCheapestFirst(
                    () => {
                        const items = picks.flatMap(({ id, on, save, stopAt }) => {
                            const i = Number(id);
                            const open = shop.made ? !i || ola[shop.made] >= 15 * i : i < 6;
                            if (!on || !open || !belowStopAt(ola[shop.levels + i], stopAt)) return [];
                            return [{ id: i, cost: cost(shop, i), save, buy: () => pay(shop, i) }];
                        });
                        return shop === ORION ? oneReset(items, picks) : items;
                    },
                    () => ola[shop.money],
                    automation[`${shop.list}Saving`]
                );
            }
        };
        await samePurchases(`automation ${name}`, setUp, plain);
    });

test("shops buy in the plain way's order, counting stacks and free slots the same", async () => {
    const SHOPS = list(4, (shop) => list(12, (slot) => `Item${shop}_${slot}`));
    const price = (item) => 5 + 3 * (item.charCodeAt(item.length - 1) % 9) + 40 * Number(item[4]);
    const equipment = (item) => Number(item[4]) === 3;
    const slots = () => gga.ChestOrder.slice(0, gga.ChestSlotsOwned);
    const give = (item, amount) => {
        for (let left = amount; left > 0; left -= equipment(item) ? 1 : amount) {
            const stack = equipment(item) ? -1 : gga.ChestOrder.indexOf(item);
            const at = stack < 0 ? gga.ChestOrder.indexOf("Blank") : stack;
            gga.ChestQuantity[at] = (stack < 0 ? 0 : gga.ChestQuantity[at]) + (equipment(item) ? 1 : amount);
            gga.ChestOrder[at] = item;
        }
        return "0";
    };
    const setUp = (random) => {
        context["scripts.ActorEvents_12"]._customBlock_RunCodeOfTypeXforThingY = (kind, item) => price(item);
        context["scripts.ActorEvents_124"]._customBlock_GiveItem = give;
        Object.assign(gga.CustomLists.h, { ShopNames: SHOPS, ShopLocations: ["2", "51", "101", "151"] });
        gga.KillsLeft2Advance = list(200, () => [random.below(3)]);
        for (const item of SHOPS.flat())
            gga.ItemDefinitionsGET.h[item] = { h: { displayName: item, typeGen: equipment(item) ? "aHat" : "bMat" } };
        const log = [];
        gga.ShopStock = SHOPS.map((items, shop) => {
            const stock = list(12, () => random.below(3) * random.below(60));
            return watched(stock, log, `${shop}:`);
        });
        // Several stacks of one item, a nearly full one, blanks, and slots past the ones owned.
        gga.ChestOrder = list(40, () => (random.chance(0.3) ? "Blank" : SHOPS[random.below(3)][random.below(12)]));
        gga.ChestQuantity = list(40, () => (random.chance(0.2) ? 2e9 - random.below(30) : random.below(50)));
        gga.ChestSlotsOwned = 40;
        gga.MoneyBANK = random.below(60000);
        const shops = picksFor(
            SHOPS.flatMap((items, shop) => items.map((item) => `${shop}:${item}`)),
            random
        );
        state.updateCheatConfig({ automation: { shops } });
        return { log, left: () => [gga.MoneyBANK, [...gga.ChestOrder], [...gga.ChestQuantity]] };
    };
    const plain = ({ shops }) =>
        buyCheapestFirst(
            () =>
                shops.flatMap(({ id, on, stopAt }) => {
                    const [shop, item] = id.split(":");
                    const slot = SHOPS[shop].indexOf(item);
                    const stock = gga.ShopStock[shop][slot];
                    if (!on || !(stock > 0)) return [];
                    if (shop > 0 && !(gga.KillsLeft2Advance[50 * (shop - 1)][0] < 1)) return [];
                    const held = slots().reduce((sum, name, i) => sum + (name === item ? gga.ChestQuantity[i] : 0), 0);
                    const stack = slots().indexOf(item);
                    const blanks = slots().filter((name) => name === "Blank").length;
                    let room = blanks;
                    if (!equipment(item)) room = stack >= 0 ? 2e9 - gga.ChestQuantity[stack] : blanks ? Infinity : 0;
                    const cost = price(item);
                    const amount = Math.floor(
                        Math.min(stock, (stopAt ?? Infinity) - held, room, Math.floor(gga.MoneyBANK / cost))
                    );
                    if (!(amount > 0)) return [];
                    const buy = () => {
                        gga.MoneyBANK -= amount * cost;
                        gga.ShopStock[shop][slot] -= amount;
                        give(item, amount);
                    };
                    return [{ cost, buy }];
                }),
            () => gga.MoneyBANK
        );
    await samePurchases("automation shops", setUp, plain);
});

test("what a buying automation says: its goals by name and price, or cheapest first", () => {
    const [one, two] = [
        { name: "Wraith_Damage_製_(Tap_for_more_info)", cost: "5K femur" },
        { name: "Feather Restart", cost: "7.23E46 feathers" },
    ];
    assert.equal(buyingLine(), "Buying cheapest first");
    assert.equal(buyingLine([one]), "Saving for Wraith Damage, 5K femur");
    assert.equal(buyingLine([one, two]), "Saving for Wraith Damage, 5K femur and Feather Restart, 7.23E46 feathers");
    assert.equal(buyingLine([one, two, one]), "Saving for 3 upgrades");
});

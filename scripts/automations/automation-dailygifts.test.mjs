// Automation › Daily Gifts: "automation dailygifts" claims today's gift box and opens unopened ones the way the gift
// menu's buttons do, with the game's own DailyGifts, GiveGiftbox, OpenInvSpace and GiveItem. It waits while the gift menu
// is open and before a character is in game. "giftcode <code>" redeems a code once, as typing it in the menu does.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { importRepo, loadGame } from "../known-bugs/index.mjs";
import { didOf, standsOf } from "./did.mjs";

mock.timers.enable({ apis: ["setInterval"] });
const { gga, context, cheat, state } = await loadGame();
const { getAutomations } = await importRepo("src/cheats/core/automations.js");
const { readComputed } = await importRepo("src/cheats/api/stateAccessors.js");

const DAY = 86400;
// A Wednesday 10:00 UTC (day 20439; its week's root day, the Sunday, is 20436).
const WEDNESDAY = 20439 * DAY + 28800 + 2 * 3600;
const SETS = [["Plushie4", "EquipmentNametag45", "EquipmentCape24", "EquipmentHats152"]];
SETS[0].push("Plushie3", "Plushie2", "Plushie1", "Plushie0", "Misc");
const CODES = [
    ["DOGGIEFTW", "10_Event_PTS_&_5_Arcade_Cosmic_Balls_&_2_Arcade_Omega_Balls"],
    ["DIGDUGWOW", "5_Mining_Gifts"],
    ["IREADGOOD", "5_Mining_Gifts"],
    ["GRIFFYBIT", "5_Mining_Gifts_&_300_Gems_&_10_Event_PTS"],
    ["QPZRYUIOG", "Hey_code_digger_lets_keep_these_codes_between_us_aight_homie"],
    ["MERRYXMAS", "10_Event_Plays"],
];

let game;
const setGame = ({
    time = WEDNESDAY,
    week = 20436,
    claimed = [1, 1, 1, 0, 0, 0, 0],
    total = 10,
    boxes = [],
    space = 5,
    rolls = [],
    menu = 0,
    scene = "Town",
    claim = true,
    open = true,
} = {}) => {
    game = { calls: [], given: [], rolls: [...rolls], space };
    context["com.stencyl.Engine"].engine.scene = { name: scene };
    const hud = { _GenINFO: Object.assign(Array(200).fill(0), { 164: 1 }) };
    gga.PixelHelperActor[21] = { behaviors: { getBehavior: (name) => (name === "ActorEvents_510" ? hud : null) } };
    game.hud = hud;
    Object.assign(gga.CustomLists.h, {
        MapName: Object.assign(Array(10).fill("Other"), { 3: "Town" }),
        GiftsSets: SETS,
        GiftCodes: CODES,
    });
    Object.assign(gga, {
        CurrentMap: 3,
        MenuType2: menu,
        GemsOwned: 100,
        OptionsListAccount: Array(700).fill(0),
        TimeAway: { h: { GlobalTime: time } },
        DailyGifts: [Array(8).fill(0), [0, 0, 0, total, week], [...claimed], [...boxes], [], [0], [0, 0, 0, 0, 0, 0]],
        DailyGiftPlush: [[7, 1, 0, ...Array(81).fill(-1)]],
    });
    // The game's own functions, as web game v145 has them; the plushie recounts and daily gains are only counted.
    const day = () => Math.floor((gga.TimeAway.h.GlobalTime - 28800) / DAY);
    context["scripts.ActorEvents_189"]._customBlock_DailyGifts = (name, a) => {
        if (name === "Calendar_CurrentDay") return day();
        if (name === "Calendar_RootDay") return 7 * Math.floor((day() + 4) / 7) - 4;
        if (name === "Calendar_GiftSkillType" || name === "Calendar_GiftBoxType") return 0;
        if (name === "RewardQTY") return [1, 5, 20][a];
        if (name === "RewardType") return game.rolls.shift();
        game.calls.push(name);
        return 0;
    };
    context["scripts.ActorEvents_189"]._customBlock_OpenInvSpace = () => game.space;
    context["scripts.ActorEvents_345"]._customBlock_ActionBlock = (kind, _, set, type) => {
        if (kind === "GiveGiftbox") gga.DailyGifts[3].push(set, type);
    };
    context["scripts.ActorEvents_266"]._customBlock_GiveItem = (item, amount, map) =>
        game.given.push([item, amount, map]);
    context["haxe.ds.StringMap"] = function StringMap() {
        this.h = {};
    };
    state.updateCheatConfig({
        automation: {
            dailygifts: [
                { id: "claim", on: claim },
                { id: "open", on: open },
            ],
        },
    });
};
const gifts = () => getAutomations().find(({ id }) => id === "account.automation.dailygifts");
const status = () =>
    readComputed("automation", "list").value.find(({ id }) => id === "account.automation.dailygifts").status;
const tick = () => mock.timers.tick(10000);
const turnOn = async () => {
    if (!gifts().on) assert.equal((await cheat("automation dailygifts")).ok, true);
};
const turnOff = async () => {
    if (gifts().on) await cheat("automation dailygifts");
};

test("off, it claims and opens nothing and has no status", async () => {
    await turnOff();
    setGame({ boxes: [0, 0] });
    tick();
    assert.deepEqual(gga.DailyGifts[2], [1, 1, 1, 0, 0, 0, 0]);
    assert.deepEqual(gga.DailyGifts[3], [0, 0]);
    assert.equal(status(), null);
});

test("a day not yet claimed: today's box, the total, the plushies' gains and the HUD mark, once", async () => {
    setGame({ open: false });
    // The tick waits its 10 seconds, so the status says the gift is ready first.
    await turnOn();
    assert.equal(status(), "Gift ready.");
    tick();
    assert.deepEqual(gga.DailyGifts[2], [1, 1, 1, 1, 0, 0, 0], "Wednesday is claimed");
    assert.equal(gga.DailyGifts[1][3], 11);
    assert.deepEqual(gga.DailyGifts[3], [0, 0], "one box, set 0 type 0");
    assert.deepEqual(game.calls, ["GiveDailyPlushGains"]);
    assert.equal(game.hud._GenINFO[164], 0);
    // 10:00 UTC: the next day starts at 08:00 UTC, in 22 hours.
    assert.equal(status(), "Next gift in 22h 0m.");
    assert.deepEqual(didOf("account.automation.dailygifts"), ["Claimed the daily gift"]);
    assert.deepEqual(standsOf("account.automation.dailygifts").picks, [{ what: "switch", on: 1, total: 2 }]);
    // 59m30s left reads as the hour, not "60m".
    const now = gga.TimeAway.h.GlobalTime;
    gga.TimeAway.h.GlobalTime += 22 * 3600 - 3570;
    assert.equal(status(), "Next gift in 1h 0m.");
    gga.TimeAway.h.GlobalTime = now;
    tick();
    tick();
    assert.deepEqual(gga.DailyGifts[3], [0, 0], "the same day claims nothing again");
    assert.equal(gga.DailyGifts[1][3], 11);
    assert.deepEqual(game.calls, ["GiveDailyPlushGains"]);
    // Past 08:00 UTC the next day's box comes.
    gga.TimeAway.h.GlobalTime += 22 * 3600;
    tick();
    assert.deepEqual(gga.DailyGifts[2], [1, 1, 1, 1, 1, 0, 0]);
    assert.deepEqual(gga.DailyGifts[3], [0, 0, 0, 0, 0, 0], "day 12 is a 3rd day: two boxes");
    await turnOff();
});

test("every 3rd day claimed gives two boxes", async () => {
    setGame({ total: 2, open: false });
    await turnOn();
    tick();
    assert.equal(gga.DailyGifts[1][3], 3);
    assert.deepEqual(gga.DailyGifts[3], [0, 0, 0, 0]);
    await turnOff();
});

test("a new week clears last week's days first, as the menu does when it opens", async () => {
    // Last week's Wednesday was claimed; the menu hasn't opened this week.
    setGame({ week: 20429, claimed: [1, 1, 1, 1, 1, 1, 1], open: false });
    await turnOn();
    assert.equal(status(), "Gift ready.", "last week's mark doesn't count");
    tick();
    assert.equal(gga.DailyGifts[1][4], 20436);
    assert.deepEqual(gga.DailyGifts[2], [0, 0, 0, 1, 0, 0, 0]);
    assert.deepEqual(gga.DailyGifts[3], [0, 0]);
    await turnOff();
});

test("it waits while the gift menu is open, and before a character is in game", async () => {
    setGame({ menu: 111, boxes: [0, 0], rolls: [7, 7] });
    await turnOn();
    tick();
    assert.deepEqual(gga.DailyGifts[2], [1, 1, 1, 0, 0, 0, 0]);
    assert.deepEqual(gga.DailyGifts[3], [0, 0]);
    assert.equal(status(), "Waiting while the gift menu is open.");
    gga.MenuType2 = 0;
    context["com.stencyl.Engine"].engine.scene = { name: "Character_Select" };
    tick();
    assert.deepEqual(gga.DailyGifts[3], [0, 0]);
    assert.equal(status(), "Waiting for a character to be in game");
    // Back in the game it does both.
    context["com.stencyl.Engine"].engine.scene = { name: "Town" };
    tick();
    assert.deepEqual(gga.DailyGifts[2], [1, 1, 1, 1, 0, 0, 0]);
    assert.deepEqual(gga.DailyGifts[3], []);
    await turnOff();
});

test("open rolls each box's rewards the game's way: plushies, equipment, gems and arcade balls", async (t) => {
    // A 5-reward box (type 1): Plushie0, the nametag, Misc, Misc, Plushie1; then today's own box: Plushie2.
    setGame({ boxes: [0, 1], rolls: [7, 1, 8, 8, 6, 5] });
    // Misc rolls: gems (0.2 < 0.5) of 10 / (1 - 0.9)^0.604, then balls (0.7) of 10 / (1 - 0.5)^0.3.
    const randoms = [0.2, 0.9, 0.7, 0.5];
    t.mock.method(Math, "random", () => randoms.shift());
    await turnOn();
    tick();
    assert.deepEqual(gga.DailyGifts[3], [], "both boxes are opened");
    assert.deepEqual(gga.DailyGiftPlush[0].slice(0, 13), [7, 1, 0, 0, 0, 0, 1, 0, 0, 2, 0, 0, -1]);
    assert.deepEqual(game.given.length, 1);
    assert.equal(game.given[0][0], "EquipmentNametag45");
    assert.equal(game.given[0][1], 1);
    assert.deepEqual(game.given[0][2].h, {}, "an empty item map, as the menu's new l");
    assert.equal(gga.GemsOwned, 100 + Math.round(10 / Math.pow(0.1, 0.604)));
    assert.equal(gga.OptionsListAccount[74], Math.round(10 / Math.pow(0.5, 0.3)));
    assert.deepEqual(
        game.calls.filter((name) => name !== "GiveDailyPlushGains"),
        ["PlushieOwned", "BonusQtyBase", "PlushieOwned", "BonusQtyBase"],
        "the recount after each box"
    );
    assert.equal(status(), "Next gift in 22h 0m. Opened 2 boxes 0m ago.");
    assert.deepEqual(didOf("account.automation.dailygifts"), [
        "Opened 2 boxes",
        "Claimed the daily gift",
        "Opened 2 boxes",
    ]);
    await turnOff();
});

test("equipment waits in the gift list when the inventory is full", async () => {
    setGame({ boxes: [0, 0], rolls: [2], space: 0, claim: false });
    await turnOn();
    tick();
    assert.deepEqual(game.given, []);
    assert.deepEqual(gga.DailyGifts[4], ["EquipmentCape24"]);
    assert.deepEqual(gga.DailyGifts[3], []);
    assert.equal(status(), "Opened 1 box 0m ago.");
    assert.deepEqual(didOf("account.automation.dailygifts"), [
        "Opened 1 box",
        "Opened 2 boxes",
        "Claimed the daily gift",
    ]);
    await turnOff();
});

test("each switch does only its own part", async () => {
    setGame({ boxes: [0, 0], open: false });
    await turnOn();
    tick();
    assert.deepEqual(gga.DailyGifts[3], [0, 0, 0, 0], "Claim alone leaves the boxes");
    setGame({ boxes: [0, 0], rolls: [7], claim: false });
    tick();
    assert.deepEqual(gga.DailyGifts[2], [1, 1, 1, 0, 0, 0, 0], "Open alone claims nothing");
    assert.deepEqual(gga.DailyGifts[3], []);
    setGame({ claim: false, open: false });
    assert.equal(status(), "Claim and Open switched off.");
    await turnOff();
});

test("giftcode gives a code's rewards once, as typing it does", async () => {
    setGame();
    const ola = gga.OptionsListAccount;
    assert.deepEqual(await cheat("giftcode DOGGIEFTW"), {
        ok: true,
        message: "DOGGIEFTW redeemed: 10 Event PTS & 5 Arcade Cosmic Balls & 2 Arcade Omega Balls",
    });
    assert.deepEqual([ola[310], ola[324], ola[625]], [10, 5, 2]);
    assert.deepEqual(gga.DailyGifts[6], [1, 0, 0, 0, 0, 0]);
    const again = await cheat("giftcode DOGGIEFTW");
    assert.equal(again.ok, false);
    assert.match(again.message, /Already redeemed/);
    assert.deepEqual([ola[310], ola[324], ola[625]], [10, 5, 2], "nothing twice");

    assert.equal((await cheat("giftcode digdugwow")).ok, true, "typed in any case");
    assert.deepEqual(gga.DailyGifts[3], Array(10).fill(0), "5 boxes");
    assert.equal((await cheat("giftcode GRIFFYBIT")).ok, true);
    assert.equal(gga.DailyGifts[3].length, 20);
    assert.equal(gga.GemsOwned, 400);
    assert.equal(ola[310], 20);
    // The joke code only marks itself used.
    assert.equal((await cheat("giftcode QPZRYUIOG")).ok, true);
    assert.deepEqual(gga.DailyGifts[6], [1, 1, 0, 1, 1, 0]);
    assert.equal(gga.DailyGifts[3].length, 20);
    assert.equal(gga.GemsOwned, 400);
    // MERRYXMAS (game v146) gives 10 event plays, as its list line says.
    ola[325] = 3;
    assert.deepEqual(await cheat("giftcode merryxmas"), { ok: true, message: "MERRYXMAS redeemed: 10 Event Plays" });
    assert.equal(ola[325], 13);
    assert.equal((await cheat("giftcode MERRYXMAS")).ok, false, "once");
    assert.equal(ola[325], 13);

    assert.equal((await cheat("giftcode")).ok, false, "no code is a failure");
    const unknown = await cheat("giftcode NOPE");
    assert.equal(unknown.ok, false);
    assert.match(unknown.message, /No gift code NOPE/);
});

test("a reward that throws doesn't leave its box to be opened again", async () => {
    // Plushie0, then the nametag, whose give throws.
    setGame({ boxes: [0, 1], rolls: [7, 1, 7, 7, 7], claim: false });
    context["scripts.ActorEvents_266"]._customBlock_GiveItem = () => {
        throw new Error("no item map");
    };
    await turnOn();
    tick();
    assert.deepEqual(gga.DailyGifts[3], []);
    tick();
    assert.deepEqual(gga.DailyGiftPlush[0].slice(0, 9), [7, 1, 0, 0, 0, 0, -1, -1, -1], "Plushie0 given once");
    await turnOff();
});

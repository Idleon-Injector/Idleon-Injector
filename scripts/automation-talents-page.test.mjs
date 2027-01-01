// Automation › Talents on the fake game: the picker with every character, their talent pages (points only for the one in
// play), the ticks (saved per character), Tick all and Tick none on a page, a character and everyone, another character
// coming into play, and character select. Only its own switch starts it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { automationTabKit } from "./automation-tab-kit.mjs";

const kit = await automationTabKit();
const { text, byClass, sent, fileSent, status, until, gga, fake } = kit;
const { cheatConfig } = await importRepo("src/cheats/core/state.js");
const { bEngine } = await importRepo("src/cheats/core/globals.js");
const { default: page } = await importRepo("src/ui/pages/automation/talents/talents.js");
const tab = page.component();
await until(() => kit.tile(tab, "Power Strike"), "the page to load");
const saved = () => JSON.parse(JSON.stringify(cheatConfig.automation.talents));
const ticks = (who = "Lumi_Main") => saved().find(({ id }) => id === who)?.talents ?? [];
const ticksOf = () => Object.fromEntries(cheatConfig.automation.talents.map(({ id, talents }) => [id, talents.length]));
const click = { preventDefault() {} };
const items = (at, place = tab) => byClass(byClass(place, "picture-row")[at], "picture-row__item");
const nameOf = (node) => text(byClass(node, "picture-row__name")[0]);
const pick = async (label, place = tab) => {
    [...items(0, place), ...items(1, place)].find((node) => nameOf(node) === label).listeners.click({});
    await kit.settle();
};
/** What Tick none asks with what the title says is ticked. */
const question = (place) => {
    const title = text(byClass(place, "auto-rest__title")[0]);
    const roster = /shown([\d,]+) \/ /.exec(title);
    return roster
        ? `Clear ${roster[1]} ticks for the talents shown?`
        : `Untick ${/([\d,]+) ticked$/.exec(title)[1]} talents?`;
};
const picked = (place = tab) => nameOf(items(0, place).find((node) => node.classList.contains("is-picked")));
const flip = (name) => kit.tile(tab, name).listeners.click({ detail: 1, target: { closest: () => ({}) } });
const nameOfTile = (tile) => text(byClass(tile, "press-tile__name")[0]);
const title = () => text(byClass(tab, "auto-rest__title")[0]);
const line = (name) => {
    const part = byClass(tab, "press-part").find((node) => text(byClass(node, "account-section__title")[0]) === name);
    return text(byClass(part, "auto-doing")[0]);
};

test("every character is in the picker, the one in play picked", () => {
    assert.equal(items(0).length, 12);
    assert.deepEqual(items(0).slice(0, 3).map(nameOf), ["All characters", "Lumi_Main", "Lumi_Alt"]);
    assert.equal(picked(), "Lumi_Main");
});

test("the character's talent pages, their points, and each talent's level, ticked or not", async () => {
    assert.equal(status(tab, "Talents"), "Off");
    assert.match(text(tab), /Lumi_Main in play/);
    assert.deepEqual(
        items(1).map((node) => text(node)),
        ["All talents73", "Rage Basics12 left", "Warrior40 left", "Special430 left"]
    );
    assert.equal(line("Rage Basics"), "12 points left, nothing ticked");
    assert.equal(kit.note(tab, "Mana Booster"), "7 / 150");
    assert.equal(kit.note(tab, "Health Booster"), "Locked");
    const side = text(await kit.thing(tab, "Mana Booster"));
    assert.match(side, /Level 7 of 150/);
    assert.doesNotMatch(side, /Stop at/, "a talent goes to its max");
});

const reload = async () => {
    await kit.button(tab, "Refresh").listeners.click(click);
    await kit.idle();
};

test("the five-column talent grid keeps an empty game slot without making it selectable", async () => {
    const { cList } = await importRepo("src/cheats/core/globals.js");
    const { searchHits } = await importRepo("src/ui/menu/pageSearch.js");
    const first = () => byClass(tab, "auto-five")[0];
    const before = [...first().childNodes].map(nameOfTile);
    assert.equal(before.length, 15);
    assert.equal(before[1], "Mana Booster");
    const old = cList.TalentDescriptions[1];
    try {
        cList.TalentDescriptions[1] = [["_"]];
        await reload();
        const cells = [...first().childNodes];
        assert.equal(cells.length, 15);
        assert.equal(cells[1].attributes["aria-hidden"], "true");
        assert.equal(byClass(first(), "press-tile").length, 14);
        assert.deepEqual(cells.slice(2).map(nameOfTile), before.slice(2));
        searchHits.val = new Set([cells[2]]);
        await kit.settle();
        assert.ok(kit.isHidden(cells[1]));
    } finally {
        searchHits.val = null;
        cList.TalentDescriptions[1] = old;
        await reload();
    }
});

test("Special keeps the game's page order, empty corners and shared points across the four populated pages", async () => {
    const [special] = byClass(tab, "talent-special");
    const boards = byClass(special, "talent-page__grid");
    assert.deepEqual(byClass(special, "talent-page__label").map(text), ["Page 1", "Page 2", "Page 3", "Page 4"]);
    assert.deepEqual(
        boards.map((board) => byClass(board, "press-tile").length),
        [13, 13, 13, 4]
    );
    assert.deepEqual(
        boards.map((board) => nameOfTile(board.childNodes[0])),
        ["Cash Money", "Just EXP", "Tiptoe Quickness", "Monolithialism"]
    );
    for (const board of boards) {
        assert.equal(board.childNodes.length, 15);
        for (const at of [10, 14]) assert.equal(board.childNodes[at].attributes["aria-hidden"], "true");
    }
    assert.deepEqual(boards[0].childNodes.slice(11, 14).map(nameOfTile), [
        "Beginner Best Class",
        "EXP Converter",
        "Goblet Of Hemoglobin",
    ]);
    assert.equal(byClass(boards[3], "talent-empty").length, 9);
    assert.equal(byClass(special, "auto-doing").length, 1);
    assert.equal(line("Special"), "430 points left, nothing ticked");

    await pick("Special");
    const last = boards[3].childNodes[3];
    assert.equal(nameOfTile(last), "Bored To Death");
    assert.match(text(await kit.thing(tab, "Bored To Death")), /Level 5 of 100/);
    assert.deepEqual(ticks(), [], "opening details does not tick it");
    await flip("Bored To Death");
    await kit.idle();
    assert.deepEqual(ticks(), [615]);
    assert.equal(line("Special"), "430 points left for Bored To Death");
    assert.equal(kit.tile(tab, "Bored To Death"), last, "a save keeps the same tile");
    await flip("Bored To Death");
    await kit.idle();
    await pick("All talents");
});

test("Special keeps gaps, reveals a newly populated fifth page, and hides empty places during search", async () => {
    const { cList } = await importRepo("src/cheats/core/globals.js");
    const { searchHits } = await importRepo("src/ui/menu/pageSearch.js");
    const descriptions = cList.TalentDescriptions;
    const [second, future] = [descriptions[658], descriptions[667]];
    try {
        descriptions[658] = [["_"]];
        descriptions[667] = second;
        await reload();
        const boards = byClass(tab, "talent-page__grid");
        assert.equal(boards.length, 5);
        assert.equal(boards[0].childNodes[1].attributes["aria-hidden"], "true");
        assert.equal(nameOfTile(boards[0].childNodes[2]), "Studious Quester");
        assert.equal(nameOfTile(boards[1].childNodes[0]), "Just EXP");
        assert.equal(byClass(boards[4], "press-tile").length, 1);
        assert.equal(boards[4].childNodes[0], byClass(boards[4], "press-tile")[0]);
        searchHits.val = new Set([boards[4].childNodes[0]]);
        await kit.settle();
        assert.ok(kit.isHidden(boards[0].childNodes[1]));
        assert.ok(kit.isHidden(boards[4].childNodes[10]));
    } finally {
        searchHits.val = null;
        [descriptions[658], descriptions[667]] = [second, future];
        await reload();
    }
});

test("a tick saves for this character, says where the points go, and starts nothing", async () => {
    await flip("Mana Booster");
    await kit.idle();
    assert.deepEqual(sent("talents"), [{ id: "Lumi_Main", talents: [1] }]);
    assert.deepEqual(fileSent("talents"), [{ id: "Lumi_Main", talents: [1] }]);
    assert.equal(line("Rage Basics"), "12 points left for Mana Booster");
    assert.deepEqual([kit.running("automation talents"), fake.startup], [false, []]);
    assert.equal(status(tab, "Talents"), "Off. 1 picked, turn it on to start.");
    // Quick presses: the last one counts.
    flip("Mana Booster");
    flip("Star Player");
    await flip("Mana Booster");
    await kit.idle();
    assert.deepEqual(ticks(), [1, 8]);
    assert.equal(line("Rage Basics"), "12 points left for Mana Booster and Star Player");
});

test("Tick all ticks every talent, locked ones too; Tick none asks first", async () => {
    await kit.button(tab, "Tick all").listeners.click(click);
    await kit.idle();
    assert.equal(ticks().length, 73);
    assert.equal(title(), "All 73 talents73 ticked");
    await kit.askAndConfirm(tab, "Tick none", "Untick 73 talents?");
    assert.deepEqual(saved(), [], "no empty lists are kept");
});

test("another character or talent page ends Tick none's question; Choose goes on with who is shown", async () => {
    const asked = () =>
        byClass(tab, "tabbed-list__tools-label")
            .map(text)
            .filter((line) => line.endsWith("?"));
    const isChoosing = () => byClass(tab, "tabbed-list")[0].attributes["data-choosing"] !== undefined;
    const before = saved();
    await kit.button(tab, "Tick all").listeners.click(click);
    await kit.idle();
    await pick("Lumi_Reaper");
    await kit.button(tab, "Tick all").listeners.click(click);
    await kit.idle();
    const all = saved();
    await pick("Lumi_Main");
    for (const [from, to] of [
        ["Lumi_Main", "Lumi_Reaper"],
        ["Lumi_Reaper", "All characters"],
        ["All characters", "Lumi_Main"],
        ["Warrior", "Special"],
        ["Special", "All talents"],
    ]) {
        await pick(from);
        await kit.button(tab, "Tick none").listeners.click(click);
        await kit.settle();
        assert.equal(asked().length, 1, `asked on ${from}`);
        await pick(to);
        assert.deepEqual(asked(), [], `${to} ends it`);
        await byClass(tab, "tabbed-list__yes")[0].listeners.click({});
        await kit.idle();
        assert.deepEqual(saved(), all, "a late yes unticks nothing");
    }
    kit.button(tab, "Choose").listeners.click(click);
    await pick("Lumi_Reaper");
    assert.ok(isChoosing());
    await kit.tile(tab, "Wraith Form").listeners.click({ detail: 1 });
    await kit.idle();
    assert.deepEqual([ticks().length, ticks("Lumi_Reaper").length], [73, 117]);
    await pick("All characters");
    assert.ok(!isChoosing(), "a wider selection starts with individual details on click");
    await kit.askAndConfirm(tab, "Tick none", question(tab));
    assert.deepEqual(saved(), before);
    await pick("Lumi_Main");
});

test("on one talent page both act on its talents only", async () => {
    await pick("Warrior");
    await kit.button(tab, "Tick all").listeners.click(click);
    await kit.idle();
    assert.equal(title(), "All 15 Warrior talents15 ticked");
    assert.equal(ticks().length, 15);
    assert.ok(ticks().includes(90));
    await pick("All talents");
    assert.equal(title(), "All 73 talents15 ticked");
});

test("another character is ticked without playing it: no points are shown, and the first one's ticks stay", async () => {
    await pick("Lumi_Reaper");
    assert.equal(picked(), "Lumi_Reaper");
    assert.equal(title(), "All 118 talents0 ticked");
    assert.match(text(tab), /Its points are spent when you play it\./);
    assert.doesNotMatch(text(byClass(tab, "picture-row")[1]), /left/);
    assert.equal(line("Death Bringer"), "None ticked");
    assert.equal(kit.note(tab, "Sentinel Axes"), "7 / 200", "as it was last saved");
    await flip("Wraith Form");
    await kit.idle();
    assert.deepEqual([ticks("Lumi_Reaper"), ticks().length], [[195], 15]);
    assert.equal(line("Death Bringer"), "1 ticked");
    assert.match(text(tab), /Lumi_Main in play/, "that line stays about who is in play");
    assert.equal(status(tab, "Talents"), "Off. 1 picked, turn it on to start.", "what the page shows as ticked");
    await pick("Lumi_Main");
    assert.equal(status(tab, "Talents"), "Off. 15 picked, turn it on to start.");
    assert.equal(title(), "All 73 talents15 ticked");
    assert.equal(line("Rage Basics"), "12 points left, nothing ticked");
});

test("a talent page that the next character lacks goes back to All talents", async () => {
    await pick("Special");
    await pick("Lumi_Reaper");
    assert.match(title(), /^All 43 Special talents/);
    await pick("Death Bringer");
    await pick("Lumi_Main");
    assert.match(title(), /^All 73 talents/);
});

test("another character comes into play: the picked one stays, and its points go or come", async () => {
    const [levels, cls] = [gga.SkillLevels, gga.CharacterClass];
    Object.assign(gga, { UserInfo: ["Lumi_Reaper", 0, 0], CharacterClass: 14 });
    await kit.button(tab, "Refresh").listeners.click(click);
    await until(() => /Lumi_Reaper in play/.test(text(tab)), "who is in play");
    await kit.idle();
    assert.equal(picked(), "Lumi_Main");
    assert.equal(title(), "All 73 talents15 ticked");
    assert.equal(line("Rage Basics"), "None ticked", "no old points are left standing");
    await pick("Lumi_Reaper");
    assert.match(line("Death Bringer"), /^No points left$/);
    Object.assign(gga, { UserInfo: ["Lumi_Main", 0, 0], CharacterClass: cls, SkillLevels: levels });
    await kit.button(tab, "Refresh").listeners.click(click);
    await kit.idle();
    assert.equal(picked(), "Lumi_Reaper");
    await pick("Lumi_Main");
});

test("one whose talents were never saved can be ticked too, without made-up levels", async () => {
    await pick("Lumi_Beasty");
    assert.match(text(tab), /Its levels show then too\./);
    const tile = byClass(tab, "press-tile")[0];
    assert.equal(text(byClass(tile, "press-tile__note")[0]), "");
    assert.doesNotMatch(text(await kit.thing(tab, nameOfTile(tile))), /Level|unlocked/);
    await pick("Lumi_Main");
});

test("a refused save goes back and says so on its tile; the next one works", async () => {
    fake.refuseNextUpdates = 1;
    await flip("Star Player");
    await kit.idle();
    assert.equal(kit.note(tab, "Star Player"), "Not saved");
    assert.ok(!ticks().includes(8));
    await flip("Star Player");
    await kit.idle();
    assert.equal(kit.note(tab, "Star Player"), "56 / 200");
    assert.ok(ticks().includes(8));
});

test("All characters counts each talent once and each character's picks separately", async () => {
    await pick("All characters");
    assert.equal(kit.isHidden(byClass(tab, "talent-filters")[0]), false);
    assert.equal(kit.tile(tab, "Lumi_Reaper"), undefined, "the picker already lists the roster");
    assert.equal(kit.note(tab, "Power Strike"), "1 / 5");
    const all = /^304 talents shown17 \/ ([\d,]+) ticked$/.exec(title())[1];
    await kit.button(tab, "Tick all").listeners.click(click);
    await kit.idle();
    assert.equal(Object.keys(ticksOf()).length, 11);
    const total = Object.values(ticksOf()).reduce((n, own) => n + own, 0);
    assert.equal(total.toLocaleString("en-US"), all);
    assert.equal(title(), `304 talents shown${all} / ${all} ticked`);
    assert.equal(kit.note(tab, "Power Strike"), "5 / 5");
    assert.equal(status(tab, "Talents"), `Off. ${all} picked, turn it on to start.`);
    await pick("Lumi_Alt");
    assert.equal(picked(), "Lumi_Alt");
    await kit.askAndConfirm(tab, "Tick none", question(tab));
    assert.equal(ticksOf().Lumi_Alt, undefined);
    assert.equal(Object.keys(ticksOf()).length, 10);
    await pick("All characters");
    await kit.askAndConfirm(tab, "Tick none", question(tab));
    assert.deepEqual(saved(), []);
    await pick("Lumi_Main");
});

test("at character select the page opens on the first character and it can be ticked", async () => {
    bEngine.scene.name = "PlayerSelect";
    try {
        await kit.button(tab, "Refresh").listeners.click(click);
        await kit.idle();
        assert.doesNotMatch(text(tab), /Lumi_Main in play/);
        const other = page.component();
        await until(() => kit.tile(other, "Star Player"), "its talents");
        await kit.idle();
        assert.equal(picked(other), "Lumi_Main");
        assert.doesNotMatch(text(other), /points? left/);
        await kit.flip(kit.row(other, "Talents"), true);
        assert.match(
            status(other, "Talents"),
            /^On, with all 1,118 switched on\. Waiting for a character to be in game$/
        );
        assert.equal(Object.keys(ticksOf()).length, 11, "nothing was ticked: everything is, for everyone");
        await kit.flip(kit.row(other, "Talents"), false);
    } finally {
        bEngine.scene.name = "";
    }
});

test("turned on with ticks for another character only, it leaves this one's alone", async () => {
    await kit.button(tab, "Refresh").listeners.click(click);
    await kit.idle();
    await pick("All characters");
    await kit.askAndConfirm(tab, "Tick none", question(tab));
    await pick("Lumi_Reaper");
    await flip("Wraith Form");
    await kit.idle();
    await kit.flip(kit.row(tab, "Talents"), true);
    assert.deepEqual(saved(), [{ id: "Lumi_Reaper", talents: [195] }]);
    await kit.flip(kit.row(tab, "Talents"), false);
});

test("without any character it says so, and there is nothing to tick", async () => {
    const names = gga.GetPlayersUsernames;
    gga.GetPlayersUsernames = [];
    bEngine.scene.name = "PlayerSelect";
    try {
        const other = page.component();
        await until(() => kit.row(other, "Talents"), "its switch");
        await kit.idle();
        assert.match(text(other), /No character in play/);
        assert.equal(kit.button(other, "Tick all"), undefined);
    } finally {
        bEngine.scene.name = "";
        gga.GetPlayersUsernames = names;
    }
});

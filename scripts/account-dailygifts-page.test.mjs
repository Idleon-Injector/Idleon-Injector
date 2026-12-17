// Account › Daily Gifts on the fake game: one switch per gift code (cList.GiftCodes). On redeems the code once with the
// game's rewards ("giftcode"); a used code (DailyGifts[6]) shows Redeemed with its switch locked, since it can't be undone.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router, game } = await createFakeApi();
await loadUi(router);
const used = game.gga.DailyGifts[6];
const ola = game.gga.OptionsListAccount;
game.gga.GemsOwned = 1000;

const text = (node) =>
    typeof node === "string" ? node : node?.nodeType === 3 ? node.data : (node?.childNodes ?? []).map(text).join("");
const elements = (node, out = []) => {
    if (node?.nodeType !== 1) return out;
    out.push(node);
    for (const child of node.childNodes) elements(child, out);
    return out;
};
const classes = (node) => String(typeof node.attributes.class === "function" ? "" : node.attributes.class);
const byClass = (root, name) => elements(root).filter((node) => classes(node).split(" ").includes(name));
const rowOf = (root, code) => byClass(root, "account-row").find((row) => row.attributes["data-code"] === code);
const switchOf = (row) => elements(row).find((node) => node.attributes.role === "switch");
const wordsOf = (row) => text(byClass(row, "state-switch__words")[0]);
const flip = (row, on) => switchOf(row).listeners.change({ target: { checked: on } });
const pageRead = (root) =>
    !byClass(root, "account-page-shell__body").some((node) => classes(node).includes("is-hidden-until-ready"));

const page = (await importRepo("src/ui/pages/account/daily-gifts/daily-gifts.js")).default;
const root = page.component();
await until(() => pageRead(root) && rowOf(root, "QPZRYUIOG"), "the codes to load");

test("each code shows what it gives, the code under it; a used one says Redeemed and its switch is locked", () => {
    const first = rowOf(root, "DOGGIEFTW");
    assert.equal(
        text(byClass(first, "account-row__name")[0]),
        "10 Event PTS & 5 Arcade Cosmic Balls & 2 Arcade Omega Balls"
    );
    assert.equal(text(byClass(first, "account-row__note")[0]), "DOGGIEFTW");
    assert.equal(wordsOf(first), "Redeemed");
    assert.equal(switchOf(first).attributes.checked, true);
    assert.equal(switchOf(first).attributes.disabled, true, "a used code can't be switched off");
    const second = rowOf(root, "DIGDUGWOW");
    assert.equal(wordsOf(second), "");
    assert.equal(switchOf(second).attributes.checked, false);
    assert.equal(switchOf(second).attributes.disabled, false);
    assert.equal(byClass(root, "account-row").length, 5);
});

test("switching a code on redeems it with the game's rewards, then it shows Redeemed and locks", async () => {
    const row = rowOf(root, "GRIFFYBIT");
    const points = ola[310];
    await flip(row, true);
    await until(() => wordsOf(row) === "Redeemed", "the row to say Redeemed");
    assert.equal(used[3], 1);
    assert.equal(game.gga.GemsOwned, 1300);
    assert.equal(ola[310], points + 10);
    assert.equal(switchOf(row).attributes.disabled, true);
});

test("two codes switched on quickly both redeem, one after the other", async () => {
    await Promise.all([flip(rowOf(root, "DIGDUGWOW"), true), flip(rowOf(root, "IREADGOOD"), true)]);
    await until(() => used[1] === 1 && used[2] === 1, "both codes used");
    for (const code of ["DIGDUGWOW", "IREADGOOD"])
        await until(() => wordsOf(rowOf(root, code)) === "Redeemed", `${code} to say Redeemed`);
});

test("a code used meanwhile in the game isn't redeemed twice: the row reads the game and shows it used", async () => {
    const row = rowOf(root, "QPZRYUIOG");
    used[4] = 1;
    const gems = game.gga.GemsOwned;
    await flip(row, true);
    await until(() => wordsOf(row) === "Redeemed", "the row to show the game's state");
    assert.equal(game.gga.GemsOwned, gems);
    used[4] = 0;
});

test("a redeem the game refuses says why on the switch and puts it back; the next try works", async () => {
    // Refresh shows QPZRYUIOG unused again.
    const refresh = elements(root).find((node) => node.nodeName === "button" && text(node) === "Refresh");
    await refresh.listeners.click({ currentTarget: refresh, preventDefault() {} });
    const row = rowOf(root, "QPZRYUIOG");
    await until(() => wordsOf(row) === "", "the row to read the game again");
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url, options) =>
        String(url).includes("/toggle")
            ? new Response(JSON.stringify({ ok: false, message: "No answer" }), {
                  headers: { "content-type": "application/json" },
              })
            : realFetch(url, options);
    try {
        await flip(row, true);
        await until(() => wordsOf(row) !== "", "the switch to say why");
        assert.match(wordsOf(row), /No answer/);
        assert.equal(switchOf(row).attributes.checked, false);
        assert.equal(used[4], 0);
    } finally {
        globalThis.fetch = realFetch;
    }
    await flip(row, true);
    await until(() => wordsOf(row) === "Redeemed", "the retry to land");
    assert.equal(used[4], 1, "the joke code is only marked used");
});

test("it's in the Account section after Ballot & Meritocracy, with the giftcode and giftbox cheats in its panel", async () => {
    const { WORLDS } = await importRepo("src/ui/menu/menuModel.js");
    const account = WORLDS.find((world) => world.id === "account").systems;
    assert.equal(account[account.indexOf("Ballot & Meritocracy") + 1], "Daily Gifts");
    const { PAGE_CHEATS } = await importRepo("src/ui/menu/pageCheats.js");
    assert.deepEqual(PAGE_CHEATS["account:Daily Gifts"], [
        { cheat: "giftcode", label: "Redeem a gift code", hint: "code" },
        { cheat: "giftbox", label: "Add gift boxes", hint: "amount" },
    ]);
});

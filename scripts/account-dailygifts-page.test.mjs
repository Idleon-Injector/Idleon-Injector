// Account › Daily Gifts on the fake game: a picture per gift code (cList.GiftCodes), the code first. A pressed one's Redeem
// gives the game's rewards once ("giftcode"); a used code (DailyGifts[6]) says Redeemed and can't be used again.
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
const isHidden = (node) =>
    typeof node.attributes.hidden === "function" ? node.attributes.hidden() : node.attributes.hidden;
const words = (root, name) => text(byClass(root, name)[0]);
const buttonOf = (root, label) => elements(root).find((node) => node.nodeName === "button" && label.test(text(node)));
const click = (node) => node.listeners.click({ currentTarget: node, preventDefault() {} });
const pageRead = (root) =>
    !byClass(root, "account-page-shell__body").some((node) => classes(node).includes("is-hidden-until-ready"));

const page = (await importRepo("src/ui/pages/account/daily-gifts/daily-gifts.js")).default;
const root = page.component();
const tileOf = (code) => byClass(root, "press-tile").find((tile) => words(tile, "press-tile__name").trim() === code);
await until(() => pageRead(root) && tileOf("QPZRYUIOG"), "the codes to load");
const noteOf = (code) => words(tileOf(code), "press-tile__note");
const isDim = (code) => classes(tileOf(code)).split(" ").includes("is-bare");
// A pressed code shows on the right and keeps what it shows: pressed once, then found again.
const details = new Map();
const press = async (code) => {
    await click(tileOf(code));
    const row = () => byClass(root, "press-values").find((node) => node.attributes["data-code"] === code);
    await until(row, `${code} on the right`);
    return row();
};
const detailOf = (code) => details.get(code) ?? details.set(code, press(code)).get(code);
const redeemOf = async (code) => buttonOf(await detailOf(code), /^Redeem/);
const redeem = async (code) => click(await redeemOf(code));
const failureOf = async (code) => {
    const failure = byClass(await detailOf(code), "gift-failure")[0];
    return isHidden(failure) ? "" : text(failure);
};

test("each picture has its code first and what it gives under it; a used one stands back and says Redeemed", async () => {
    assert.equal(byClass(root, "press-tile").length, 5);
    assert.equal(noteOf("DIGDUGWOW"), "5 mining gifts");
    assert.equal(isDim("DIGDUGWOW"), false);
    assert.equal((await redeemOf("DIGDUGWOW")).attributes["aria-disabled"], "false");
    assert.equal(noteOf("DOGGIEFTW"), "Redeemed");
    assert.equal(isDim("DOGGIEFTW"), true);
    const used = await detailOf("DOGGIEFTW");
    assert.equal(words(used, "press-head__name"), "DOGGIEFTW");
    assert.match(text(used), /10 event points, 5 cosmic balls, 2 omega balls/, "what it gave is still said");
    assert.equal((await redeemOf("DOGGIEFTW")).attributes["aria-disabled"], "true", "a used code can't be used again");
});

test("the code that gives nothing says so, with its message", async () => {
    assert.equal(noteOf("QPZRYUIOG"), "Just a message");
    const joke = await detailOf("QPZRYUIOG");
    assert.match(words(joke, "press-head__line"), /^".+"$/);
    assert.equal(words(joke, "gift-note"), "Only a message, it gives nothing.");
});

test("Redeem gives the game's rewards once, then the code says Redeemed", async () => {
    const points = ola[310];
    await redeem("GRIFFYBIT");
    await until(() => noteOf("GRIFFYBIT") === "Redeemed", "the code to say Redeemed");
    assert.equal(used[3], 1);
    assert.equal(game.gga.GemsOwned, 1300);
    assert.equal(ola[310], points + 10);
    assert.equal(isDim("GRIFFYBIT"), true);
    await redeem("GRIFFYBIT");
    assert.equal(game.gga.GemsOwned, 1300, "nothing a second time");
});

test("two codes redeemed quickly both land, one after the other", async () => {
    await detailOf("DIGDUGWOW").then(() => detailOf("IREADGOOD"));
    await Promise.all([redeem("DIGDUGWOW"), redeem("IREADGOOD")]);
    await until(() => used[1] === 1 && used[2] === 1, "both codes used");
    for (const code of ["DIGDUGWOW", "IREADGOOD"])
        await until(() => noteOf(code) === "Redeemed", `${code} to say Redeemed`);
});

test("a code used meanwhile in the game isn't redeemed twice: the page reads the game and shows it used", async () => {
    used[4] = 1;
    const gems = game.gga.GemsOwned;
    await redeem("QPZRYUIOG");
    await until(() => noteOf("QPZRYUIOG") === "Redeemed", "the page to show the game's state");
    assert.equal(game.gga.GemsOwned, gems);
    used[4] = 0;
});

test("a redeem the game refuses says why under its button and on its picture; the next try works", async () => {
    // Refresh shows QPZRYUIOG unused again.
    await click(buttonOf(root, /^Refresh$/));
    await until(() => noteOf("QPZRYUIOG") === "Just a message", "the page to read the game again");
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url, options) =>
        String(url).includes("/toggle")
            ? new Response(JSON.stringify({ ok: false, message: "No answer" }), {
                  headers: { "content-type": "application/json" },
              })
            : realFetch(url, options);
    try {
        await redeem("QPZRYUIOG");
        await until(async () => /No answer/.test(await failureOf("QPZRYUIOG")), "the code to say why");
        assert.match(text(tileOf("QPZRYUIOG")), /Not redeemed/);
        assert.equal(used[4], 0);
    } finally {
        globalThis.fetch = realFetch;
    }
    await redeem("QPZRYUIOG");
    await until(() => noteOf("QPZRYUIOG") === "Redeemed", "the retry to land");
    assert.equal(await failureOf("QPZRYUIOG"), "");
    assert.equal(used[4], 1, "the joke code is only marked used");
});

test("Redeem all redeems what is left, once each", async () => {
    used[0] = used[1] = 0;
    await click(buttonOf(root, /^Refresh$/));
    await until(() => noteOf("DIGDUGWOW") === "5 mining gifts", "two unused codes");
    const [gems, points] = [game.gga.GemsOwned, ola[310]];
    await click(buttonOf(root, /^Redeem all$/));
    await until(() => used[0] === 1 && used[1] === 1, "both redeemed");
    await until(() => ["DOGGIEFTW", "DIGDUGWOW"].every((code) => noteOf(code) === "Redeemed"), "both to say so");
    assert.equal(ola[310], points + 10);
    assert.equal(game.gga.GemsOwned, gems, "a used code gave nothing again");
});

// Answers what `refuse(url, redeemed)` picks with a failure; `redeemed` is whether a redeem was asked for before.
const refusing = async (refuse, run) => {
    const realFetch = globalThis.fetch;
    let redeemed = false;
    globalThis.fetch = async (url, options) => {
        const isRedeem = String(url).includes("/toggle");
        const refused = refuse(isRedeem, redeemed);
        redeemed ||= isRedeem;
        if (refused) throw new Error("No answer");
        return realFetch(url, options);
    };
    try {
        await run();
    } finally {
        globalThis.fetch = realFetch;
    }
};
const unused = async (...indexes) => {
    for (const i of indexes) used[i] = 0;
    await click(buttonOf(root, /^Refresh$/));
    await until(() => indexes.includes(1) === (noteOf("DIGDUGWOW") === "5 mining gifts"), "the codes to be read again");
};

test("a code the game redeemed says Redeemed although the game can't be read after it", async () => {
    await unused(0, 1);
    const bulk = buttonOf(root, /^Redeem all$/);
    await refusing(
        (isRedeem, redeemed) => !isRedeem && redeemed,
        async () => {
            await click(bulk);
            await until(() => used[0] === 1 && used[1] === 1, "both redeemed");
            await until(() => bulk.attributes["aria-disabled"] === "true" && noteOf("DIGDUGWOW") === "Redeemed", "it");
        }
    );
    assert.deepEqual([noteOf("DOGGIEFTW"), noteOf("DIGDUGWOW")], ["Redeemed", "Redeemed"]);
    assert.equal(await failureOf("DOGGIEFTW"), "");
});

test("a redeem without an answer, the game unreadable after it: it may have been redeemed, and a Refresh is needed", async () => {
    await unused(1, 2);
    await refusing(
        (isRedeem, redeemed) => isRedeem || redeemed,
        async () => {
            await redeem("DIGDUGWOW");
            await until(async () => await failureOf("DIGDUGWOW"), "the code to say why");
        }
    );
    assert.equal(await failureOf("DIGDUGWOW"), "No answer. It may have been redeemed. Refresh.");
    assert.equal(noteOf("DIGDUGWOW"), "Maybe redeemed");
    assert.equal((await redeemOf("IREADGOOD")).attributes["aria-disabled"], "true", "the others wait for the Refresh");
    await click(buttonOf(root, /^Refresh$/));
    await until(() => noteOf("DIGDUGWOW") === "5 mining gifts", "the Refresh");
    assert.equal((await redeemOf("IREADGOOD")).attributes["aria-disabled"], "false");
});

test("Redeem all that can't read the game before it blames no code", async () => {
    await unused(1, 2);
    const bulk = buttonOf(root, /^Redeem all$/);
    await refusing(
        () => true,
        async () => {
            await click(bulk);
            await until(() => /error/.test(classes(bulk)), "it to fail");
        }
    );
    assert.deepEqual([noteOf("DIGDUGWOW"), noteOf("IREADGOOD")], ["5 mining gifts", "5 mining gifts"]);
});

test("after a Refresh, an undo elsewhere leaves why a code wasn't redeemed", async () => {
    const { reloadPlace } = await importRepo("src/ui/services/changeLog.js");
    await unused(1, 2);
    await refusing(
        (isRedeem) => isRedeem,
        async () => {
            await redeem("DIGDUGWOW");
            await until(() => noteOf("DIGDUGWOW") === "Not redeemed", "the redeem to fail");
        }
    );
    used[2] = 1;
    reloadPlace.val = { view: "", page: "" };
    await until(() => noteOf("IREADGOOD") === "Redeemed", "the page to read the game again");
    assert.equal(noteOf("DIGDUGWOW"), "Not redeemed");
    assert.equal(await failureOf("DIGDUGWOW"), "No answer.");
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

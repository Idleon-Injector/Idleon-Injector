// #470: a page's reload (an Undo in History, a write that landed in part, a page shown again after a settings change)
// waits for the row edits the page has queued or running, so each edit lands and the reload reads after them. Each
// test: two edits, the second queued behind the first, then a reload asked for while the first still writes.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router, game } = await createFakeApi();
await loadUi(router);
globalThis.requestAnimationFrame = () => {};
const gga = game.gga;
const { reloadPlace } = await importRepo("src/ui/services/changeLog.js");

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
const inputs = (row) => elements(row).filter((node) => node.nodeName === "input");
const button = (root, label) =>
    elements(root).find((node) => node.nodeName === "button" && text(node).trim() === label);
// A value shows in its field (VanJS writes a bound value to the attribute here).
const fieldValue = (row) => String(inputs(row)[0]?.attributes.value ?? "");
const rowName = (row) => text(byClass(row, "account-row__name")[0]);
const findRow = (root, label) => byClass(root, "account-row").find((row) => rowName(row) === label);
const saveState = (row) => classes(byClass(row, "save-state")[0] ?? { attributes: {} });
const saved = (row) => /save-state--(success|error)/.test(saveState(row));
const pageRead = (root) =>
    !byClass(root, "account-page-shell__body").some((node) =>
        String(node.attributes.class).includes("is-hidden-until-ready")
    );

async function openPage(file, ready) {
    const root = (await importRepo(file)).default.component();
    await until(() => ready(root) && pageRead(root), `${file} to load`);
    return root;
}

const commit = (row, value) => {
    const [input] = inputs(row);
    input.value = String(value);
    input.listeners.input({ target: input });
    row.listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
};

// Holds each write until `releaseWrites()`. A read asked for while a write is held is answered by the game at once but
// arrives only at `releaseReads()`, so a reload started then would still be reading when the next edit's turn comes.
// `log` lists each write and each read, in the order the game answered them.
function gateGame(t) {
    const realFetch = globalThis.fetch;
    const gate = () => {
        let open;
        const promise = new Promise((resolve) => (open = resolve));
        return { promise, open };
    };
    const writes = gate();
    const reads = gate();
    const log = [];
    let writing = false;
    globalThis.fetch = async (url, options) => {
        if (String(url).includes("write-many")) {
            writing = true;
            await writes.promise;
            writing = false;
            const answer = await realFetch(url, options);
            log.push("write");
            return answer;
        }
        const path = options?.body ? JSON.parse(options.body).path : String(url);
        const late = writing;
        const answer = await realFetch(url, options);
        if (late) await reads.promise;
        log.push(path);
        return answer;
    };
    t.after(() => {
        globalThis.fetch = realFetch;
        writes.open();
        reads.open();
    });
    return { log, writing: () => writing, releaseWrites: writes.open, releaseReads: reads.open };
}

test("Player Levels: a reload asked for while two level edits save waits for both, then reads", async (t) => {
    const before = gga.Lv0.slice();
    t.after(() => gga.Lv0.splice(0, before.length, ...before));
    const root = await openPage("src/ui/pages/account/player/1-levels.js", (r) => findRow(r, "Mining level"));
    const first = findRow(root, "Mining level");
    const second = findRow(root, "Smithing level");
    const [one, two] = [first, second].map((row) => Number(fieldValue(row)) + 3);
    const game = gateGame(t);

    commit(first, one);
    await until(game.writing, "the first edit's write to reach the game");
    commit(second, two); // waits its turn behind the first
    reloadPlace.val = { view: "", page: "" }; // an Undo in History changed what this page shows
    await new Promise((resolve) => setTimeout(resolve)); // VanJS runs the page's reload watch on the next turn
    game.releaseWrites();
    await until(() => saved(first) && saved(second), "both edits to finish");
    game.releaseReads();
    const refresh = button(root, "Refresh");
    await until(() => game.log.lastIndexOf("gga.GetPlayersUsernames") > game.log.lastIndexOf("write"), "the reload");
    await until(() => !refresh.attributes.disabled, "the reload to end");

    assert.match(saveState(first), /save-state--success/);
    assert.match(saveState(second), /save-state--success/, "the queued edit isn't refused");
    assert.deepEqual(
        gga.Lv0.filter((level, i) => level !== before[i]),
        [one, two],
        "both levels landed (Mining, then Smithing)"
    );
    assert.equal(game.log.filter((entry) => entry === "write").length, 2);
    assert.equal(
        game.log.indexOf("gga.GetPlayersUsernames"),
        game.log.lastIndexOf("gga.GetPlayersUsernames"),
        "one reload, after both writes"
    );
    assert.equal(fieldValue(first), String(one), "the reload shows what the edits saved");
    assert.equal(fieldValue(second), String(two));
});

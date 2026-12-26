/**
 * Owning Event Shop items as the game's own buy leaves them, points aside, for the Event Shop page (which saves the
 * plan itself, so History has it) and `unlock eventshop`.
 *
 * The shop's buy (ActorEvents' _event_OwlEvent) adds the item's letter to OptionsListAccount[311] and, for the items in
 * GIFTS, a number to a counter once; nothing reads those three as owned. It sits inside the shop's click handler,
 * behind the mouse's place and the open menu, so it can't be called and its writes are made here.
 *
 * The save can't tell whether an owned item gave its gift. What was given is kept here, in the script's own memory, so
 * switching an item off and on gives nothing twice until the game restarts. Every batch of writes passes writeEventShop,
 * so the mark follows what landed: a save, an Undo and a restored save copy alike, also when the answer is lost.
 */

import { cList, gga } from "../core/globals.js";
import { readPath, writePaths } from "../utils/pathResolver.js";

const OWNED = "OptionsListAccount[311]";

// Pinned to the game's buy code in scripts/game-assumptions.mjs. By name: a changed list gives nothing by mistake.
const GIFTS = [
    { item: "6_Star_Cardifiers", path: "OptionsListAccount[602]", amount: 8, gives: "cardifiers" },
    { item: "Menagerie_Shell", path: "Menagerie[0][1]", amount: 5, gives: "Shells" },
    { item: "Omega_Balls", path: "OptionsListAccount[625]", amount: 10, gives: "Omega Balls" },
];

const giftOf = (line) => GIFTS.find(({ item }) => String(line).startsWith(`${item}_@`));
const lettersOf = (value) => (typeof value === "string" ? value : "");
const shopList = () => cList.NinjaInfo?.[39] ?? [];
const itemCount = () => Math.floor(shopList().length / 2);
const giftItems = () =>
    Array.from({ length: itemCount() }, (_, index) => ({
        index,
        letter: gga.Number2Letter[index],
        ...giftOf(shopList()[2 * index]),
    })).filter(({ gives }) => gives);

const gaveLetters = new Set();
let account; // whose: the account's first character
/** The letters of the items that gave their gift. Signing in as someone else doesn't reload the game's page. */
const gave = () => {
    const now = gga.GetPlayersUsernames?.[0];
    if (now && now !== account) {
        gaveLetters.clear();
        account = now;
    }
    return gaveLetters;
};

/** The items that give something once: [{ index, gives, given }], `given` once it was given since the game started. */
export const eventShopGifts = () =>
    giftItems().map(({ index, letter, gives }) => ({ index, gives, given: gave().has(letter) }));

/**
 * Write a batch (writePaths), and keep track of the gifts in it. An item that comes with its counter gave its gift; one
 * that goes with its counter (an Undo) took it back. After a restored save copy (`restore`) that writes the owned items,
 * those owned count as given and the others don't; one that writes only a counter takes back the gift of an item that's off.
 */
export const writeEventShop = (writes, restore = false) => {
    // A write of what holds the value (`Menagerie[0]`, from a save copy) is a write of the value.
    const covers = (written, path) =>
        `gga.${path}` === written || ["[", "."].some((next) => `gga.${path}`.startsWith(`${written}${next}`));
    const touches = (path) => Array.isArray(writes) && writes.some((entry) => covers(entry?.path, path));
    const gifts = touches(OWNED) || (restore && GIFTS.some(({ path }) => touches(path))) ? giftItems() : [];
    const before = lettersOf(gga.OptionsListAccount?.[311]);
    const answer = writePaths(writes);
    const now = lettersOf(gga.OptionsListAccount?.[311]);
    const landed = (path) => answer.results?.some((entry) => entry.ok && covers(entry.path, path));
    for (const { letter, path } of gifts) {
        const owned = now.includes(letter);
        if (restore) {
            if (owned && landed(OWNED)) gave().add(letter);
            else if (!owned && (landed(OWNED) || landed(path))) gave().delete(letter);
        } else if (owned !== before.includes(letter) && landed(path)) {
            if (owned) gave().add(letter);
            else gave().delete(letter);
        }
    }
    return answer;
};

/**
 * The writes that own the items at `indexes` (those owned already are left alone) with what each gives, all or none of
 * them (`together`), refused when a value moved since. An item whose counter can't be read isn't owned: it is in `left`.
 * @param {number[]} indexes
 * @returns {{ writes: Array<object>, given: string[], left: Array<{ index: number, gives: string }> }}
 */
export const planEventShop = (indexes) => {
    const raw = gga.OptionsListAccount[311];
    const held = lettersOf(raw);
    const writes = [];
    const given = [];
    const left = [];
    let owned = "";
    for (const index of new Set(indexes)) {
        const letter = gga.Number2Letter[index];
        if (!Number.isInteger(index) || index < 0 || index >= itemCount() || !letter)
            throw new Error(`The Event Shop has no item ${Number(index) + 1}. Refresh.`);
        if (held.includes(letter)) continue;
        const gift = giftOf(shopList()[2 * index]);
        if (gift && !gave().has(letter)) {
            const now = readPath(`gga.${gift.path}`).value;
            if (now === null || now === undefined || now === "" || !Number.isFinite(Number(now))) {
                left.push({ index, gives: gift.gives });
                continue;
            }
            const value = Math.round(Number(now) + gift.amount);
            writes.push({ path: gift.path, value, expect: now, together: true });
            given.push(`${gift.amount} ${gift.gives}`);
        }
        owned += letter;
    }
    if (owned) writes.push({ path: OWNED, value: held + owned, expect: raw, together: true });
    return { writes, given, left };
};

/** Own every item, for `unlock eventshop`. Returns what it says. */
export const ownEventShop = () => {
    const count = itemCount();
    const { writes, given, left } = planEventShop(Array.from({ length: count }, (_, index) => index));
    if (writes.length) {
        const { results } = writeEventShop(writes.map((entry) => ({ ...entry, path: `gga.${entry.path}` })));
        const failed = results.find(({ ok }) => !ok);
        if (failed) throw new Error(`Couldn't unlock the event shop (${failed.error}). Nothing changed. Try again.`);
    }
    if (left.length)
        throw new Error(
            `Can't read your ${left.map(({ gives }) => gives).join(" and ")}, so what gives them stays locked. The rest is unlocked.`
        );
    if (!writes.length) return `All ${count} event shop items were unlocked already.`;
    return `Unlocked all ${count} event shop items.${given.length ? ` You got ${given.join(", ")}.` : ""}`;
};

/**
 * Owning Event Shop items as the game's own buy leaves them, points aside, for the Event Shop page (which saves the
 * plan itself, so History has it) and `unlock eventshop`.
 *
 * The shop's buy (ActorEvents' _event_OwlEvent) adds the item's letter to OptionsListAccount[311] and, for the items in
 * GIFTS, a number to a counter once; nothing reads those three as owned. It sits inside the shop's click handler,
 * behind the mouse's place and the open menu, so it can't be called and its writes are made here.
 *
 * The save can't tell whether an owned item gave its gift. What was given here is kept in DNSM (the game's scratch
 * values, never saved) and written with the gift, so switching an item off and on gives nothing twice while the game
 * runs, and an Undo that takes the gift back clears it too.
 */

import { cList, gga } from "../core/globals.js";
import { readPath, writePaths } from "../utils/pathResolver.js";

const OWNED = "OptionsListAccount[311]";
const GAVE = "DNSM.h.EventShopGave";

// Pinned to the game's buy code in scripts/game-assumptions.mjs. By name: a changed list gives nothing by mistake.
const GIFTS = [
    { item: "6_Star_Cardifiers", path: "OptionsListAccount[602]", amount: 8, gives: "cardifiers" },
    { item: "Menagerie_Shell", path: "Menagerie[0][1]", amount: 5, gives: "Shells" },
    { item: "Omega_Balls", path: "OptionsListAccount[625]", amount: 10, gives: "Omega Balls" },
];

const giftOf = (line) => GIFTS.find(({ item }) => String(line).startsWith(`${item}_@`));
const lettersOf = (value) => (typeof value === "string" ? value : "");
const itemCount = () => Math.floor(cList.NinjaInfo[39].length / 2);

/** The items that give something once: [{ index, gives, given }], `given` once this session gave it. */
export const eventShopGifts = () =>
    Array.from({ length: itemCount() }, (_, index) => ({ index, gives: giftOf(cList.NinjaInfo[39][2 * index])?.gives }))
        .filter(({ gives }) => gives)
        .map((gift) => ({
            ...gift,
            given: lettersOf(gga.DNSM.h.EventShopGave).includes(gga.Number2Letter[gift.index]),
        }));

/**
 * The writes that own the items at `indexes` (those owned already are left alone) with what each gives, all or none of
 * them (`together`), refused when a value moved since. An item whose counter can't be read isn't owned: it is in `left`.
 * @param {number[]} indexes
 * @returns {{ writes: Array<object>, given: string[], left: Array<{ index: number, gives: string }> }}
 */
export const planEventShop = (indexes) => {
    const raw = gga.OptionsListAccount[311];
    const held = lettersOf(raw);
    // Made before it is first written, so the change log knows what an Undo puts back.
    if (typeof gga.DNSM.h.EventShopGave !== "string") gga.DNSM.h.EventShopGave = "";
    const gave = gga.DNSM.h.EventShopGave;
    const writes = [];
    const given = [];
    const left = [];
    let owned = "";
    let marks = "";
    for (const index of new Set(indexes)) {
        const letter = gga.Number2Letter[index];
        if (!Number.isInteger(index) || index < 0 || index >= itemCount() || !letter)
            throw new Error(`The Event Shop has no item ${Number(index) + 1}. Refresh.`);
        if (held.includes(letter)) continue;
        const gift = giftOf(cList.NinjaInfo[39][2 * index]);
        if (gift && !gave.includes(letter)) {
            const now = readPath(`gga.${gift.path}`).value;
            if (now === null || now === undefined || now === "" || !Number.isFinite(Number(now))) {
                left.push({ index, gives: gift.gives });
                continue;
            }
            const value = Math.round(Number(now) + gift.amount);
            writes.push({ path: gift.path, value, expect: now, together: true });
            given.push(`${gift.amount} ${gift.gives}`);
            marks += letter;
        }
        owned += letter;
    }
    if (marks) writes.push({ path: GAVE, value: gave + marks, expect: gave, together: true });
    if (owned) writes.push({ path: OWNED, value: held + owned, expect: raw, together: true });
    return { writes, given, left };
};

/** Own every item, for `unlock eventshop`. Returns what it says. */
export const ownEventShop = () => {
    const count = itemCount();
    const { writes, given, left } = planEventShop(Array.from({ length: count }, (_, index) => index));
    if (writes.length) {
        const { results } = writePaths(writes.map((entry) => ({ ...entry, path: `gga.${entry.path}` })));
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

/**
 * Daily Gifts (game v145): the gift menu's buttons (ActorEvents_786's mouse handler) sit inline, so their steps are
 * copied here, minus the art they redraw, with the game's own _customBlock_DailyGifts, ActionBlock("GiveGiftbox"),
 * OpenInvSpace and GiveItem doing the work.
 *
 * DailyGifts[1][3] is the days claimed in all and [1][4] the week the menu last showed (its root day); [2] this week's
 * claimed days, Sunday first (a day starts at 08:00 UTC); [3] the unopened boxes as set, type pairs; [4] equipment
 * waiting for inventory room (the menu gives it when it opens); [6] one 0 or 1 per cList.GiftCodes code.
 * DailyGiftPlush[set] holds the set's plushies as id, level, progress triples, -1 where there's none.
 */

import { cList, events, gameContext, gga } from "../core/globals.js";

const gifts = (name, a = 0, b = 0) => events(189)._customBlock_DailyGifts(name, a, b);
const giveBox = (set, type) => events(345)._customBlock_ActionBlock("GiveGiftbox", "_", set, type);
const DAY = 86400;

/** Whether today's box is claimed. A week the menu hasn't shown yet has nothing claimed. */
export function giftClaimed() {
    const root = gifts("Calendar_RootDay");
    return (
        root === Number(gga.DailyGifts[1][4]) && Number(gga.DailyGifts[2][gifts("Calendar_CurrentDay") - root]) !== 0
    );
}

/** Seconds until the next day's box, at 08:00 UTC. */
export const nextGiftIn = () => (gifts("Calendar_CurrentDay") + 1) * DAY + 28800 - Number(gga.TimeAway.h.GlobalTime);

/**
 * The menu's claim button: today's box, twice on every 3rd day claimed, then the plushies' daily gains, and the HUD's
 * "gift ready" mark goes. The menu clears a new week's claimed days only when it opens, so that's done first.
 * @returns {boolean} false when today's box was already claimed
 */
export function claimGift() {
    const days = gga.DailyGifts;
    const root = gifts("Calendar_RootDay");
    if (root !== Number(days[1][4])) {
        days[1][4] = root;
        for (let i = 0; i < 7; i++) days[2][i] = 0;
    }
    const today = gifts("Calendar_CurrentDay");
    if (Number(days[2][today - root]) !== 0) return false;
    days[2][today - root] = 1;
    days[1][3] = Math.round(Number(days[1][3]) + 1);
    const box = () => giveBox(gifts("Calendar_GiftSkillType", today), gifts("Calendar_GiftBoxType", today));
    box();
    if (days[1][3] % 3 === 0) box();
    gifts("GiveDailyPlushGains");
    // PixelHelperActor[21] is 0 until the game makes the HUD.
    const hud = gga.PixelHelperActor[21]?.behaviors?.getBehavior("ActorEvents_510");
    if (hud) hud._GenINFO[164] = 0;
    return true;
}

/**
 * The menu's open button on the first unopened box: its rewards rolled by the game (RewardQTY of RewardType), a
 * plushie into the set's first free slot, equipment to the inventory or the waiting list when it's full, and Misc as
 * gems or arcade balls (OptionsListAccount[74]) by the menu's own rolls. Ends with the recount the menu does after the
 * reveal.
 * @returns {string[]} the rewards, as cList.GiftsSets names them
 */
export function openGiftBox() {
    const boxes = gga.DailyGifts[3];
    const set = Number(boxes[0]);
    const rewards = [];
    for (let i = gifts("RewardQTY", Number(boxes[1])); i > 0; i--)
        rewards.push(cList.GiftsSets[set][gifts("RewardType", set)]);
    // The box goes before its rewards are given (the menu does it after): a reward that throws can't leave the box to
    // be opened, and its other rewards given, again on the next tick.
    boxes.splice(0, 2);
    for (const reward of rewards) {
        if (reward.startsWith("Plushie")) {
            const plush = gga.DailyGiftPlush[set];
            const slot = plush.indexOf(-1);
            const at = slot >= 0 ? slot : plush.length;
            plush[at] = Number(reward.slice(7));
            plush[at + 1] = 0;
            plush[at + 2] = 0;
        } else if (reward.startsWith("Equipment")) {
            if (events(189)._customBlock_OpenInvSpace() >= 1)
                events(266)._customBlock_GiveItem(reward, 1, new gameContext["haxe.ds.StringMap"]());
            else gga.DailyGifts[4].push(reward);
        } else if (Math.random() < 0.5) {
            gga.GemsOwned = Math.round(
                gga.GemsOwned + Math.max(10, Math.min(5000, Math.round(10 / Math.pow(1 - Math.random(), 0.604))))
            );
        } else {
            const balls = Math.max(1, Math.min(1000, Math.round(10 / Math.pow(1 - Math.random(), 0.3))));
            gga.OptionsListAccount[74] = Math.round(Number(gga.OptionsListAccount[74]) + balls);
        }
    }
    gifts("PlushieOwned", 0, -1);
    gifts("BonusQtyBase", 0, -1);
    return rewards;
}

/**
 * A code typed into the gift menu's code box: once per code ([6]), the rewards the box gives it. QPZRYUIOG gives
 * nothing, as in the game.
 * @returns {string} what the code gives, in the game's words
 */
export function redeemGiftCode(code) {
    const i = cList.GiftCodes.findIndex(([name]) => name === String(code).toUpperCase());
    if (i < 0) throw new Error(`No gift code ${code}.`);
    const used = gga.DailyGifts[6];
    if (Number(used[i]) !== 0) throw new Error("Already redeemed.");
    used[i] = 1;
    const ola = gga.OptionsListAccount;
    const add = (slot, n) => (ola[slot] = Math.round(Number(ola[slot]) + n));
    // DOGGIEFTW: event points, cosmic and omega arcade balls.
    if (i === 0) {
        add(310, 10);
        add(324, 5);
        add(625, 2);
    }
    // DIGDUGWOW, IREADGOOD, GRIFFYBIT: 5 boxes each; GRIFFYBIT 300 gems and event points too.
    if (i >= 1 && i <= 3) for (let n = 0; n < 5; n++) giveBox(0, 0);
    if (i === 3) {
        gga.GemsOwned = Math.round(gga.GemsOwned + 300);
        add(310, 10);
    }
    // MERRYXMAS (game v146): event plays.
    if (i === 5) add(325, 10);
    return cList.GiftCodes[i][1].replace(/_/g, " ");
}

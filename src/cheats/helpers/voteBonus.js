/**
 * The Ballot and Meritocracy bonuses (#5). The game gives one of each a week: the Ballot's is the vote's winner (the
 * Ballot menu's ActorEvents_670, field 36), Meritocracy's is OptionsListAccount[453]. `wide votebonus` gives every
 * bonus picked in cheatConfig.wide.votebonus, a list of { id: "ballot4" or "meritocracy4", on }; { id: "all", on:
 * true } (the default) is every bonus, those a game update adds too.
 *
 * Each bonus is NinjaInfo[38] (Ballot) or [41] (Meritocracy) at 3 * index: its text, its value, and for the Ballot the
 * world it needs. Its amount is the value times the list's multiplier, as Summoning ("VotingBonusz") and Summoning2
 * ("MeritocBonusz") work it out for the week's one.
 */

import { cheatConfig } from "../core/state.js";
import { cList, events, gga } from "../core/globals.js";

export const LISTS = {
    ballot: { list: 38, multi: "VotingBonuszMulti" },
    meritocracy: { list: 41, multi: "MeritocBonuszMulti" },
};

/** Whether the config picks the bonus `id` ("ballot4"). */
export const votePicked = (id) =>
    cheatConfig.wide.votebonus.some((pick) => pick.on && (pick.id === id || pick.id === "all"));

/** The bonus's amount (`summoning` is ActorEvents_579, whose Summoning gives the multiplier). */
export const voteAmount = (summoning, kind, index) =>
    Number(cList.NinjaInfo[LISTS[kind].list][Math.round(1 + 3 * index)]) *
    summoning._customBlock_Summoning(LISTS[kind].multi, 0, 0);

/**
 * Both lists for the page: each bonus's id and its text with the amount in it, as the Ballot and Meritocracy menus
 * write it ("{" the amount, "}" it as a multiplier), and the week's bonus (the Ballot's null before its menu loads).
 * The Ballot's `standIn`: its second bonus counts too, as the winner needs a world the character in play hasn't reached
 * (Summoning's "VotingBonusz"); null while that isn't known.
 */
export const voteBonusStatus = () => {
    // The menu actors are 0 until the game makes them (loading, character select): the Ballot's week is unknown then.
    const made = (actor, behavior) =>
        gga.PixelHelperActor[actor] && gga.PixelHelperActor[actor].behaviors.getBehavior(behavior);
    const ballotMenu = made(25, "ActorEvents_670");
    const player = made(3, "ActorEvents_201"); // _GenINFO[58]: the furthest world it reached
    const active = {
        ballot: ballotMenu ? Number(ballotMenu._GenINFO[36]) : null,
        meritocracy: Number(gga.OptionsListAccount[453]),
    };
    const needs = (index) => Number(cList.NinjaInfo[LISTS.ballot.list][2 + 3 * index]);
    const standIn = ballotMenu && player ? Number(player._GenINFO[58]) < needs(Math.max(1, active.ballot)) : null;
    const notate = (amount) => events(124)._customBlock_NotateNumber(1 + amount / 100, "MultiplierInfo");
    return Object.fromEntries(
        Object.entries(LISTS).map(([kind, { list }]) => {
            const info = cList.NinjaInfo[list];
            const bonuses = [];
            for (let index = 0; 3 * index < info.length; index++) {
                const amount = voteAmount(events(579), kind, index);
                const text = String(info[3 * index])
                    .split("{")
                    .join(String(Math.round(amount * 10) / 10))
                    .split("}")
                    .join(notate(amount).split("#").join(""))
                    .split("_")
                    .join(" ");
                bonuses.push({ id: `${kind}${index}`, text });
            }
            return [kind, { active: active[kind], ...(kind === "ballot" && { standIn }), bonuses }];
        })
    );
};

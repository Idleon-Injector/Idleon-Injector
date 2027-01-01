/**
 * Talents: the free talent points of the character in play go into the talents ticked for it, the lowest one first, each up
 * to its max. Points a page hasn't got are never spent, and no level is ever lowered.
 *
 * SkillLevels[id] is a talent's level and SkillLevelsMAX[id] its max (-1 while locked), both the live copy of the preset in
 * use; the other preset lies in TalPresetLISTS and stays as it is. A class page is 15 ids of TalentOrder; the star talents
 * (615 to 679) share the Special page's points. The points left aren't saved: the game works them out from what is spent
 * (_customBlock_TotalTalentPoints, one amount per page, Special at 5), and counts the maxes again with them. Some talents
 * give points or a higher max themselves (Star Player, One Step Ahead), so both are asked for again after every round.
 *
 * The + press sits inline in the menu's click handler, so its steps are copied here. That menu keeps its own count of what
 * is spent, also while it is closed: after a change it is told to count again, as the game does when the preset changes.
 * Stats need nothing: the game drops the ones it has worked out every second. A talent on the attack bar stays there; the
 * bar only names it, its level is read as it is used.
 * Settings: cheatConfig.automation.talents, one { id: the character's name, talents: [its ticked ones] } per character.
 */

import { logDone } from "../../core/automations.js";
import { cList, events, gga } from "../../core/globals.js";
import { cheatConfig } from "../../core/state.js";
import { characterInPlay } from "../wardrobe/perfect.js";
import { countOn, inMap } from "./engine.js";

const TALENT_MENU = 2; // MenuType
const ON_A_PAGE = 15;
const SPECIAL = 615; // the first star talent, and where they start in TalentOrder
const SPECIAL_COUNT = 65;
const SPECIAL_PAGE = 5; // its place in the game's points

const levelOf = (id) => Number(gga.SkillLevels[id]) || 0;
const maxOf = (id) => Math.floor(Number(gga.SkillLevelsMAX[id]));
const isLocked = (id) => !(maxOf(id) >= 0);
const isOpen = (id) => !isLocked(id) && levelOf(id) < maxOf(id);
const spentOn = (ids) => ids.reduce((sum, id) => sum + levelOf(id), 0);

/** A class's talent pages: { at (its place in the points), classId (0 for Special), ids }. */
function pagesOf(characterClass) {
    const classes = events(12)._customBlock_ReturnClasses(Number(characterClass) || 0);
    const order = cList.TalentOrder.map(Number);
    return [
        ...classes.map((classId, at) => ({
            at,
            classId: Number(classId),
            ids: order.slice(ON_A_PAGE * (classId - 1), ON_A_PAGE * classId),
        })),
        { at: SPECIAL_PAGE, classId: 0, ids: order.slice(SPECIAL) },
    ];
}

/** Those of the character in play. */
const pages = () => pagesOf(gga.CharacterClass);

/** The page's talents that exist: the game describes the places it keeps free with "_". */
const isTalent = (id) => String(cList.TalentDescriptions[id][0][0])[0] !== "_";
const real = (ids) => ids.filter(isTalent);

/** The points left on each page, by its place, as the talent menu counts them. */
function pointsLeft() {
    const spent = Array(SPECIAL_PAGE + 1).fill(0);
    for (const { at, ids } of pages()) spent[at] = Math.max(0, spentOn(ids));
    spent[SPECIAL_PAGE] = spentOn(Array.from({ length: SPECIAL_COUNT }, (_, i) => SPECIAL + i));
    return events(124)
        ._customBlock_TotalTalentPoints(spent)
        .map((points) => Math.floor(Number(points)) || 0);
}

/** The ids ticked for a character. */
const tickedFor = (name) =>
    [cheatConfig.automation.talents ?? []].flat().flatMap((list) => (list?.id === name ? (list.talents ?? []) : []));

/** What the game has of a character: the one in play live, the others as last saved; one never saved has no record. */
const recordOf = (name) => (name === gga.UserInfo[0] ? gga : (gga.PlayerDATABASE.h[name]?.h ?? {}));

/** The pages with the ids ticked for the character in play. */
function tickedPages() {
    const on = new Set(tickedFor(gga.UserInfo[0]));
    return pages().map(({ at, ids }) => ({ at, ids: real(ids).filter((id) => on.has(id)) }));
}

/**
 * Spreads `points` over `talents` ({ level, max }), always the lowest one first, so they grow evenly: the lowest ones go up
 * together to the next level above them, or to the first max among them. Changes their levels.
 */
export function spread(talents, points) {
    let left = points;
    while (left > 0) {
        const open = talents.filter(({ level, max }) => level < max);
        if (!open.length) return;
        const low = Math.min(...open.map(({ level }) => level));
        const lowest = open.filter(({ level }) => level === low);
        const next = Math.min(...open.map(({ level, max }) => (level > low ? level : max)));
        const step = Math.min(next - low, Math.floor(left / lowest.length));
        // Fewer points than talents left: one each, as far as they go.
        const raised = step ? lowest : lowest.slice(0, left);
        for (const talent of raised) talent.level += step || 1;
        left -= raised.length * (step || 1);
    }
}

/** One round of the + press on every page with points: whether a talent went up. */
function spendOnce() {
    const left = pointsLeft(); // before the maxes are read: it counts them again
    let raised = false;
    for (const { at, ids } of tickedPages()) {
        const talents = ids.filter(isOpen).map((id) => ({ id, level: levelOf(id), max: maxOf(id) }));
        spread(talents, left[at]);
        for (const { id, level } of talents) {
            if (!(level > levelOf(id))) continue;
            gga.SkillLevels[id] = Math.round(level);
            raised = true;
        }
    }
    return raised;
}

let seen = null; // who had how many points a tick ago

export const startTalents = () => {
    seen = null;
};

export function runTalents() {
    if (talentsWaiting()) return void (seen = null);
    // Right after a character is loaded the game still counts with the last one's star signs and bubbles for a moment:
    // points count once they are the same twice.
    const now = [gga.UserInfo[0], gga.PlayerStuff[1], ...pointsLeft()].join();
    if (now !== seen) return void (seen = now);
    const ticked = tickedPages().flatMap(({ ids }) => ids);
    const before = new Map(ticked.map((id) => [id, levelOf(id)]));
    // ponytail: a cap per tick, so talents that keep giving points can't hold up the game; the rest comes next tick.
    let rounds = 0;
    while (rounds < 20 && spendOnce()) rounds++;
    if (!rounds) return;
    seen = null;
    // It counts where this isn't the open page's number: class pages are above 0, the star talents' 0 to -4.
    gga.PixelHelperActor[0].behaviors.getBehavior("ActorEvents_29")._SkillTabSelectedd = -99;
    for (const [id, level] of before)
        if (levelOf(id) > level) logDone("Raised", cList.TalentIconNames[id], { to: levelOf(id), many: "talents" });
}

export function talentsWaiting() {
    if (!inMap()) return "Waiting for a character to be in game";
    if (!tickedPages().some(({ ids }) => ids.length))
        return `No talents ticked for ${gga.UserInfo[0]}, so its points stay`;
    // The open menu spends from its own count of the points.
    if (gga.MenuType === TALENT_MENU) return "Waiting for the talent menu to close";
    // There every talent counts as level 50, those that give points too.
    if (events(345)._customBlock_Dungon() !== -1) return "Paused in a dungeon";
    return null;
}

/** Whose talents these are, null at character select; a map that still loads has its character already. */
const whose = () => {
    try {
        return characterInPlay();
    } catch {
        return null;
    }
};

/** Every character's, as the page has them all: the switch is for everyone. */
export const talentsPicks = () => {
    const names = gga.GetPlayersUsernames;
    const all = names.flatMap((name) =>
        pagesOf(recordOf(name).CharacterClass).flatMap(({ ids }) => real(ids).map((id) => `${name}:${id}`))
    );
    const ticked = names.flatMap((name) => tickedFor(name).map((id) => ({ id: `${name}:${id}`, on: true })));
    return [countOn("talent", all, ticked)];
};

export function talentsStatus() {
    const wait = talentsWaiting();
    if (wait) return wait;
    const ticked = tickedPages().filter(({ ids }) => ids.length);
    const left = pointsLeft();
    const open = ticked.filter(({ ids }) => ids.some(isOpen));
    if (open.length) return open.some(({ at }) => left[at] > 0) ? "Spending points as they come" : "No points left";
    return ticked.every(({ ids }) => ids.every(isLocked))
        ? "Waiting for a ticked talent to unlock"
        : "Every ticked talent is full";
}

/**
 * For Automation › Talents: who is in play (null for nobody), and every character with its talent pages, each talent as
 * [id, level, max, slot]: slot counts empty places too. Max is null while locked, level null where unsaved. The game works out the points
 * left only for the character in play, so the others have none (null). `talents` has each one's name and text, once.
 */
export function getAutomationTalents() {
    const character = whose();
    const left = character && pointsLeft();
    const talents = {};
    const characters = gga.GetPlayersUsernames.map((name) => {
        const { CharacterClass, SkillLevels, SkillLevelsMAX } = recordOf(name);
        const row = (id, slot) => {
            talents[id] ??= { name: cList.TalentIconNames[id], about: String(cList.TalentDescriptions[id][0][0]) };
            if (!SkillLevels || !SkillLevelsMAX) return [id, null, null, slot];
            const max = Math.floor(Number(SkillLevelsMAX[id]));
            return [id, Number(SkillLevels[id]) || 0, max >= 0 ? max : null, slot];
        };
        return {
            name,
            pages: pagesOf(CharacterClass)
                .map(({ at, classId, ids }) => ({
                    place: at,
                    classId,
                    name: classId ? cList.ClassNames[classId] : "Special",
                    points: name === character ? left[at] : null,
                    talents: ids.flatMap((id, slot) => (isTalent(id) ? [row(id, slot)] : [])),
                }))
                .filter((page) => page.talents.length),
        };
    });
    return { character, characters, talents };
}

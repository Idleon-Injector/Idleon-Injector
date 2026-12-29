/**
 * Talents automation: while "automation talents" is on, the free talent points of the character in play go into the talents
 * ticked for it, the lowest first, each up to its max.
 */

import { defineAutomation } from "../core/automations.js";
import {
    runTalents,
    startTalents,
    talentsPicks,
    talentsStatus,
    talentsWaiting,
} from "../helpers/automation/talents.js";

defineAutomation({
    id: "classes.automation.talents",
    cheat: "automation talents",
    label: "Talents",
    interval: 2000,
    tick: runTalents,
    status: talentsStatus,
    waiting: talentsWaiting,
    picks: talentsPicks,
    start: startTalents,
});

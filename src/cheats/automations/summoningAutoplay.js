/**
 * Summoning autoplay: while "automation summonplay" is on and the summoning battle screens are open, starts the battle
 * you pick, places the cards the game picks and collects the chest.
 */

import { defineAutomation } from "../core/automations.js";
import {
    TICK,
    runSummoningAutoplay,
    startSummoningAutoplay,
    summoningAutoplayStatus,
    summoningAutoplayWaiting,
} from "../helpers/automation/summoningAutoplay.js";

defineAutomation({
    id: "w6.automation.summonplay",
    cheat: "automation summonplay",
    label: "Summoning Autoplay",
    interval: TICK,
    tick: runSummoningAutoplay,
    start: startSummoningAutoplay,
    status: summoningAutoplayStatus,
    waiting: summoningAutoplayWaiting,
    picks: () => [],
});

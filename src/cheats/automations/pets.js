/**
 * Pets automation: while "automation pets" is on, the daily free pet is pulled once the game allows it, from the box the
 * player picked in the game, and during an event the free event wish is made too.
 */

import { defineAutomation } from "../core/automations.js";
import { runPets, startPets, petsStatus } from "../helpers/automation/pets.js";

defineAutomation({
    id: "w1.automation.pets",
    cheat: "automation pets",
    label: "Pets",
    interval: 10000,
    tick: runPets,
    start: startPets,
    status: petsStatus,
});

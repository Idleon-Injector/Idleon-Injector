/**
 * Pets automation: while "automation pets" is on, the daily free pet is pulled once the game allows it, from the box
 * picked on the Pets automation page, and during an event the free event wish is made too; each has its own switch.
 */

import { defineAutomation } from "../core/automations.js";
import { runPets, petsStatus } from "../helpers/automation/pets.js";

defineAutomation({
    id: "w1.automation.pets",
    cheat: "automation pets",
    label: "Pets",
    interval: 10000,
    tick: runPets,
    status: petsStatus,
});

/**
 * Upgrade Vault automation: while "automation vault" is on, switched-on vault upgrades are bought every second with the
 * current character's coins, cheapest first, each up to its stop-at or max.
 */

import { defineAutomation } from "../core/automations.js";
import { runVault, startVault, vaultPicks, vaultStatus, vaultWaiting } from "../helpers/automation/vault.js";

defineAutomation({
    id: "account.automation.vault",
    cheat: "automation vault",
    label: "Upgrade Vault",
    interval: 1000,
    tick: runVault,
    start: startVault,
    status: vaultStatus,
    waiting: vaultWaiting,
    picks: vaultPicks,
});

// What an automation says it did, for its tests: automation-log.test.mjs wants a didOf("<id>") for every automation.
import { importRepo } from "../known-bugs/index.mjs";

const { getAutomations } = await importRepo("src/cheats/core/automations.js");
const entry = (id) => getAutomations().find((automation) => automation.id === id);

/** The last three things it did, newest first, in its words. */
export const didOf = (id) => entry(id).did.map(({ what }) => what);

/** Why it waits, why it failed, and how much is switched on in it. */
export const standsOf = (id) => {
    const { waiting, failed, picks } = entry(id);
    return { waiting, failed, picks };
};

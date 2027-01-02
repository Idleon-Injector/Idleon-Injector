/**
 * Where a setting is set in the menu: at its cheat, on a page that keeps it, or on the Settings page. The menu search
 * and the config history lead there; Advanced › Raw settings has every one of them.
 */
import { LEFT_OUT, strengthRow } from "../config/strengthWords.js";

/** The Automation page of each automation setting, by how its key starts: [page id, its name]. */
const AUTOMATION_PAGES = {
    pets: ["automation.pets", "Pets"],
    dailygifts: ["automation.dailygifts", "Daily Gifts"],
    refinery: ["automation.refinery", "Refinery"],
    gaming: ["automation.gaming", "Gaming"],
    shops: ["automation.shops", "Shops"],
    gemshop: ["automation.gemshop", "Gem shop"],
    orion: ["automation.clickers", "Clickers"],
    poppy: ["automation.clickers", "Clickers"],
    bubba: ["automation.clickers", "Clickers"],
    bubbles: ["automation.alchemy", "Alchemy"],
    construction: ["automation.construction", "Construction"],
    cogs: ["automation.construction", "Construction"],
    kitchen: ["automation.cooking", "Cooking"],
    meals: ["automation.cooking", "Cooking"],
    farming: ["automation.farming", "Farming"],
    sneaking: ["automation.sneaking", "Sneaking"],
    summon: ["automation.summoning", "Summoning"],
    fountain: ["automation.fountain", "Fountain"],
    grimoire: ["automation.masterclasses", "Masterclasses"],
    compass: ["automation.masterclasses", "Masterclasses"],
    tesseract: ["automation.masterclasses", "Masterclasses"],
    armory: ["automation.masterclasses", "Masterclasses"],
    statues: ["automation.masterclasses", "Masterclasses"],
    vault: ["automation.vault", "Upgrade Vault"],
    jelly: ["automation.jelly", "Jelly Operator"],
    advicefish: ["automation.advicefish", "Advice Fish"],
    traps: ["automation.traps", "Critter Traps"],
    outposts: ["automation.outposts", "Outposts"],
    talents: ["automation.talents", "Talents"],
};
/** `[page id, name]` for an automation setting ("gamingSaving"), or undefined. */
export const automationPageOf = (name) =>
    AUTOMATION_PAGES[Object.keys(AUTOMATION_PAGES).find((start) => name.startsWith(start))];

// Cheats a page runs itself: their settings are on it.
const PAGE_OF_CHEAT = { "w1 companion": "w1.pets", "w7 sushitools": "automation.sushi" };
/** The injector's own settings on the Settings page, by their name there. The others are only in Raw settings. */
export const INJECTOR_NAMES = {
    target: "Where you play",
    webUiOnNetwork: "Use this menu on your phone",
    webUrl: "Game page",
    browserPath: "Which browser",
    browserUserDataDir: "Browser profile folder",
    webPort: "Port",
    logLevel: "What the log keeps",
};
/** The strip in the game's top bar, by its settings' names on the Settings page. */
export const BAR_NAMES = { barPlace: "Cheats button", barPins: "Pins in the bar", barColor: "Bar colour" };
// The injector's own settings that are kept beside the cheats'.
const OWN_SETTINGS = [
    ...["unban", "ingameUI", "steamachieve", "fpsLimit"].map((name) => `cheatConfig.${name}`),
    ...Object.keys(BAR_NAMES).map((name) => `cheatConfig.${name}`),
];
// Nothing in the menu shows these: Home keeps the pins, and the path is only for a config file of one's own.
const NOWHERE = ["injectorConfig.pinnedCheats", "injectorConfig.gameExePath"];

/** `{ settings: true }`, `{ page }`, `{ cheat }`, `{ raw: true }` (only its code), or null for a setting the menu never shows. */
export const placeOfSetting = (key) => {
    if (NOWHERE.includes(key)) return null;
    const [part, name] = key.split(".");
    if (OWN_SETTINGS.includes(key) || (part === "injectorConfig" && name in INJECTOR_NAMES)) return { settings: true };
    if (part === "injectorConfig") return { raw: true };
    if (key.startsWith("cheatConfig.automation.")) return { page: automationPageOf(key.split(".")[2])?.[0] };
    if (LEFT_OUT[key]?.page) return { page: LEFT_OUT[key].page };
    const cheat = strengthRow(key)?.command;
    if (!cheat) return { raw: true };
    return PAGE_OF_CHEAT[cheat] ? { page: PAGE_OF_CHEAT[cheat] } : { cheat };
};

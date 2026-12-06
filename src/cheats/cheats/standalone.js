/**
 * Standalone Cheats
 *
 * Simple one-off cheats that don't fit into other categories:
 * - drop, spawn, daily, noob, jackpot, cloudz, chromedebug
 * - qnty, nomore, multiplestacks, buy, unbuy
 * - fix_save, fix_write
 * - upstones, keychain, unlock
 */

import { defineCheat } from "../core/registration.js";
import { cheatState, cheatConfig } from "../core/state.js";
import { firebase, itemDefs, monsterDefs, events, gga, cList } from "../core/globals.js";
import { deepCopy } from "../utils/deepCopy.js";
import { dropOnChar, getCharCords } from "../helpers/dropOnChar.js";
import { characterInPlay } from "../helpers/wardrobe/perfect.js";
import { bundleSlots, freeInventorySlots, outfitBundles, unbuyBundle } from "../helpers/bundles.js";
import { keychainStatsMap } from "../constants.js";

// The OG-drop function that we all love
defineCheat({
    name: "drop",
    category: "Items & drops",
    message: "drop items",
    needsParam: true,
    fn: (params) => {
        const item = params[0];
        const amount = params[1] || 1;
        dropOnChar(item, amount);
        return `Dropped ${item} x${amount}`;
    },
});

// Spawn any monster you like: Be careful with what you spawn!
defineCheat({
    name: "spawn",
    category: "Combat",
    message: "spawn monsters",
    needsParam: true,
    fn: (params) => {
        const ActorEvents124 = events(124);
        const monster = params[0];
        const spawnAmnt = params[1] || 1;

        const monsterDefinition = monsterDefs[monster];
        if (monsterDefinition) {
            const { x, y } = getCharCords();
            for (let i = 0; i < spawnAmnt; i++) {
                ActorEvents124._customBlock_CreateMonster(monster, y, x);
            }
            return `Spawned ${monsterDefinition.h.Name.replace(/_/g, " ")} ${spawnAmnt} time(s)`;
        } else return `No monster found for '${monster}'`;
    },
});

// Quick daily shop and post office reset
defineCheat({
    name: "daily",
    category: "Costs & limits",
    message: "Daily shop and post office reset",
    fn: () => {
        gga.TimeAway.h.ShopRestock = 1;
        return "The daily shop restock has been triggered";
    },
});

// Kill yourself (set HP to value)
defineCheat({
    name: "noob",
    category: "Tools",
    message: "Kill yourself",
    fn: (params) => {
        const hpval = parseInt(params[0]) || 0;
        gga.PlayerHP = hpval;
        return `The amount of health is set to ${hpval}`;
    },
});

// Quantity cheat (first inventory/chest slot)
defineCheat({
    name: "qnty",
    category: "Items & drops",
    message: "Change the quantity of the first item in inventory/chest",
    registerParent: false,
    subcheats: [
        {
            name: "inv",
            message: "Change the quantity of the first inventory slot to this value",
            needsParam: true,
            fn: function (params) {
                const setqnty = parseInt(params[1]) || 1;
                gga.ItemQuantity[0] = setqnty;
                return `Inventory slot 1 qty: ${setqnty}`;
            },
        },
        {
            name: "chest",
            message: "Change the quantity of the first chest slot to this value",
            needsParam: true,
            fn: function (params) {
                const setqnty = parseInt(params[1]) || 1;
                gga.ChestQuantity[0] = setqnty;
                return `Chest slot 1 qty: ${setqnty}`;
            },
        },
    ],
});

// Hit the jackpot in the arcade
defineCheat({
    name: "jackpot",
    message: "Hit the jackpot in the arcade",
    fn: () => {
        (function () {
            this._TRIGGEREDtext = "a6";
            this._customEvent_PachiStuff2();
        }).bind(gga.PixelHelperActor[21].behaviors.behaviors[0].script)();
        return "JACKPOT!!!";
    },
});

// Stop/restart cloud saving
defineCheat({
    name: "cloudz",
    category: "Dangerous",
    dangerous: true,
    message: "Stops cloud saving",
    fn: () => {
        cheatState.cloudz = !cheatState.cloudz;
        return `${
            cheatState.cloudz ? "Activated" : "Deactivated"
        } the cloudsave jammer: Your game will not be saved while it's active! \nOnce disabled, your game will proc a cloudsave in 5 seconds.`;
    },
});

// Chrome debug (handled in executable)
defineCheat({
    name: "chromedebug",
    category: "Tools",
    message: "Open the game in a chrome debug console",
    fn: () => {},
});

// update (handled in executable)
defineCheat({
    name: "update",
    category: "Tools",
    message: "update (Check for updates and install the latest version)",
    fn: () => {},
});

// Stop dropping items from monsters
defineCheat({
    name: "nomore",
    category: "Items & drops",
    message: "Stop dropping items from monsters, accepts regex",
    needsParam: true,
    // `on` sets the rule on or off instead of flipping it (startup replay passes true).
    fn: (params, on) => {
        // Init nomore config if not exists
        if (!cheatConfig.nomore) {
            cheatConfig.nomore = { items: [] };
        }

        const pattern = params[0];
        if (!pattern) {
            return "Item not found";
        }

        // An item code (the menu's pick, or typed) blocks only that item; any other text is a pattern.
        // ponytail: item codes are plain word characters, so the code goes into the pattern unescaped.
        const codes = Object.keys(itemDefs);
        const regex = new RegExp(codes.includes(pattern) ? `^${pattern}$` : pattern);
        const matchesAnyItem = codes.some((item) => regex.test(item));
        if (!matchesAnyItem) {
            return "Item not found";
        }

        // Check if this pattern already exists (by string comparison). An item code also finds the unanchored
        // rule it made before item codes were exact, so saved rules from then can still be turned off.
        const regexStr = regex.toString();
        const existingIndex = cheatConfig.nomore.items.findIndex(
            (r) => r.toString() === regexStr || r.toString() === `/${pattern}/`
        );

        const isOn = existingIndex !== -1;
        if (on === true && isOn) {
            // Turning on finds that old loose rule too (it also blocks CopperBar): swap it for the exact one.
            cheatConfig.nomore.items[existingIndex] = regex;
        }
        if (on === isOn) {
            // Already as asked
            return `${pattern} ${isOn ? "will not drop" : "will drop"}.`;
        } else if (isOn) {
            // Remove existing pattern
            cheatConfig.nomore.items.splice(existingIndex, 1);
            return `${pattern} will drop.`;
        } else {
            // Add new pattern
            cheatConfig.nomore.items.push(regex);
            return `${pattern} will not drop.`;
        }
    },
});

// Multiple stacks in chest
defineCheat({
    name: "multiplestacks",
    category: "Items & drops",
    message: "Will make multiple stacks of specified items in chest when autochest is on",
    needsParam: true,
    fn: (params) => {
        // init multiplestack, removed from config because of the webui overwriting it
        if (!cheatConfig.multiplestacks) {
            cheatConfig.multiplestacks = {
                items: new Map(),
            };
        }

        const name = params[0];
        const amount = params[1];
        if (cheatConfig.multiplestacks.items.has(name) && amount <= 1) {
            cheatConfig.multiplestacks.items.delete(name);
            return `${name} has been removed from multiplestacks.`;
        } else {
            cheatConfig.multiplestacks.items.set(name, amount);
            return `${name} has been added to multiplestacks with ${amount} stacks.`;
        }
    },
});

// Save game attribute to memory
defineCheat({
    name: "fix_save",
    category: "Dangerous",
    dangerous: true,
    message: "Save a game attribute to memory. Use fix_write to write it back to the game",
    needsParam: true,
    fn: (params) => {
        cheatConfig.fixobj = deepCopy(gga[params[0]]);
        return "Saved";
    },
});

// Write game attribute from memory
defineCheat({
    name: "fix_write",
    category: "Dangerous",
    dangerous: true,
    message: "Write a game attribute from memory to the game. Use fix_save to save it to memory",
    needsParam: true,
    fn: (params) => {
        if (!params[0]) return "No attribute specified";
        if (!cheatConfig.fixobj) return "No attribute saved";
        gga[params[0]] = deepCopy(cheatConfig.fixobj);
        return "Written";
    },
});

// Upgrade stones cheats (now hook-based - see hooks/items.js)
defineCheat({
    name: "upstones",
    category: "Items & drops",
    message: "upgrade stone cheats",
    // One switch for the whole family is gone (#23): each cheat is on its own, in its group or on its page.
    registerParent: false,
    subcheats: [
        { name: "rng", message: "100% upgrade stone success (safe)" },
        { name: "use", message: "Upgrade stones don't use a slot (risky)" },
        { name: "misc", message: "Mystery stones always hit the misc stat" },
    ],
});

// Unlock cheats
defineCheat({
    name: "unlock",
    category: "Unlocks",
    message: "unlock cheats",
    // One switch for the whole family is gone (#23): each cheat is on its own, in its group or on its page.
    registerParent: false,
    subcheats: [
        { name: "divinitypearl", message: "divinity pearls > lvl50" },
        { name: "presets", message: "preset changes everywhere" },
        { name: "quickref", message: "quickref" },
        { name: "teleports", category: "Costs & limits", message: "free teleports" },
        { name: "tickets", category: "Costs & limits", message: "free colosseum tickets" },
        { name: "silvpen", category: "Costs & limits", message: "free silver pens" },
        { name: "obolfrag", category: "Costs & limits", message: "free obol fragments" },
        { name: "rifts", message: "Unlock rift portals" },
        { name: "revive", category: "Costs & limits", message: "unlimited revives" },
        {
            name: "eventshop",
            message: "unlocks all eventshop items",
            fn: () => {
                // the array is name, cost, name
                const length = cList.NinjaInfo[39].length / 2;
                let eventshopstring = "";
                for (let num = 0; num < length; num++) {
                    eventshopstring += gga.Number2Letter[num];
                }
                gga.OptionsListAccount[311] = eventshopstring;
                return `Unlocked ${length} event shop items!`;
            },
        },
        {
            name: "achievements",
            message: "unlocks all achievements",
            fn: () => {
                const regAchieves = gga.CustomLists.h.RegAchieves;
                for (let index = 0; index < regAchieves.length; index++) {
                    const achieve = regAchieves[index];
                    if (achieve[0] !== "FILLERZZZ_ACH") {
                        events(345)._customBlock_Reg_ach_add_status(index, achieve[1]);
                    }
                }
                return "All achievements unlocked";
            },
        },
        {
            name: "islands",
            message: "unlock fishing islands",
            fn: () => {
                gga.OptionsListAccount[169] = cheatConfig.unlock.islands;
                return "All fishing islands unlocked";
            },
        },
        {
            name: "portals",
            message: "Unlocks all portals",
            fn: () => {
                gga.KillsLeft2Advance.map((entry) => {
                    for (let i = 0; i < entry.length; i++) entry[i] = Math.min(entry[i], 0);
                    return entry;
                });
                return "The portals have been unlocked!";
            },
        },
        {
            // A Royal Guardian builds an outpost on a map once its clear (RoyalMaps[map][0], kills the game adds while
            // the map has no outpost yet) reaches OutpostKillsReq. Set to exactly that, a value play reaches too.
            name: "mapclear",
            message: "Clear the map you're on for its Royal Guardian outpost",
            fn: () => {
                const character = characterInPlay();
                // The game's KingdomEnabled: outposts are the playing Royal Guardian's (class 16) only.
                if (Number(gga.CharacterClass) !== 16) {
                    const hasGuardian = gga.GetPlayersUsernames.some(
                        (name) => name !== character && Number(gga.PlayerDATABASE.h[name]?.h.CharacterClass) === 16
                    );
                    throw new Error(
                        hasGuardian ? "Play your Royal Guardian first." : "No Royal Guardian on this account."
                    );
                }
                const royal = (...args) => events(579)._customBlock_RoyalG(...args);
                const map = gga.CurrentMap;
                const name = cList.MapDispName[map].replace(/_/g, " ");
                if (royal("HasOutpost", map, 0) !== 1) throw new Error(`${name} has no outpost.`);
                // Outposts are built from the World Map's second button, which an Armory upgrade adds.
                if (royal("MapButtonsUnlock", 1, 0) !== 1)
                    throw new Error(
                        `Outposts aren't unlocked yet. Get ${cList.ArmoryUpg[31][0].replace(/_/g, " ")} in the Royal Armory.`
                    );
                const world = Math.floor(map / 50);
                if (world >= royal("MapWorldsUnlocked", 0, 0))
                    throw new Error(`World ${world + 1} outposts aren't unlocked yet.`);
                const clear = gga.RoyalMaps[map];
                if (clear.length > 1) throw new Error(`${name} already has an outpost.`);
                const needed = royal("OutpostKillsReq", map, 0);
                if (Number(clear[0]) >= needed) return `${name} is already cleared.`;
                clear[0] = needed;
                return `${name} is cleared. Build its outpost.`;
            },
        },
        {
            name: "storagecrafting",
            message: "unlocks craft from storage feature for all items in the anvil",
            fn: () => {
                const status = gga.AnvilCraftStatus;
                for (let i = 0; i < status.length; i++) {
                    const tab = status[i];
                    if (!tab) continue;
                    for (let j = 0; j < tab.length; j++) {
                        if (tab[j] === 0) tab[j] = 1;
                    }
                }
                return "Unlocked all anvil crafts";
            },
        },
        {
            name: "questsall",
            message: "Unlocks/completes all quests",
            fn: () => {
                const questComplete = gga.QuestComplete;
                if (!questComplete || !questComplete.h) return "QuestComplete not found";

                let count = 0;
                for (const key in questComplete.h) {
                    questComplete.h[key] = 1;
                    count++;
                }
                return `Set ${count} quests to completed status.`;
            },
        },
        {
            name: "construct",
            message: "Unlocks all towers in construction",
            fn: () => {
                const towerInfo = gga.TowerInfo;
                if (!towerInfo) return "TowerInfo not found";

                let count = 0;
                for (let i = 0; i <= 26; i++) {
                    if (towerInfo[i] !== undefined) {
                        const val = parseInt(towerInfo[i]) || 0;
                        if (val < 1) {
                            towerInfo[i] = 1;
                            count++;
                        }
                    }
                }
                for (let i = 27; i <= 53; i++) {
                    towerInfo[i] = towerInfo[i - 27];
                }

                const shrineInfo = gga.ShrineInfo;
                for (let i = 0; i < shrineInfo.length; i++) {
                    if (shrineInfo[i] !== undefined && shrineInfo[i][3] === 0) {
                        shrineInfo[i][3] = 1;
                    }
                }

                return `Unlocked ${count} towers in construction.`;
            },
        },
        {
            name: "bg",
            message: "Unlocks all backgrounds",
            fn: () => {
                const bgUnlocked = gga.BGunlocked;
                if (!bgUnlocked) return "BGunlocked not found";

                for (let i = 0; i < bgUnlocked.length; i++) {
                    bgUnlocked[i] = 1;
                }
                return "All backgrounds have been unlocked!";
            },
        },
    ],
    config: {
        islands: { default: "abcde_", description: "String of IDs for islands to unlock (e.g., 'abcde_')" },
    },
});

// Keychain cheat
defineCheat({
    name: "keychain",
    category: "Items & drops",
    message: "Generate a specific maxed keychain stat from Flurbo store",
    needsParam: true,
    suggestions: () => [
        {
            value: "keychain reset",
            message: "Reset keychain override",
        },
        ...Object.keys(keychainStatsMap).map((stat) => ({
            value: `keychain ${stat}`,
            message: "",
        })),
    ],
    fn: (params) => {
        const statName = params[0]?.toLowerCase();
        if (!statName || statName === "reset") {
            if (cheatConfig.misc) {
                delete cheatConfig.misc.keychain;
            }
            return "Reset keychain override to default RNG";
        }

        const selectedStat = keychainStatsMap[statName];
        if (!selectedStat) {
            return `Unknown keychain stat: ${statName}. Use one of: ${Object.keys(keychainStatsMap).join(", ")}`;
        }

        cheatConfig.misc ??= {};
        cheatConfig.misc.keychain = () => [
            selectedStat[1],
            selectedStat[2],
            parseInt(selectedStat[3]),
            selectedStat[2],
            parseInt(selectedStat[3]),
        ];
        return `Set keychain with ${selectedStat[2]}`;
    },
});

// Buy gem shop packs
defineCheat({
    name: "buy",
    category: "buy",
    message: "Buy gem shop packs. You get items from the pack, but no gems and no pets",
    needsParam: true,
    fn: function (params) {
        const code = params[0];
        if (!code) {
            return "No code was given, provide a code";
        }
        // The pack's items go to the character in play; at character select there is none (each command of a Buy
        // all asks again, as the page only checks once before it starts).
        characterInPlay();
        // Packs sent but not given yet (the game takes its message queue on its next frame, later while it's
        // paused, so a Buy all can send several first) will take their slots and put their outfit on before this one.
        const queued = firebase.messageQueue
            .filter(([, kind]) => kind === "SERVER_ITEM_BUNDLE")
            .map(([, , sent]) => sent);
        // Without the free slots it needs, the game drops the pack (see bundleSlots).
        const slots = bundleSlots[code];
        const taken = queued.reduce((sum, sent) => sum + (bundleSlots[sent] ?? 0), 0);
        if (slots && freeInventorySlots() - taken < slots)
            throw new Error(`Needs ${slots + taken} free inventory slot${slots + taken === 1 ? "" : "s"}.`);
        if (
            outfitBundles.has(code) &&
            (gga.EquipmentOrder[0][15] !== "Blank" || queued.some((sent) => outfitBundles.has(sent)))
        )
            throw new Error("Take off the outfit first, or it's lost.");

        firebase.addToMessageQueue("SERVER_CODE", "SERVER_ITEM_BUNDLE", code);
        return `${code} has been sent!`;
    },
});

// Un-buy a gem shop pack (see unbuyBundle)
defineCheat({
    name: "unbuy",
    category: "buy",
    message: "Un-buy a gem shop pack. Its items stay; the chest and inventory slots it gave go away as if never bought",
    needsParam: true,
    fn: function (params) {
        const code = params[0];
        if (!code) {
            return "No code was given, provide a code";
        }
        const { waiting } = unbuyBundle(code);
        return waiting
            ? `${code} un-bought. ${waiting === 1 ? "1 item waits" : `${waiting} items wait`} in its slots.`
            : `${code} un-bought.`;
    },
});

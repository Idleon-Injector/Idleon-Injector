/**
 * Game attribute hooks
 *
 * - Gems (freeze gems)
 * - HP (infinite health)
 * - Values map (free revives)
 * - W4: Rift unlock
 * - W5: gaming snail mail, divinity unlinks, blinding lantern
 * - Currencies (teleports, tickets, obol fragments, silver pens)
 * - Cloud save (pause cloud saving, seconds of play for the cloud save watch)
 * - Monster respawn time
 * - Options list account (unban, event items, minigames, quick ref, etc.)
 * - Alchemy (vial attempts)
 * - Equipment and item definitions (Attire Rack)
 *
 * gameAttributes.h is rebuilt at character select; the core hooks the new one then.
 */

import { cheatConfig, cheatState } from "../core/state.js";
import { cList, events, gga } from "../core/globals.js";
import { cloudSaveTimer } from "../core/cloudSave.js";
import { defineHook } from "../core/hooks.js";
import { rackDefinitions, rackEquipment } from "../helpers/attire/rack.js";

// Attire Rack: while its TotalStats hook (events012.js) refills the stats, the attire slot holds the rack's outfits.
defineHook({ id: "wide.attire", target: () => gga, property: "EquipmentOrder" }, { get: rackEquipment });
defineHook({ id: "wide.attire", target: () => gga, property: "ItemDefinitionsGET" }, { get: rackDefinitions });

// Gems - freeze when enabled
defineHook(
    { id: "wide.gems", target: () => gga, property: "GemsOwned" },
    { set: (value, stored) => (cheatState.wide.gems ? stored : value) }
);

// HP - always the max HP when enabled. PLAY and a character swap set PlayerHP before the player's actor is ready (none
// at character select, the old one's dead remains in a swap), and the game's max HP reads that actor's buffs. Its throw
// here would stop PLAY or the swap, so the game's own value goes through; the next HP write in play gets the max.
defineHook(
    { id: "godlike.hp", target: () => gga, property: "PlayerHP" },
    {
        set(value) {
            if (!cheatState.godlike.hp) return value;
            try {
                return events(12)._customBlock_PlayerHPmax();
            } catch {
                return value;
            }
        },
    }
);

// Free revives
defineHook(
    { id: "unlock.revive", target: () => gga.PersonalValuesMap.h, property: "InstaRevives" },
    {
        get: (stored) => (cheatState.unlock.revive ? 10 : stored),
        set: (value, stored) => (cheatState.unlock.revive ? stored : value),
    }
);

// Gaming - snail mail (W5)
defineHook(
    { id: "w5.gaming", target: () => gga.Gaming, property: 13 },
    {
        get(stored) {
            if (cheatState.w5.gaming && cheatConfig.w5.gaming.SnailMail) {
                return cheatConfig.w5.gaming.SnailMail;
            }
            return stored;
        },
    }
);

// Divinity - unlinks (W5)
defineHook(
    { id: "w5.divinity", target: () => gga.Divinity, property: 38 },
    { get: (stored) => (cheatState.w5.divinity && cheatConfig.w5.divinity.unlinks ? 1 : stored) }
);

// Rift (W4): the game lists task IDs as strings. Task 9 means there are no more Rifts.
defineHook(
    { id: "unlock.rifts", target: () => gga.Rift, property: 1 },
    {
        get(stored) {
            if (!cheatState.unlock.rifts) return stored;
            const tasks = cList.RiftStuff[4];
            const index = gga.Rift[0];
            const task = tasks?.[index];
            if (task === undefined || task === null || task === "") return stored;
            // Zero is a playable task before the first 9 and padding after it.
            const end = tasks.findIndex((id) => Number(id) === 9);
            return end === -1 || index < end ? 1e8 : stored;
        },
    }
);

// Holes - Blinding Lantern daily use cap (W5). The item refuses once this reaches 12, so reading 0 keeps the gate open.
defineHook(
    { id: "w5.lantern", target: () => gga.Holes[11], property: 84 },
    { get: (stored) => (cheatState.w5.lantern ? 0 : stored) }
);

// Currencies - teleports, tickets, obol fragments, silver pens
defineHook(
    {
        id: "unlock.teleports, unlock.tickets, unlock.obolfrag, unlock.silvpen",
        target: () => gga.CurrenciesOwned,
        property: "h",
        proxy: true,
    },
    {
        get(obj, prop) {
            if (cheatState.unlock.teleports && prop === "WorldTeleports") return obj.WorldTeleports || 1;
            if (cheatState.unlock.tickets && prop === "ColosseumTickets") return obj.ColosseumTickets || 1;
            if (cheatState.unlock.obolfrag && prop === "ObolFragments") return obj.ObolFragments || 9001;
            if (cheatState.unlock.silvpen && prop === "SilverPens") return obj.SilverPens || 1;
            return obj[prop];
        },
        set(obj, prop, value) {
            if (cheatState.unlock.teleports && prop === "WorldTeleports") return true;
            if (cheatState.unlock.tickets && prop === "ColosseumTickets") {
                if (obj.ColosseumTickets < value) obj.ColosseumTickets = value;
                return true;
            }
            if (cheatState.unlock.silvpen && prop === "SilverPens") {
                if (obj.SilverPens < value) obj.SilverPens = value;
                return true;
            }
            if (cheatState.unlock.obolfrag && prop === "ObolFragments") {
                if (obj.ObolFragments < value) obj.ObolFragments = value;
                return true;
            }
            obj[prop] = value;
            return true;
        },
    }
);

// Cloud save cooldown - pause cloud saving
defineHook(
    { id: "cloudz", target: () => gga, property: "CloudSaveCD", proxy: true },
    {
        get(obj, prop) {
            if (typeof prop === "symbol") return Reflect.get(obj, prop);
            if (cheatState.cloudz && Number(prop) === 0) return 235;
            return Reflect.get(obj, prop);
        },
        set(obj, prop, value) {
            if (cheatState.cloudz && Number(prop) === 0) {
                obj[0] = 235;
                return true;
            }
            return Reflect.set(obj, prop, value);
        },
    }
);

defineHook({ id: "cloudSave", target: () => gga, property: "CloudsaveTimer" }, { set: cloudSaveTimer });

// Monster respawn time - intercept the array's element writes
defineHook(
    { id: "godlike.respawn", target: () => gga, property: "MonsterRespawnTime", proxy: true },
    {
        set(target, prop, value) {
            target[prop] = cheatState.godlike.respawn ? cheatConfig.godlike.respawn(value) : value;
            return true;
        },
    }
);

// Dungeon credits and flurbos (71-73), Tome money (198, #411), bones (329-333), dust (357-362) and tachyons (388-394). A
// cheat can multiply some of them past what a number holds, and a number that isn't finite breaks the account: one
// never gets in, and one already there reads as 0, what the game's own save makes of an empty entry. Real numbers of any size pass untouched.
// The caps that were here cut dungeon credits to a round 10,000,000 (dungeon rank 54), which marked injector users.
const guarded = (index) =>
    (index >= 71 && index <= 73) ||
    index === 198 ||
    (index >= 329 && index <= 333) ||
    (index >= 357 && index <= 362) ||
    (index >= 388 && index <= 394);
const broken = (value) => typeof value === "number" && !Number.isFinite(value);

// Options list account - toggles, unlocks, and the broken-number guard
defineHook(
    {
        id: "unban, wide.eventitems, minigames, unlock.quickref, w4.spiceclaim, w4.arena, w2.boss, wide.eventspins, w6.emperor, w5.skillcaverns, w3.jeweledcogs",
        target: () => gga,
        property: "OptionsListAccount",
        proxy: true,
    },
    {
        get(obj, prop) {
            // Pass through Symbol properties (needed for iteration/serialization)
            if (typeof prop === "symbol") {
                return obj[prop];
            }

            const index = Number(prop);

            // Toggle cheats - return fixed value when enabled
            if (cheatConfig.unban && index === 26) return 0;
            if (cheatState.wide.eventitems && index === 29) return 0;
            if (cheatState.minigames && index === 33) return 1;
            if (cheatState.unlock.quickref && index === 34) return 0;
            if (cheatState.w4.spiceclaim && index === 100) return 0;
            if (cheatState.w4.arena && index === 88) return 1;
            if (cheatState.w2.boss && index === 185 && obj[prop] === 10) return 0;

            if (cheatState.wide.eventspins && index === 325) return 10;
            if (cheatState.w6.emperor && index === 370) return -10;
            if (cheatState.w5.skillcaverns && index === 318) return 0;
            if (cheatState.w3.jeweledcogs && index === 414) return 0;

            if (guarded(index) && broken(obj[prop])) return 0;

            return obj[prop];
        },
        set(obj, prop, value) {
            const index = Number(prop);

            // Toggle cheats - block writes when enabled
            if (cheatConfig.unban && index === 26) return true;
            if (cheatState.wide.eventitems && index === 29) return true;
            if (cheatState.minigames && index === 33) return true;
            if (cheatState.unlock.quickref && index === 34) return true;
            if (cheatState.w4.spiceclaim && index === 100) return true;
            if (cheatState.w4.arena && index === 88) return true;
            if (cheatState.wide.eventspins && index === 325) return true;

            if (cheatState.w6.emperor && index === 370) return true;
            if (cheatState.w5.skillcaverns && index === 318) return true;
            if (cheatState.w3.jeweledcogs && index === 414) return true;

            if (guarded(index) && broken(value)) return true;

            obj[prop] = value;
            return true;
        },
    }
);

// Alchemy (vial attempts)
defineHook(
    { id: "w2.vialattempt", target: () => gga.CauldronP2W[5], property: 0 },
    {
        get(stored) {
            return cheatState.w2.vialattempt ? this[1] : stored;
        },
        set: (value, stored) => (cheatState.w2.vialattempt ? stored : value),
    }
);

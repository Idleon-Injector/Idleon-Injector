/**
 * ActorEvents_38 hooks: inventory item use
 *
 * - Item move (candy use anywhere, divinity pearl unlock)
 * - Item misc (mystery stone stat targeting)
 * - EveryNsecs, a 30 ms timer (wide fastballoons: held EXP balloons go 50 at a time)
 */

import { cheatState } from "../core/state.js";
import { itemDefs, events, gga } from "../core/globals.js";
import { defineHook } from "../core/hooks.js";
import { useExtra } from "../helpers/fastBalloons.js";
import { timeCandy } from "../helpers/timeCandy.js";

// Around: candy changes the map the game reads while it runs; the divinity pearl skips the game's use.
defineHook(
    {
        id: "wide.candy, unlock.divinitypearl",
        target: () => events(38).prototype,
        method: "_event_InvItem4custom",
        around: true,
    },
    function (callOriginal) {
        const actor = this.actor;

        const inventoryOrder = gga.InventoryOrder;
        const dragId = actor.getValue("ActorEvents_38", "_ItemDragID");
        const itemKey = inventoryOrder[dragId];

        if (cheatState.wide.candy) {
            const itemType = itemDefs[itemKey].h.Type;
            if (itemType === "TIME_CANDY") {
                const originalMap = gga.CurrentMap;
                const originalTarget = gga.AFKtarget;
                const pixelHelper = gga.PixelHelperActor;
                const genInfo = pixelHelper[23].getValue("ActorEvents_577", "_GenINFO");
                if (Array.isArray(genInfo)) {
                    genInfo[86] = 1;
                }
                if (originalTarget === "Cooking" || originalTarget === "Laboratory") {
                    const newTarget = {
                        calls: 0,
                        [Symbol.toPrimitive](_hint) {
                            if (this.calls < 2) {
                                this.calls++;
                                return "mushG";
                            }
                            gga.AFKtarget = originalTarget;
                            return originalTarget;
                        },
                    };

                    gga.AFKtarget = newTarget;
                }
                // Map 1 gets the candy past the map check; the AFKgains hook works its gains out on originalMap.
                gga.CurrentMap = 1;
                timeCandy.realMap = originalMap;
                try {
                    return callOriginal();
                } finally {
                    timeCandy.realMap = null;
                    gga.CurrentMap = originalMap;
                    gga.AFKtarget = originalTarget;
                }
            }
        }

        // cheat for divinitypearl, we skip the ingame and just set the exp to the skill
        if (cheatState.unlock.divinitypearl && itemKey === "Pearl6") {
            if (this._PixelType === 2 && this._DummyType2Dead === 7) {
                const expType = gga.ExpType;
                const exp0 = gga.Exp0;
                const expReq0 = gga.ExpReq0;
                const currentMap = gga.CurrentMap;

                let targetSkill;
                if (currentMap === 0) targetSkill = 2;
                else if (currentMap === 50) targetSkill = 5;
                else if (currentMap === 100) targetSkill = 8;
                else targetSkill = expType;

                // Add 40% XP to current skill
                exp0[targetSkill] = Number(exp0[targetSkill]) + 0.4 * Number(expReq0[targetSkill]);

                return; // Skip original function entirely
            }
        }

        return callOriginal();
    }
);

// Around: the stone's roll is forced by setting RNG before the game rolls, and freed after.
defineHook(
    { id: "upstones.misc", target: () => events(38).prototype, method: "_event_InventoryItem", around: true },
    function (callOriginal) {
        if (!cheatState.upstones.misc) return callOriginal();

        const dragId = this.actor.getValue("ActorEvents_38", "_ItemDragID");
        const inventory = gga.InventoryOrder;
        const item = itemDefs[inventory[dragId]].h;

        const isMysteryStone = item.typeGen === "dStone" && item.Effect.startsWith("Mystery_Stat");

        if (isMysteryStone) {
            cheatState.rng = 0.85; // First random roll for Misc stat
            cheatState.rngInt = "high"; // 2nd random roll for positive value

            const base = callOriginal();

            cheatState.rng = false;
            cheatState.rngInt = false;
            return base;
        }

        return callOriginal();
    }
);

const BALLOONS = 50;

// Holding the mouse on an item uses one each time _PersonalNum has counted up to -1, and counts them in _PersonalNum2.
// When that used an EXP balloon, the game's method runs again with the count full. Only balloons: gift boxes share the
// timer, but each drops its gift on the ground, and thousands there bring the game to a stop; an EXP pearl pays a share
// of the level's requirement, so a batch would pay for the wrong level.
// Around: the game's method has to run more than once.
defineHook(
    { id: "wide.fastballoons", target: () => events(38).prototype, method: "_event_EveryNsecs", around: true },
    function (callOriginal) {
        const isBalloon =
            cheatState.wide.fastballoons && itemDefs[gga.InventoryOrder[this._ItemDragID]]?.h.Type === "EXP_BALLOON";
        let used = this._PersonalNum2;
        const base = callOriginal();
        if (!isBalloon || this._PersonalNum2 === used) return base;
        useExtra(() => {
            for (let i = 1; i < BALLOONS; i++) {
                // A balloon pays by the skill's level (DummyNumber3 is the skill): the game levels it up first.
                if (Number(gga.Exp0[gga.DummyNumber3]) >= Number(gga.ExpReq0[gga.DummyNumber3])) break;
                used = this._PersonalNum2;
                this._PersonalNum = -1.05;
                callOriginal();
                if (this._PersonalNum2 === used) break; // none left, or the mouse moved off
            }
        });
        return base;
    }
);

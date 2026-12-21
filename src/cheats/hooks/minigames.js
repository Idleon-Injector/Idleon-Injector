/**
 * Minigame hooks
 *
 * Each hook wraps a method on an ActorEvents prototype and is controlled by a cheatState.minigame toggle.
 *
 * Supported minigames:
 * - Mining (ActorEvents_229) - Never game over
 * - Fishing (ActorEvents_229) - Fish aimbot
 * - Catching (ActorEvents_229) - Static fly/hoop positions
 * - Choppin (ActorEvents_116) - Gold zone fills bar, leaf at top speed (Seriousleaf-ast! achievement)
 * - Hoops (ActorEvents_510) - Perfect ball/hoop position
 * - Darts (ActorEvents_510) - Bullseye position
 * - Scratch (ActorEvents_670) - Auto reveal all, and its waits before and after each card get shorter
 * - Wisdom (ActorEvents_670) - Infinite insta matches + card reveal
 * - Poing (ActorEvents_577) - AI paddle off-screen
 * - Log (ActorEvents_577) - Card type reveal
 * - Minehead (ActorEvents_741) - In-game mine tile reveal
 * - Gold Pot Rush (ActorEvents_670) - Instant finish minigame
 * - Event Card Game (ActorEvents_670) - Keep guesses alive
 * - Event Wheel (ActorEvents_670) - Land on the bonus line, then the bonus wheel jackpot
 *
 * Also here, because it hooks Poing's method: wide nogamingpop (ActorEvents_577) - hides the gaming popups.
 * And w5 instantnuggets (ActorEvents_577 and runLater) - the shovel's nugget rolls all at once.
 * And w2 arcadespeed (ActorEvents_510, runLater and image tweens) - the arcade's balls move several steps a frame,
 *   and the way into and out of its bonus round gets as many times shorter.
 * And wide mtx (ActorEvents_670, beside the event hooks) - extra event plays cost no gems.
 */

import { cheatState, cheatConfig } from "../core/state.js";
import { behavior, events, gga } from "../core/globals.js";
import { defineHook } from "../core/hooks.js";

// Find the highest-tier active fish, skipping bombs (type 5) and optionally whales (type 6)
function findBestFish(genInfo) {
    const fishes = genInfo[4];
    let bestIndex = -1;
    let bestType = -1;
    for (let i = 0; i < fishes.length; i++) {
        const f = fishes[i];
        if (f[0] < 500 && f[1] !== 5 && !(cheatConfig.minigame.fishing.skipWhale && f[1] === 6) && f[1] > bestType) {
            bestType = f[1];
            bestIndex = i;
        }
    }
    return bestIndex;
}

// mining, fishing, catching

// mining block game over
// Around: with the mining cheat on, the game's game-over must not run at all.
defineHook(
    { id: "minigame", target: () => events(229).prototype, method: "_customEvent_MiningGameOver", around: true },
    (callOriginal) => {
        if (cheatState.minigame.mining) return; // Skip original entirely
        return callOriginal();
    }
);

// catching and fishing proxy _GenInfo array
defineHook({ id: "minigame", target: () => events(229).prototype, method: "init" }, function (base) {
    this._GenInfo = new Proxy(this._GenInfo, {
        get(target, prop, receiver) {
            if (typeof prop === "symbol") return Reflect.get(target, prop, receiver);

            const index = Number(prop);

            if (cheatState.minigame.catching) {
                if (index === 31) return 70;
                if (index === 33) return [95, 95, 95, 95, 95];
            }

            if (cheatState.minigame.fishing) {
                if (index === 4 || index === 13) {
                    const bestIndex = findBestFish(target);
                    if (bestIndex !== -1) {
                        const fishes = target[4];
                        const bobber = target[8];
                        const sines = target[13];

                        fishes[bestIndex][0] = bobber[0];
                        // fish swim offset shifts visual X; zero it so base X snap stays aligned
                        sines[bestIndex] = 0;
                    }
                }
            }

            return Reflect.get(target, prop, receiver);
        },
    });

    return base;
});

// choppin

// choppin proxy _GeneralINFO: the leaf sits in a gold zone as wide as the bar, at a speed above 60.
// _GeneralINFO[7] is the leaf: [0] x, [1] direction, [3] speed, [4..13] the zones, [12..13] the gold zone.
// A point scored at a speed above 60 gives the Seriousleaf-ast! achievement (Reg_ach_add_status(49) in MinigameTap).
defineHook({ id: "minigame", target: () => events(116).prototype, method: "init" }, function (base) {
    this._GeneralINFO = new Proxy(this._GeneralINFO, {
        get(target, prop, receiver) {
            if (typeof prop === "symbol") return Reflect.get(target, prop, receiver);

            const index = Number(prop);
            if (cheatState.minigame.choppin && index === 7) {
                return [100, -1, 0, 61, 0, 220, -1, 0, -1, 0, -1, 0, 0, 220, 0, 0, 1];
            }

            return Reflect.get(target, prop, receiver);
        },
    });

    return base;
});

// hoops and darts

// Hoops constants
const HOOP_TGT_X = 107;
const HOOP_TGT_Y = 108;
const HOOP_POS_X = 95;
const HOOP_POS_Y = 96;
const BALL_X = 91;

// Darts constants
const DART_X = 138;
const DART_Y = 139;
const DART_ACTIVE = 137;
const BULLSEYE_X = 938;
const BULLSEYE_Y = 292;

defineHook({ id: "minigame", target: () => events(510).prototype, method: "init" }, function (base) {
    this._GenINFO = new Proxy(this._GenINFO, {
        get(target, prop, receiver) {
            if (typeof prop === "symbol") return Reflect.get(target, prop, receiver);

            const index = Number(prop);

            // Hoops logic
            if (cheatState.minigame.hoops) {
                switch (index) {
                    case HOOP_TGT_X:
                    case HOOP_POS_X:
                        return 600;
                    case HOOP_TGT_Y:
                    case HOOP_POS_Y:
                        return 300;
                    case BALL_X:
                        return 620;
                }
            }

            // Darts logic
            if (cheatState.minigame.darts && target[DART_ACTIVE] === 1) {
                if (index === DART_X) return BULLSEYE_X;
                if (index === DART_Y) return BULLSEYE_Y;
            }

            return Reflect.get(target, prop, receiver);
        },
    });

    return base;
});

// scratch, wisdom, valentine, gold pot rush and event card game

// Gold Pot Rush queues delayed coin spawns. Without a round id, callbacks
// from the previous round can write into the next round's _GenINFO[254].
const goldPotRushRoundIds = new WeakMap();

// Scratch card state
const SCRATCH_ARRAY_IDX = 212;
const SCRATCH_STATE_IDX = 50;
const COVER_IMG_SET_IDX = 68;
const COVER_IMG_IDX = 1;
const SCRATCH_REVEAL_START_IDX = 25;
const SCRATCH_REVEAL_END_IDX = 49;

// Event minigame ids/state
const EVENT_GAME_IDX = 213;
const VALENTINE_GAME_ID = 2;
const VALENTINE_GRID_IDX = 228;
const VALENTINE_CLICKED_IDX = 229;
const VALENTINE_GRID_SIZE = 36;
const GOLD_POT_GAME_ID = 3;
const CARD_GAME_ID = 4;
const SCRATCH_GAME_ID = 1;

// Gold Pot Rush state
const GOLD_POT_PHASE_IDX = 255;
const GOLD_POT_BALLS_IDX = 254;
const GOLD_POT_BALL_PROG_IDX = 10;
const GOLD_POT_CFG_IDX = 256;
const GOLD_POT_FRAME_IDX = 0;
const GOLD_POT_DONE_STAGE = 9;

// Event Card Game state
const CARD_PHASE_IDX = 255;
const CARD_LIVES_IDX = 226;
const CARD_DECK_IDX = 271;
const CARD_DECK_SIZE = 52;
const CARD_TOP_REWARD_DEALT = 35;
const CARD_MAX_LIVES = 2;

// Event Wheel state
const WHEEL_GAME_ID = 0;
const WHEEL_ANGLE_IDX = 144;
const WHEEL_TARGET_IDX = 145;
const WHEEL_SPIN_IDX = 147;
const WHEEL_TIER_IDX = 241;
const WHEEL_TARGET_BANDS = [
    [188.4, 194],
    [0, 51.7],
    [0, 20.7],
];
const WHEEL_JACKPOT_START = 359.1;
const WHEEL_JACKPOT_END = 1.2;

// Wisdom Monument state
const WISDOM_HOLE_ID = 12;
const WISDOM_PHASE_IDX = 55;
const HOLE_ACTIVITY_IDX = 0;
// const WISDOM_ATTEMPTS_IDX = 194;
const WISDOM_INSTA_IDX = 200;
const WISDOM_DATA_IDX = 197;
const WISDOM_MATCHED_IDX = 198;
const WISDOM_CARD_SET_IDX = 67;
const WISDOM_CARD_OFFSET = 44;
const WISDOM_CARD_COUNT = 44;

function isGoldPotRushRound(instance) {
    return instance._GenINFO[EVENT_GAME_IDX] === GOLD_POT_GAME_ID && instance._GenINFO[GOLD_POT_PHASE_IDX] === 1;
}

function isCardGameRound(instance) {
    return instance._GenINFO[EVENT_GAME_IDX] === CARD_GAME_ID && instance._GenINFO[CARD_PHASE_IDX] === 1;
}

function keepCardGameAlive(instance) {
    if (!cheatState.minigame.card || !isCardGameRound(instance)) return;

    const deck = instance._GenINFO[CARD_DECK_IDX];
    if (!Array.isArray(deck) || deck.length >= CARD_DECK_SIZE) return;
    if (deck.length >= CARD_TOP_REWARD_DEALT) return;

    instance._GenINFO[CARD_LIVES_IDX] = CARD_MAX_LIVES;
}

// Retarget the spin so the wheel stops inside the tier's band.
function steerEventWheel(instance) {
    const info = instance._GenINFO;
    if (!cheatState.minigame.wheel || info[EVENT_GAME_IDX] !== WHEEL_GAME_ID || info[WHEEL_SPIN_IDX] !== 1) return;

    const tier = info[WHEEL_TIER_IDX];
    const band = WHEEL_TARGET_BANDS[tier];
    if (!band) return;

    const target = info[WHEEL_TARGET_IDX];
    const landing = target - 360 * Math.floor(target / 360);
    if (landing >= band[0] && landing < band[1]) return;
    if (tier === 0 && (landing >= WHEEL_JACKPOT_START || landing < WHEEL_JACKPOT_END)) return;

    let nextTarget = target - landing + (band[0] + band[1]) / 2;
    if (nextTarget <= info[WHEEL_ANGLE_IDX]) nextTarget += 360;
    info[WHEEL_TARGET_IDX] = nextTarget;
}

// _GenINFO proxy hooks for Scratch and Wisdom Monument
defineHook({ id: "minigame", target: () => events(670).prototype, method: "init" }, function (base) {
    this._GenINFO = new Proxy(this._GenINFO, {
        get: (target, prop, receiver) => {
            if (typeof prop === "symbol") return Reflect.get(target, prop, receiver);

            const index = Number(prop);
            const value = Reflect.get(target, prop, receiver);
            // scratch logic auto reveal all scratch zones
            if (index === SCRATCH_ARRAY_IDX && cheatState.minigame.scratch && value[SCRATCH_STATE_IDX] === 1) {
                for (let i = SCRATCH_REVEAL_START_IDX; i <= SCRATCH_REVEAL_END_IDX; i++) {
                    value[i] = 1;
                }
                // Hide cover image
                const coverImage = this._UIinventory15[COVER_IMG_SET_IDX][COVER_IMG_IDX];
                coverImage.set_alpha(0);
            }
            // wisdom logic infinite insta matches
            if (cheatState.minigame.wisdom && index === WISDOM_INSTA_IDX) {
                return 10;
            }

            return value;
        },
    });

    return base;
});

// valentine reveal and Gold Pot Rush round tracking both on _event_OwlEvent.
// Around: behavior.runLater is swapped while the event runs, so delayed spawns from older rounds can be dropped.
defineHook(
    { id: "minigame", target: () => events(670).prototype, method: "_event_OwlEvent", around: true },
    function (callOriginal) {
        const instance = this;
        const nextGoldPotRushRoundId = (goldPotRushRoundIds.get(this) || 0) + 1;
        const previousGoldPotRushActive = isGoldPotRushRound(this);
        const originalRunLater = behavior.runLater;

        keepCardGameAlive(this);

        behavior.runLater = function (...runLaterArgs) {
            if (runLaterArgs[2] === instance.actor && isGoldPotRushRound(instance)) {
                const callback = runLaterArgs[1];
                // Ignore delayed spawns from older rounds after _GenINFO[254] is rebuilt.
                runLaterArgs[1] = function (...callbackArgs) {
                    if (goldPotRushRoundIds.get(instance) !== nextGoldPotRushRoundId) return;
                    return Reflect.apply(callback, this, callbackArgs);
                };
            }

            return Reflect.apply(originalRunLater, this, runLaterArgs);
        };

        let base;
        try {
            base = callOriginal();
        } finally {
            behavior.runLater = originalRunLater;
        }

        if (!previousGoldPotRushActive && isGoldPotRushRound(this)) {
            goldPotRushRoundIds.set(this, nextGoldPotRushRoundId);
        }

        keepCardGameAlive(this);

        // this._GenINFO[213] event game 2 = valentine game
        if (cheatState.minigame.valentine && this._GenINFO[EVENT_GAME_IDX] === VALENTINE_GAME_ID) {
            const grid = this._GenINFO[VALENTINE_GRID_IDX];
            const clicked = this._GenINFO[VALENTINE_CLICKED_IDX];
            const covers = this._UIinventory15[COVER_IMG_SET_IDX];

            for (let i = 0; i < VALENTINE_GRID_SIZE; i++) {
                // 0 = Barf, skip if already clicked
                if (grid[i] !== 0 || clicked[i] !== 0) continue;

                const tform = covers[i].get_transform();
                const cform = tform.get_colorTransform();
                cform.redMultiplier = 0;
                cform.blueMultiplier = 0;
                tform.set_colorTransform(cform);
                covers[i].set_transform(tform);
            }
        }

        return base;
    }
);

// wide mtx: extra event plays (600, 1200, 1800 or 3500 gems, once a day) cost nothing.
// Around: the game checks for the gems and takes them inside this click handler, so the player's gems are topped up to
// 3500 only while it runs and put back after. ponytail: put back unconditionally; the extra plays are the only gem write.
defineHook(
    { id: "wide.mtx", target: () => events(670).prototype, method: "_event_OwlEvent", around: true },
    (callOriginal) => {
        // OptionsListAccount[325]: event plays left; [326]: 1 once extra plays were bought today. The game sells
        // extra plays only when both are 0.
        const ola = gga.OptionsListAccount;
        if (!cheatState.wide.mtx || ola[325] !== 0 || ola[326] !== 0) return callOriginal();
        const gems = gga.GemsOwned;
        gga.GemsOwned = Math.max(gems, 3500);
        try {
            return callOriginal();
        } finally {
            gga.GemsOwned = gems;
        }
    }
);

// Event Wheel cheat
defineHook({ id: "minigame", target: () => events(670).prototype, method: "_event_Events" }, function (base) {
    steerEventWheel(this);
    const info = this._GenINFO;
    if (cheatState.minigame.instawheel && info[EVENT_GAME_IDX] === WHEEL_GAME_ID && info[WHEEL_SPIN_IDX] === 1) {
        info[WHEEL_ANGLE_IDX] = info[WHEEL_TARGET_IDX];
    }
    return base;
});

// Gold Pot Rush cheat
defineHook({ id: "minigame", target: () => events(670).prototype, method: "_event_7" }, function (base) {
    if (!cheatState.minigame.goldrush || !isGoldPotRushRound(this)) {
        return base;
    }

    const balls = this._GenINFO[GOLD_POT_BALLS_IDX];
    const completeProg = GOLD_POT_DONE_STAGE * this._GenINFO[GOLD_POT_CFG_IDX][GOLD_POT_FRAME_IDX];

    // Jump each coin to the game's payout threshold.
    for (const ball of balls) {
        if (ball[GOLD_POT_BALL_PROG_IDX] >= completeProg) continue;

        // Fast-forward to the game's own payout threshold so _event_7
        // resolves the winning bucket on the next tick.
        ball[GOLD_POT_BALL_PROG_IDX] = completeProg;
        break;
    }

    return base;
});

// wisdom card reveal helper — sets scaleX(1) on item images for active cards
// and tints matched pairs green using color transforms
function revealWisdomCards(instance) {
    if (!cheatState.minigame.wisdom) return;
    const playerHoleIdx = gga.GetPlayersUsernames.indexOf(gga.UserInfo[0]);
    if (gga.Holes[HOLE_ACTIVITY_IDX][playerHoleIdx] !== WISDOM_HOLE_ID) return;
    if (instance._GenINFO[WISDOM_PHASE_IDX] !== 1) return;

    const cards = instance._UIinventory15[WISDOM_CARD_SET_IDX];
    const data = instance._GenINFO[WISDOM_DATA_IDX];
    const matched = instance._GenINFO[WISDOM_MATCHED_IDX];

    for (let i = 0; i < WISDOM_CARD_COUNT; i++) {
        const img = cards[i + WISDOM_CARD_OFFSET];
        if (data[i] === 0) continue;

        img.set_scaleX(1);
        if (matched[i] !== 1) continue;

        const tform = img.get_transform();
        const cform = tform.get_colorTransform();
        cform.redMultiplier = 0;
        cform.blueMultiplier = 0;
        tform.set_colorTransform(cform);
        img.set_transform(tform);
    }
}

// reveal after round setup ("f2") and card clicks ("c")
defineHook(
    { id: "minigame", target: () => events(670).prototype, method: "_customEvent_CavernStuffz3" },
    function (base) {
        revealWisdomCards(this);
        return base;
    }
);

// re-reveal on every mouse interaction to keep items visible
defineHook({ id: "minigame", target: () => events(670).prototype, method: "_event_monumentgameplay" }, function (base) {
    revealWisdomCards(this);
    return base;
});

// poing and log
const LOG_INACTIVE_STATE = -1;
const LOG_PHASE_IDX = 53;
const POING_INACTIVE_PHASE = -1;
const POING_PHASE_IDX = 57;
const POING_PAD_XS_IDX = 58;
const POING_AI_PAD_IDX = 1;

// Poing: Hook into _event_Gaming where AI paddle movement happens
// _GenINFO[58] is paddle X positions [player, ai]
// We move AI paddle off-screen (999) and block game from updating it
// Around: the paddle positions must be wrapped before the game moves the AI paddle.
defineHook(
    { id: "minigame", target: () => events(577).prototype, method: "_event_Gaming", around: true },
    function (callOriginal) {
        // Before running game logic, wrap the paddle X positions if cheat is enabled
        if (
            cheatState.minigame.poing &&
            this._GenINFO[POING_PHASE_IDX] !== POING_INACTIVE_PHASE &&
            this._GenINFO[POING_PAD_XS_IDX] &&
            !this._GenINFO[POING_PAD_XS_IDX]._isProxied
        ) {
            this._GenINFO[POING_PAD_XS_IDX] = new Proxy(this._GenINFO[POING_PAD_XS_IDX], {
                get(padXs, key) {
                    if (typeof key === "symbol") return padXs[key];
                    const index = Number(key);
                    if (index === POING_AI_PAD_IDX) {
                        return 999; // Move AI paddle far off-screen
                    }
                    return padXs[key];
                },
                set(padXs, key, value) {
                    const index = Number(key);
                    // Block game from updating AI's position
                    if (index === POING_AI_PAD_IDX) {
                        return true;
                    }
                    padXs[key] = value;
                    return true;
                },
            });
            this._GenINFO[POING_PAD_XS_IDX]._isProxied = true;
        }
        return callOriginal();
    }
);

// wide nogamingpop: _GenINFO[39] holds the gaming popups as [value, age, x, y, type, ...]. _event_3 draws them,
// ages them by 0.8 a frame and removes any older than 120, saving the best nugget (type 4) as it goes.
// Aging them to 120 here, before that draw, lets the game draw them once fully faded and remove them itself.
// Kept: Poing (8 to 10), the level-up and crown badges (20) and the number near the mouse (7).
const HIDDEN_GAMING_POPUPS = [0, 1, 2, 3, 4, 5, 6, 11, 12];
defineHook({ id: "wide.nogamingpop", target: () => events(577).prototype, method: "_event_Gaming" }, function (base) {
    if (!cheatState.wide.nogamingpop) return base;
    for (const popup of this._GenINFO[39] ?? []) {
        if (!HIDDEN_GAMING_POPUPS.includes(popup[4])) continue;
        popup[1] = 120;
        // The DNA glyph (1) is drawn without a fade, so its last frame would flash; draw it off screen instead.
        if (popup[4] === 1) popup[2] = -9999;
    }
    return base;
});

// The shovel queues its nugget rolls first (one every 1600 ms), then its animation and 6 s lock reset.
// Keep native callbacks and their order; remove the reveal spacing independently of popup hiding.
let instantShovel = null;
// Around: identify the shovel's scheduling calls before the native click handler queues them.
defineHook(
    { id: "w5.instantnuggets", target: () => events(577).prototype, method: "_customEvent_W5stuffzz", around: true },
    function (callOriginal) {
        if (!cheatState.w5.instantnuggets || this._TRIGGEREDtext !== "j1" || this._GenINFO[43][1] !== 0)
            return callOriginal();
        const previous = instantShovel;
        instantShovel = { station: this, next: 0 };
        try {
            return callOriginal();
        } finally {
            instantShovel = previous;
        }
    }
);

// The other runLater hook, godlike.intervention, is in hooks/behavior.js; the two never change the same timer.
// Around: shorten only nugget callback delays, leaving shovel movement and its unlock timer unchanged.
defineHook(
    { id: "w5.instantnuggets", target: () => behavior, method: "runLater", around: true },
    (callOriginal, ...args) => {
        if (
            instantShovel &&
            args[2] === instantShovel.station.actor &&
            instantShovel.next < instantShovel.station._DN1 &&
            args[0] === 1600 * instantShovel.next
        ) {
            instantShovel.next++;
            args[0] = 0;
            const station = instantShovel.station;
            const callback = args[1];
            args[1] = function (...values) {
                const index = station._GenINFO[39].length;
                const result = Reflect.apply(callback, this, values);
                const nugget = station._GenINFO[39][index];
                // The game saves a record (and resets Dream) in _event_3 when the popup fades. Saving it right after
                // the roll, before the next one, is what the game does with wide nogamingpop on. The popup stays,
                // and the game's own check later finds the record already saved.
                if (Number(nugget[5]) > Number(gga.Gaming[8])) {
                    gga.Gaming[8] = nugget[5];
                    if (events(579)._customBlock_Thingies("LegendPTS_bonus", 35, 0) < 1)
                        gga.OptionsListAccount[192] = 0;
                }
                return result;
            };
        }
        return callOriginal(args);
    }
);

// log card reveal
defineHook({ id: "minigame", target: () => events(577).prototype, method: "_customEvent_W5stuffzz" }, function (base) {
    if (!cheatState.minigame.log) return base;
    if (this._GenINFO[LOG_PHASE_IDX] === LOG_INACTIVE_STATE) return base;
    const cards = this._UIinventory13[41];
    const data = this._GenINFO[54];

    for (let i = 0; i < 10; i++) {
        const img = cards[i];
        const tform = img.get_transform();
        const cform = tform.get_colorTransform();
        cform.blueMultiplier = 0;

        if (data[i] === 1) {
            cform.greenMultiplier = 0;
        } else {
            cform.redMultiplier = 0;
        }

        tform.set_colorTransform(cform);
        img.set_transform(tform);
    }

    return base;
});

// minehead

const TILE_LAYERS = [27, 28, 29];
const MINE_ALPHA = 0.2;
const DEFAULT_ALPHA = 1;
const mineRevealActive = new WeakMap();

defineHook({ id: "minigame", target: () => events(741).prototype, method: "_event_Minehead" }, function (base) {
    const mineGrid = this._GenINFO[32];
    const revealedTiles = this._GenINFO[33];
    const uiInventory = this._UIinventory17;

    if (!Array.isArray(mineGrid) || !uiInventory) return base;

    const inMineRound = this._GenINFO[28] === 1;
    const shouldReveal = cheatState.minigame.minehead && inMineRound;
    const wasRevealActive = mineRevealActive.get(this) === true;

    if (!shouldReveal && !wasRevealActive) return base;

    for (let tileIndex = 0; tileIndex < mineGrid.length; tileIndex++) {
        if (mineGrid[tileIndex] !== 0) continue;

        const isRevealed = revealedTiles[tileIndex] === 1;
        const alpha = shouldReveal && !isRevealed ? MINE_ALPHA : DEFAULT_ALPHA;

        for (const layer of TILE_LAYERS) {
            uiInventory[layer][tileIndex].set_alpha(alpha);
        }
    }

    if (shouldReveal) {
        mineRevealActive.set(this, true);
    } else {
        mineRevealActive.delete(this);
    }

    return base;
});

const ARCADE_MENU = 35;
const MAX_SPEED = 20;
const speedOf = (value) => Math.max(1, Math.min(Number(value) || 1, MAX_SPEED));
const arcadeSpeed = () => speedOf(cheatConfig.w2.arcadespeed);

// _event_Pachi moves every ball, launch and bonus-round drop one fixed step, so running it again is the same play with
// the same odds, only sooner. _GenINFO[29] is 1 while the bonus die rolls: that keeps its speed, or its faces change
// too fast to stop it on a 6.
// Around: the step itself has to run several times.
defineHook(
    { id: "w2.arcadespeed", target: () => events(510).prototype, method: "_event_Pachi", around: true },
    function (callOriginal) {
        callOriginal();
        if (!cheatState.w2.arcadespeed || gga.MenuType2 !== ARCADE_MENU || this._GenINFO[29] === 1) return;
        for (let step = 1; step < arcadeSpeed(); step++) callOriginal();
    }
);

// The way into the bonus round (the die stopping, then Lava's ball pit sliding in) and back out are timers and image
// tweens on the arcade's actor, not steps. They get shorter by the same speed while the die stops (_GenINFO[29] is 2)
// or the bonus round runs (_GenINFO[30] is 1 to 4). The die's face and every reward are set before these start, and
// timers and tweens shrink together, so they keep their order.
const arcadeTransition = (actor) => {
    if (!cheatState.w2.arcadespeed || gga.MenuType2 !== ARCADE_MENU || actor !== gga.PixelHelperActor[21]) return false;
    const info = actor.behaviors.getBehavior("ActorEvents_510")._GenINFO;
    return info[29] === 2 || info[30] > 0;
};

// The event scratch card waits too, on the event menu's actor: 1.5 s while a card slides in when the menu opens
// (_GenINFO[212][50] is 3), and 3.2 s after the last zone is scratched (it is 2), the reward landing 0.1 s in and its
// line fading for 3 s. The card and its reward are rolled before either wait, so only the waits get shorter, together.
const EVENT_MENU = 70;
const scratchWait = (actor) => {
    if (!cheatState.minigame.scratch || gga.MenuType2 !== EVENT_MENU || actor !== gga.PixelHelperActor[25])
        return false;
    const info = actor.behaviors.getBehavior("ActorEvents_670")._GenINFO;
    if (info[EVENT_GAME_IDX] !== SCRATCH_GAME_ID) return false;
    const state = info[SCRATCH_ARRAY_IDX][SCRATCH_STATE_IDX];
    return state === 2 || state === 3;
};

/** How many times shorter a timer or tween on this actor runs: 1 for any but the two above. */
const waitSpeed = (actor) => {
    if (!actor) return 1;
    if (arcadeTransition(actor)) return arcadeSpeed();
    if (scratchWait(actor)) return speedOf(cheatConfig.minigame.scratch.speed);
    return 1;
};

// Around: the timer's delay is an argument, so it must change before the game schedules it.
defineHook(
    { id: "w2.arcadespeed, minigame.scratch", target: () => behavior, method: "runLater", around: true },
    (callOriginal, ...args) => {
        args[0] /= waitSpeed(args[2]);
        return callOriginal(args);
    }
);

// Around: the fade's length is an argument.
defineHook(
    { id: "w2.arcadespeed, minigame.scratch", target: () => behavior, method: "fadeImageTo", around: true },
    (callOriginal, ...args) => {
        args[2] /= waitSpeed(args[0].parent);
        return callOriginal(args);
    }
);

// Around: the move's length is an argument. moveImageBy moves through moveImageTo, so this covers both.
defineHook(
    { id: "w2.arcadespeed, minigame.scratch", target: () => behavior, method: "moveImageTo", around: true },
    (callOriginal, ...args) => {
        args[3] /= waitSpeed(args[0].parent);
        return callOriginal(args);
    }
);

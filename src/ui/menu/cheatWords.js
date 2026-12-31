/**
 * What a cheat does, in the words a new player reads before they press it: the one source for every cheat row (a page's
 * cheats panel, the Cheats area, Home; components/SystemCheats.js) and for the search.
 *
 * - `line`: one short line under the cheat's name, in its command's place. It says what happens, not how much where the
 *   player sets how much (Strength.js).
 * - `stays`: a second line, only when the cheat itself writes something to the save that is there after it is off.
 * - `more`: what else is good to know, on the cheat's details: what it costs still, what is left out, what the game does
 *   without it.
 *
 * Each word is what the hook, automation or command really does; read those before changing one. A cheat without words
 * here keeps its command under its name. scripts/cheat-words.test.mjs checks them and names the worlds still to write.
 */
export const CHEAT_WORDS = {
    // World 1 › Stamps and Star Signs
    "w1 stampcost": {
        line: "Stamp levels cost fewer coins and caps cost fewer items.",
    },
    "wide star": {
        line: "Unlock signs without spending star points.",
        more: ["You still need to reach each sign on the chart."],
    },

    // World 1 › Anvil
    "w1 anvil": {
        line: "Anvil points are free. Items finish sooner.",
        more: [
            "Buying points uses no coins or monster drops. The usual point limits still apply.",
            "To craft without materials, switch on Free smithing.",
        ],
    },
    "w1 smith": {
        line: "Craft without materials after changing maps.",
        more: ["Change maps after switching this on or off. You still need to unlock the recipe."],
    },
    "unlock storagecrafting": {
        line: "Use stored materials even for your first craft.",
        stays: "This stays in your save.",
        more: ["Works for every recipe you know. Locked recipes stay locked."],
    },

    // World 1 › Forge
    "w1 forge": { line: "The forge holds more ore and makes bars faster." },

    // World 2 › Alchemy
    "w2 alchemy": {
        line: "Brew faster and find new bubbles more often.",
        more: [
            "Vials cost less to upgrade. Cauldrons need less XP to level up.",
            "Liquids refill faster and you can store more.",
            "Bubble costs and the bonuses from bubbles and vials stay the same until you change them here.",
        ],
    },
    "w2 vialrng": {
        line: "Even a roll of 1 unlocks the vial.",
        more: ["You still need the right item and a vial attempt."],
    },
    "w2 vialattempt": {
        line: "Roll for vials without using up attempts.",
        more: ["You can roll even if you've run out. Switch it off to see how many attempts you had left."],
    },
    "w2 sigilspeed": { line: "Characters fill the sigil bar faster." },

    // World 2 › Arcade Shop
    "wide arcade": {
        line: "Buy upgrades without spending arcade balls.",
        more: ["This includes Golden, Cosmic and Omega Balls."],
    },
    "w2 arcadespeed": {
        line: "Balls drop faster, even in the bonus round.",
        more: ["The die rolls at its usual speed. Your odds stay the same."],
    },
    jackpot: {
        line: "Get 2,000 gems plus Golden Balls.",
        stays: "The rewards stay in your save.",
        more: [
            "Open the Arcade first. Your bonuses affect how many Golden Balls you get.",
            "Each press counts toward your jackpot total.",
        ],
    },

    // World 2 › Post Office, Killroy, Islands and Weekly Bosses
    "wide post": {
        line: "New orders ask for no items.",
        more: ["Orders already on the board keep their cost."],
    },
    "w2 killroyreset": {
        line: "Play this week's Killroy fights again.",
        stays: "The reset stays in your save.",
        more: ["You keep your skulls and upgrades. If you already used the Airhorn, it stays used."],
    },
    "unlock islands": {
        line: "Open the fishing islands without bottles.",
        stays: "This stays in your save.",
        more: ["Your island upgrades and currencies stay the same."],
    },
    "w2 boss": {
        line: "After character 10, start again with your first.",
        more: ["With fewer than 10 characters, you still run out of turns."],
    },

    // World 3 › Refinery
    "w3 refinery": {
        line: "Refinery cycles use up no materials.",
        more: ["You still need at least one of a salt's first material in storage."],
    },
    "w3 refineryspeed": { line: "Refinery cycles finish sooner." },

    // World 3 › Atom Collider
    "w3 collider": {
        line: "Atoms and bubbles cost fewer particles.",
        more: [
            "The bubbles are the ones you upgrade with particles. Their daily limit stays.",
            "Atom bonuses stay normal until you raise them here.",
        ],
    },

    // World 3 › Construction
    "w3 freebuildings": {
        line: "Buildings, towers and shrines cost no salts.",
        more: ["They still take their time to build."],
    },
    "w3 instabuild": {
        line: "Each level is built at once, with no build slot.",
        more: ["You still pay the salts."],
    },
    "w3 buildspd": {
        line: "Characters build, flag and make cogs faster.",
        more: ["They also get more Construction EXP.", "The cogs on your board give the same as before."],
    },
    "w3 flagreq": {
        line: "A spot opens as soon as you flag it.",
        more: ["Normally the flag has to fill up first."],
    },
    "w3 totalflags": {
        line: "Place 10 flags at once instead of 4.",
        more: ["Flags you placed keep working when you switch it off."],
    },
    "w3 globalshrines": {
        line: "Shrines help and level up on every map.",
        more: ["Normally a shrine only does that on the map it stands on."],
    },
    "w3 bettercog": {
        line: "Stats on new cogs always roll high.",
        more: ["Which stats a cog gets is still random."],
    },
    "w3 jeweledcogs": {
        line: "No daily limit. Normally you get one a day.",
        more: ["Unlock them with a Duperbit in Gaming first.", "Each one still takes 5 finished Ultimate Cogs."],
    },
    "unlock construct": {
        line: "Builds the missing ones to level 1.",
        stays: "This stays in your save.",
        more: [
            "It covers every building, tower and shrine.",
            "A level that is built but not paid for yet has to be built again.",
        ],
    },

    // World 3 › Worship
    "w3 mobdeath": { line: "Tower Defence mobs come with no health." },
    "w3 towerdamage": { line: "Your Tower Defence towers hit harder." },
    "w3 worshipspeed": {
        line: "Your Worship charge fills faster.",
        more: ["Also while you are away. The most you can hold stays the same."],
    },
    "w3 freeworship": { line: "Starting Tower Defence costs 1 charge." },

    // World 3 › Traps
    "w3 trapping": {
        line: "Every character's traps finish sooner.",
        more: ["Also while you are away.", "The time they gained stays when you switch it off."],
    },

    // World 3 › Library
    "w3 booktime": {
        line: "A new book is ready every second.",
        more: ["Normally it starts at 4 hours, less with your bonuses, more with each book waiting."],
    },
    "w3 book": {
        line: "Books always come at your highest level.",
        more: [
            "Normally the level is random, between your lowest and your highest.",
            "Books you have keep their level when you switch it off.",
        ],
    },
    "w3 bookcap": {
        line: "Raises max levels for every character. No books needed.",
        stays: "The levels stay when you switch it off.",
        more: [
            "Max all on the Library page only does the character in play.",
            "When the book cap goes up, the levels follow.",
            "Leaves out locked talents, special talents and talents without a book. Your talent points aren't spent.",
        ],
    },

    // World 3 › Prayers, Equinox, Salt Lick
    "w3 prayer": {
        line: "Prayers have no curse and level up for free.",
        more: ["Free means no souls. You still unlock each prayer yourself."],
    },
    "w3 instantdreams": {
        line: "The dream bar is always full.",
        more: ["Pick one upgrade after another.", "What was in the bar is lost. Switched off, it starts from 0."],
    },
    "w3 saltlick": { line: "Salt Lick upgrades cost no salts." },

    // Account
    "multiply classexp": {
        line: "Faster class levels. Over 2,999 you get shadowbanned.",
    },
};

/** A cheat's words by its command, or null while its world isn't written. */
export const cheatWordsOf = (command) => CHEAT_WORDS[command] ?? null;

/**
 * What a cheat does, in the words a new player reads before they press it: the one source for every cheat row (a page's
 * cheats panel, the Cheats area, Home; components/SystemCheats.js) and for the search.
 *
 * - `line`: one short line under the cheat's name, in its command's place. It says what happens, not how much where the
 *   player sets how much (Strength.js).
 * - `stays`: a second line for lasting changes, including values the game can save while a switch is on.
 * - `more`: what else is good to know, on the cheat's details: what it costs still, what is left out, what the game does
 *   without it.
 *
 * Each word is what the hook, automation or command really does; read those before changing one. A cheat without words
 * here keeps its command under its name. The system panels and the Cheats tab both check for missing words in tests.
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
        stays: "The game can save a full set of attempts.",
        more: ["You can roll even if you've run out. Switching this off restores the old count in this session."],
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
        stays: "The game can save the restart at character 1.",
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

    // World 4 › Breeding
    "w4 eggcap": {
        line: "The incubator holds at least 13 eggs.",
        more: ["You can fill the extra slots with eggs from your inventory."],
    },
    "w4 fasteggs": { line: "The next egg is ready sooner." },
    "w4 petchance": {
        line: "Your eggs are more likely to hatch a new mob.",
        more: ["This also raises your odds when breeding Shiny mobs."],
    },
    "w4 petrng": {
        line: "Eggs roll power as if they were rarity 8.",
        more: ["This applies even to rarer eggs. Power still varies a little.", "Shiny mobs keep their usual power."],
    },
    "w4 genes": {
        line: "Raise a mob's DNA level without spending DNA.",
        more: ["The limit is still level 100 for each mob."],
    },
    "w4 petupgrades": { line: "Spend fewer dead cells and meals on upgrades." },
    "w4 fenceyard": { line: "The Fenceyard holds at least 27 mobs.", more: ["Your mob storage stays the same size."] },
    "w4 battleslots": {
        line: "Take 6 mobs into battle from the start.",
        more: ["Normally you start with 2 slots and earn the rest in the Arena."],
    },
    "w4 fastforaging": {
        line: "Your mobs gather spices faster.",
        more: ["Your team still needs enough power to forage in that territory."],
    },
    "w4 arena": {
        line: "Enter the Arena again without waiting a day.",
        stays: "The game can save an extra Arena entry.",
    },
    "w4 superpets": { line: "Your mobs hit harder and block more often." },

    // World 4 › Laboratory
    "w4 labpx": {
        line: "Lab connections reach farther.",
        more: ["Characters can link to each other, bonuses and jewels from farther away."],
    },
    "w4 mainframe": {
        line: "Boost Lab bonuses and jewel effects.",
        more: ["Some bonuses work even without a connection. Others multiply a bonus you already have."],
    },
    "w4 chipbonuses": {
        line: "Get chip bonuses even with empty slots.",
        more: ["Your equipped chips stay where they are."],
    },
    "w4 chips": {
        line: "Add copies of one chip or all of them.",
        stays: "The extra chips stay in your save.",
        more: ["Choose a chip and enter how many to add. Pick All to add that many of each chip."],
    },

    // World 4 › Cooking
    "w4 mealspeed": {
        line: "Kitchens finish each meal sooner.",
        more: ["Use Faster recipes to discover new meals sooner."],
    },
    "w4 recipespeed": {
        line: "The fire for a new recipe levels up faster.",
        more: ["A higher flame improves your odds of discovering a new meal."],
    },
    "w4 luckychef": {
        line: "Kitchens are more likely to find a new meal.",
        more: ["Your choice of spices still decides which meals are possible."],
    },
    "w4 kitchensdiscount": {
        line: "Pay less for kitchens and their upgrades.",
        more: ["New kitchens cost fewer coins. Upgrades cost fewer spices."],
    },
    "w4 meals": {
        line: "Choose which meal bonuses to boost.",
        more: ["Bonuses stay the same until you change them here. Meal levels don't change."],
    },
    "w4 platesdiscount": {
        line: "Each plate takes fewer meals to level up.",
        more: ["The highest level you can reach stays the same."],
    },
    "w4 ribbon": {
        line: "Choose a ribbon level from 1 to 25.",
        stays: "The ribbon stays in your save.",
        more: ["The ribbon goes in the first empty storage slot. You can put it on a meal later."],
    },
    "w4 spiceclaim": {
        line: "Collect spices as often as you like.",
        stays: "The game can save zero claims for today.",
        more: ["Your mobs still have to gather the spices first."],
    },

    // World 4 › Rift
    "unlock rifts": {
        line: "The current Rift task counts as complete.",
        stays: "The game can save the task as complete.",
        more: ["You still need to go through each portal yourself. This stops at the last available Rift."],
    },

    // World 5 › Sailing
    "w5 sailing": {
        line: "Boats return sooner with more loot.",
        more: [
            "Hiring captains and unlocking boat and captain slots are free. Boat upgrades cost less.",
            "Chests are more likely to contain artifacts.",
            "The chest limit stays the same unless you raise it. Setting it too high can break cloud saves.",
        ],
    },
    "w5 endercaptains": {
        line: "Only Endercaptains appear as new recruits.",
        more: [
            "You need Sailing level 50 and The Endercaptain from the Jade Emporium.",
            "Captains already on offer stay the same.",
        ],
    },

    // World 5 › Divinity
    "w5 divinity": {
        line: "Earn more Divinity points and EXP. Unlink any time.",
        stays: "The game can save an extra unlink.",
        more: [
            "Offerings are free and always succeed. You can use any meditation style at any level.",
            "Blessings and minor bonuses are stronger. Turn on All major bonuses to give them to every character.",
        ],
    },
    "unlock divinitypearl": {
        line: "Each pearl gives 40% of a skill level.",
        stays: "The EXP stays when you switch it off.",
        more: [
            "Use a Divinity Pearl on the skill you're training, even past level 50.",
            "In town the EXP goes to Smithing in World 1, Alchemy in World 2 and Construction in World 3.",
        ],
    },

    // World 5 › Gaming
    "w5 gaming": {
        line: "Sprouts grow faster. Mutation rolls always succeed.",
        stays: "Snail Mail can overwrite your saved balance.",
        more: [
            "Fertilizer, mutation upgrades, imports and Acorn Shop upgrades are free.",
            "Snail upgrades always succeed and never reset its level.",
            "Leave Snail Mail off to keep your balance. With it on, the game can save the replacement value instead.",
        ],
    },
    "w5 betternuggets": {
        line: "You're more likely to dig up a big nugget.",
        more: ["The biggest possible nugget stays the same. A roll you set with the RNG cheat takes priority."],
    },
    "w5 instantnuggets": {
        line: "See all the nuggets from one dig at once.",
        more: ["You still have to wait 6 seconds to use the shovel again."],
    },

    // World 5 › Hole
    "w5 holes": {
        line: "Villagers level faster and buildings cost less.",
        more: [
            "Buckets and fountain bars fill faster. Monuments give bigger rewards.",
            "You need less efficiency at the Motherlode, Undying Hive, Evertree and Trench.",
        ],
    },
    "w5 lantern": {
        line: "Use more than 12 Blinding Lanterns a day.",
        stays: "The game can save zero uses for today.",
        more: ["You still need a lantern for each use."],
    },
    "w5 lanternreset": {
        line: "Get all 12 lantern uses back for today.",
        stays: "This resets the count in your save.",
        more: ["You still need the lanterns."],
    },
    "w5 skillcaverns": {
        line: "Clear more than 6 cavern layers a day.",
        stays: "The game can save zero layers cleared today.",
        more: ["Normally the Motherlode, Undying Hive, Evertree and Trench share those 6 layers."],
    },
    "w5 instantjars": {
        line: "Break all opens every jar at once.",
        more: ["The flying shards and rupies disappear. You still get the rewards and see the collectibles."],
    },
    "w5 jargems": {
        line: "Add to one jar gem or all of them.",
        stays: "The new counts stay in your save.",
        more: ["Choose a gem and enter how many to add. Pick All to add that many of each gem."],
    },

    // World 6 › Farming
    "w6 farming": {
        line: "Crops grow faster and each harvest gives more.",
        more: [
            "Crops evolve more often. Once you unlock overgrowth, it's more likely too.",
            "You get extra plots, up to 36. Market upgrades cost fewer crops and Exotic Market purchases give more levels.",
        ],
    },

    // World 6 › Sneaking
    "w6 ninja": {
        line: "Ninjas act faster and get caught less often.",
        more: [
            "They recover sooner after a knockout and find items more often. Items give better stats.",
            "Jade Emporium prices drop. Ninja Knowledge prices stay the same unless you change them here.",
        ],
    },
    "w6 bettersneaking": {
        line: "Auto-collects gemstones and rolls higher gear levels.",
        stays: "Collected gems and gear levels stay in your save.",
        more: [
            "Each gem adds its normal amount to your collection, even after time away. Double Gemstones still applies.",
            "If your bag is full, a stored gemstone frees a slot. If you have none, free a slot yourself. Gear and symbols stay put.",
            "Only weapons, gloves and charms roll higher. Drop odds stay the same. Auto Trash checks the original roll.",
        ],
    },
    "w6 sneaksymbol": {
        line: "Each symbol you use raises its slot by a level.",
        more: ["You still need to find the symbol. Each slot stops at level 7."],
    },
    "w6 ninjaItem": {
        line: "Get an item from the chosen twin's floor.",
        stays: "The item stays in your ninjas' inventory.",
        more: [
            "Enter 0 for the first twin, 1 for the second and so on.",
            "For several items, put the amount after the twin. Type 0 3 to roll three items from the first twin's floor.",
            "Each item needs an empty slot in the shared inventory.",
        ],
    },

    // World 6 › Summoning
    "w6 summoning": {
        line: "Your units hit harder and cost less mana.",
        more: [
            "Your units have more health and dodge more often. Enemies have less health and deal less damage.",
            "Mana fills faster and Re-Draw is free.",
            "You can play Endless, earn essence faster and buy upgrades for less.",
        ],
    },
    "w6 endless": {
        line: "Both bases start with 1 HP in Endless.",
        more: [
            "Either side can win with one hit. Other Summoning battles can change too.",
            "To unlock Endless, switch on Summoning boosts.",
        ],
    },
    "w6 sumunit": {
        line: "Every new draw gives the unit you choose.",
        more: ["Choose a unit such as bloomy and press Run. Choose reset and press Run to draw normally again."],
    },

    // World 6 › Emperor
    "w6 emperor": {
        line: "Fight the Emperor without spending an entry.",
        stays: "The game can save the changed entry count.",
        more: [
            "Switching this off restores the old count in this session. A save made while it's on can keep the extra entries.",
            "Your Emperor tries upgrade from the Gem Shop stays the same.",
        ],
    },

    // World 7 › Spelunking
    "w7 spelunk": {
        line: "Break rocks faster and find more amber.",
        more: [
            "You have more stamina and recover it faster. You keep all your loot at the toll exit.",
            "Escape ropes, rare drops and Grand Discoveries are easier to find.",
        ],
    },
    "w7 spelunkmana": {
        line: "Using tools in a cave costs no stamina.",
    },
    "w7 spelunkdepth": {
        line: "Set the depth of the next cave layer.",
        stays: "Leaving the cave can save a new depth record.",
        more: [
            "Enter a whole number and press Run. It applies once, when you enter a cave or descend to the next layer.",
            "To cancel before then, enter 0 and press Run. Only Autostart repeats the change on each restart.",
        ],
    },

    // World 7 › Gallery
    "w7 gallery": {
        line: "Gallery and Premium Hat Rack bonuses are stronger.",
        more: ["The game also counts more level 4 podiums while this is on."],
    },

    // World 7 › Coral Reef
    "w7 reef": {
        line: "Level up your reef without spending Coral.",
        more: ["Each coral still stops at its max level."],
    },
    "w7 coralkid": {
        line: "Spend no Divinity points or Singularity Spirals.",
    },
    "w7 bigfish": {
        line: "Big Fish upgrades cost no coins.",
        more: ["You still need to unlock each upgrade."],
    },

    // World 7 › Clam Work
    "w7 clam": {
        line: "Pearls are worth more. Clam upgrades cost less.",
        more: [
            "Black pearls are worth more too. More clams appear and promotions are more likely.",
            "Scurge upgrades still cost the usual points.",
        ],
    },

    // World 7 › Zenith Market
    "w7 zenith": {
        line: "Upgrades cost less and give bigger bonuses.",
    },
    "w7 fastclusters": {
        line: "Statues turn into clusters 20 times as often.",
        more: [
            "Each cluster still takes a million statues from a single stack.",
            "The game runs at its usual pace unless your bag has an empty slot or a stack of clusters.",
        ],
    },

    // World 7 › Research
    "w7 research": {
        line: "Earn more Research EXP and get more daily rolls.",
        stays: "Extra magnifiers and their types can stay in your save.",
        more: [
            "You can roll higher numbers, earn more Insight EXP and get more Tiny Cogs each day.",
            "You keep your usual number of magnifiers unless you change it in the settings.",
        ],
    },
    fix_magnifier: {
        line: "Restore the correct mix of magnifier types.",
        stays: "The new magnifier order stays in your save.",
        more: [
            "Switch off Research boosts first.",
            "The first magnifier is plain, followed by your Optical Monocles, then your Kaleidoscopes. The rest are plain.",
        ],
    },

    // World 7 › Sushi Station
    "w7 sushi": {
        line: "Earn more Bucks and Fuel. Upgrades cost less.",
        more: [
            "You can store more Fuel and spend less per purchase.",
            "Knowledge levels come faster and you can buy upgrades at lower levels.",
        ],
    },

    // World 7 › Minehead
    "w7 minehead": {
        line: "Get more daily tries, health and damage.",
        more: ["Upgrades cost less. You get more instant reveals and better odds of a jackpot or Blue Crown."],
    },

    // World 7 › Glimbo
    "w7 glimbo": {
        line: "Glimbo asks for fewer items. Your drop rate goes up.",
    },

    // World 7 › Jelly Operator
    "w7 jelly": {
        line: "Cells hit harder and faster. Get more daily tries.",
        more: [
            "Cells level up faster and you get more Bloodcells each day.",
            "Upgrades cost fewer Bloodcells and have no Research level requirement. You still need the previous upgrade on the shelf.",
        ],
    },

    // World 7 › Menagerie
    "w7 menagerie": {
        line: "Earn Lumi faster and level up Scurge sooner.",
        more: ["Pink and Silver Jellyfish cost less. Scurge earns more EXP per kill and needs less per level."],
    },

    // Account › Cards
    "wide cardcopy": {
        line: "Give everyone this character's card presets.",
        stays: "This overwrites all their saved card presets.",
        more: ["Each character keeps their selected preset number. Someone using preset 2 equips your preset 2."],
    },
    "wide cardpassive": {
        line: "Get bonuses from unequipped cards you own.",
        more: [
            "The bonuses apply when the game recalculates card bonuses. Cards you already have equipped or passive count only once.",
        ],
    },

    // Account › Event Shop
    "unlock eventshop": {
        line: "Get the shop items without spending event points.",
        stays: "The items and their gifts stay in your save.",
        more: [
            "New unlocks can also give you 6 Star Cardifiers, Menagerie Shells and Omega Balls.",
            "If the game can't read a gift's count, that item stays locked. The other items still unlock.",
        ],
    },
    "wide eventitems": {
        line: "Monsters can drop event boxes past the daily cap.",
        stays: "The game can save zero boxes collected today.",
        more: [
            "The game sees zero boxes collected today. Drops still depend on luck.",
            "You miss the extra play for reaching 50 boxes while this is on.",
        ],
    },
    "wide eventspins": {
        line: "You can play freely, but new plays won't count.",
        stays: "The game can save 10 plays left.",
        more: [
            "The event shows 10 plays left. Switching this off restores the old count in this session.",
            "Switch it off before claiming or buying more plays. Even plays from gift codes and packs won't be added.",
        ],
    },

    // Account › Task Board
    "wide task": {
        line: "Each task stage needs zero progress.",
        more: ["You still need to claim the stages on the Task Board. Each task keeps its usual number of stages."],
    },

    // Account › Bundles
    buy: {
        line: "Get the pack's items and account bonuses.",
        stays: "The game saves the pack as received.",
        more: [
            "Make room in your inventory first. Take off your outfit before choosing a pack that equips one.",
            "Pets, pet crystals and the upfront gems are left out. Some packs still give daily gems.",
            "Restoring a pack you removed brings back its bonuses without giving its items again.",
        ],
    },
    unbuy: {
        line: "Lose the pack's bonuses and slots. Keep its items.",
        stays: "The game saves the pack as unowned.",
        more: [
            "Paid packs stay locked. The game must load your server save to check which packs you paid for.",
            "Items in lost storage slots stay saved. Restore the pack to reach them again.",
        ],
    },

    // Account › Daily Gifts
    giftcode: {
        line: "Claim a Daily Gifts code once per account.",
        stays: "The code stays marked as used.",
        more: ["Enter the code in upper or lower case. Codes used in the game count here too."],
    },
    giftbox: {
        line: "Add unopened mining boxes to Daily Gifts.",
        stays: "The boxes stay in your save until you open them.",
        more: ["Enter a whole number above 0. You can have up to 10,000 unopened boxes in total."],
    },

    // Account › Clickers
    "w1 owl": {
        line: "Earn feathers faster and spend fewer on upgrades.",
        more: ["Orion's bonuses are stronger too."],
    },
    "w2 roo": {
        line: "Catch more fish faster. Upgrades cost less.",
        more: [
            "Shiny fish and Tar Pit catches come faster too. Shiny fish give a bigger bonus.",
            "Tar Pit upgrade prices stay the same.",
        ],
    },
    "w7 bubba": {
        line: "Get more Meat Slices and pet Bubba more often.",
        more: [
            "Upgrades cost less. Petting and upgrades give more happiness, and it fades more slowly.",
            "You earn more Smoked Meat and Spare Coins. Charisma grows faster, gifts give bigger bonuses and dice roll higher.",
        ],
    },

    // Classes
    "w6 windwalker": {
        line: "Get more dust and spend less on Compass upgrades.",
        more: [
            "In Tempest Form you move faster, hit harder and fire multiple shots more often. Portals cost less dust.",
            "Weapons, rings and stones are easier to find. Once you unlock medallions, eligible monsters drop any you're missing.",
        ],
    },
    "w6 grimoire": {
        line: "Get more bones and pay less for Grimoire upgrades.",
        more: [
            "In Wraith Form you have more HP, defence and accuracy. You deal more damage and land stronger critical hits more often.",
        ],
    },
    "w6 royal": {
        line: "Stronger statues and cheaper Armory upgrades.",
        more: [
            "Royal Statue rolls have better odds. You can roll even when you're short on materials, but a roll can still spend shards or parchment.",
            "You deal more damage to rats and find more marble and parchment.",
            "Outposts need fewer kills, connect over longer distances and collect resources faster. Support units earn more EXP.",
        ],
    },
    "w6 arcane": {
        line: "Get more tachyons. Tesseract upgrades cost less.",
        more: [
            "In Arcanist Form you attack faster and hit harder. Weapons, rings and Prisma Bubbles drop more often.",
            "Statues and golden food can drop in larger stacks. The number of Arcane mobs and the time to beat them stay the same unless you change them.",
        ],
    },

    // Cheats › Combat
    "godlike ability": {
        line: "Cast skills again right away without spending mana.",
        more: ["Cast time drops to a tenth of a second."],
    },
    "godlike card": {
        line: "Multiply each card's base bonus by 100.",
        more: ["You still need to equip the card or have its passive bonus."],
    },
    "godlike crit": {
        line: "Capping crits at 100% can cost you mega crits.",
        more: ["This sets your chance to 100% even if it was higher. Mega crits use the extra chance above 100%."],
    },
    "godlike food": {
        line: "Equipped food still works without using a serving.",
        more: ["This applies when the game checks whether to consume food in combat."],
    },
    "godlike hitchance": {
        line: "Hit monsters even with low accuracy.",
        more: ["Your accuracy stat stays the same."],
    },
    "godlike hp": {
        line: "Refill your HP whenever it changes in play.",
        more: ["This also stops Kill your character from setting your HP to zero."],
    },
    "godlike intervention": {
        line: "Bring mobs back as soon as the map is clear.",
        more: ["Keep Divine Intervention active. This skips the usual delay of 2.4 seconds."],
    },
    "godlike poison": {
        line: "Bubo poison hits much more often.",
        more: [
            "Switch this on before casting. It shortens the wait between hits when the game starts the poison timer.",
        ],
    },
    "godlike reach": {
        line: "Hit enemies from farther away.",
        more: ["Your attack range is set to 666, even if it was higher."],
    },
    "godlike respawn": {
        line: "Shorten the wait for monsters to come back.",
        more: ["This changes the wait when the game sets a monster's respawn timer."],
    },
    "godlike speed": {
        line: "Set the speed stat on every weapon.",
        more: ["Enter a speed value. Changing weapons keeps the speed you chose."],
    },
    spawn: {
        line: "Summon mobs at your feet.",
        more: [
            "Pick a monster and enter how many you want. Leave Amount empty for one. Large groups can slow or freeze the game.",
        ],
    },
    "wide autoboss": {
        line: "Reload the map five seconds after a boss dies.",
        more: ["Switch this on while the boss is still alive. Leaving the boss map cancels the reload."],
    },
    "wide giant": {
        line: "Make eligible monsters spawn as giants.",
        more: [
            "This also turns off guaranteed crystal spawns while it's on. Some maps and monsters still exclude giants.",
        ],
    },
    "wide plunderous": {
        line: "Make eligible kills spawn plunderous mobs.",
        more: ["You need Pirate Flag active unless you enable this for every character."],
    },

    // Cheats › Multipliers
    "multiply afk": {
        line: "Multiply the percentage of gains you keep AFK.",
        more: ["Enter 2 to double your current AFK rate."],
    },
    "multiply carrycap": {
        line: "Fit more items in each inventory stack.",
        more: [
            "This changes how much you can carry per slot for materials, food and other stackable items. It gives no extra slots.",
        ],
    },
    "multiply classexp": {
        line: "Gain more class EXP. Level 3,000 triggers a shadowban.",
        more: [
            "The game flags your account if your class level goes above 2,999. Check your level before raising the multiplier.",
        ],
    },
    "multiply crystal": {
        line: "Multiply the chance of a crystal monster spawn.",
        more: ["The game still checks whether a crystal monster can appear."],
    },
    "multiply damage": {
        line: "Multiply the top end of your damage range.",
        more: ["Enter 2 for twice your usual maximum damage."],
    },
    "multiply drop": {
        line: "Multiply your chance to find rare loot.",
        more: ["This changes drop rarity. It doesn't multiply the size of each stack."],
    },
    "multiply efficiency": {
        line: "Multiply your efficiency when skilling.",
        more: ["This affects the efficiency stats the game uses for gathering. Skill EXP has its own multiplier."],
    },
    "multiply money": {
        line: "Multiply the coins monsters give you.",
        more: ["Coins you already have stay the same."],
    },
    "multiply printer": {
        line: "Multiply the resources your samples print.",
        more: ["This replaces the Lab and Divinity printing multipliers. It doesn't change your saved samples."],
    },
    "multiply shopstock": {
        line: "Multiply town shop quantities at the next restock.",
        stays: "The new stock lasts until bought or restocked.",
        more: ["This leaves the current stock alone. Daily reset now triggers a restock."],
    },
    "multiply skillexp": {
        line: "Multiply the EXP you earn from skilling.",
        more: ["Use Class EXP for your character's main level."],
    },

    // Cheats › Items & drops
    drop: {
        line: "Place items at your feet.",
        more: ["Choose the item and how many you want. Leave Amount empty for one."],
    },
    keychain: {
        line: "Put the same maxed stat on both bonus lines.",
        more: [
            "Choose a stat before rolling a keychain in the Flurbo Shop. Choose reset to go back to random rolls.",
            "Keychains you already own keep their stats.",
        ],
    },
    multiplestacks: {
        line: "Let auto loot fill extra stacks.",
        more: [
            "Turn on Loot straight to chest and send items to the chest. Enter the total number of stacks to allow.",
            "A new stack needs an empty slot. Enter 1 to remove the rule.",
        ],
    },
    nomore: {
        line: "Keep one item out of monster loot.",
        more: [
            "Pick the same item again to let it drop. A name from the list blocks only that item.",
            "You can also enter a pattern that matches several item codes.",
        ],
    },
    "qnty chest": {
        line: "Set the amount in the first chest slot.",
        stays: "The new amount stays in your save.",
        more: ["Put an item in that slot, then enter the total you want. Entering 0 sets the amount to 1."],
    },
    "qnty inv": {
        line: "Set the amount in the first inventory slot.",
        stays: "The new amount stays in your save.",
        more: ["Put an item in that slot, then enter the total you want. Entering 0 sets the amount to 1."],
    },
    "upstones misc": {
        line: "Mystery stones give a positive Misc bonus.",
        stays: "The roll stays on the item.",
        more: ["This picks the stat and the high roll. The stone still has to succeed."],
    },
    "upstones rng": {
        line: "Set the success chance of upgrade stones to 100%.",
        stays: "Successful upgrades stay on the item.",
        more: ["Stones still use upgrade slots unless you also turn on Upgrade stones use no slot."],
    },
    "upstones use": {
        line: "Keep the upgrade slot when you use a stone.",
        stays: "Extra upgrades stay on the item.",
        more: ["The stone itself is still used. This can leave gear with more upgrades than it normally allows."],
    },
    "w6 bestdrops": {
        line: "Get the best rolls on Tempest and Arcane gear.",
        stays: "The gear keeps the new rolls.",
        more: [
            "This applies to Tempest bows and rings and Arcane wands and rings dropped by monsters. The best roll depends on the world and drop quality.",
            "Gear you already own stays the same.",
        ],
    },
    "wide autoloot": {
        line: "Pick up loot and send items and coins to storage.",
        more: [
            "Keep auto loot enabled in the game. This skips dungeons and items you drop yourself.",
            "You can keep monster materials and Zenith drops out of the chest, or change where items and coins go.",
        ],
    },
    "wide dungeonx20": {
        line: "Start a boosted dungeon run even when playing solo.",
        stays: "A run can spend up to 20 passes.",
        more: [
            "This boosts credits, Flurbos and keychain fragments outside Happy Hour too. Your weekly bonus run stays available.",
            "Turn on No passes needed to keep your passes. If you have none, you get one.",
        ],
    },
    "wide fastballoons": {
        line: "Hold an EXP balloon to use up to 50 at a time.",
        stays: "The balloons are spent and you keep the EXP.",
        more: ["This only speeds up balloons. EXP pearls and gift boxes still open one at a time."],
    },
    "wide perfectobols": {
        line: "Reroll equipped, family and stored obols.",
        stays: "This replaces the old rolls across your account.",
        more: [
            "Each character's obols use their class. Family and stored obols use the current character's class and roll again when you switch characters.",
        ],
    },

    // Cheats › Costs & limits
    daily: {
        line: "Trigger the shop restock early.",
        stays: "The game can save the new stock and reset time.",
        more: ["This sets the shop timer to one second. The game handles the daily reset when the timer runs out."],
    },
    "unlock obolfrag": {
        line: "Spend obol fragments without losing them.",
        stays: "At zero, the game can save 9,001 fragments.",
        more: ["Your total can still go up."],
    },
    "unlock revive": {
        line: "Keep ten instant revives available.",
        stays: "The game can save the count as 10.",
        more: ["This also blocks changes to your usual count while it's on."],
    },
    "unlock silvpen": {
        line: "Spend Silver Pens without using them up.",
        stays: "At zero, the game can save one Silver Pen.",
        more: ["You can still earn more. If you have none, the game lets you use one."],
    },
    "unlock teleports": {
        line: "Teleport without spending a World Teleport.",
        stays: "At zero, the game can save one World Teleport.",
        more: [
            "You can use one even at zero. Switch this off before collecting more, since the total can't go up either.",
        ],
    },
    "unlock tickets": {
        line: "Enter the Colosseum without spending tickets.",
        stays: "At zero, the game can save one ticket.",
        more: ["You can still earn tickets. At zero the game shows one, so you may need more for a higher entry cost."],
    },
    "wide candy": {
        line: "Use Time Candy in places like the Lab and Kitchen.",
        more: ["Gains come from your current map. You still need to stand still and have an AFK activity."],
    },
    "wide candytime": {
        line: "Set how many minutes a 1-hour candy gives.",
        more: [
            "Enter 60 for an hour. The game treats 1, 2 and 3 as special candy rolls. Other candy types keep their usual times.",
        ],
    },
    "wide dartshop": { line: "Buy Dart Shop upgrades without spending points." },
    "wide gembuylimit": {
        line: "Raise the purchase limit on Gem Shop items.",
        stays: "Extra purchases stay in your save.",
        more: [
            "Enter the total number of purchases to allow. Higher limits stay as they are. Switch this off before fixing overbuys.",
        ],
    },
    "wide gems": {
        line: "Keep your gem count fixed, even when earning gems.",
        more: ["Switch this off before claiming gems. The game still checks whether you can afford a purchase."],
    },
    "wide guild": {
        line: "Guild tasks need zero progress.",
        more: ["You still need to claim the tasks. Guild upgrades keep their usual cost."],
    },
    "wide guildpoints": {
        line: "Send points to your current guild.",
        stays: "Sent points can't be taken back here.",
        more: [
            "The guild accepts up to 1,200 points per player each week. Entering 0 sends 1,200. The game doesn't report how many it accepted.",
        ],
    },
    "wide hoopshop": { line: "Buy Hoop Shop upgrades without spending points." },
    "wide mtx": {
        line: "Buy Gem Shop items without spending gems.",
        more: ["This also covers the Killroy Airhorn and extra event plays. Purchase limits still apply."],
    },
    "wide quest": {
        line: "Turn in quests without the requested items.",
        more: ["Talk to the quest giver to finish the quest. This doesn't mark quests complete on its own."],
    },
    "wide storagecap": {
        line: "Let chest stacks grow past the usual limit.",
        stays: "The game can save oversized stacks.",
        more: [
            "This pauses automatic Atom Collider conversion and stack condensing. They can resume when you switch it off.",
        ],
    },

    // Cheats › Unlocks
    "unlock achievements": {
        line: "Give every listed achievement its required progress.",
        stays: "Unlocked achievements stay on your account.",
    },
    "unlock bg": { line: "Make every listed background available.", stays: "The backgrounds stay unlocked." },
    "unlock portals": {
        line: "Clear the kill requirements for every portal.",
        stays: "The new kill counts stay on this character.",
        more: ["Portals you've already opened keep any extra kills. Other entry requirements can still apply."],
    },
    "unlock presets": { line: "Switch talent presets away from town." },
    "unlock questsall": {
        line: "Mark this character's tracked quests complete.",
        stays: "This overwrites their completion status.",
        more: ["The game skips the normal turn-in. This command gives no quest rewards."],
    },
    "unlock quickref": {
        line: "Use Quick Ref menus as if you were there.",
        more: ["This lets you use controls the game normally disables when you open a menu through Quick Ref."],
    },

    // Cheats › Minigames
    minigame: {
        line: "Keep one daily play available.",
        stays: "The game can save just one play left.",
        more: ["This affects the daily play counter. Each game's own cheat has a separate switch."],
    },
    "minigame card": {
        line: "Refill your lives in the event card game.",
        more: ["You get two lives back each turn until the game deals the 35th card."],
    },
    "minigame catching": {
        line: "Hold the fly and hoops in fixed positions.",
        more: ["Keep tapping to play. The fly and the gaps stay at the same heights."],
    },
    "minigame choppin": {
        line: "Make every tap land in gold at high speed.",
        more: ["The gold zone fills the bar. Score a point to earn the high-speed Choppin achievement."],
    },
    "minigame darts": {
        line: "Move the dart to the bullseye in flight.",
        more: ["Throw the dart as usual. The aim changes once it's in the air."],
    },
    "minigame fishing": {
        line: "Move the best available fish under your bobber.",
        more: ["Bombs are always skipped. Switch off Skip the whale to catch the megalodon."],
    },
    "minigame goldrush": {
        line: "Speed up the coins as they fall into buckets.",
        more: ["One coin at a time jumps to the end of its fall. The game still decides which bucket pays out."],
    },
    "minigame hoops": { line: "Keep the hoop still and line up the ball.", more: ["You still take each shot."] },
    "minigame instawheel": {
        line: "Finish each spin immediately with the usual odds.",
        more: ["Use Wheel lands on the bonus as well to change where the wheel stops."],
    },
    "minigame log": {
        line: "Safe log cards turn green. Bad cards turn red.",
        more: ["Pick a green card to gain Gaming time and advance to the next round."],
    },
    "minigame minehead": {
        line: "Make hidden mines look faint.",
        more: ["The safe tiles keep their usual brightness. You still choose which tiles to open."],
    },
    "minigame mining": { line: "A miss no longer ends your mining run." },
    "minigame poing": {
        line: "Move the computer's paddle off the screen.",
        more: ["You still control your own paddle."],
    },
    "minigame scratch": {
        line: "Reveal the whole card and shorten the waits.",
        more: ["Change Card speed to adjust the wait before and after each card."],
    },
    "minigame valentine": {
        line: "Mark the bad chocolates in green.",
        more: ["Avoid the green squares. Picking one can cost you a life."],
    },
    "minigame wheel": {
        line: "Aim for the bonus round and then the jackpot.",
        more: ["A spin already heading for the jackpot stays on course. Use Instant wheel spins to skip the wait."],
    },
    "minigame wisdom": {
        line: "Show the cards and keep instant matches available.",
        more: ["Matched pairs turn green. You still need a turn to play the monument."],
    },

    // Cheats › Display
    "wide bigmodel": {
        line: "Set how big players look when they appear.",
        more: [
            "Enter a percentage. At 100 players appear at their base size. At 200 they appear twice as big.",
            "Change maps to see the new size on players already on screen.",
        ],
    },
    "wide hidenames": {
        line: "Hide the name tags under players on the map.",
        more: ["This hides your own tag too. Other players can still see your name."],
    },
    "wide noanim": {
        line: "Players and monsters freeze in one pose.",
        more: ["They still move and fight. Effects with their own timers can still animate."],
    },
    "wide nodmg": {
        line: "Hide the numbers that pop up when a hit lands.",
        more: ["Hits still deal the same damage."],
    },
    "wide nogamingpop": {
        line: "Hide popups for bits, nuggets, acorns and cactus.",
        more: [
            "The game still records your best nugget.",
            "Poing, level badges, crowns and the number by your cursor stay visible.",
        ],
    },

    // Cheats › Tools
    cogs: {
        line: "Rearrange your board for one Construction goal.",
        stays: "The new layout stays on your board.",
        more: [
            "Switch off Cogs automation first. Enter build for build rate, flaggy for flag rate or exp for Construction EXP.",
            "Enter undo to put the last arrangement back.",
        ],
    },
    giftmissed: {
        line: "Claim earlier days you missed this week.",
        stays: "The days stay claimed and you keep their gifts.",
        more: ["You get each missed day's box and plushie gains. Every third claim gives two boxes."],
    },
    noob: {
        line: "Set your current character's HP to zero.",
        more: ["Switch off Never lose HP first. The game handles the death as usual."],
    },
    update: {
        line: "Check for a newer version of the injector.",
        more: [
            "The menu checks on startup. The game bar pin opens this button on Home.",
            "Run only checks. In the packaged app, choose Accept to install a new release or Deny to skip it.",
            "Installing closes the injector and the game. Restart the injector manually afterward.",
        ],
    },
    "wide autoparty": {
        line: "Count nearby players in your party list.",
        more: ["Start a party first. This fills the local list up to ten players without sending invitations."],
    },

    // Cheats › Dangerous
    bulk: {
        line: "Place every eligible item of one type at your feet.",
        more: [
            "Amount applies to each item. Leave it empty for one of each. Too many items at once can freeze the game.",
        ],
    },
    class: {
        line: "Switch paths without changing your talents.",
        stays: "The new class stays on this character.",
        more: ["Only the class changes. Your talents and equipment can stop matching it."],
    },
    cloudz: {
        line: "Pause the automatic cloud save timer.",
        more: ["Run this again to resume. Unsaved progress can be lost when you leave. This doesn't undo changes."],
    },
    equipall: {
        line: "Ignore gear requirements from level 1.",
        stays: "The game can save gear you normally can't wear.",
        more: [
            "Any class can equip the gear. Take it off before switching back if you don't meet the usual requirements.",
        ],
    },
    fix_save: {
        line: "Copy one game attribute into temporary memory.",
        more: [
            "Enter the exact attribute name. A new copy replaces the previous one. Closing the game loses the copy.",
        ],
    },
    fix_write: {
        line: "Replace a game attribute with the copy in memory.",
        stays: "The game can save the replacement.",
        more: [
            "Use the same attribute name you copied. The command doesn't check that the names match. A mismatched copy can break your save.",
        ],
    },
    lvl: {
        line: "Set a level or a whole group of levels at once.",
        stays: "Overwrites levels. Setting shrines clears their hours.",
        more: [
            "Choosing all shrine levels sets every shrine to the new level and clears all hours toward the next level.",
            "Class and skill levels keep their EXP. Some choices change every stamp, statue or talent at once.",
            "A class level above 2,999 triggers a shadowban.",
        ],
    },
    "wide perfectequipped": {
        line: "Reroll worn gear and top up equipped food.",
        stays: "This permanently replaces the old gear rolls.",
        more: ["This uses your current character's class and raises smaller food stacks to carrying capacity."],
    },
    "wipe chest": {
        line: "Remove every item from shared storage.",
        stays: "The items are deleted for every character.",
        more: ["This includes every chest slot. The game may crash and need a restart."],
    },
    "wipe chestslot": {
        line: "Delete a stack. The first slot is 0.",
        stays: "The whole stack is deleted for every character.",
        more: ["Count from 0 for the first slot, 1 for the second and so on. The game may need a restart."],
    },
    "wipe chips": {
        line: "Clear your stock of Lab chips.",
        stays: "Stored chip counts are reset to zero.",
        more: ["Chips already equipped on characters stay in place."],
    },
    "wipe cogs": {
        line: "Delete spare cogs from cog storage.",
        stays: "Their stats are deleted too.",
        more: ["Cogs on the board and player pieces stay where they are."],
    },
    "wipe exalted": {
        line: "Remove Exalted status from all stamps.",
        stays: "The stamps lose their Exalted bonuses.",
        more: ["Stamp levels stay the same."],
    },
    "wipe exp": {
        line: "Clear progress toward the next level.",
        stays: "The cleared EXP is lost. Levels stay the same.",
        more: [
            "Enter a skill name, class for class EXP or all for every skill with positive EXP. Choosing all leaves class EXP alone.",
        ],
    },
    "wipe forge": {
        line: "Empty every slot in the forge.",
        stays: "The items and their quantities are lost.",
        more: ["The game may need a restart."],
    },
    "wipe inv": {
        line: "Empty this character's entire inventory.",
        stays: "Locked items are deleted too.",
        more: ["Use Wipe unlocked inventory slots to keep locked items."],
    },
    "wipe invlocked": {
        line: "Delete every stack in an unlocked slot.",
        stays: "Only locked inventory items are kept.",
        more: ["This affects the current character's inventory. Your chest stays the same."],
    },
    "wipe invslot": {
        line: "Delete a stack. The first slot is 0.",
        stays: "Even a locked stack is deleted.",
        more: ["Count from 0 for the first slot, 1 for the second and so on. The game may need a restart."],
    },
    "wipe jargems": { line: "Remove all jar gems in the Hole.", stays: "Every jar gem count is reset to zero." },
    "wipe legends": { line: "Clear all Legend Talent levels.", stays: "Every Legend Talent is reset to zero." },
    "wipe overpurchases": {
        line: "Lower Gem Shop purchase counts to their limits.",
        stays: "Excess purchases are lost without a refund.",
        more: ["Switch off Gem shop buy limit first so the game sees the normal limits."],
    },
    "wipe prisma": {
        line: "Remove Prisma from all Alchemy bubbles.",
        stays: "You get 10 fragments back per Prisma bubble.",
        more: ["Bubble levels stay the same."],
    },
    "wipe ribbon": {
        line: "Clear all the ribbons in storage.",
        stays: "The stored ribbons are lost.",
        more: ["Ribbons already on meals stay in place."],
    },
    "wipe sumdoubler": { line: "Remove all Summoning doublers.", stays: "Every assigned doubler is cleared." },
};

/** A cheat's words by its command, or null for a row that shows the command instead. */
export const cheatWordsOf = (command) => CHEAT_WORDS[command] ?? null;

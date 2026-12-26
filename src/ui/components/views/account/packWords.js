/**
 * What each pack gives besides its items, in words. The game has it only in its pictures and its formulas, so it is
 * read off every banner and checked against the game's code (version 146); where the two differ, only what is sure is
 * said. What an item gives comes from the game itself (the catalog's `bonuses`).
 *
 * `always`: bonuses the account has for as long as the pack is marked as received. `also`: what the game adds once.
 * `pet`: the pet on its picture, and what that pet would give: like gems, pets come from the game's server, so buying it
 * here brings none.
 * ponytail: read by hand; game-assumptions.mjs compares which packs have a bonus of their own, and the counts, with each
 * game version. A pack that isn't here says its bonuses aren't known yet.
 */
/** What the game marks as received along with a starter pack; the slots of its own are only the rest of its banner's. */
const AUTO_LOOT_PACK = "Auto Loot Pack: Auto Loot, +5 inventory and +8 storage slots";
const DAILY_GEMS = (days) => `350 gems a day for ${days} days`;

export const packWords = {
    bun_a: {},
    bun_b: {},
    bun_c: { always: ["+16 storage slots"], also: [DAILY_GEMS(4)], pet: ["Sheep"] },
    bun_d: {},
    bun_e: {},
    bun_f: {},
    bun_g: { also: ["20 dungeon passes", "250 arcade balls"] },
    bun_h: {},
    bun_i: { always: ["Auto Loot", "+5 inventory slots", "+8 storage slots"] },
    bun_j: {},
    bun_k: {},
    bun_l: {},
    bun_m: { also: [DAILY_GEMS(11)] },
    bun_n: {},
    bun_o: {},
    bun_p: { always: ["+30% island bottles", "1.20x Drop Rate"] },
    bun_q: { always: ["+50% Equinox bar fill rate", "1.20x Class EXP"] },
    bun_r: {},
    bun_s: { always: ["Free bubble, meal and stamp levels every day"] },
    bun_t: {},
    bun_u: { always: ["+30% AFK gains", "1.50x villager EXP"] },
    bun_v: { always: ["+200% Drop Rate", "Unlocks the Ribbon Shelf", "+5 ribbons every day"] },
    bun_w: {},
    // Its banner says nothing of the tachyons; the game's formula for them does.
    bun_x: { always: ["1.20x tachyons"], also: ["20 Prisma Bubbles"] },
    // 2.50x on its banner, 3.50x in the game's formula.
    bun_y: { always: ["At least 2.50x coins from mobs"], also: ["12 event plays"] },
    bun_z: {},
    bon_a: { always: ["+20 storage slots", "1.50x damage"], pet: ["Ram", "use storage from anywhere"] },
    bon_c: { also: ["15 event plays"], pet: ["Cool Bird", "4x coins from mobs"] },
    bon_d: { also: ["15 event plays"], pet: ["Axolotl", "+50% AFK gains"] },
    bon_e: { also: ["15 event plays"], pet: ["Mallay", "1.30x Drop Rate"] },
    bon_f: { always: ["+8 inventory slots", "+32 filter slots"], pet: ["Reindeer", "2x Gold Ball shop bonuses"] },
    bon_g: { also: ["15 event plays", "10 Prisma Bubbles"] },
    bon_h: { pet: ["Squirrel", "1.50x extra kills"] },
    bon_i: { pet: ["Whale", "2x Class EXP and 2x Skill EXP"] },
    bon_j: { pet: ["Pig", "2x friend bonuses and +2 friend bonus slots"] },
    bon_k: {
        always: ["2x statue drops", "2x golden food drops"],
        also: ["20 event plays"],
        pet: ["Nacho", "2x damage and 2x Class EXP"],
    },
    bon_l: { also: ["25 event plays"], pet: ["Bubba", "+30% Gallery multi"] },
    bon_m: { also: ["15 event plays"], pet: ["Bunny", "3x Class EXP"] },
    bon_n: { also: ["15 event plays"], pet: ["Hedgehog", "+200% Gold Balls from the Arcade"] },
    bon_o: { also: ["15 event plays"], pet: ["Panda", "2x refinery salts"] },
    bon_p: {
        always: ["75% cheaper masterclass upgrades"],
        also: ["20 event plays"],
        pet: ["Santa", "3x bonuses from Orion, Poppy and Bubba"],
    },
    bon_r: { pet: ["Glimbo", "1.60x extra kills and 2x artifact chance"] },
    bon_s: { pet: ["Mine", "20x Spelunk POW and 2x mines per hour"] },
    bon_t: {
        always: ["+5 plays in every event"],
        also: ["25 event plays"],
        pet: ["Vanillie", "+2,500% golden food bonuses"],
    },
    bon_u: {
        always: ["+10 max levels in the Upgrade Vault"],
        also: ["10 event plays"],
        pet: ["Potluck", "2.50x coins from mobs"],
    },
    bon_v: { always: ["2x Sushi Station fuel", "2x Sushi Station bucks"], pet: ["Eggroll", "3x Class EXP"] },
    ban_a: {
        always: ["Daily ribbons are 1 rank higher"],
        also: ["15 event plays"],
        pet: ["Wicker", "1.25x meal bonuses and 5x cheaper meals"],
    },
    ban_b: { also: ["20 event plays"], pet: [""] },
    ban_c: { also: ["25 event plays"], pet: [""] },
    ban_d: { pet: ["Spooky", "3x Cook Mastery EXP and +5 Cook Mastery points"] },
    ban_e: {
        always: ["+150 levels for all Monument bonuses every day"],
        pet: ["Glunko", "1.50x damage, 1.40x EXP, 1.30x Drop Rate and 1.20x extra kills"],
    },
    ban_f: { always: ["+5 ribbons every day"], also: ["20 event plays"], pet: ["Boar", "+15% Hat Rack bonus multi"] },
    ban_g: { pet: ["Armadillo", "+100% crystal monster chance"] },
    ban_h: { pet: ["Crab"] },
    ban_i: { always: ["+50% Summoning winner bonuses"], also: ["15 event plays"], pet: ["Rice", "4x Summoning EXP"] },
    ban_j: {
        always: [
            "2x currency in Sushi Station, Minehead and Jelly Operator",
            "1 more slot to unlock in Jelly Operator",
        ],
        pet: ["Jelly", "10x farming sticker chance"],
    },
    ban_k: {
        always: ["2x Lumi per hour", "+3 Menagerie missions", "+5 Research points"],
        also: ["25 Cosmic Balls", "10 Omega Balls"],
        pet: ["Grub", "1.25x damage"],
    },
    ban_l: {
        always: ["3x Lumi per hour", "+3 doublers each in Minehead, Sushi Station and Jelly Operator"],
        also: ["10 Omega Balls"],
        pet: ["Ogre"],
    },
    ban_m: {
        always: ["3x Lumi per hour", "+4 Palette black stars", "+1 Gallery showcase", "+1 Research shape"],
        pet: ["Magni", "25x sailing loot and 5x artifact chance"],
    },
    ban_n: { also: ["20 event plays"], pet: ["", "+30% Lumi per hour"] },
    ban_o: { always: ["+3 golden vines"], pet: ["Catherine", "+10% Cape Vine bonus multi"] },
    ban_p: { also: ["20 gift boxes"] },
    ban_q: { also: ["5 gift boxes"], pet: ["", "2x Ore Muncher EXP"] },
    ban_r: { also: ["20 event plays", "6 Omega Balls"] },
    bon_w: { always: ["More carry cap"], also: [AUTO_LOOT_PACK], pet: ["Baby Troll"] },
    bon_x: {
        always: ["+15 inventory slots", "+22 storage slots", "More carry cap"],
        also: [AUTO_LOOT_PACK],
        pet: ["Balloonfish"],
    },
    bon_y: {
        always: ["+19 inventory slots", "+27 storage slots", "More carry cap"],
        also: [AUTO_LOOT_PACK],
        pet: ["Bubba"],
    },
};

export const NOT_GIVEN = "Not given";
export const ONCE = "Also";

/** The packs whose picture has no pet crystals: the first ones, and Equinox Dreamer. */
const isWithoutCrystals = (code) => /^bun_[a-nq]$/.test(code);

/**
 * What a pack gives besides its items, [label, lines] for each part, and what of it doesn't come. Null for one that isn't
 * in the list (a pack from a newer game).
 */
export const givesOf = (code) => {
    const pack = packWords[code];
    if (!pack) return null;
    const [pet, petGives] = pack.pet ?? [];
    const missing = [
        pack.also?.some((line) => / gems /.test(line)) ? "The rest of its gems" : "Gems",
        !isWithoutCrystals(code) && "pet crystals",
        pack.pet && `${pet ? `the ${pet} pet` : "its pet"}${petGives ? ` (${petGives})` : ""}`,
    ].filter(Boolean);
    return [
        ["Always on", pack.always ?? []],
        [ONCE, pack.also ?? []],
        [
            NOT_GIVEN,
            [missing.length > 1 ? `${missing.slice(0, -1).join(", ")} and ${missing[missing.length - 1]}` : missing[0]],
        ],
    ].filter(([, lines]) => lines.length);
};

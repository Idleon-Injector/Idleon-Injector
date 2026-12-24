/**
 * What a loadout does to the character in play's stats (the Wardrobe page's "Compared with what's worn"): each stat the
 * game works out for skilling, fighting and the masterclasses, read as worn and again with the loadout on, plus the
 * resources and EXP an hour of what the character is doing now would bring, by the game's own AFK math.
 */
import { events, gga } from "../../core/globals.js";

const skill = (name) => () => events(12)._customBlock_SkillStats(name);
const spelunk = (name) => () => events(579)._customBlock_Spelunk(name, 0, 0);
const arcane = (name) => () => events(579)._customBlock_ArcaneType(name, 0, 0);
const afkRate = () => events(124)._customBlock_AFKgainrates("Fighting");
const compass = (name, arg = 0) => events(579)._customBlock_Windwalker(name, arg, 0);

/** [group (the picker's, wardrobeGroup), label, read, classes it applies to (all when absent), unit (after the value)] */
const STATS = [
    ["Skilling", "Mining efficiency", skill("MiningEfficiency")],
    ["Skilling", "Mining EXP", skill("MiningEXPmulti")],
    ["Skilling", "Chopping efficiency", skill("ChoppinEfficiency")],
    ["Skilling", "Chopping EXP", skill("ChoppinEXPmulti")],
    ["Skilling", "Fishing efficiency", skill("FishingEfficiency")],
    ["Skilling", "Fishing EXP", skill("FishingEXPmulti")],
    ["Skilling", "Catching efficiency", skill("CatchingEfficiency")],
    ["Skilling", "Catching EXP", skill("CatchingEXPmulti")],
    ["Skilling", "Trapping efficiency", skill("TrappingEfficiency")],
    ["Skilling", "Trapping EXP", skill("TrappingEXPmulti")],
    ["Skilling", "Laboratory efficiency", skill("LaboratoryEfficiency")],
    ["Skilling", "Laboratory EXP", skill("LaboratoryEXPmulti")],
    ["Skilling", "Cooking efficiency", skill("CookingEfficiency")],
    ["Skilling", "Spelunking efficiency", spelunk("SpelunkingEfficiency")],
    ["Skilling", "Spelunking EXP", spelunk("SpelunkingExpMulti")],
    ["Combat & farming", "Damage", () => events(12)._customBlock_DamageDealed("Max")],
    // Kills counted for each mob killed: what portals and mushroom kills go by, playing and away.
    ["Combat & farming", "Multikill", () => events(12)._customBlock_ArbitraryCode("KillPerKill")],
    ["Combat & farming", "Class EXP", () => events(12)._customBlock_ExpMulti(0)],
    // Away, the game takes its fighting AFK rate of both: what the loadouts for being away are built for.
    ["Combat & farming", "AFK kills", () => events(12)._customBlock_ArbitraryCode("KillPerKill") * afkRate()],
    ["Combat & farming", "AFK class EXP", () => events(12)._customBlock_ExpMulti(0) * afkRate()],
    ["Combat & farming", "Drop rate", () => events(12)._customBlock_TotalStats("Drop_Rarity")],
    ["Combat & farming", "Coins from monsters", () => events(12)._customBlock_ArbitraryCode("MonsterCash")],
    [
        "Combat & farming",
        "Crystal mob chance",
        // As the game rolls and shows it: a percentage, never over its cap.
        () =>
            100 *
            Math.min(
                events(12)._customBlock_ArbitraryCode("CrystalSpawnCAP"),
                events(12)._customBlock_ArbitraryCode("CrystalSpawn")
            ),
        null,
        "%",
    ],
    ["Masterclass", "Arcane damage", arcane("Arcane_DMG"), [40]],
    ["Masterclass", "Tachyons", arcane("ExtraTachyon"), [40]],
    [
        "Masterclass",
        "Tempest damage on weak mobs",
        () => {
            const element = Number(compass("CurrentEffect"));
            const bonus = element < 0 ? 0 : Number(compass("EffectAmount", element));
            return Number(compass("Compass_DMG")) * (1 + bonus / 100);
        },
        [29],
    ],
    ["Masterclass", "Dust", () => compass("ExtraDust"), [29]],
];

// The game's AFK kinds and what an hour of each brings (its AFKgains, an hour at a time).
const ACTIVITIES = {
    MINING: ["Mining", "ore"],
    CHOPPIN: ["Choppin", "logs"],
    FISHING: ["Fishing", "fish"],
    CATCHING: ["Catching", "bugs"],
    SPELUNKING: ["Spelunking", "ore"],
    FIGHTING: ["Fighting", "kills"],
};
const EXP_NAMES = {
    Mining: "Mining EXP",
    Choppin: "Chopping EXP",
    Fishing: "Fishing EXP",
    Catching: "Catching EXP",
    Spelunking: "Spelunking EXP",
    Fighting: "Class EXP",
};

const number = (read) => {
    try {
        const value = Number(read());
        return Number.isFinite(value) ? value : null;
    } catch {
        return null;
    }
};

/** The AFK target of the character in play, as the game names it, and its kind; null when it isn't one of ACTIVITIES. */
export function wardrobeActivity() {
    const definition = gga.MonsterDefinitionsGET?.h?.[gga.AFKtarget]?.h;
    const activity = ACTIVITIES[definition?.AFKtype];
    if (!activity) return null;
    const [kind, unit] = activity;
    return { kind, unit, target: String(definition.Name ?? gga.AFKtarget).replace(/_/g, " "), definition };
}

/** Resources (or kills) and EXP an hour of the AFK activity brings, by the game's AFKgains, food time aside. */
function perHour(activity) {
    if (!activity) return null;
    const { kind, definition } = activity;
    // Fighting kills only while the character survives: the game's AFK screen takes its survivability share off.
    const actions = number(
        () =>
            events(124)._customBlock_HourlyKillRate(kind) *
            events(124)._customBlock_AFKgainrates(kind) *
            (kind === "Fighting" ? events(124)._customBlock_HourlyKillRate("SurvivabilityPCT") / 100 : 1)
    );
    if (actions === null) return null;
    let items;
    if (kind === "Fighting") items = number(() => actions * events(12)._customBlock_ArbitraryCode("KillPerKill"));
    else if (kind === "Spelunking")
        items = number(
            () =>
                actions *
                (1 + spelunk("SpelunkingMultiOre")() / 100) *
                events(579)._customBlock_Spelunk("SpelunkingOreValue", 0, 0)
        );
    else
        items = number(
            () =>
                actions *
                (1 + events(12)._customBlock_SkillStats(`${kind}MultiOre`) / 100) *
                events(12)._customBlock_SkillStats(`${kind}OreValue`)
        );
    const exp = number(
        () => actions * Number(definition.ExpGiven) * events(12)._customBlock_ExpMulti(definition.ExpType)
    );
    return { items, exp };
}

/** The one stat called `label`, read now: what a predefined loadout is for (its `main`). */
export const readComparedStat = (label) => number(STATS.find(([, name]) => name === label)[2]);
export const comparedUnit = (label) => STATS.find(([, name]) => name === label)[4];

/** Every stat this character's class has, read now. */
export function readComparedStats() {
    const characterClass = Number(gga.CharacterClass);
    const activity = wardrobeActivity();
    return {
        stats: STATS.filter(([, , , classes]) => !classes || classes.includes(characterClass)).map(
            ([group, label, read, , unit]) => ({ group, label, value: number(read), ...(unit ? { unit } : {}) })
        ),
        hour: perHour(activity),
    };
}

/** The two readings side by side: each stat with its value as worn and with the loadout on, and the hour's gains. */
export function compareReadings(before, after, activity) {
    const stats = before.stats.map((stat, index) => ({
        group: stat.group,
        label: stat.label,
        ...(stat.unit ? { unit: stat.unit } : {}),
        before: stat.value,
        after: after.stats[index]?.value ?? null,
    }));
    const hour =
        activity && before.hour && after.hour
            ? {
                  activity: `${activity.kind === "Fighting" ? "Fighting" : EXP_NAMES[activity.kind].replace(" EXP", "")} ${activity.target}`,
                  rows: [
                      {
                          label: `${activity.unit[0].toUpperCase()}${activity.unit.slice(1)} an hour`,
                          before: before.hour.items,
                          after: after.hour.items,
                      },
                      { label: `${EXP_NAMES[activity.kind]} an hour`, before: before.hour.exp, after: after.hour.exp },
                  ],
              }
            : null;
    return { stats, hour };
}

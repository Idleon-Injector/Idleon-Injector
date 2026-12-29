/**
 * The game's cached totals, by the values they are built from: the game counts one again once it is gone. A write, a
 * page's or an Undo's, takes the ones of its values along and the injector clears them after it (api.js), so a page
 * whose connection went leaves no old total behind. ponytail: one row per total; add a row with each new one.
 */
const CACHES = [
    [/^Bubba\[[12]\](\[|$)/, "DNSM.h.Bubba_LVzAll"],
    [/^Research\[16\](\[|$)/, "DNSM.h.CellLV_tot"],
    [/^Research\[17\](\[[89]\])?$/, "DNSM.h.JellySlotz"],
    [/^Spelunk\[49\](\[|$)/, "DNSM.h.PaletteBonz"],
    [/^OptionsListAccount\[319\]$|^Summon\[1\](\[|$)/, "DNSM.h.SummWinBonus"],
    [/^Grimoire(\[|$)/, "DNSM.h.GrimoireTotLV"],
    [/^MapBon(\[|$)/, "DNSM.h.ArcMultBon"],
    [/^OptionsListAccount\[670\]$/, "DNSM.h.CelSkl_T"],
    [/^RoyalG\[2\](\[|$)/, "DNSM.h.rArmoryTotLV"],
    // A Royal Guardian's units per map, and its support camps.
    [/^Royal(G|Maps)(\[|$)/, "DNSM.h.TotUnitzAllMapz"],
    [/^RoyalMaps(\[|$)/, "DNSM.h.RG_suppo"],
    [/^PrayersActive(\[|$)/, "DNSM.h.PrayNonEq"],
    // The Gold charms in the ninjas' inventory, with their slots' symbol levels.
    [/^Ninja\[[6-9]\d\]|^Spelunk\[14\](\[(2[4-9]|[3-6]\d)\])?$/, "DNSM.h.NJbonusPerms"],
    // What each ninja's two charms give, with their slots' symbol levels.
    ...Array.from({ length: 12 }, (_, n) => [
        new RegExp(`^Spelunk\\[14\\](\\[(${2 * n}|${2 * n + 1})\\])?$`),
        `DNSM.h.NJbonusMap${n}`,
    ]),
    // Stuff2("ResFund_BonTOT") counts the bonuses again when this is gone.
    [/^ResFund(\[|$)/, "DNSM.h.ResFund_TOT"],
];

/** The cached totals built from the values at `paths`. */
export const cachesOf = (paths) =>
    CACHES.filter(([pattern]) => paths.some((path) => pattern.test(path))).map(([, cache]) => cache);

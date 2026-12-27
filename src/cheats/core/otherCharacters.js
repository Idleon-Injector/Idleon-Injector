/**
 * Changes to characters not in play, for the game's cloud save. The game saves the character in play whole, and of the
 * others only what they carry, wear and own. Their levels, anvil, post office, quests and the rest changed here (a menu
 * page, a restored backup) would be in the local save alone, and gone when the game loads the cloud's at its next start,
 * unless each of them was played first. So the save the game is about to send gets those too, by the game's own entries.
 */
import { firebase, gameContext, gga } from "./globals.js";

const number = (value) => Number(value) || 0;
const above0 = (list, before) => {
    const map = new gameContext["haxe.ds.StringMap"]();
    // A level that was above 0 in the cloud and isn't any more is sent as 0, as the game does.
    for (const index of Object.keys(before?.h ?? {})) if (!(list[index] > 0)) map.h[index] = 0;
    list.forEach((level, index) => level > 0 && (map.h[index] = level));
    return map;
};
const plain = (method, entry) => (i, value) => firebase[method](`${entry}_${i}`, value);

/**
 * Each field of a character's record (PlayerDATABASE.h.<name>.h) the game saves for the character in play only: how its
 * _customBlock_CloudSAVE saves it, and _customEvent_LoadAllData reads it back.
 * ponytail: from game version 146; a field an update adds isn't sent until it is added here. The talent levels of the
 * preset not in use (SLpre) are left out: the game reads them only when the character starts to play.
 */
const SAVE = {
    AFKtarget: (i, value) => firebase.addSaveEntryString(`AFKtarget_${i}`, String(value)),
    AnvilPA: plain("addSaveEntryList", "AnvilPA"),
    AnvilPAselect: plain("addSaveEntryList", "AnvilPAselect"),
    AnvilPAstats: plain("addSaveEntryList", "AnvilPAstats"),
    AttackLoadout: plain("addSaveEntryJsonList", "AttackLoadout"),
    BuffsActive: plain("addSaveEntryList", "BuffsActive"),
    CSetEq: plain("addSaveEntryMap", "CSetEq"),
    CardEquip: plain("addSaveEntryList", "CardEquip"),
    CharacterClass: plain("addSaveEntry", "CharacterClass"),
    CurrentMap: plain("addSaveEntry", "CurrentMap"),
    Exp0: plain("addSaveEntryList", "Exp0"),
    ExpReq0: plain("addSaveEntryList", "ExpReq0"),
    FoodCooldowns: plain("addSaveEntryList", "FoodCD"),
    FoodSlotsOwned: plain("addSaveEntry", "FoodSlO"),
    KillsLeft2Advance: plain("addSaveEntryJsonList", "KLA"),
    Lv0: plain("addSaveEntryList", "Lv0"),
    MaxCarryCap: plain("addSaveEntryMap", "MaxCarryCap"),
    NPCdialogue: plain("addSaveEntryMap", "NPCdialogue"),
    // Two of the options are lists, which go beside the rest.
    OptionsList: (i, value) => {
        const options = [...value];
        const lists = [options[11], options[13]];
        options[11] = options[13] = 0;
        firebase.addSaveEntryList(`OptL_${i}`, options);
        if (lists.every(Array.isArray)) firebase.addSaveEntryList(`OptL2_${i}`, lists);
    },
    PersonalValuesMap: (i, value) => {
        for (const [key, one] of Object.entries(value.h)) {
            if (Array.isArray(one)) firebase.addSaveEntryList(`PV${key}_${i}`, one);
            else if (key === "StarSign") firebase.addSaveEntryString(`PVt${key}_${i}`, String(one));
            else firebase.addSaveEntry(`PV${key}_${i}`, number(one));
        }
    },
    PostOfficeInfo: (i, value) =>
        firebase.addSaveEntryJsonList(
            `POu_${i}`,
            value.map(([points]) => points)
        ),
    Prayers: plain("addSaveEntryJsonList", "Prayers"),
    QuestComplete: plain("addSaveEntryMap", "QuestComplete"),
    QuestHelperMenu: plain("addSaveEntryList", "QuestHm"),
    QuestStatus: plain("addSaveEntryMap", "QuestStatus"),
    RespawnTime: plain("addSaveEntry", "RespTime"),
    SkillLevels: (i, value) => firebase.addSaveEntryMap(`SL_${i}`, above0(value, firebase.getLoadMap(`SL_${i}`))),
    SkillLevelsMAX: (i, value) => firebase.addSaveEntryMap(`SM_${i}`, above0(value, firebase.getLoadMap(`SM_${i}`))),
};

// name -> the fields changed here since the game's page opened, or since that character was last in play.
const changed = new Map();

/** A value at `keys` (["gga", "PlayerDATABASE", "h", name, "h", field, ...]) was written. */
export function noteCharacterWrite(keys) {
    if (keys[1] === "PlayerDATABASE" && keys[5]) noteCharacterField(keys[3], keys[5]);
}

/** The same for code that changes a record itself: call it after every change to a field of `name`'s. */
export function noteCharacterField(name, field) {
    if (!(field in SAVE)) return;
    if (!changed.has(name)) changed.set(name, new Set());
    changed.get(name).add(field);
}

/** Add what changed to the save the game is about to send. */
export function saveOtherCharacters() {
    // The character in play is saved whole, from its live values.
    changed.delete(gga.UserInfo[0]);
    for (const [name, fields] of changed) {
        const i = gga.GetPlayersUsernames.indexOf(name);
        const record = gga.PlayerDATABASE.h[name]?.h;
        if (i < 0 || !record) continue;
        for (const field of fields) {
            try {
                if (record[field] !== undefined && record[field] !== null) SAVE[field](i, record[field]);
            } catch (error) {
                // One broken value doesn't keep the others, or the game's own save, back.
                console.error(`[save] ${field} of a character not in play wasn't added to the cloud save:`, error);
            }
        }
    }
}

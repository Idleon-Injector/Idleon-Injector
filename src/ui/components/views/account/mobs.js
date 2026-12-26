import { readCList, readGgaEntries } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { cleanName } from "./accountShared.js";

/**
 * The breeding screen's mobs, a list per world (World 1 to 4) in the game's order, named: `{ index, id, name }`, `id`
 * the monster's key. They are the only monsters the breeding screen can draw, so the only ones a page may put in it.
 */
export const readMobs = async () => {
    const rawPetStats = await readCList("PetStats");
    const worlds = [0, 1, 2, 3].map((w) =>
        toIndexedArray(rawPetStats?.[w] ?? [])
            .map((raw, index) => ({ index, id: String(toIndexedArray(raw ?? [])[0] ?? "").trim() }))
            .filter((mob) => mob.id)
    );
    const ids = [...new Set(worlds.flat().map((mob) => mob.id))];
    const monsters = ids.length ? await readGgaEntries("MonsterDefinitionsGET.h", ids, ["Name"]) : {};
    const nameOf = (id) => cleanName(monsters[id]?.Name ?? monsters[id]?.h?.Name ?? id, id);
    return worlds.map((mobs) => mobs.map((mob) => ({ ...mob, name: nameOf(mob.id) })));
};

import { fetchMobFrames } from "../../../../services/api.js";
import { art } from "../../../../services/gamePictures.js";
import { MonsterPicture } from "./MonsterPicture.js";

/*
 * World 4's mobs by their key (frogG), as MonsterPicture draws them (still, alive while pointed at), their stills asked
 * for a strip at a time: `loadPictures("mob", keys, shown)` or `loadArt("mob", keys)` first, then the pictures.
 */

const stills = new Map();
/** A mob's still out of its strip: null for none, undefined while it's on its way. */
const stillOf = (key) => {
    const picture = art.get(`mob:${key}`);
    if (!picture || stills.has(key)) return picture && stills.get(key);
    const cell = document.createElement("canvas");
    cell.width = picture.width;
    cell.height = picture.height;
    cell.getContext("2d", { willReadFrequently: true }).drawImage(
        picture.image,
        picture.x,
        0,
        picture.width,
        picture.height,
        0,
        0,
        picture.width,
        picture.height
    );
    stills.set(key, cell.toDataURL("image/png"));
    return stills.get(key);
};

/** @returns {ReturnType<typeof MonsterPicture>} `retry` shows a still that came in after the picture was made. */
export const MobPicture = (key, size) =>
    MonsterPicture({ key: `mob:${key}`, stillUrl: () => stillOf(key), fetchFrames: () => fetchMobFrames(key), size });

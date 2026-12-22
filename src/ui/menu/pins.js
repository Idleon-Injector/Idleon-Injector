/**
 * Pinned cheats: the ones a player keeps in Home's Pinned list whether they are on or not. A pin is set from any cheat
 * row (a page's cheats panel, the Cheats area) or from the row's Pin tag on Home.
 *
 * They are saved in the config file (injectorConfig.pinnedCheats), like the startup cheats, so the in-game menu and a
 * browser show the same pins and they survive a restart. A press shows at once; its save waits its turn with the
 * menu's other config saves and changes only that one cheat in the list the file holds then, so presses on different
 * rows can't undo each other. Once the last save answers, the pins are the file's again.
 */
import van from "../vendor/van-1.6.0.js";
import { fetchCheatsData, fetchConfig, inConfigTurn, saveConfigPart } from "../services/api.js";
import { takeStartup } from "./autostart.js";
import { withNewNames } from "./pageCheats.js";
import { valueCommandOf } from "./valueCommands.js";

const pinsOf = (file) => {
    const list = file?.injectorConfig?.pinnedCheats;
    return Array.isArray(list) ? list.filter((item) => typeof item === "string") : [];
};

export const pins = van.state([]);
export const isPinned = (cheat) => pins.val.includes(cheat);

// Saves sent and not answered yet: while any runs, a read doesn't put back what the presses changed.
let saving = 0;
// The pins as the file last said, to go back to when a save fails and the file can't be read either.
let confirmed = [];
/** Take the pins from a config read. */
export const takePins = (file) => {
    confirmed = pinsOf(file);
    if (!saving) pins.val = confirmed;
};
// In the config turn, so a read can't answer with a list older than a save sent before it.
const loadPins = () =>
    inConfigTurn(fetchConfig)
        .then((file) => {
            takePins(file);
            takeStartup(file); // the same read, for every row's Autostart
        })
        .catch(() => {});
loadPins();

/**
 * 2.5.3 kept starred cheats in the browser (localStorage.favoriteCheats). The first start of 3.0 pins them, once: the
 * key goes after the save, and stays when it fails, so the next start tries again. A star becomes the row Pin a cheat
 * would add: its own command, or, for one starred with a value ("drop item0 5", "godlike speed 5"), the command that
 * takes the value. A star 3.0 has no cheat for is left out, so Pinned never shows a row that runs nothing.
 */
export const takeStars = async () => {
    let stars;
    try {
        stars = JSON.parse(localStorage.getItem("favoriteCheats"));
    } catch {
        return;
    }
    if (!Array.isArray(stars) || !stars.length) return;
    let cheats;
    try {
        cheats = await fetchCheatsData();
    } catch {
        return;
    }
    if (!cheats) return; // the game is still loading
    const commands = new Set(cheats.map((cheat) => valueCommandOf(cheat.value) || cheat.value));
    const takesValue = cheats.filter((cheat) => cheat.needsParam).map((cheat) => cheat.value);
    const pinOf = (star) =>
        commands.has(star)
            ? star
            : valueCommandOf(star) ||
              takesValue.filter((command) => star.startsWith(`${command} `)).sort((a, b) => b.length - a.length)[0];
    const wanted = withNewNames(stars.filter((star) => typeof star === "string").map((star) => star.trim()))
        .map(pinOf)
        .filter((command) => command && commands.has(command));
    try {
        if (wanted.length) {
            saving++;
            try {
                const { config } = await saveConfigPart((current) => ({
                    injectorConfig: { pinnedCheats: [...new Set([...pinsOf(current), ...wanted])] },
                }));
                confirmed = pinsOf(config);
            } finally {
                if (--saving === 0) pins.val = confirmed;
            }
        }
        localStorage.removeItem("favoriteCheats");
    } catch {
        // Left for the next start.
    }
};
takeStars();
// The other window (the in-game menu, a browser) may have changed them.
window.addEventListener("focus", loadPins);

/** Pin or unpin `cheat`. Resolves once saved; rejects when the save failed (the pins are then the file's again). */
export const setPinned = (cheat, on) => {
    pins.val = on ? [...new Set([...pins.val, cheat])] : pins.val.filter((item) => item !== cheat);
    saving++;
    return saveConfigPart((current) => {
        const others = pinsOf(current).filter((item) => item !== cheat);
        return { injectorConfig: { pinnedCheats: on ? [...others, cheat] : others } };
    }).then(
        ({ config }) => {
            confirmed = pinsOf(config);
            if (--saving === 0) pins.val = confirmed;
        },
        async (error) => {
            if (--saving === 0) {
                pins.val = confirmed;
                await loadPins();
            }
            throw error;
        }
    );
};

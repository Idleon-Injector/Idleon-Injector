import van from "../vendor/van-1.6.0.js";
import { aboutOf } from "../menu/automations.js";
import { Icons } from "../assets/icons.js";
import { pagePicture, picturesReady, wantPicture } from "../services/pagePictures.js";

const { span } = van.tags;

/**
 * A place's own picture from the game, in a box `size` points wide (its class sets the box). Until it's in, or without
 * a game, a quiet line icon (`drawing`: the system it goes by) stands in the same box, so nothing moves.
 */
export const PagePicture = (name, size, drawing = name) => {
    wantPicture(name);
    return span({ class: "page-picture", "aria-hidden": "true" }, () => {
        void picturesReady.val;
        return pagePicture(name, size) ?? Icons.System({ name: drawing }) ?? Icons.Waypoint();
    });
};

/** An automation's picture, as wide as a row's (Home, Automation › Overview). */
export const AutomationPicture = (cheat) => {
    const { place, size = 44, drawing } = aboutOf(cheat);
    return span({ class: "row-art" }, PagePicture(place, size, drawing));
};

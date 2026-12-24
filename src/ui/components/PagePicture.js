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
    wantPicture(name, size);
    return span({ class: "page-picture", "aria-hidden": "true" }, () => {
        const picture = pagePicture(name, size);
        if (picture) return picture; // it's in: the ones that come after it don't draw it again
        void picturesReady.val;
        return Icons.System({ name: drawing }) ?? Icons.Waypoint();
    });
};

/** An automation's picture in a box `box` points wide: a row's (Automation › Overview), Home's larger one. */
export const AutomationPicture = (cheat, box = 44) => {
    const { place, picture = place, drawing = place, size = 44 } = aboutOf(cheat);
    return span({ class: "row-art" }, PagePicture(picture, (size * box) / 44, drawing));
};

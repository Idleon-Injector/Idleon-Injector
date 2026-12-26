import van from "../vendor/van-1.6.0.js";
import { hasLandscape, landscape } from "../services/landscapes.js";
import { lightOf } from "../services/pagePictures.js";

const { div, canvas } = van.tags;

const WIDE = "(min-width: 1921px)";

/**
 * What lies behind the top of every page: the world's own landscape on World 1 to 7, a weak light in the page's colour
 * everywhere else, and on a world's page too while there is no game to give its picture. `show` takes what the open
 * page is: its `light`, its `world`, and how far down its list starts (`listTop`, null while the page loads).
 */
export const PageLight = () => {
    const light = div({ class: "page-light", "aria-hidden": "true" });
    const land = canvas({ class: "page-land", "aria-hidden": "true", hidden: true });

    // The landscape is made for a list that starts at 383 px; over one that starts higher it fades out sooner.
    const fade = (listTop) => {
        if (listTop === null) return;
        const share = Math.min(1, Math.max(230, listTop) / 383);
        land.style.setProperty("--land-fade", `${(share * 100).toFixed(1)}%`);
    };

    // The words over a landscape are a shade lighter than elsewhere (menu.css).
    const lie = (onLand) => {
        light.hidden = onLand;
        land.hidden = !onLand;
        land.closest(".viewport")?.classList.toggle("has-land", onLand);
    };

    let shown = "";
    let missed = "";
    const show = async ({ world, light: colour, listTop }) => {
        fade(listTop);
        const wide = window.matchMedia(WIDE).matches;
        const place = hasLandscape(world) ? `${world}:${wide}` : "";
        light.style.setProperty("--light", colour || lightOf(`World ${world}`) || lightOf("Home"));
        if (place && place === shown) return;
        shown = place;
        if (!place) return lie(false);
        // Asked again after a miss, the light stays while the answer is on its way.
        if (place !== missed) {
            land.hidden = true;
            light.hidden = true;
        }
        const bitmap = await landscape(world, wide);
        if (shown !== place) return;
        if (!bitmap) {
            // Asked again the next time the page is framed.
            shown = "";
            missed = place;
            return lie(false);
        }
        land.width = bitmap.width;
        land.height = bitmap.height;
        land.getContext("2d").drawImage(bitmap, 0, 0);
        lie(true);
    };
    return { element: div({ class: "page-room" }, light, land), show };
};

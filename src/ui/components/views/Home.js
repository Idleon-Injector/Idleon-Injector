/**
 * Home: the player's cheats, as two lists side by side (HomeLists.js): Active, what is on now and what starts with the
 * injector, and Pinned, the ones kept close. The sidebar lists every world and page, so Home doesn't. It stands in the
 * pages' frame (Pages.js) at the Cheats area's width, and the whole page scrolls.
 */

import van from "../../vendor/van-1.6.0.js";
import { HomeLists } from "../HomeLists.js";
import { AccountTabHeader } from "./account/components/AccountTabHeader.js";
import { balanceFrame } from "./Pages.js";

const { div } = van.tags;

export const Home = () => {
    const root = div(
        { id: "home-tab", class: "tab-pane" },
        div(
            { class: "menu-home" },
            AccountTabHeader({ title: "Home", description: "Cheats that are on, and the ones you pinned." }),
            HomeLists()
        )
    );
    balanceFrame(root);
    return root;
};

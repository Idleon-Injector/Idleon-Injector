/**
 * Home, from top to bottom: the save's problems while there are any, the pinned cheats, the ones that are on
 * (HomeLists.js) and the automations that run (HomeAutomations.js). The sidebar lists every world and page, so Home
 * doesn't. It stands in the pages' frame (PageFrame.js); its parts scroll together.
 */

import van from "../../vendor/van-1.6.0.js";
import store from "../../state/store.js";
import { VIEWS } from "../../state/constants.js";
import { fetchAccountCheck } from "../../services/api.js";
import { Icons } from "../../assets/icons.js";
import { HomeAutomations } from "../HomeAutomations.js";
import { HomeLists } from "../HomeLists.js";
import { useCheatsConfig } from "../SystemCheats.js";
import { AccountTabHeader } from "./account/components/AccountTabHeader.js";

const { button, div, span } = van.tags;

/** One line while the account check finds something; Fix opens Support, which fixes it. `resting`: no pointer on Home. */
const SaveProblems = (resting) => {
    const found = van.state(0);
    // The line pushes everything down: it comes and goes only while the pointer isn't on something under it.
    const shown = van.state(0);
    van.derive(() => {
        if (resting.val) shown.val = store.app.heartbeat ? found.val : 0;
    });
    let reads = 0;
    van.derive(() => {
        void store.app.saveBroken; // news of the check from elsewhere (at start, Support's fix)
        if (store.app.activeTab !== VIEWS.HOME.id || !store.app.heartbeat) return;
        const read = ++reads;
        fetchAccountCheck().then(
            ({ check }) => read === reads && (found.val = check.problems.length),
            () => {} // Support says why; Home keeps what it knew
        );
    });
    return div(
        { class: "home-save", hidden: () => !shown.val, role: "status" },
        Icons.Warning(),
        span(() => `Your save has ${shown.val} problem${shown.val === 1 ? "" : "s"}`),
        button(
            {
                type: "button",
                class: "btn-quiet btn-sm",
                "aria-label": "Fix the save's problems",
                onclick: () => store.openMenu({ view: "SUPPORT" }),
            },
            "Fix"
        )
    );
};

export const Home = () => {
    const cheats = useCheatsConfig();
    // Read now, and again when the player comes back to Home or to the window: a page, Settings or the other window may
    // have changed the file. Again when the cheat list comes in: opened while the game loaded, the settings the game's
    // cheats set weren't in yet.
    van.derive(() => {
        void store.data.cheats;
        if (store.app.activeTab === VIEWS.HOME.id) cheats.load();
    });
    window.addEventListener("focus", cheats.load);

    const resting = van.state(true);
    return div(
        { id: "home-tab", class: "tab-pane" },
        div(
            { class: "menu-home" },
            AccountTabHeader({ title: "Home" }),
            div(
                {
                    class: "home-lists",
                    onpointerenter: () => (resting.val = false),
                    onpointerleave: () => (resting.val = true),
                },
                SaveProblems(resting),
                ...HomeLists(cheats, resting),
                HomeAutomations(cheats)
            )
        )
    );
};

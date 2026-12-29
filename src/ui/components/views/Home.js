/**
 * Home, from top to bottom: the save's problems while there are any, cloud saves that no longer get through, the
 * automations that run (HomeAutomations.js), the cheats that are on and the pinned ones (HomeLists.js). The sidebar
 * lists every world and page, so Home doesn't. It stands in the pages' frame (PageFrame.js); its parts scroll together.
 */

import van from "../../vendor/van-1.6.0.js";
import store from "../../state/store.js";
import { VIEWS } from "../../state/constants.js";
import { fetchAccountCheck, readComputed, readConfigInTurn } from "../../services/api.js";
import { Icons } from "../../assets/icons.js";
import { HomeAutomations } from "../HomeAutomations.js";
import { HomeLists } from "../HomeLists.js";
import { cheatName } from "../../menu/cheatNames.js";
import { askAgain } from "../../services/pagePictures.js";
import { useCheatsConfig } from "../SystemCheats.js";
import { brokenThings, problemWords } from "./saveProblems.js";
import { AccountTabHeader } from "./account/components/AccountTabHeader.js";

const { button, div, span } = van.tags;

/** What is broken: the one problem as Support says it, several alike as "3 outposts are broken", else how many. */
const saveLine = ({ problems, total }) => {
    if (!problems.length) return "";
    if (problems.length === 1) return problemWords(problems[0]).line;
    const more = total > problems.reduce((sum, problem) => sum + problem.count, 0);
    const { text, count } = brokenThings(problems, more);
    return text && count > 1 ? `${text} are broken` : `Your save has ${problems.length}${more ? "+" : ""} problems`;
};

/**
 * One line while the account check finds something; Show opens Support, which lists it all. Not "Fix": nothing is fixed by
 * the press, and a player didn't dare to (2026-12-29). `resting`: no pointer on Home.
 */
const SaveProblems = (resting) => {
    const found = van.state("");
    // The line pushes everything down: it comes and goes only while the pointer isn't on something under it.
    const shown = van.state("");
    van.derive(() => {
        if (resting.val) shown.val = store.app.heartbeat ? found.val : "";
    });
    let reads = 0;
    let asking = false;
    let news = false; // a word of the check that came while Home asked
    const ask = async () => {
        const read = ++reads;
        [asking, news] = [true, false];
        try {
            const { check } = await fetchAccountCheck();
            if (read === reads) found.val = saveLine(check);
        } catch {
            // Support says why; Home keeps what it knew
        }
        if (read !== reads) return;
        asking = false;
        if (news && isNews()) ask();
    };
    const isNews = () => store.app.saveBroken !== (found.rawVal !== "");
    let here = false;
    van.derive(() => {
        // The check's own word (at start, after Support's fix): asked again only when it isn't what Home knows.
        void store.app.saveBroken;
        const wasHere = here;
        here = store.app.activeTab === VIEWS.HOME.id && store.app.heartbeat;
        if (!here) return;
        if (!wasHere) return void ask();
        if (asking) news = true;
        else if (isNews()) ask();
    });
    // The menu opened again with Home still on it: some damage shows only once the game used the broken values.
    window.addEventListener("focus", () => here && ask());
    return div(
        { class: "home-save", hidden: () => !shown.val, role: "status" },
        Icons.Warning(),
        span(() => shown.val),
        button(
            {
                type: "button",
                class: "btn-quiet btn-sm",
                "aria-label": "Show the save's problems",
                onclick: () => store.openMenu({ view: "SUPPORT" }),
            },
            "Show"
        )
    );
};

/** Why, by the game side's word for it (src/cheats/core/cloudSave.js). */
const NO_SAVE_BECAUSE = {
    internet: "Check your internet.",
    cheat: `"${cheatName({ value: "cloudz" }).label}" is on.`,
    account: "Another account signed in.",
    refused: "The server refused it.",
};

/** One line while the game's cloud saves don't get through. Asked for only as Home opens, so it never comes later. */
const NoCloudSave = (resting) => {
    const found = van.state(null);
    const shown = van.state(null);
    van.derive(() => {
        if (resting.val) shown.val = store.app.heartbeat ? found.val : null;
    });
    let reads = 0;
    const ask = async () => {
        if (store.app.activeTab !== VIEWS.HOME.id || !store.app.heartbeat) return;
        const read = ++reads;
        const trouble = await readComputed("cloudSave", "trouble").catch(() => null);
        if (read === reads) found.val = trouble;
    };
    van.derive(() => void ask());
    // The menu opened in the game with Home still on it.
    window.addEventListener("focus", ask);
    const words = () => {
        const { minutes, why } = shown.val ?? {};
        const time = minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h`;
        const because = NO_SAVE_BECAUSE[why];
        return span(`No cloud save for ${time}. `, because ? span({ class: "home-save__why" }, because) : "");
    };
    return div({ class: "home-save", hidden: () => !shown.val, role: "status" }, Icons.Warning(), words);
};

export const Home = () => {
    const cheats = useCheatsConfig(readConfigInTurn);
    // Read now, and again when the player comes back to Home or to the window: a page, Settings or the other window may
    // have changed the file.
    van.derive(() => {
        if (store.app.activeTab === VIEWS.HOME.id) cheats.load();
    });
    // Opened while the game loaded, the cheat list comes late, and the settings the game's cheats set weren't in before it.
    let asked = false;
    let late = false;
    van.derive(() => {
        void store.app.cheatsError;
        const { length } = store.data.cheats;
        if (length && late) cheats.load();
        late = asked && !length;
        asked = true;
    });
    window.addEventListener("focus", cheats.load);

    // Pinned rows made without a game get their pictures once there is one.
    van.derive(() => {
        if (store.app.heartbeat) askAgain();
    });

    const resting = van.state(true);
    // The lists under the automations wait for their first answer (home.css), so nothing jumps down as it comes.
    const settled = van.state(false);
    return div(
        { id: "home-tab", class: "tab-pane" },
        div(
            { class: "menu-home" },
            AccountTabHeader({ title: "Home" }),
            div(
                {
                    class: () => `home-lists${settled.val ? "" : " is-waiting"}`,
                    onpointerenter: () => (resting.val = false),
                    onpointerleave: () => (resting.val = true),
                },
                SaveProblems(resting),
                NoCloudSave(resting),
                HomeAutomations({ load: cheats.load, settled }),
                ...HomeLists(cheats, resting)
            )
        )
    );
};

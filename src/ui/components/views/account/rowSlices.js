import van from "../../../vendor/van-1.6.0.js";
import { capsAdded } from "../../NumberInput.js";
import { buildNodes } from "./accountShared.js";

const { div } = van.tags;

// The rows of a closed tab made in one go, with a pause after each.
const SLICE = 20;

// The pages still making rows; tests wait until there is none.
const makingRows = new Set();
export const allRowsMade = () => makingRows.size === 0;

/**
 * The rows of a page whose tabs hold hundreds of them (Masterclasses' four automations, the Royal Armory). Made all at
 * once they hold the page up for up to half a second, on a phone for longer. So the open tab gets all of its rows with
 * the page, and the closed tabs' follow in slices. Every tab still ends up with all its rows: the top bar's search
 * looks through them and says how many match on each tab.
 *
 * Returns `(tab, container) => reconcile`, a createStaticRowReconciler whose rows come as functions that make one each:
 * `reconcile(signature, () => upgrades.map((upgrade) => () => UpgradeRow(upgrade)))`.
 *
 * @param {{val: string, rawVal: string}} activeId the open tab's id (TabbedList's `activeId`)
 */
export const rowsInSlices = (activeId) => {
    const waiting = new Set(); // the closed tabs' lists with rows still to make: { tab, container, makers, made }
    // Made rows wait here, in the document: VanJS lets go of what follows a state on a node that is outside it.
    const room = div({ hidden: true });
    const make = (list, count) => {
        const makers = list.makers.splice(0, count);
        const rows = buildNodes(() => makers.map((maker) => maker()));
        room.append(...rows);
        list.made.push(...rows);
    };
    // A list's rows change in one step, the old ones there until then: the frame around the page is measured again each
    // time rows come or go.
    const finish = (list) => {
        make(list, Infinity);
        waiting.delete(list);
        list.container.replaceChildren(...list.made);
        capsAdded(list.container);
    };

    const makeRest = async () => {
        if (makingRows.has(waiting)) return;
        makingRows.add(waiting);
        document.body.append(room);
        try {
            while (waiting.size) {
                await new Promise((resolve) => setTimeout(resolve, 0));
                const next = [...waiting].find((list) => list.makers.length);
                if (next) make(next, SLICE);
                else waiting.forEach(finish);
            }
        } finally {
            room.remove();
            room.replaceChildren(); // rows of a list that changed again before they were all made
            makingRows.delete(waiting);
        }
    };
    // A tab opened before its turn gets all its rows with it.
    van.derive(() => {
        const open = activeId.val;
        for (const list of [...waiting]) if (list.tab === open) finish(list);
    });

    return (tab, container) => {
        let shown = null;
        let list = null;
        return (signature, rows) => {
            if (signature === shown) return false;
            shown = signature;
            waiting.delete(list);
            list = { tab, container, makers: rows(), made: [] };
            if (tab === activeId.rawVal) finish(list);
            else {
                waiting.add(list);
                void makeRest();
            }
            return true;
        };
    };
};

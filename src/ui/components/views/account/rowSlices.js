import van from "../../../vendor/van-1.6.0.js";
import { toNodes } from "./accountShared.js";

const { div } = van.tags;

// The rows an open tab shows at once: more than a tall screen holds.
const AT_ONCE = 40;
// The rows made in one go after that, with a pause after each.
const SLICE = 20;

// The pages still making rows; tests wait until there is none.
const makingRows = new Set();
export const allRowsMade = () => makingRows.size === 0;

/**
 * The rows of a page whose tabs hold hundreds of them (Masterclasses' four automations, the Royal Armory). Made all at
 * once they hold the page up for up to half a second, on a phone for longer. So the open tab gets the rows a screen
 * holds with the page, and the rest follow in slices, the open tab's first. Every tab still ends up with all its rows:
 * the top bar's search looks through them and says how many match on each tab.
 *
 * Returns `(tab, container) => reconcile`, a createStaticRowReconciler whose rows come as functions that make one each:
 * `reconcile(signature, () => upgrades.map((upgrade) => () => UpgradeRow(upgrade)))`.
 *
 * @param {{val: string, rawVal: string}} activeId the open tab's id (TabbedList's `activeId`)
 */
export const rowsInSlices = (activeId) => {
    const waiting = new Set(); // the lists with rows still to make: { tab, container, makers, made }
    // Rows go in their list together, not slice by slice: the frame around the page is measured again each time some do.
    // Until then they wait here, in the document: VanJS lets go of what follows a state on a node that is outside it.
    const room = div({ hidden: true });
    const make = (list, count) => {
        const rows = list.makers.splice(0, count).flatMap((maker) => toNodes(maker()));
        room.append(...rows);
        list.made.push(...rows);
    };
    const putIn = (list) => {
        list.container.append(...list.made.splice(0));
        if (!list.makers.length) waiting.delete(list);
    };
    const containers = new Map(); // tab -> its lists' nodes
    const start = (list) => {
        list.started = true;
        const there = containers.get(list.tab).reduce((n, node) => n + node.childNodes.length, 0);
        make(list, Math.max(0, AT_ONCE - there - list.made.length));
        putIn(list);
    };
    const ofOpenTab = () => [...waiting].filter((list) => list.tab === activeId.rawVal);

    const makeRest = async () => {
        if (makingRows.has(waiting)) return;
        makingRows.add(waiting);
        document.body.append(room);
        try {
            while (waiting.size) {
                await new Promise((resolve) => setTimeout(resolve, 0));
                const open = ofOpenTab();
                const lists = open.length ? open : [...waiting];
                const next = lists.find((list) => list.makers.length);
                if (next) make(next, SLICE);
                else lists.forEach(putIn);
            }
        } finally {
            room.remove();
            room.replaceChildren();
            makingRows.delete(waiting);
        }
    };
    // A tab opened before its turn gets its first rows with it.
    van.derive(() => {
        void activeId.val;
        for (const list of ofOpenTab()) if (!list.started) start(list);
    });

    return (tab, container) => {
        containers.set(tab, [...(containers.get(tab) ?? []), container]);
        let shown = null;
        let list = null;
        return (signature, rows) => {
            if (signature === shown) return false;
            shown = signature;
            waiting.delete(list);
            container.replaceChildren();
            list = { tab, container, makers: rows(), made: [], started: false };
            waiting.add(list);
            if (tab === activeId.rawVal) start(list);
            void makeRest();
            return true;
        };
    };
};

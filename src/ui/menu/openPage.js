/**
 * The view and the page on screen, found among their siblings. Every page opened before stays in the document, hidden:
 * a selector over the document or the Pages view reads all of them, and each page would open slower than the one before.
 */
import van from "../vendor/van-1.6.0.js";

/** The page the Pages view shows, by its id, or null while another view is open (set by Pages.js). */
export const pageOnScreen = van.state(null);

/**
 * Whether `node` isn't on a page left behind. A list that counts its rows asks this first: a page left behind then
 * waits for the player to come back, instead of counting along with every page opened after it. True before the node is
 * on a page, too.
 */
export const onOpenPage = (node) => {
    const pane = node.closest?.(".world-sub-pane");
    return !pane || pane.getAttribute("data-page") === pageOnScreen.val;
};

const views = () => [...(document.querySelector("#tab-content")?.children ?? [])];
const pagePanes = () => [...(document.querySelector("#pages-tab .world-sub-content")?.children ?? [])];
const active = (panes) => panes.find((pane) => pane.classList.contains("active")) ?? null;

/** The open view (`.tab-pane`), or null while the menu starts. */
export const openView = () => active(views());

/** The open page's pane in the Pages view, or null when it shows none. It says nothing about the open view. */
export const openPagePane = () => active(pagePanes());

/** The pane of the page `id`, shown or not, or null while it isn't there. A view searched as a page has an id too. */
export const paneOf = (id) =>
    [...pagePanes(), ...views()].find((pane) => pane.getAttribute("data-page") === id) ?? null;

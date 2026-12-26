import van from "../../../../vendor/van-1.6.0.js";
import { Icons } from "../../../../assets/icons.js";
import { lightOf } from "../../../../services/pagePictures.js";
import { PagePicture } from "../../../PagePicture.js";
import { joinClasses, toNodes } from "../accountShared.js";
import { buildingSystem } from "../../../../menu/menuModel.js";

const { button, div, h3, p, span } = van.tags;

/**
 * The quiet way from a system's page to its page in the Automation section (#249), beside the title. One way only:
 * an automation page never links back. `tab` opens it on that tab (the clicker or the kitchens a page is about); on a
 * page with tabs of its own, a function giving the one for the tab open at the press.
 */
export const AutomationLink = ({ page, tab = null }) =>
    button(
        {
            type: "button",
            class: "btn-quiet btn-sm automation-link",
            // The menu's store on the press: pages also load in Node tests, where the store can't.
            onclick: async () => {
                (await import("../../../../state/store.js")).default.openMenu({
                    world: "automation",
                    page,
                    tab: typeof tab === "function" ? tab() : tab,
                });
                // This page hides, and focus with it: it goes on to the open page's entry in the sidebar's list, or in
                // the icon rail to the line above the page that opens that list.
                setTimeout(() => {
                    const entry = document.querySelector(".menu-panel:not(.is-leaving) .drill-item.active");
                    (entry?.offsetParent ? entry : document.querySelector(".syslist-toggle"))?.focus();
                }, 50);
            },
        },
        "Automation",
        Icons.Arrow({ class: "automation-link__arrow" })
    );

/**
 * The page's description. On a narrow window (600px and under, _account-pages.css) it folds to its first line, and More
 * opens the rest; More shows only when the line cuts the words off.
 */
const Description = (description) => {
    const open = van.state(false);
    const cut = van.state(false);
    const desc = p(
        { class: () => joinClasses("account-tab-header__desc", open.val && "is-open") },
        description,
        button(
            {
                type: "button",
                class: "account-tab-header__more",
                hidden: () => !cut.val,
                "aria-expanded": () => String(open.val),
                onclick: () => (open.val = !open.val),
            },
            () => (open.val ? "Less" : "More")
        )
    );
    // Measured whenever its box changes: the window's width, its words, and the fold itself opening or closing.
    new ResizeObserver(() => {
        if (!window.matchMedia("(max-width: 600px)").matches) open.val = false;
        if (!open.val) cut.val = desc.scrollHeight > desc.clientHeight + 2;
    }).observe(desc);
    return desc;
};

/**
 * Shared header shell for account tabs. `total` (an `AmountLeft`) sits beside the title, then `automation` (the
 * AutomationLink's { page, tab }) on a page whose automation moved to the Automation section. The place's picture (the
 * sidebar's) stands before the title, so the page and its entry in the list read as one place, and its light falls on
 * the page (`data-light`, PageFrame.js). A view outside the menu's pages (Cheats, History) has a light but no picture.
 */
export const AccountTabHeader = ({
    title,
    description = null,
    actions = null,
    wrapActions = true,
    total = null,
    automation = null,
}) => {
    // A menu page goes by its system, each clicker by itself; a view by its title.
    const own = typeof title === "string" ? title : null;
    const name = (buildingSystem === "Clickers" ? own : buildingSystem) ?? own;
    return div(
        { class: "account-header account-tab-header", "data-light": name ? lightOf(name) : "" },
        buildingSystem
            ? span({ class: "account-tab-header__icon", "aria-hidden": "true" }, PagePicture(name, 52, buildingSystem))
            : null,
        div(
            { class: "account-tab-header__main" },
            total || automation
                ? div(
                      { class: "account-tab-header__line" },
                      h3({ class: "account-tab-header__title" }, title),
                      total,
                      automation ? AutomationLink(automation) : null
                  )
                : h3({ class: "account-tab-header__title" }, title),
            description ? Description(description) : null
        ),
        actions
            ? wrapActions
                ? div({ class: "account-header__actions account-tab-header__actions" }, ...toNodes(actions))
                : actions
            : null
    );
};

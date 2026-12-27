/**
 * Menu levels. The sidebar is one menu that drills down: the top list, or the list of one
 * world or area (its systems, with a system's pages or a long page's sections under it). The open place decides the
 * level, so search lands with that world's list already showing. In the icon rail (the narrow overlay, or a collapsed
 * sidebar) words don't fit, so the level folds into one line above the page that opens the same list (SystemBar).
 */

import van from "../vendor/van-1.6.0.js";
import store from "../state/store.js";
import { VIEWS } from "../state/constants.js";
import { Icons } from "../assets/icons.js";
import { PagePicture } from "./PagePicture.js";
import { withTooltip } from "./Tooltip.js";
import { ignoreHeldKey } from "./inPlace.js";
import { WORLDS, AREAS, pageTitle } from "../menu/menuModel.js";
import { openPagePane } from "../menu/openPage.js";
import { menuTree } from "../menu/pageRegistry.js";
import { pageNow } from "./views/Pages.js";
import { isNarrow, isSmall } from "./windowSize.js";

const { div, button, span } = van.tags;

// A small window folds the sidebar by itself. What its button was pressed to last is kept apart for each size.
const openedSmall = van.state(localStorage.getItem("sidebarOpenSmall") === "true");
export const isFolded = () => (isSmall.val ? !openedSmall.val : store.app.sidebarCollapsed);
export const toggleSidebar = () => {
    if (!isSmall.val) return store.toggleSidebar();
    openedSmall.val = !openedSmall.val;
    localStorage.setItem("sidebarOpenSmall", openedSmall.val);
};
export const isRail = () => isFolded() || isNarrow.val;

/** Areas whose views become a list (Advanced). An area with one view just opens it. */
export const DRILL_AREAS = AREAS.filter((area) => area.tabs && area.tabs.length > 1);
const areaOf = (key) => DRILL_AREAS.find((area) => area.id === key);
const worldOf = (key) => menuTree.val?.find((world) => world.id === key);

/** The level the open place belongs to: a world's id, a drill area's id, or null for the top list. */
const placeLevel = () => {
    store.app.menuOpens;
    const tab = store.app.activeTab;
    if (tab === VIEWS.PAGES.id) return store.app.menuWorld ?? WORLDS[0].id;
    const area = DRILL_AREAS.find((a) => a.tabs.some((t) => VIEWS[t.view].id === tab));
    return area ? area.id : null;
};
/** The level the sidebar shows. Back sets it to null without leaving the page. */
export const menuLevel = van.state(null);
export const placeKey = van.derive(placeLevel);
// Every openMenu reaches here (menuOpens), so after Back a pick of the same world still shows its list again.
van.derive(() => (menuLevel.val = placeLevel()));

/** The code and label a level is listed under at the top (W1 / World 1, ADV / Advanced). */
export const levelHead = (key) => areaOf(key) || WORLDS.find((world) => world.id === key);

// The section in view: set by a jump, then kept by scrolling. "" means the page's first section.
const sectionNow = van.state("");
van.derive(() => {
    store.app.menuPage;
    store.app.menuWorld;
    sectionNow.val = "";
});
document.addEventListener(
    "scroll",
    (e) => {
        const nodes = [...(openPagePane()?.querySelectorAll("[data-section]") ?? [])];
        // The page itself scrolling (`document`) has no box to measure: only an inner box keeps the section.
        if (!(e.target instanceof Element) || !nodes.length || !e.target.contains(nodes[0])) return;
        const line = e.target.getBoundingClientRect().top + 120;
        let current = nodes[0];
        for (const node of nodes) if (node.getBoundingClientRect().top <= line) current = node;
        // At the very bottom the last section is the one being read, even when its heading can't reach the line.
        if (e.target.scrollTop + e.target.clientHeight >= e.target.scrollHeight - 2) current = nodes[nodes.length - 1];
        sectionNow.val = current.dataset.section;
    },
    true
);
const jumpTo = (id) => {
    const node = openPagePane()?.querySelector(`[data-section="${id}"]`);
    if (!node) return;
    sectionNow.val = id;
    node.scrollIntoView({ block: "start", behavior: "smooth" });
    node.focus({ preventScroll: true });
};

/** The page showing, when it belongs to this world; null otherwise (a list can be open on another world's page). */
const shownPage = (world) =>
    store.app.activeTab === VIEWS.PAGES.id && (store.app.menuWorld ?? WORLDS[0].id) === world.id
        ? pageNow(world)
        : null;

/**
 * One entry of a level: the sidebar's own row. A system shows its picture in the first column; a sub-entry leaves the
 * column empty, so its words sit under the system's.
 */
const Item = ({ label, current, pick, sub = false }) =>
    button(
        {
            type: "button",
            class: () =>
                `tab-button menu-nav-btn drill-item ${sub ? "drill-item--sub" : ""} ${current() ? "active" : ""}`,
            "aria-current": () => (current() ? (sub ? "true" : "page") : "false"),
            onclick: pick,
        },
        span({ class: "menu-nav-code", "aria-hidden": "true" }, sub ? null : PagePicture(label, 28)),
        span({ class: "tab-label" }, label)
    );

/**
 * A level's entries, shared by the sidebar and the rail's line. Built once per level; only the marks follow the open
 * page, so nothing moves under the pointer and focus stays where it was. `after` runs after a pick (the rail's line
 * closes).
 */
export const LevelItems = (key, { after = () => {} } = {}) => {
    const area = areaOf(key);
    if (area)
        return area.tabs.map((tab) =>
            Item({
                label: tab.label,
                current: () => store.app.activeTab === VIEWS[tab.view].id,
                pick: () => {
                    store.openMenu({ view: tab.view });
                    after();
                },
            })
        );
    const world = worldOf(key);
    if (!world) return [span({ class: "drill-note" }, "Loading pages")];
    return world.systems.flatMap((system) => {
        const first = system.pages[0];
        const isOpen = () => system.pages.includes(shownPage(world));
        const open = () => {
            if (!isOpen()) store.openMenu({ world: world.id, page: first.id });
        };
        const children =
            system.pages.length > 1
                ? system.pages.map((p) => ({
                      label: pageTitle(p, system),
                      current: () => shownPage(world) === p,
                      pick: () => store.openMenu({ world: world.id, page: p.id }),
                  }))
                : (first.sections || []).map((section) => ({
                      label: section.label,
                      current: () => isOpen() && (sectionNow.val || first.sections[0].id) === section.id,
                      pick: () => {
                          if (isOpen()) return jumpTo(section.id);
                          open();
                          // The page mounts on the next render; then its heading can be scrolled to.
                          setTimeout(() => jumpTo(section.id), 80);
                      },
                  }));
        return [
            Item({
                label: system.name,
                current: isOpen,
                pick: () => {
                    open();
                    after();
                },
            }),
            ...children.map((child) =>
                Item({
                    ...child,
                    sub: true,
                    pick: () => {
                        child.pick();
                        after();
                    },
                })
            ),
        ];
    });
};

/** More entries than this stand in two columns beside a small window's title, so all their names show. */
const ONE_COLUMN = 9;

/** What the rail's line says: the level, then the system or view open in it. */
const lineWords = (key) => {
    const head = levelHead(key);
    const area = areaOf(key);
    const tab = area?.tabs.find((t) => VIEWS[t.view].id === store.app.activeTab);
    const world = worldOf(key);
    const page = world && pageNow(world);
    const system = page && world.systems.find((s) => s.pages.includes(page));
    return [head.label, tab ? tab.label : system ? system.name : ""];
};

/**
 * The rail (narrow overlay, folded sidebar): the level folds into one line above the page that opens its list. Beside a
 * small window's title it is that title's arrow (PageFrame.js, `data-in-bar`): the list then has the level's name on top.
 */
export const SystemBar = () => {
    const open = van.state(false);
    let byKey = false; // the keys opened it, so they go on in it
    van.derive(() => {
        placeKey.val;
        store.app.menuPage;
        store.app.activeTab;
        isRail();
        open.val = false;
    });
    const level = () => (placeKey.val === null ? "" : levelHead(placeKey.val).label);
    const toggle = button(
        {
            type: "button",
            class: "syslist-toggle",
            "aria-expanded": () => String(open.val),
            "aria-controls": "syslist-panel",
            onclick: (e) => {
                // A press on the title (PageFrame.js) is the page's own click, not a key's.
                byKey = e.isTrusted && e.detail === 0;
                open.val = !open.val;
            },
        },
        () => {
            if (placeKey.val === null) return span();
            const [world, place] = lineWords(placeKey.val);
            return span(
                { class: "syslist-toggle__words" },
                span({ class: "syslist-toggle__world" }, world),
                " ",
                span({ class: "syslist-toggle__system" }, place)
            );
        },
        span({ class: () => `syslist-toggle__chev ${open.val ? "is-open" : ""}` }, Icons.Chevron({ dir: "down" }))
    );
    const listItems = () => {
        queueMicrotask(toCurrent); // once it stands on the page
        const list = LevelItems(placeKey.val, { after: () => close(true) });
        // A system and its pages stay in one column.
        const groups = [];
        for (const item of list) {
            if (!item.classList.contains("drill-item--sub")) groups.push(div({ class: "syslist-group" }));
            groups[groups.length - 1].append(item);
        }
        return div({ class: `syslist-items ${list.length > ONE_COLUMN ? "is-long" : ""}` }, ...groups);
    };
    const panel = div({ id: "syslist-panel", class: "syslist-panel", hidden: () => !open.val }, () =>
        open.val && placeKey.val !== null
            ? div(
                  div(
                      { class: "syslist-head tab-button menu-nav-btn drill-title", role: "heading", "aria-level": "2" },
                      span({ class: "menu-nav-code", "aria-hidden": "true" }, PagePicture(level(), 28)),
                      span({ class: "tab-label" }, level())
                  ),
                  listItems()
              )
            : div()
    );
    const items = () => [...panel.querySelectorAll(".drill-item")];
    const step = (e) => {
        const all = items();
        const at = all.indexOf(e.target);
        const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: all.length - 1 }[e.key];
        if (at < 0 || to === undefined) return;
        e.preventDefault();
        all[to]?.focus();
    };
    const toCurrent = () => {
        const now = items().find((item) => item.classList.contains("active")) ?? items()[0];
        now?.scrollIntoView({ block: "nearest" });
        if (byKey) now?.focus({ preventScroll: true });
        byKey = false;
    };
    const close = (back) => {
        open.val = false;
        if (back) toggle.focus();
    };
    // The title it stands beside opens it too, so a press there isn't one outside.
    document.addEventListener("click", (e) => {
        if (open.val && !e.target.closest?.(".syslist-bar, [data-opens-list]")) close(false);
    });
    return div(
        {
            class: "syslist-bar",
            hidden: () => !isRail() || placeKey.val === null,
            onkeydown: (e) => {
                ignoreHeldKey(e);
                if (e.key === "Escape" && open.val) {
                    e.preventDefault();
                    close(true);
                } else if (e.target === toggle && e.key === "ArrowDown") {
                    e.preventDefault();
                    byKey = !open.val;
                    open.val = true;
                    if (!byKey) items()[0]?.focus();
                } else step(e);
            },
            // Tabbed out of it: it doesn't stay over the page.
            onfocusout: ({ currentTarget, relatedTarget }) => {
                if (relatedTarget && !currentTarget.contains(relatedTarget)) close(false);
            },
        },
        withTooltip(
            toggle,
            () => `${level()} pages`,
            "bottom",
            () => !open.val && toggle.closest("[data-in-bar]")
        ),
        panel
    );
};

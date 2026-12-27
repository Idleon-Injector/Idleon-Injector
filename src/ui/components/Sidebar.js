import van from "../vendor/van-1.6.0.js";
import store from "../state/store.js";
import { VIEWS, IS_ELECTRON } from "../state/constants.js";
import { Icons } from "../assets/icons.js";
import { withTooltip } from "./Tooltip.js";
import { WORLDS, AREAS } from "../menu/menuModel.js";
import { menuError, menuTree } from "../menu/pageRegistry.js";
import { isFolded, isRail, toggleSidebar, menuLevel, levelHead, LevelItems, DRILL_AREAS } from "./MenuLevels.js";
import { PagePicture } from "./PagePicture.js";
import { replay } from "./inPlace.js";

const { nav, div, button, span, a, p, ul, li } = van.tags;

const areaActive = (area) => (area.tabs || [area]).some((tab) => store.app.activeTab === VIEWS[tab.view].id);

// One entry: the place's picture, then its name; the rail shows only the picture, the name is its hover label.
const MenuBtn = ({ label, active, onclick, key = null, drill = false }) =>
    withTooltip(
        button(
            {
                type: "button",
                class: () => `tab-button menu-nav-btn ${drill ? "is-drill" : ""} ${active() ? "active" : ""}`,
                "aria-current": () => (active() ? "page" : "false"),
                "data-key": key === null ? undefined : String(key),
                onclick,
                // Right opens a list, like Enter.
                onkeydown: (e) => {
                    if (drill && e.key === "ArrowRight" && !isRail()) {
                        e.preventDefault();
                        e.currentTarget.click();
                    }
                },
            },
            span({ class: "menu-nav-code", "aria-hidden": "true" }, PagePicture(label, 28)),
            span({ class: "tab-label" }, label),
            drill ? span({ class: "menu-nav-more", "aria-hidden": "true" }, Icons.Chevron({ dir: "right" })) : null
        ),
        label,
        "right",
        isRail
    );

/*
 * The menu drills down. Picking a world (or Account, Classes, Advanced) opens it and slides the list
 * over to its systems; the row at the top goes back. Home above and the links below
 * stay put while the middle slides. In the icon rail a world just opens; its list is the line above the page.
 */
let focusFirst = false; // a pick moves focus to the first entry of the new list
let focusBackTo = null; // going back returns focus to the entry the list was opened from
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

// Opening a list doesn't open a page: the page stays until an entry is picked (Lumi: switching quickly around was a
// lot on the eyes; Automation too, her pick on #255). In the icon rail there is no list to slide to, so a world opens
// there as before.
const drillInto = (key, target) => {
    if (isRail()) return store.openMenu(target);
    focusFirst = true;
    menuLevel.val = key;
};

const WorldBtn = (world) =>
    MenuBtn({
        label: world.label,
        key: world.id,
        drill: true,
        active: () => store.app.activeTab === VIEWS.PAGES.id && store.app.menuWorld === world.id,
        onclick: () => drillInto(world.id, { world: world.id }),
    });
const sep = () => div({ class: "menu-nav-sep", role: "separator" });

const TopList = () =>
    div(
        { class: "menu-panel" },
        ...WORLDS.filter((world) => !world.apart).map(WorldBtn),
        // Automation is its own place, between the game's places and the injector's: a player who only wants
        // automation finds it without crossing a cheat page (#249).
        sep(),
        ...WORLDS.filter((world) => world.apart).map(WorldBtn),
        sep(),
        ...AREAS.map((area) => {
            const drill = DRILL_AREAS.includes(area);
            const target = { view: area.view || area.tabs[0].view };
            return MenuBtn({
                label: area.label,
                key: area.id,
                drill,
                active: () => areaActive(area),
                onclick: () => {
                    if (drill && !area.opens) return drillInto(area.id, target);
                    focusFirst = drill && !isRail();
                    store.openMenu(target);
                },
            });
        })
    );

const LevelList = (key) => {
    const head = levelHead(key);
    const back = () => {
        focusBackTo = key;
        menuLevel.val = null;
    };
    return div(
        {
            class: "menu-panel menu-panel--level",
            onkeydown: (e) => {
                if (e.key !== "Escape" && e.key !== "ArrowLeft") return;
                e.preventDefault();
                back();
            },
        },
        // The way back and where you are stay at the top while a long list scrolls under them.
        div(
            { class: "drill-head" },
            button(
                { type: "button", class: "tab-button menu-nav-btn drill-back", onclick: back },
                span({ class: "menu-nav-code", "aria-hidden": "true" }, Icons.Chevron({ dir: "left" })),
                span({ class: "tab-label" }, "Menu")
            ),
            div(
                {
                    class: "tab-button menu-nav-btn drill-title",
                    role: "heading",
                    "aria-level": "2",
                },
                span({ class: "menu-nav-code", "aria-hidden": "true" }, PagePicture(head.label, 28)),
                span({ class: "tab-label" }, head.label)
            ),
            div({ class: "menu-nav-sep", role: "separator" })
        ),
        ...LevelItems(key)
    );
};

const MenuNav = () => {
    let shownKey;
    // A child of the box, not built in a derive: what its entries follow ends with the list. Built in a derive, every
    // list opened left its entries following the open page for as long as the menu ran.
    const box = div({ class: "nav-menu menu-nav menu-drill" }, (old) => {
        const key = isRail() ? null : menuLevel.val;
        menuTree.val; // a world's list fills in once the pages load
        const dir = shownKey === undefined || key === shownKey ? "" : key === null ? "back" : "fwd";
        const animate = dir && !reduceMotion.matches;
        const next = key === null ? TopList() : LevelList(key);
        if (animate) next.classList.add(`menu-panel--enter-${dir}`);
        const toEntry = focusFirst && key !== null ? ".drill-item" : null;
        const toOpener = focusBackTo !== null && key === null ? `[data-key="${focusBackTo}"]` : null;
        focusFirst = false;
        focusBackTo = null;
        shownKey = key;
        // Once the new list stands in the old one's place, before anything paints.
        queueMicrotask(() => {
            for (const left of box.querySelectorAll(".menu-panel.is-leaving")) left.remove();
            if (animate) {
                old.classList.add("is-leaving", `menu-panel--leave-${dir}`);
                box.insertBefore(old, next);
                setTimeout(() => old.remove(), 240);
            }
            box.scrollTop = 0;
            const focused = toEntry ?? toOpener;
            if (focused) next.querySelector(focused)?.focus();
        });
        return next;
    });
    // A long list scrolls inside the middle; the open entry is kept in view, on a new list, after search and in a window
    // made lower. The rail has room for few: it stands in their middle, under whole ones.
    const keepInView = () => {
        const open = [...box.querySelectorAll(".menu-panel:not(.is-leaving) .tab-button.active")].pop();
        if (!open) return;
        if (!isRail()) return open.scrollIntoView({ block: "nearest" });
        const over = open.offsetTop - (box.clientHeight - open.offsetHeight) / 2;
        const top = [...open.parentElement.querySelectorAll(".menu-nav-btn")].find((entry) => entry.offsetTop >= over);
        box.scrollTop = over > 0 ? top.offsetTop : 0;
    };
    new ResizeObserver(keepInView).observe(box);
    van.derive(() => {
        store.app.menuPage;
        store.app.activeTab;
        menuLevel.val;
        menuTree.val;
        isRail();
        requestAnimationFrame(keepInView);
    });
    return box;
};

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * What's wrong with the system right now (#77), for the status line: [] when all is well. Each problem stays
 * until it's fixed: the game closing until a restart, failed hooks until they install, pages until a reload.
 */
const systemProblems = () => {
    const problems = [];
    if (store.app.gameClosed)
        problems.push({
            short: "Game closed",
            title: "The game closed",
            body: () => [p("Restart the injector to use cheats again.")],
        });
    const hooks = store.app.hookFailures;
    if (hooks.length) {
        // A hook's id names its cheats ("w5.holes", "w4.labpx, w2.sigilspeed").
        const cheats = [...new Set(hooks.flatMap((line) => line.split(": ")[0].split(/,\s*/)))];
        problems.push({
            short: hooks.length === 1 ? "Hook failed" : "Hooks failed",
            title: `${plural(hooks.length, "game hook")} didn't install`,
            body: () => [
                p("So these cheats won't work:"),
                ul({ class: "status-details__cheats" }, ...cheats.map((id) => li(id.replace(/\./g, " ")))),
                p({ class: "status-details__tech" }, hooks.join("\n")),
            ],
        });
    }
    if (menuError.val)
        problems.push({
            short: "Pages failed",
            title: "Some pages didn't load",
            body: () => [p(menuError.val), p("Restart the injector to try again.")],
        });
    return problems;
};

/**
 * The status line, only while something is off: the game isn't connected (quiet: it may just be starting), or what's
 * wrong in warm, as a button that opens the details (which hooks, which cheats) above it.
 */
const SystemStatus = () => {
    const open = van.state(false);
    const problems = van.derive(systemProblems);
    van.derive(() => {
        if (!problems.val.length) open.val = false;
    });
    const online = () => IS_ELECTRON || store.app.heartbeat;
    const tone = () => (problems.val.length ? "is-warn" : online() ? "is-online" : "is-offline");
    const label = () => {
        const list = problems.val;
        if (list.length) return list.length === 1 ? list[0].short : `${list.length} problems`;
        return online() ? "" : "Not connected to the game";
    };

    const toggle = button(
        {
            type: "button",
            class: () => `system-status-main ${tone()}`,
            disabled: () => !problems.val.length,
            "aria-expanded": () => String(open.val),
            "aria-controls": "system-status-details",
            onclick: () => (open.val = !open.val),
            onkeydown: (e) => {
                if (e.key === "Escape" && open.val) open.val = false;
            },
        },
        div({ class: () => `status-dot ${tone()}` }),
        span({ id: "system-status-text", class: tone, role: "status" }, label)
    );

    const panel = div(
        {
            id: "system-status-details",
            class: "status-details",
            hidden: () => !open.val,
            onkeydown: (e) => {
                if (e.key !== "Escape") return;
                open.val = false;
                toggle.focus();
            },
        },
        () =>
            div(
                ...problems.val.map((problem) =>
                    div(
                        { class: "status-details__problem" },
                        p({ class: "status-details__title" }, problem.title),
                        ...problem.body()
                    )
                )
            )
    );

    document.addEventListener("click", (e) => {
        if (open.val && !e.target.closest?.(".system-status")) open.val = false;
    });

    // The tone on the line itself: connected, the line isn't there.
    return div({ class: () => `system-status ${tone()}` }, toggle, panel);
};

/**
 * Discord and GitHub under the list, like its entries. The desktop app opens them through the injector; why one didn't
 * open is said at that link only.
 */
const FootLink = ({ name, href, icon }) => {
    const failed = van.state("");
    const says = () => (failed.val ? `Couldn't open ${name}: ${failed.val}` : name);
    return withTooltip(
        a(
            {
                class: () => `tab-button menu-nav-btn foot-link ${failed.val ? "is-failed" : ""}`,
                href,
                target: "_blank",
                "aria-label": says,
                onclick: async (e) => {
                    if (!IS_ELECTRON) return;
                    e.preventDefault();
                    failed.val = await store.openExternalUrl(href);
                },
            },
            span({ class: "menu-nav-code", "aria-hidden": "true" }, icon),
            span({ class: "tab-label" }, name)
        ),
        says,
        "right",
        () => isRail() || Boolean(failed.val)
    );
};

export const Sidebar = () => {
    const hasUpdate = () => store.app.updateInfo?.updateAvailable;
    const checked = van.state(false);
    // Why the update check failed, said at the version button: a failed check isn't "the latest".
    const checkFailed = van.state("");

    return nav(
        {
            class: () => `sidebar ${isRail() ? "sidebar-collapsed" : ""}`,
            "aria-label": "Menu",
        },
        div(
            { class: "brand" },
            div(
                { class: "brand-main" },
                div(
                    { class: "brand-text" },
                    span("Idleon Injector"),
                    div(
                        {
                            class: () =>
                                `brand-version ${store.app.appInfo?.version ? "" : "brand-version-hidden"}`.trim(),
                        },
                        button(
                            {
                                type: "button",
                                class: () =>
                                    `brand-version-button ${hasUpdate() ? "has-update" : ""} ${
                                        checkFailed.val ? "is-failed" : ""
                                    }`,
                                // Already on the latest: the button confirms in place; nothing else to say.
                                onclick: async (e) => {
                                    const versionButton = e.currentTarget;
                                    checked.val = false;
                                    checkFailed.val = "";
                                    try {
                                        if (await store.openUpdateModal()) return;
                                    } catch (error) {
                                        checkFailed.val = error.message;
                                        return;
                                    }
                                    checked.val = true;
                                    replay(versionButton, "confirmed");
                                },
                                title: () => (checkFailed.val ? `The update check failed: ${checkFailed.val}` : ""),
                                "aria-label": () =>
                                    hasUpdate()
                                        ? `Update available: ${store.app.updateInfo.latestVersion}`
                                        : checkFailed.val
                                          ? `Current version. The update check failed: ${checkFailed.val}`
                                          : checked.val
                                            ? "Current version: it's the latest"
                                            : "Current version, check for updates",
                            },
                            span(() => (store.app.appInfo?.version ? `v${store.app.appInfo.version}` : "")),
                            span({
                                class: () => `update-ready-dot ${hasUpdate() ? "" : "is-hidden"}`,
                                "aria-hidden": "true",
                            })
                        )
                    )
                ),
                // Home stands over the list and stays there while it scrolls.
                MenuBtn({
                    label: "Home",
                    active: () => store.app.activeTab === VIEWS.HOME.id,
                    onclick: () => store.openMenu({ view: "HOME" }),
                })
            )
        ),
        MenuNav(),
        SystemStatus(),
        div(
            { class: "sidebar-foot" },
            FootLink({ name: "Discord", href: "https://discord.gg/ySH2Rfk7SN", icon: Icons.Discord() }),
            FootLink({
                name: "GitHub",
                href: "https://github.com/Idleon-Injector/Idleon-Injector",
                icon: Icons.GitHub(),
            }),
            withTooltip(
                button(
                    {
                        type: "button",
                        class: "sidebar-toggle",
                        "aria-label": () => (isFolded() ? "Expand sidebar" : "Collapse sidebar"),
                        "aria-expanded": () => String(!isFolded()),
                        onclick: () => toggleSidebar(),
                    },
                    Icons.Panel()
                ),
                () => (isFolded() ? "Expand sidebar" : "Collapse sidebar"),
                "right"
            )
        )
    );
};

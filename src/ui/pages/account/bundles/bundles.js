import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { bundlePictureUrl, executeCheatAction, fetchBundleCatalog } from "../../../services/api.js";
import { loadArt } from "../../../services/gamePictures.js";
import { isSearching, shownBySearch } from "../../../menu/pageSearch.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { ItemPicture } from "../../../components/views/account/components/ItemSlot.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import {
    failedFlip,
    notSaved,
    PressAll,
    PressGrid,
    PressHead,
    PressSide,
    PressSwitch,
    PressTile,
    usePress,
} from "../../../components/views/account/components/PressPage.js";
import { TabbedList, ToolsTray } from "../../../components/views/account/tabShared.js";
import {
    NO_CHARACTER,
    itemBonusText,
    joinClasses,
    readCharacterInPlay,
    useWriteStatus,
} from "../../../components/views/account/accountShared.js";
import { saveFailureReason } from "../../../components/views/account/autoSave.js";
import { announce } from "../../../components/inPlace.js";
import { NOT_GIVEN, ONCE, givesOf, packWords } from "../../../components/views/account/packWords.js";

const { div, img, p, span } = van.tags;

const BUY_POLL_INTERVAL_MS = 1000;
const BUY_POLL_ATTEMPTS = 10;
const BUY_ALL_WARNING = "Free up inventory space first, or items may be lost.";

// The page's two parts (Lumi, 2026-12-01): the gem shop's packs, and the starter packs its offers menu sells. Each tab
// keeps its own count. Only the gem shop's has Buy all: each starter pack puts its cape and outfit on, so they are
// bought one at a time, and that tab says so where Buy all would be (Lumi).
const TABS = [
    { id: "gem-shop", label: "Gem shop packs", about: BUY_ALL_WARNING },
    {
        id: "starter",
        label: "Starter packs",
        about: "Bought one at a time: each puts its cape and outfit on.",
        keywords: ["Offers", "Baby Troll", "Balloonfish", "Bubba the Seal"],
    },
];
const tabOf = (bundle) => (bundle.starter ? "starter" : "gem-shop");
const packWord = (n) => `pack${n === 1 ? "" : "s"}`;

// A pack without the free inventory slots it needs is dropped by the game (`slots`, from the catalog).
const slotsWords = ({ slots }) => `Needs ${slots} free inventory slot${slots === 1 ? "" : "s"}.`;
const notReceived = (bundle) => new Error(bundle.slots ? slotsWords(bundle) : "Didn't arrive. Try again.");
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const isOwned = (owned) => Number(owned) === 1;
const createDeferred = () => {
    let resolve;
    let reject;
    const promise = new Promise((resolvePromise, rejectPromise) => {
        resolve = resolvePromise;
        reject = rejectPromise;
    });
    return { promise, resolve, reject };
};

const waitingWords = (n) => (n === 1 ? "1 item waits in its slots." : `${n} items wait in its slots.`);

// The pack's picture from the running game: the gem shop's banner, or a starter pack's whole card from the offers menu.
// One that doesn't load goes away and leaves the name (`onGone`: the right side stands differently then).
const goneWithout = (art, onGone = () => {}) => {
    const [picture] = art.childNodes;
    picture.onerror = () => {
        art.hidden = true;
        onGone();
    };
};

// A pressed banner is as wide as the game draws it, 711 px, so its small words can be read: two banners to a line beside
// it, one where the window has no room for that, and there the picture takes all the rest.
const BANNER = 711;
const LINE = { one: 304, two: 2 * 304 + 6 };
const sideWidth = (width, gap) => {
    const free = width - gap;
    return Math.min(BANNER, free - (free - LINE.two >= BANNER ? LINE.two : LINE.one));
};

const BundlesTab = () => {
    const { loading, error, run: runLoad } = useAccountLoad({ label: "Bundles" });
    const catalogState = van.state([]);
    const bundleStates = new Map();
    const purchaseBlockMessage = van.state(null);
    const { status: buyAllStatus, run: runBuyAll } = useWriteStatus();
    const press = usePress({ sideWidth });
    const grids = new Map(
        TABS.map(({ id }) => [id, PressGrid({ className: id === "starter" ? "bundle-grid is-cards" : "bundle-grid" })])
    );
    let catalogCache = [];
    let listed = "";

    const getBundleState = (code, owned = 0) => {
        if (!bundleStates.has(code)) {
            const { status, run } = useWriteStatus();
            bundleStates.set(code, {
                bundle: van.state(null), // as last read
                owned: van.state(isOwned(owned) ? 1 : 0),
                pending: van.state(false),
                status,
                run,
                failed: van.state(null), // its switch's last failed save, a Buy all's too
            });
        }
        return bundleStates.get(code);
    };

    const isBuyable = (bundle) => {
        const state = getBundleState(bundle.code, bundle.owned);
        return !isOwned(state.owned.val) && !state.pending.val && !bundle.notOutYet;
    };

    // Not owned stands back dim, which only a screen reader needs in words, or a page without the pack's picture.
    const packTile = (bundle) => {
        const state = getBundleState(bundle.code);
        const owned = () => isOwned(state.owned.val);
        const drawn = van.state(Boolean(bundle.picture));
        const node = PressTile({
            press,
            id: bundle.code,
            name: bundle.name,
            note: () => {
                if (state.pending.val) return "Buying";
                if (bundle.notOutYet && !owned()) return "Not out yet";
                return span({ class: drawn.val ? "sr-only" : "" }, owned() ? "Owned" : "Not owned");
            },
            art: () => bundlePictureUrl(bundle.code),
            // By what it gives too, but not by what doesn't come with it.
            search: [
                bundle.code,
                ...bundle.items.flatMap(({ name, bonuses = [] }) => [name, ...bonuses.map(itemBonusText)]),
                packWords[bundle.code]?.pet?.[0] ?? "",
                ...(givesOf(bundle.code) ?? []).flatMap(([label, lines]) => (label === NOT_GIVEN ? [] : lines)),
            ].join(" "),
            failed: () => notSaved(failedFlip(state.failed, owned()), owned() ? "Not saved" : "Not bought"),
            bare: () => !owned(),
        });
        const [art] = node.childNodes;
        if (bundle.picture) goneWithout(art, () => (drawn.val = false));
        else art.remove();
        return node;
    };

    // What its switch means now, or why it can't be used.
    const switchNote = (state) => {
        const bundle = state.bundle.val;
        if (state.pending.val) return "Buying. This takes a few seconds.";
        if (isOwned(state.owned.val)) return bundle.locked || "Off marks it as not received. Its items stay.";
        if (bundle.notOutYet) return "Not out yet.";
        // Items an un-buy couldn't move wait in the chest slots the pack gives.
        if (bundle.waiting) return `${waitingWords(bundle.waiting)} Buy it again to get them.`;
        if (bundle.returns) return "Its items were given before, so it comes without them.";
        if (bundle.unknown) return "What it gives isn't known yet, so keep a few inventory slots free.";
        // Said before it is bought, also where the sheet covers the tab's own words.
        const puts = bundle.outfit
            ? "Puts its cape and outfit on: take a worn outfit off first."
            : bundle.starter && "Puts its cape on.";
        return [puts, bundle.slots && slotsWords(bundle)].filter(Boolean).join(" ");
    };

    // A pressed pack: its picture, a switch like every has-or-hasn't thing (Lumi, 2026-11-27), and what it gives. On buys
    // it (the game's cheat, then a few seconds until the game shows it received), off un-buys it (the game's unbuy): its
    // items stay, and the slots it gave go as if never bought.
    const packDetail = (code) => {
        const state = getBundleState(code);
        const { name, picture, starter, notOutYet, items } = state.bundle.rawVal;
        void loadArt(
            "item",
            items.map(({ item }) => item)
        );
        const image = picture && img({ alt: "", src: bundlePictureUrl(code) });
        const head = PressHead({ art: image || null, name });
        const [art] = head.childNodes;
        const drawn = van.state(Boolean(image));
        art.hidden = !image;
        if (image) goneWithout(art, () => (drawn.val = false));
        const gives = notOutYet ? [] : givesOf(code);
        return div(
            {
                class: () => joinClasses("press-lines bundle-pack", starter && drawn.val && "is-card"),
                "data-code": code,
            },
            head,
            div(
                { class: "bundle-pack__body" },
                PressSwitch({
                    label: "Owned",
                    thing: name,
                    note: () => switchNote(state),
                    checked: () => isOwned(state.owned.val),
                    // Buy all buys the packs it asked about; a flip meanwhile would race it.
                    disabled: () =>
                        buyAllStatus.val === "loading" ||
                        Boolean(isOwned(state.owned.val) ? state.bundle.val.locked : state.bundle.val.notOutYet),
                    failed: state.failed,
                    onFlip: (on) => (on ? buyBundle(state) : unbuyBundle(state)),
                }),
                items.length
                    ? div(
                          { class: joinClasses("bundle-items", items.length > 4 && "is-many") },
                          ...items.map(({ item, name: called, amount, bonuses = [] }) =>
                              div(
                                  { class: "bundle-item" },
                                  span(ItemPicture(item, { box: 48, size: 44, most: 48 })),
                                  div(
                                      div({ class: "bundle-item__name" }, called),
                                      amount > 1 || !bonuses.length
                                          ? div({ class: "bundle-item__amount" }, amount.toLocaleString("en-US"))
                                          : null,
                                      ...bonuses.map((bonus) =>
                                          div({ class: "bundle-item__amount" }, itemBonusText(bonus))
                                      )
                                  )
                              )
                          )
                      )
                    : null,
                gives
                    ? div(
                          { class: "bundle-gives" },
                          ...gives.map(([label, lines]) =>
                              div(
                                  {
                                      class: "bundle-gives__part",
                                      // Bought again, a pack brings none of what the game adds once.
                                      hidden: () =>
                                          label === ONCE &&
                                          !isOwned(state.owned.val) &&
                                          Boolean(state.bundle.val.returns),
                                  },
                                  div({ class: "bundle-gives__label" }, label),
                                  div(...lines.map((line) => div({ class: "bundle-gives__line" }, line)))
                              )
                          )
                      )
                    : p({ class: "bundle-about" }, "Its bonuses aren't known yet.")
            )
        );
    };
    // Buy all and the counts cover the open tab's bundles the top bar's search shows (#28).
    const shownBundles = (tabId) =>
        catalogState.val.filter((bundle) => tabOf(bundle) === tabId && shownBySearch(getBundleState(bundle.code).row));
    const getBuyableBundles = (tabId) => shownBundles(tabId).filter(isBuyable);

    // A bundle's items go to the character in play; at character select they would land on placeholders.
    const ensurePlayerSelected = async () => {
        try {
            await readCharacterInPlay();
            purchaseBlockMessage.val = null;
            return true;
        } catch (caughtError) {
            if (caughtError.message !== NO_CHARACTER)
                console.error("[bundles] Active character check failed:", caughtError);
            purchaseBlockMessage.val =
                caughtError.message === NO_CHARACTER ? NO_CHARACTER : "Could not tell who is in play. Try again.";
            return false;
        }
    };

    // The open tab, shared with the list: a question belongs to the tab it was asked on.
    const activeTab = van.state(TABS[0].id);

    // Buy all only adds, but a full inventory drops what a bundle gives, so it asks in the tray first (#25).
    const askThenBuyAll = async (e, ask, tabId) => {
        const from = e.currentTarget;
        if (buyAllStatus.val === "loading" || getBuyableBundles(tabId).length === 0) return undefined;
        const selected = await ensurePlayerSelected();
        // Another tab opened while it checked: that tab's tray isn't this one's to ask or fail in.
        if (activeTab.val !== tabId) return undefined;
        // Said on the tray's line, like any failure of its tool.
        if (!selected)
            return runBuyAll(() => {
                throw new Error(purchaseBlockMessage.val ?? NO_CHARACTER);
            });
        const asked = () => getBuyableBundles(tabId).map((bundle) => bundle.code);
        const askBuy = () => {
            const n = asked().length;
            return ask({
                question: `Buy ${n} ${packWord(n)}? ${BUY_ALL_WARNING}`,
                confirmLabel: n === 1 ? "Buy it" : "Buy them",
                from,
                quiet: true,
                lowers: asked,
                again: askBuy,
                // The bundles the answer confirmed, though the search changes while it runs. The tray reads out a
                // failure; a Buy all that worked is read out here, as Disable all's is.
                onConfirm: () =>
                    buyAllBundles(getBuyableBundles(tabId)).then(
                        (result) => result?.ok && !result.cancelled && announce("Buy all: done")
                    ),
            });
        };
        askBuy();
        return undefined;
    };

    // Counted over the open tab's bundles the search shows, like Buy all.
    const totals = (tabId) => {
        const bundles = shownBundles(tabId);
        const owned = bundles.filter((bundle) => isOwned(getBundleState(bundle.code).owned.val)).length;
        const queued = bundles.filter((bundle) => getBundleState(bundle.code).pending.val).length;
        return { total: bundles.length, owned, queued };
    };

    const applyCatalog = (catalog) => {
        catalogCache = catalog; // the game's order: release order (getAllBundles)

        for (const bundle of catalog) {
            const state = getBundleState(bundle.code, bundle.owned);
            state.bundle.val = bundle;
            state.owned.val = bundle.owned;
            if (bundle.owned === 1) state.pending.val = false;
        }

        const now = JSON.stringify(
            catalog.map(({ code, name, picture, notOutYet, items }) => [code, name, picture, notOutYet, items])
        );
        if (now !== listed) {
            listed = now;
            side.forget();
            if (!catalog.some(({ code }) => code === press.open.rawVal)) press.close();
            for (const [tabId, grid] of grids)
                grid.replaceChildren(
                    ...catalog
                        .filter((bundle) => tabOf(bundle) === tabId)
                        .map((bundle) => (getBundleState(bundle.code).row = packTile(bundle)))
                );
        }
        catalogState.val = catalog; // once the tiles are made: the counts read them
    };

    // An older read answering after a newer one would put back what the game held before it, and so would a read
    // that started before an Unbuy landed: that one reads again.
    let catalogReads = 0;
    let catalogShown = 0;
    let unbuysLanded = 0;
    const refreshCatalog = async () => {
        // ponytail: at most three reads; Unbuys landing nonstop would show the third read.
        for (let tries = 1; ; tries++) {
            const read = ++catalogReads;
            const landed = unbuysLanded;
            const catalog = await fetchBundleCatalog();
            if (landed !== unbuysLanded && tries < 3) continue;
            if (read > catalogShown) {
                catalogShown = read;
                applyCatalog(catalog);
            }
            return catalogCache;
        }
    };

    const pollForOwnership = async (code, state) => {
        for (let attempt = 0; attempt < BUY_POLL_ATTEMPTS; attempt += 1) {
            await delay(BUY_POLL_INTERVAL_MS);
            await refreshCatalog();
            if (isOwned(state.owned.val)) return true;
        }
        return false;
    };

    const pollForOwnershipBatch = async (entries) => {
        const pendingEntries = new Map(entries.map((entry) => [entry.bundle.code, entry]));

        for (let attempt = 0; attempt < BUY_POLL_ATTEMPTS && pendingEntries.size; attempt += 1) {
            await delay(BUY_POLL_INTERVAL_MS);
            await refreshCatalog();

            for (const [code, entry] of pendingEntries) {
                if (!isOwned(entry.state.owned.val)) continue;
                entry.confirmation.resolve();
                pendingEntries.delete(code);
            }
        }

        return pendingEntries;
    };

    // After a failed Buy or Unbuy the game may hold either state, so the rows read it again (once for a Buy all). A
    // failure while that read runs reads once more after it, since the running read may predate its write.
    let failureRead = null;
    let readAgain = false;
    const readAfterFailure = () => {
        if (failureRead) return void (readAgain = true);
        failureRead = refreshCatalog()
            .catch(() => {}) // ponytail: the rows stay as they were; Refresh reads them again
            .finally(() => {
                failureRead = null;
                if (readAgain) {
                    readAgain = false;
                    readAfterFailure();
                }
            });
    };
    const failed = (what, caughtError) => {
        console.error(`[bundles] ${what}:`, caughtError);
        readAfterFailure();
    };

    async function buyBundle(state) {
        const { code } = state.bundle.val;
        if (buyAllStatus.val === "loading" || isOwned(state.owned.val) || state.pending.val) return { cancelled: true };
        return state.run(
            async () => {
                if (!(await ensurePlayerSelected())) throw new Error(purchaseBlockMessage.val ?? NO_CHARACTER);

                state.pending.val = true;
                try {
                    await executeCheatAction(`buy ${code}`);
                    const confirmed = await pollForOwnership(code, state);
                    if (!confirmed) throw notReceived(state.bundle.val);
                } finally {
                    state.pending.val = false;
                }
            },
            { onError: (caughtError) => failed(`Buy failed for ${code}`, caughtError) }
        );
    }

    async function buyAllBundles(confirmed) {
        if (buyAllStatus.val === "loading") return;
        return runBuyAll(async () => {
            if (!(await ensurePlayerSelected())) {
                throw new Error(purchaseBlockMessage.val ?? NO_CHARACTER);
            }

            // One bought or queued meanwhile (its own Buy) is left out.
            const bundles = confirmed.filter(isBuyable);
            if (!bundles.length) return { cancelled: true };

            let queueTail = Promise.resolve();
            const queueSequentially = (task) => {
                const request = queueTail.then(task, task);
                queueTail = request.catch(() => undefined);
                return request;
            };
            const entries = bundles.map((bundle) => {
                const state = getBundleState(bundle.code, bundle.owned);
                const entry = {
                    bundle,
                    state,
                    confirmation: createDeferred(),
                    queued: false,
                    request: null,
                    result: null,
                };

                state.failed.val = null;
                entry.result = state.run(
                    async () => {
                        try {
                            entry.request = queueSequentially(async () => {
                                state.pending.val = true;
                                await executeCheatAction(`buy ${bundle.code}`);
                                entry.queued = true;
                            });
                            await entry.request;
                            await entry.confirmation.promise;
                        } finally {
                            state.pending.val = false;
                        }
                    },
                    {
                        // Said where a flip's failure is: on its switch, and under its picture.
                        onError: (caughtError) => {
                            state.failed.val = { reason: saveFailureReason(caughtError), on: false };
                            failed(`Buy failed for ${bundle.code}`, caughtError);
                        },
                    }
                );
                return entry;
            });

            await Promise.allSettled(entries.map((entry) => entry.request));
            const queued = entries.filter((entry) => entry.queued);

            if (queued.length) {
                try {
                    const pending = await pollForOwnershipBatch(queued);
                    for (const entry of pending.values()) {
                        entry.confirmation.reject(notReceived(entry.bundle));
                    }
                } catch (caughtError) {
                    console.error("[bundles] Ownership poll failed after Buy All:", caughtError);
                    // One a newer read showed owned is bought; every other waits for nothing more.
                    for (const entry of queued) {
                        if (isOwned(entry.state.owned.val)) entry.confirmation.resolve();
                        else entry.confirmation.reject(caughtError);
                    }
                }
            }

            const results = await Promise.all(entries.map((entry) => entry.result));
            if (results.some(({ ok }) => !ok)) throw new Error("Some packs didn't arrive. Each says why.");
        });
    }

    async function unbuyBundle(state) {
        const { code } = state.bundle.val;
        if (buyAllStatus.val === "loading" || !isOwned(state.owned.val) || state.pending.val)
            return { cancelled: true };
        return state.run(
            async () => {
                // The game's unbuy: the received mark goes, and the chest and inventory slots the pack gave go back
                // as if never bought, their items moved in. It refuses (thrown) when it changed nothing.
                await executeCheatAction(`unbuy ${code}`);
                unbuysLanded++;
                state.owned.val = 0;
                state.pending.val = false;
                // Read the game again: items that couldn't move wait in the pack's slots (`waiting`).
                await refreshCatalog().catch(() => {}); // ponytail: it shows un-bought; Refresh reads the rest
            },
            { onError: (caughtError) => failed(`Unbuy failed for ${code}`, caughtError) }
        );
    }

    // ---- Nothing pressed: how many packs there are and are owned, and Buy all on the gem shop's tab. ----
    const trays = [];
    const restOf = (tab) => {
        const tray = ToolsTray({
            activeId: van.state(tab.id),
            busy: () => buyAllStatus.val === "loading",
            toolsLabel: () => {
                const { total } = totals(tab.id);
                return isSearching() ? `${total} matching ${packWord(total)}` : `All ${total} ${packWord(total)}`;
            },
            tools: (_, ask) =>
                tab.id === "starter"
                    ? []
                    : [
                          ActionButton({
                              label: "Buy all",
                              status: buyAllStatus,
                              disabled: () => loading.val || getBuyableBundles(tab.id).length === 0,
                              onClick: (e) => {
                                  e.preventDefault();
                                  return askThenBuyAll(e, ask, tab.id);
                              },
                          }),
                      ],
        });
        trays.push(tray);
        return div(
            {
                class: "press-values press-values--all bundle-all",
                "data-tab": tab.id,
                hidden: () => activeTab.val !== tab.id,
            },
            div({ class: "press-values__where", hidden: () => Boolean(tray.asking.val) }, () => {
                const { owned, queued } = totals(tab.id);
                return `${owned} owned${queued ? ` · ${queued} buying` : ""}`;
            }),
            tray.node,
            p({ class: "bundle-about", hidden: () => Boolean(tray.asking.val) }, tab.about)
        );
    };

    const list = TabbedList({
        name: "Bundles",
        activeId: activeTab,
        page: "account.bundles",
        busy: () => buyAllStatus.val === "loading",
        onTab: press.close,
        tabs: TABS.map(({ id, label }) => ({
            id,
            label,
            content:
                id === "starter"
                    ? grids.get(id)
                    : [
                          div({ class: "press-line", hidden: () => !press.sheet.val }, PressAll(press, "Buy all")),
                          grids.get(id),
                      ],
        })),
    });
    const side = PressSide({
        press,
        list,
        name: "Pack",
        rest: div(...TABS.map(restOf)),
        detail: packDetail,
        on: () => catalogState.val.length > 0,
    });

    const load = () => runLoad(refreshCatalog);
    load();
    // Only the player's own Refresh takes back what failed.
    const refresh = () => {
        for (const state of bundleStates.values()) state.failed.val = null;
        for (const tray of trays) tray.clear();
        return load();
    };

    return PersistentAccountListPage({
        rootClass: "tab-container scroll-container press-page bundles-page",
        title: "Bundles",
        description: "Packs the account has received. No gems or pets.",
        actions: RefreshButton({
            onRefresh: refresh,
            disabled: () => loading.val || buyAllStatus.val === "loading",
        }),
        state: { loading, error },
        loadingText: "Reading bundles",
        errorTitle: "Couldn't read bundles",
        initialWrapperClass: "account-list",
        body: div({ class: "account-list account-list--tabbed bundles-page" }, list, side),
    });
};

// Its lines, for the menu's search.
const lines = async () =>
    (await fetchBundleCatalog()).map(({ name, items }) => [name, items.map((item) => item.name).join(", ")]);

export default definePage({
    id: "account.bundles",
    world: "account",
    system: "Bundles",
    description: "Which bundles the account has received, and buying or unbuying them.",
    keywords: ["Gem shop", "Packs"],
    tabs: TABS.map((tab) => ({ id: tab.id, label: tab.label, keywords: tab.keywords })),
    lines,
    component: BundlesTab,
});

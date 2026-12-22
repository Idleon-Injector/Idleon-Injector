import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { bundlePictureUrl, executeCheatAction, fetchBundleCatalog } from "../../../services/api.js";
import { isSearching, shownBySearch } from "../../../menu/pageSearch.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { AccountRow } from "../../../components/views/account/components/AccountRow.js";
import { StateSwitch } from "../../../components/views/account/components/StateSwitch.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import { TabbedList, toolsPerTab } from "../../../components/views/account/tabShared.js";
import {
    NO_CHARACTER,
    createStaticRowReconciler,
    readCharacterInPlay,
    useWriteStatus,
} from "../../../components/views/account/accountShared.js";
import { saveFailureReason } from "../../../components/views/account/autoSave.js";
import { Said, announce, useSaid } from "../../../components/inPlace.js";

const { div, img, span } = van.tags;

const BUY_POLL_INTERVAL_MS = 1000;
const BUY_POLL_ATTEMPTS = 10;
const BUY_ALL_WARNING = "Free up inventory space first, or items may be lost.";

// The page's two parts (Lumi, 2026-12-01): the gem shop's packs, and the starter packs its offers menu sells. Each tab
// keeps its own count. Only the gem shop's has Buy all: each starter pack puts its cape and outfit on, so they are
// bought one card at a time, and that tab's tray says so where Buy all would be (Lumi).
const TABS = [
    { id: "gem-shop", label: "Gem shop packs", word: "gem shop pack" },
    {
        id: "starter",
        label: "Starter packs",
        word: "starter pack",
        keywords: ["Offers", "Baby Troll", "Balloonfish", "Bubba the Seal"],
    },
];
const tabOf = (bundle) => (bundle.starter ? "starter" : "gem-shop");
const packWord = (tabId, n) => `${TABS.find((tab) => tab.id === tabId).word}${n === 1 ? "" : "s"}`;

// A pack without the free inventory slots it needs is dropped by the game (`slots`, from the catalog).
const notReceived = (bundle) =>
    new Error(
        bundle.slots
            ? `Needs ${bundle.slots} free inventory slot${bundle.slots === 1 ? "" : "s"}.`
            : "Didn't arrive. Try again."
    );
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

// A bundle: its picture and name, and a switch like every has-or-hasn't list (Lumi, 2026-11-27). On buys it (the game's
// cheat, then a few seconds until the game shows it received), off un-buys it (the game's unbuy): its items stay, and
// the slots it gave go as if never bought. The switch's word says "Buying" while a buy waits on the game and "Owned"
// once it has it. A single flip's failure is said on the switch; a Buy all's on the row's line under the name, which
// the tray's line points to.
// A pack the game lists but doesn't sell yet (the catalog's `notOutYet`: no picture in its files) can't be bought.
const notOutYet = (bundle, state) => bundle.notOutYet && !isOwned(state.owned.val);
const waitingWords = (n) => (n === 1 ? "1 item waits in its slots." : `${n} items wait in its slots.`);

// The pack's picture from the running game, the gem shop's banner, with its name small underneath (Lumi, 2026-11-27).
// One that doesn't load goes away and leaves the name as it was. The name stays for search and screen readers.
// A starter pack's is its whole card from the game's offers menu (268x446), which bundles.css sizes.
const BundlePicture = (bundle) => {
    // Most banners are 711x130: the size holds the row's room until the picture comes.
    const picture = img({
        class: "bundle-picture",
        src: bundlePictureUrl(bundle.code),
        alt: "",
        loading: "lazy",
        width: bundle.starter ? 268 : 711,
        height: bundle.starter ? 446 : 130,
    });
    // A banner shows at half the game's size, so a narrower banner stays narrower (bundles.css).
    if (!bundle.starter)
        picture.onload = () => picture.style.setProperty("--bundle-picture-w", `${picture.naturalWidth / 2}px`);
    picture.onerror = () => (picture.hidden = true);
    return picture;
};

const BundleRow = ({ bundle, state, buyAllStatus, onBuy, onUnbuy }) =>
    AccountRow({
        // A starter pack is a card, its name and switch under its picture, like the game's offers menu (bundles.css).
        rowClass: bundle.starter ? "bundle-row bundle-card" : "bundle-row",
        // The game's code stays off the page; the row keeps it for the page search ("bun_a") and its own tests.
        rowProps: { "data-change-label": bundle.name, "data-code": bundle.code, "data-search": bundle.code },
        info: div(
            { class: "account-row__name-group" },
            bundle.picture ? BundlePicture(bundle) : null,
            span({ class: "account-row__name" }, bundle.name),
            // Items an Unbuy couldn't move wait in the chest slots the pack gives (the catalog's `waiting`).
            span(
                {
                    class: "bundle-row__waiting",
                    hidden: () => isOwned(state.owned.val) || !state.waiting.val,
                },
                () => `${waitingWords(state.waiting.val)} Buy it again to get them.`
            ),
            Said({ said: state.said.said, className: "said--line bundle-row__said", kinds: ["failed"] })
        ),
        controls: StateSwitch({
            checked: () => isOwned(state.owned.val),
            words: () =>
                state.pending.val
                    ? "Buying"
                    : isOwned(state.owned.val)
                      ? "Owned"
                      : notOutYet(bundle, state)
                        ? "Not out yet"
                        : "",
            name: bundle.name,
            // Buy all buys the bundles it asked about; a flip meanwhile would race it.
            disabled: () => buyAllStatus.val === "loading" || notOutYet(bundle, state),
            ownStatus: true,
            onFlip: (on) => (on ? onBuy(bundle, state) : onUnbuy(bundle, state)),
        }),
    });

const BundlesTab = () => {
    const { loading, error, run: runLoad } = useAccountLoad({ label: "Bundles" });
    const catalogState = van.state([]);
    const bundleStates = new Map();
    const purchaseBlockMessage = van.state(null);
    const { status: buyAllStatus, run: runBuyAll } = useWriteStatus();
    const lists = new Map(
        TABS.map((tab) => {
            const node = div({ class: tab.id === "starter" ? "bundle-cards" : "account-item-stack bundles-list" });
            return [tab.id, { node, reconcile: createStaticRowReconciler(node) }];
        })
    );
    let catalogCache = [];

    const getBundleState = (code, owned = 0) => {
        if (!bundleStates.has(code)) {
            const { status, run } = useWriteStatus();
            bundleStates.set(code, {
                owned: van.state(isOwned(owned) ? 1 : 0),
                pending: van.state(false),
                waiting: van.state(0),
                status,
                run,
                said: useSaid(),
            });
        }
        return bundleStates.get(code);
    };

    const isBuyable = (bundle) => {
        const state = getBundleState(bundle.code, bundle.owned);
        return !isOwned(state.owned.val) && !state.pending.val && !notOutYet(bundle, state);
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
                // Names the open tab's packs: Buy all buys only those.
                question: `Buy ${n} ${packWord(tabId, n)}? ${BUY_ALL_WARNING}`,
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
        catalogState.val = catalogCache;

        for (const bundle of catalogCache) {
            const state = getBundleState(bundle.code, bundle.owned);
            state.owned.val = bundle.owned;
            state.waiting.val = bundle.waiting ?? 0;
            if (bundle.owned === 1) state.pending.val = false;
        }

        for (const [tabId, list] of lists) {
            const bundles = catalogCache.filter((bundle) => tabOf(bundle) === tabId);
            list.reconcile(bundles.map((bundle) => `${bundle.code}:${bundle.name}:${bundle.picture}`).join("|"), () =>
                bundles.map((bundle) => {
                    const state = getBundleState(bundle.code, bundle.owned);
                    state.row = BundleRow({ bundle, state, buyAllStatus, onBuy: buyBundle, onUnbuy: unbuyBundle });
                    return state.row;
                })
            );
        }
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
    // `onLine`: Buy all's failures are said on each row's line (the tray points there); a single flip's on its switch.
    const failed = (state, what, caughtError, { onLine = false } = {}) => {
        console.error(`[bundles] ${what}:`, caughtError);
        if (onLine) state.said.say("failed", saveFailureReason(caughtError));
        readAfterFailure();
    };

    async function buyBundle(bundle, state) {
        if (buyAllStatus.val === "loading" || isOwned(state.owned.val) || state.pending.val) return { cancelled: true };
        state.said.clear();
        return state.run(
            async () => {
                if (!(await ensurePlayerSelected())) throw new Error(purchaseBlockMessage.val ?? NO_CHARACTER);

                state.pending.val = true;
                try {
                    await executeCheatAction(`buy ${bundle.code}`);
                    const confirmed = await pollForOwnership(bundle.code, state);
                    if (!confirmed) throw notReceived(bundle);
                } finally {
                    state.pending.val = false;
                }
            },
            { onError: (caughtError) => failed(state, `Buy failed for ${bundle.code}`, caughtError) }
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

                state.said.clear();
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
                        onError: (caughtError) =>
                            failed(state, `Buy failed for ${bundle.code}`, caughtError, { onLine: true }),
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
            if (results.some(({ ok }) => !ok)) throw new Error("Some bundles didn't arrive. Their lines say why.");
        });
    }

    async function unbuyBundle(bundle, state) {
        if (buyAllStatus.val === "loading" || !isOwned(state.owned.val) || state.pending.val)
            return { cancelled: true };
        state.said.clear();
        return state.run(
            async () => {
                // The game's unbuy: the received mark goes, and the chest and inventory slots the pack gave go back
                // as if never bought, their items moved in. It refuses (thrown) when it changed nothing.
                await executeCheatAction(`unbuy ${bundle.code}`);
                unbuysLanded++;
                state.owned.val = 0;
                state.pending.val = false;
                // Read the game again: items that couldn't move wait in the pack's slots (`waiting`).
                await refreshCatalog().catch(() => {}); // ponytail: the row shows it un-bought; Refresh reads the rest
            },
            { onError: (caughtError) => failed(state, `Unbuy failed for ${bundle.code}`, caughtError) }
        );
    }

    const load = () => runLoad(refreshCatalog);
    load();

    return PersistentAccountListPage({
        rootClass: "tab-container scroll-container",
        title: "Bundles",
        description:
            "Bundles the account has received. Off marks one as not received; its items stay. No gems or pets.",
        actions: RefreshButton({
            onRefresh: load,
            disabled: () => loading.val || buyAllStatus.val === "loading",
        }),
        state: { loading, error },
        loadingText: "Reading bundles",
        errorTitle: "Couldn't read bundles",
        initialWrapperClass: "account-list",
        body: div(
            { class: "account-list account-list--tabbed" },
            TabbedList({
                name: "Bundles",
                activeId: activeTab,
                page: "account.bundles",
                busy: () => buyAllStatus.val === "loading",
                tabs: TABS.map((tab) => ({ id: tab.id, label: tab.label, content: lists.get(tab.id).node })),
                tools: toolsPerTab({
                    "gem-shop": (ask) =>
                        div(
                            { class: "tabbed-list__tool-group" },
                            ActionButton({
                                label: "Buy all",
                                status: buyAllStatus,
                                disabled: () => loading.val || getBuyableBundles("gem-shop").length === 0,
                                onClick: (e) => {
                                    e.preventDefault();
                                    return askThenBuyAll(e, ask, "gem-shop");
                                },
                            })
                        ),
                    // As seen in game: the cape goes on when the cape slot is free, else into the inventory.
                    starter: () =>
                        span(
                            { class: "tabbed-list__tools-note" },
                            "Buying one puts its cape and any outfit on the character in play, or the cape in the inventory if one is worn."
                        ),
                }),
                toolsLabel: (activeId) => {
                    const { total, owned, queued } = totals(activeId.val);
                    const words = packWord(activeId.val, total);
                    const all = isSearching() ? `${total} matching ${words}` : `All ${total} ${words}`;
                    return `${all} · ${owned} owned${queued ? ` · ${queued} buying` : ""}`;
                },
            })
        ),
    });
};

// Its lines, for the menu's search.
const lines = async () => (await fetchBundleCatalog()).map(({ name }) => [name]);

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

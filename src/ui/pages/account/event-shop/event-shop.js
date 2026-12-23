/**
 * Account - Event Shop
 *
 * Which Event Shop items the account owns: OptionsListAccount[311] holds one letter per owned item (Number2Letter),
 * edited without spending event points. One list in the game's order, the bonus first, each with an Owned switch. Own
 * all and Remove all sit in the tray and act on the items the top bar's search shows; Remove all asks in the tray.
 *
 * Three items' real buy also gives something once (cardifiers, Shells, Omega Balls). The game side plans what owning an
 * item writes (src/cheats/helpers/eventShop.js, as `unlock eventshop` does), and the page saves that as one: the item
 * and what it gives land together or not at all, and Undo takes both back.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { gga, readCList, readComputed } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { isSearching, shownBySearch } from "../../../menu/pageSearch.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { rowPictures } from "../../../components/views/account/components/GamePicture.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import { AccountRow, RowTitles } from "../../../components/views/account/components/AccountRow.js";
import { StateSwitch } from "../../../components/views/account/components/StateSwitch.js";
import { ListPanel } from "../../../components/views/account/tabShared.js";
import {
    cleanName,
    createStaticRowReconciler,
    oneAtATime,
    unwrapH,
    useWriteStatus,
    writeManyVerified,
    writeVerified,
} from "../../../components/views/account/accountShared.js";

const { div } = van.tags;
const OWNERSHIP_PATH = "OptionsListAccount[311]";
// What an item does beyond its line, in short: said under its name.
const ROW_NOTES = {
    7: "Royal Vote Button adds another 13%, for 30% in all.",
    10: "Reenter town to see the 12 new storage slots.",
    11: "Reenter town to see the 16 new storage slots.",
    16: "Gilded Vote Button adds another 17%, for 30% in all.",
};

const readSnapshot = async () => {
    const [rawCatalog, rawCodes, rawOwnership, gifts] = await Promise.all([
        readCList("NinjaInfo[39]"),
        gga("Number2Letter"),
        gga(OWNERSHIP_PATH),
        readComputed("eventShop", "gifts"),
    ]);
    const definitions = toIndexedArray(unwrapH(rawCatalog));
    const codes = toIndexedArray(unwrapH(rawCodes));
    const ownership = typeof rawOwnership === "string" ? rawOwnership : "";
    if (!definitions.length || definitions.length % 2 !== 0 || !codes.length) {
        throw new Error("The game sent no Event Shop items. Refresh.");
    }

    const catalog = [];
    const usedCodes = new Set();
    for (let index = 0; index < definitions.length / 2; index++) {
        const descriptor = definitions[index * 2];
        const cost = definitions[index * 2 + 1];
        const code = codes[index];
        const separator = typeof descriptor === "string" ? descriptor.indexOf("@") : -1;
        const name = separator > 0 ? cleanName(descriptor.slice(0, separator)) : "";
        const effect = separator > 0 ? cleanName(descriptor.slice(separator + 1)) : "";
        if (
            !name ||
            !effect ||
            !["number", "string"].includes(typeof cost) ||
            String(cost).trim() === "" ||
            !Number.isFinite(Number(cost)) ||
            Number(cost) < 0 ||
            typeof code !== "string" ||
            Array.from(code).length !== 1 ||
            usedCodes.has(code)
        ) {
            throw new Error(`The game's Event Shop item ${index + 1} can't be read. Refresh.`);
        }
        usedCodes.add(code);
        // What it gives once ("Shells"), and whether owning it here gave that already since the game started.
        const { gives, given } = gifts.find((gift) => gift.index === index) ?? {};
        catalog.push({ index, code, name, effect, cost: Number(cost), gives, given });
    }
    return { catalog, ownership };
};

const EventShopTab = () => {
    // A switch flipped while another write runs waits its turn (and reads the game again then), so it isn't lost. A
    // reload waits for them all.
    const inTurn = oneAtATime();
    const { loading, error, run: runLoad } = useAccountLoad({ label: "Event Shop", busy: inTurn.busy });
    const busy = van.state(false);
    const ready = van.state(false);
    const bulk = useWriteStatus();
    const rows = new Map();
    const listNode = div();
    const pictures = rowPictures({ kind: "event-shop" });
    const reconcileRows = createStaticRowReconciler(listNode);

    const applySnapshot = ({ catalog, ownership }) => {
        // An item the game's catalog no longer lists leaves the tray's count too.
        for (const index of rows.keys()) if (!catalog.some((entry) => entry.index === index)) rows.delete(index);
        for (const entry of catalog) {
            if (!rows.has(entry.index)) rows.set(entry.index, { entry: van.state(entry), owned: van.state(false) });
            const row = rows.get(entry.index);
            row.entry.val = entry;
            row.owned.val = ownership.includes(entry.code);
        }
        reconcileRows(catalog.map((entry) => entry.index).join(","), () =>
            catalog.map(({ index, gives }) => {
                const row = rows.get(index);
                row.node = AccountRow({
                    rowClass: () => `eventshop-row ${pictures.rowClass()}`,
                    info: [
                        pictures.of(String(index)),
                        RowTitles({
                            bonus: () => row.entry.val.effect,
                            name: () => `${row.entry.val.name} · ${row.entry.val.cost.toLocaleString("en-US")} points`,
                            // Off again after it gave its thing: said before the flip, as on again gives no more.
                            note: gives
                                ? () => (row.entry.val.given && !row.owned.val ? `Already gave its ${gives}.` : "")
                                : ROW_NOTES[index],
                        }),
                    ],
                    controls: StateSwitch({
                        checked: () => row.owned.val,
                        // The word shows only when on: "Not owned" would repeat down the list.
                        words: ["Owned", ""],
                        name: () => row.entry.val.name,
                        disabled: () => !ready.val,
                        ownStatus: true,
                        onFlip: (owned) => setOwnership(owned, [index]),
                    }),
                });
                return row.node;
            })
        );
        ready.val = true;
    };

    const load = async () => {
        if (busy.val) return;
        busy.val = true;
        ready.val = false;
        try {
            await runLoad(async () => {
                const snapshot = await readSnapshot();
                await pictures.load(snapshot.catalog.map(({ index }) => String(index)));
                applySnapshot(snapshot);
            });
        } finally {
            busy.val = false;
        }
    };

    // Owns the items with what they give once, and shows them owned. One whose counter can't be read stays off.
    const own = async (targets, { catalog, ownership }) => {
        const { writes, left } = await readComputed("eventShop", "plan", [targets.map((entry) => entry.index)]);
        if (writes.length > 1)
            await writeManyVerified(writes).catch((error) => {
                throw error.message === "changed since" ? new Error("Changed meanwhile. Try again.") : error;
            });
        else if (writes.length) await writeVerified(writes[0].path, writes[0].value);
        const stays = (entry) => left.some(({ index }) => index === entry.index);
        const landed = new Set(targets.filter((entry) => !stays(entry)));
        applySnapshot({
            catalog: catalog.map((entry) => (landed.has(entry) && entry.gives ? { ...entry, given: true } : entry)),
            ownership: writes.length ? writes[writes.length - 1].value : ownership, // the ownership goes last
        });
        if (left.length) {
            const names = targets.filter(stays).map((entry) => entry.name);
            throw new Error(
                `Can't read your ${left.map(({ gives }) => gives).join(" and ")}. ${names.join(" and ")} stay${names.length === 1 ? "s" : ""} off.`
            );
        }
    };

    // Owns (or removes) the items `indexes` names, from the letters the game holds now. Returns the save's outcome, so a
    // switch can say why it failed.
    const setOwnership = (owned, indexes, write = useWriteStatus()) =>
        inTurn(() =>
            write.run(async () => {
                busy.val = true;
                let targets = null; // set once the save is under way
                try {
                    const snapshot = await readSnapshot();
                    applySnapshot(snapshot);
                    const changed = snapshot.catalog.filter(
                        (entry) => indexes.includes(entry.index) && snapshot.ownership.includes(entry.code) !== owned
                    );
                    if (!changed.length) return { cancelled: true };
                    targets = changed;
                    if (owned) return await own(targets, snapshot);
                    const codes = new Set(targets.map((entry) => entry.code));
                    const next = Array.from(snapshot.ownership)
                        .filter((code) => !codes.has(code))
                        .join("");
                    await writeVerified(OWNERSHIP_PATH, next);
                    applySnapshot({ catalog: snapshot.catalog, ownership: next });
                } catch (caught) {
                    // A write that failed may have landed: the list shows what the game holds now. When that can't
                    // be read either, the switches wait for a Refresh instead of showing what may be old.
                    if (!targets) throw caught;
                    const now = await readSnapshot().catch(() => null);
                    if (!now) {
                        ready.val = false;
                        throw new Error(`${caught.message.replace(/\.?$/, ".")} It may have saved. Refresh.`);
                    }
                    applySnapshot(now);
                    // Only the answer was lost: the items are owned, and what they give landed with them.
                    if (owned && targets.every((entry) => now.ownership.includes(entry.code))) return undefined;
                    throw caught;
                } finally {
                    busy.val = false;
                }
            })
        );

    // The items the tools act on: every one, or the ones the top bar's search shows.
    // `ready` follows each read, so the tray counts again once the rows are made.
    const shown = () => (ready.val, [...rows.values()]).filter((row) => row.node && shownBySearch(row.node));
    const changing = (owned) => shown().filter((row) => row.owned.val !== owned);
    const itemWord = (n) => `item${n === 1 ? "" : "s"}`;

    load();

    return PersistentAccountListPage({
        rootClass: "tab-container scroll-container",
        title: "Event Shop",
        description: "Event Shop items, owned without spending points. Turning one off keeps what it gave.",
        actions: RefreshButton({ onRefresh: load, disabled: () => loading.val || busy.val }),
        state: { loading, error },
        loadingText: "Reading the Event Shop",
        errorTitle: "Couldn't read the Event Shop",
        initialWrapperClass: "account-list",
        body: div(
            { class: "account-list account-list--tabbed" },
            ListPanel({
                body: listNode,
                // Owning only adds, so it runs on one press; Remove all takes items away, so it asks first.
                tools: (_, ask) =>
                    div(
                        { class: "tabbed-list__tool-group" },
                        ActionButton({
                            label: "Own all",
                            status: bulk.status,
                            disabled: () => !ready.val || !changing(true).length,
                            onClick: (e) => {
                                e.preventDefault();
                                return setOwnership(
                                    true,
                                    changing(true).map((row) => row.entry.val.index),
                                    bulk
                                );
                            },
                        }),
                        ActionButton({
                            label: "Remove all",
                            variant: "danger",
                            status: bulk.status,
                            disabled: () => !ready.val || !changing(false).length,
                            onClick: (e) => {
                                e.preventDefault();
                                const from = e.currentTarget;
                                const asked = () => changing(false).map((row) => row.entry.val.index);
                                const askRemove = () => {
                                    const n = asked().length;
                                    return ask({
                                        question: `Remove ${n} owned ${itemWord(n)}? What they gave stays.`,
                                        confirmLabel: n === 1 ? "Remove it" : "Remove them",
                                        from,
                                        lowers: asked,
                                        again: askRemove,
                                        onConfirm: () => setOwnership(false, asked(), bulk),
                                    });
                                };
                                askRemove();
                            },
                        })
                    ),
                toolsLabel: () => {
                    const n = shown().length;
                    const owned = shown().filter((row) => row.owned.val).length;
                    return `${isSearching() ? `${n} matching ${itemWord(n)}` : `All ${n} ${itemWord(n)}`} · ${owned} owned`;
                },
            })
        ),
    });
};

// Its lines, for the menu's search.
const lines = async () => (await readSnapshot()).catalog.map(({ name, effect }) => [name, effect]);

export default definePage({
    id: "account.eventshop",
    world: "account",
    system: "Event Shop",
    description: "Which Event Shop items are owned.",
    keywords: ["Eventshop", "Event points"],
    lines,
    component: EventShopTab,
});

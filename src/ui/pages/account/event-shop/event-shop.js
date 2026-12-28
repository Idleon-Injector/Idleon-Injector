/**
 * Account - Event Shop
 *
 * Which Event Shop items the account owns: OptionsListAccount[311] holds one letter per owned item (Number2Letter),
 * edited without spending event points. The shop as its own pictures in the game's order, an owned one clear, the others
 * dim. A pressed item shows on the right (PressPage): what it does, its price and its Owned switch. With none pressed the
 * same place has Own all and Remove all, for every item or the ones the top bar's search shows; Remove all asks first.
 *
 * Three items' real buy also gives something once (cardifiers, Shells, Omega Balls). The game side plans what owning an
 * item writes (src/cheats/helpers/eventShop.js, as `unlock eventshop` does), and the page saves that as one: the item
 * and what it gives land together or not at all, and Undo takes both back.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { gga, readCList, readComputed } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { art, loadArt, NOTHING } from "../../../services/gamePictures.js";
import { isSearching, shownBySearch } from "../../../menu/pageSearch.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import { AccountRow } from "../../../components/views/account/components/AccountRow.js";
import {
    pictureAt,
    failedFlip,
    notSaved,
    PressAll,
    PressGrid,
    PressHead,
    PressSide,
    PressTile,
    tileSwitch,
    usePress,
} from "../../../components/views/account/components/PressPage.js";
import { StateSwitch } from "../../../components/views/account/components/StateSwitch.js";
import { ToolsTray } from "../../../components/views/account/tabShared.js";
import {
    cleanName,
    oneAtATime,
    unwrapH,
    useWriteStatus,
    mayHaveSaved,
    writeManyVerified,
    writeVerified,
} from "../../../components/views/account/accountShared.js";

const { div, img, p, span } = van.tags;
const OWNERSHIP_PATH = "OptionsListAccount[311]";
// What History says of a save: how many are owned (a letter each); what an item gives only goes along.
const OWNED = { word: (codes) => `${String(codes ?? "").length} owned` };
const GIVEN = { beside: true };
// An item's picture in the game, and how big it is drawn: in the grid and on the right.
const SIZE = 40;
const TILE = 2;
const bigScale = (big) => Math.max(2, big - 1);
const stackScale = (big) => Math.max(1.5, big - 3);
// What an item does beyond its line, in short: said under its switch.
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
    const rows = new Map(); // index -> { entry, owned, failed: the switch's last failed save }
    const catalog = van.state([]);
    // Whether the game hands its pictures over; without them (no game yet) names stand alone.
    const pictures = van.state(false);
    const press = usePress({ want: (names) => loadArt("event-shop", names) });
    const picture = (index, scale) => pictureAt(`event-shop:${index}`, SIZE * scale, SIZE * scale);
    const grid = PressGrid();

    /** Whether an item is owned: its picture's circle, and its switch on the right. */
    const switchOf = (index) => ({
        checked: () => rows.get(index).owned.val,
        failed: rows.get(index).failed,
        disabled: () => !ready.val,
        onFlip: (on) => setOwnership(on, [index]),
    });
    const itemTile = ({ index, name, effect, gives }) => {
        const { owned, failed } = rows.get(index);
        return PressTile({
            press,
            id: String(index),
            name,
            // Owned is clear and not owned dim, which only a screen reader needs in words, or a page without pictures.
            note: () => span({ class: "eventshop-owned" }, owned.val ? "Owned" : "Not owned"),
            picture: String(index),
            art: () => picture(index, TILE),
            search: effect,
            failed: () => notSaved(failedFlip(failed, owned.val)),
            bare: () => !owned.val,
            // What one gives once stays when it is off again: that is decided on the right.
            ...(!gives && tileSwitch({ thing: name, ...switchOf(index) })),
        });
    };

    const itemDetail = (index) => {
        const { entry, owned } = rows.get(index);
        const { name, cost, gives } = entry.val;
        // Off again after it gave its thing: said before the flip, as on again gives no more.
        const note = () =>
            gives ? (entry.val.given && !owned.val ? `Already gave its ${gives}.` : "") : (ROW_NOTES[index] ?? "");
        return AccountRow({
            rowClass: "press-values eventshop-item",
            info: PressHead({
                art: img({ alt: "", src: () => picture(index, bigScale(press.sizes.val.big)) }),
                name,
                lines: [() => entry.val.effect, `${cost.toLocaleString("en-US")} point${cost === 1 ? "" : "s"}`],
            }),
            controls: [
                span({ class: "press-values__label", "aria-hidden": "true" }, "Owned"),
                StateSwitch({ ...switchOf(index), words: ["Owned", ""], name, ownStatus: true }),
                p({ class: "eventshop-note", hidden: () => !note() }, note),
            ],
        });
    };

    let signature = "";
    const applySnapshot = ({ catalog: entries, ownership }) => {
        // An item the game's catalog no longer lists leaves the count too.
        for (const index of rows.keys()) if (!entries.some((entry) => entry.index === index)) rows.delete(index);
        for (const entry of entries) {
            if (!rows.has(entry.index))
                rows.set(entry.index, { entry: van.state(entry), owned: van.state(false), failed: van.state(null) });
            const row = rows.get(entry.index);
            row.entry.val = entry;
            row.owned.val = ownership.includes(entry.code);
        }
        const now = JSON.stringify(entries.map(({ index, name, effect, cost }) => [index, name, effect, cost]));
        if (now !== signature) {
            signature = now;
            side.forget();
            if (!rows.has(Number(press.open.val))) press.close();
            grid.replaceChildren(...entries.map((entry) => (rows.get(entry.index).node = itemTile(entry))));
            catalog.val = entries;
        }
        ready.val = true;
    };

    const load = async () => {
        if (busy.val) return;
        busy.val = true;
        ready.val = false;
        try {
            await runLoad(async () => {
                const snapshot = await readSnapshot();
                // The first ones are asked before the grid shows, so no tile gains its picture's room later and moves.
                const first = snapshot.catalog.slice(0, 40).map(({ index }) => String(index));
                await loadArt("event-shop", first);
                pictures.val = first.some((index) => art.get(`event-shop:${index}`));
                void press.again();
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
            await writeManyVerified(
                writes.map((write) => ({
                    ...write,
                    says: write.path === writes[writes.length - 1].path ? OWNED : GIVEN,
                }))
            ).catch((error) => {
                throw error.message === "changed since" ? new Error("Changed meanwhile. Try again.") : error;
            });
        else if (writes.length) await writeVerified(writes[0].path, writes[0].value, { says: OWNED });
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
                    await writeVerified(OWNERSHIP_PATH, next, { says: OWNED });
                    applySnapshot({ catalog: snapshot.catalog, ownership: next });
                } catch (caught) {
                    // A write that failed may have landed: the list shows what the game holds now. When that can't
                    // be read either, the switches wait for a Refresh instead of showing what may be old.
                    if (!targets) throw caught;
                    const now = await readSnapshot().catch(() => null);
                    if (!now) {
                        ready.val = false;
                        throw mayHaveSaved(caught);
                    }
                    applySnapshot(now);
                    throw caught;
                } finally {
                    busy.val = false;
                }
            })
        );

    // The items the tools act on: every one, or the ones the top bar's search shows.
    // `catalog` follows each read that changed the shop, so the tools count again once the tiles are made.
    const shown = () => (catalog.val, [...rows.values()]).filter((row) => row.node && shownBySearch(row.node));
    const changing = (owned) => shown().filter((row) => row.owned.val !== owned);
    const itemWord = (n) => `item${n === 1 ? "" : "s"}`;

    // ---- Nothing pressed: every item, or the ones the top bar's search shows. ----
    const firstArt = (i) => {
        const row = shown()[i];
        return row ? picture(row.entry.val.index, stackScale(press.sizes.val.big)) : NOTHING;
    };
    const counted = () => {
        const n = shown().length;
        return isSearching() ? `${n} matching ${itemWord(n)}` : `All ${n} ${itemWord(n)}`;
    };
    const tray = ToolsTray({
        activeId: van.state(""),
        toolsLabel: counted,
        // Owning only adds, so it runs on one press; Remove all takes items away, so it asks first.
        tools: (_, ask) => [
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
            }),
            span({ class: "press-values__line", "data-undo-line": "" }),
        ],
    });
    const rest = div(
        { class: "press-values press-values--all press-pair" },
        div(
            { class: "press-head__art press-stack", "aria-hidden": "true" },
            ...[2, 1, 0].map((i) => img({ alt: "", hidden: () => !shown()[i], src: () => firstArt(i) }))
        ),
        div(
            { class: "press-values__where", hidden: () => Boolean(tray.asking.val) },
            () => `${shown().filter((row) => row.owned.val).length} owned`
        ),
        tray.node
    );

    const list = div(
        { class: () => `tabbed-list no-tabs has-tools${isSearching() ? " is-searching" : ""}` },
        div(
            { class: "tabbed-list__head" },
            div({ class: "press-line", hidden: () => !press.sheet.val }, PressAll(press))
        ),
        div({ class: "tabbed-list__body" }, grid)
    );
    const side = PressSide({
        press,
        list,
        name: "Event Shop item",
        rest,
        detail: (id) => itemDetail(Number(id)),
        on: () => catalog.val.length > 0,
    });

    load();
    // Only the player's own Refresh takes back what failed: a reload from elsewhere leaves why it did.
    const refresh = () => {
        for (const row of rows.values()) row.failed.val = null;
        return load();
    };

    return PersistentAccountListPage({
        rootClass: "tab-container scroll-container press-page",
        title: "Event Shop",
        description: "Event Shop items, owned without spending points. Turning one off keeps what it gave.",
        actions: RefreshButton({
            onRefresh: refresh,
            disabled: () => loading.val || busy.val,
        }),
        state: { loading, error },
        loadingText: "Reading the Event Shop",
        errorTitle: "Couldn't read the Event Shop",
        initialWrapperClass: "account-list",
        body: div(
            { class: () => `account-list account-list--tabbed eventshop-page${pictures.val ? "" : " no-pictures"}` },
            list,
            side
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

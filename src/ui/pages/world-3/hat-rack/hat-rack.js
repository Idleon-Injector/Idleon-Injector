/**
 * W3 - Hat Rack Tab
 *
 * Reverse-engineered from:
 *   gga.Spelunk[46] - current rack item ids
 *   gga.Cards[1] - slab history item ids
 *   gga.ItemDefinitionsGET.h - item definitions map
 *
 * Eligible hats:
 *   Type === "PREMIUM_HELMET" && typeGen === "aHelmetMTX"
 *
 * One list of every premium hat, each with an On rack switch, then any other hat the rack holds. Add all sits in the
 * tray and puts the hats the top bar's search shows on the rack. Each hat shows its own icon from the running game
 * (assets/data/<ItemId>.png, the inventory's), never saved anywhere.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { gga } from "../../../services/api.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { AccountRow, RowTitles } from "../../../components/views/account/components/AccountRow.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import { StateSwitch } from "../../../components/views/account/components/StateSwitch.js";
import { ListPanel } from "../../../components/views/account/tabShared.js";
import { isSearching, shownBySearch } from "../../../menu/pageSearch.js";
import {
    cleanName,
    normalCase,
    oneAtATime,
    unwrapH,
    useWriteStatus,
    writeManyVerified,
    writeVerified,
} from "../../../components/views/account/accountShared.js";
import { art, artReady, loadArt, NOTHING } from "../../../services/gamePictures.js";
import { paintFrame, toIndexedArray } from "../../../utils/index.js";

const { div, img, span } = van.tags;

const RACK_PATH = "Spelunk[46]";
const SLAB_HISTORY_PATH = "Cards[1]";
const ITEM_DEFS_PATH = "ItemDefinitionsGET.h";

const normalizeRackIds = (rawRack) =>
    toIndexedArray(rawRack ?? [])
        .map((entry) => String(entry ?? "").trim())
        .filter((entry) => entry.length > 0);

const isEligibleHat = (raw) => {
    const def = unwrapH(raw);
    return def?.Type === "PREMIUM_HELMET" && def?.typeGen === "aHelmetMTX";
};

// What a hat adds on the rack, in the game's words: its stat lines ("%_XP_FROM_MONSTERS" is "XP From Monsters %").
const statWords = (txt) => {
    const words = normalCase(String(txt).replace(/^%_?/, "")).replace(/\bXp\b/g, "XP");
    return String(txt).startsWith("%") ? `${words} %` : words;
};
const hatBonus = (def) =>
    [def?.UQ1txt, def?.UQ2txt]
        .filter((txt) => txt && String(txt) !== "0")
        .map(statWords)
        .join(" · ");

const buildHatRackState = (rawRack, rawItemDefs) => {
    const itemDefs = rawItemDefs && typeof rawItemDefs === "object" ? rawItemDefs : {};
    const rack = normalizeRackIds(rawRack);

    const eligible = Object.entries(itemDefs)
        .map(([itemId, raw]) => {
            const def = unwrapH(raw);
            return {
                itemId,
                name: cleanName(def?.displayName || itemId, "", { stripMarker: true }),
                bonus: hatBonus(def),
                type: def?.Type,
                typeGen: def?.typeGen,
                id: def?.ID,
            };
        })
        .filter((x) => x.type === "PREMIUM_HELMET" && x.typeGen === "aHelmetMTX")
        // Hats with one bonus sit together, so the bonus a player looks for reads down the list.
        .sort((a, b) => a.bonus.localeCompare(b.bonus) || a.name.localeCompare(b.name));

    const rackSet = new Set(rack);
    const eligibleIds = new Set(eligible.map((x) => x.itemId));
    const eligibleMap = Object.fromEntries(eligible.map((x) => [x.itemId, x]));

    const onRack = eligible.filter((x) => rackSet.has(x.itemId));
    const missingFromRack = eligible.filter((x) => !rackSet.has(x.itemId));

    const rackTable = rack.map((itemId, index) => ({
        index,
        itemId,
        name: cleanName(unwrapH(itemDefs[itemId])?.displayName || itemId, "", { stripMarker: true }),
        eligible: eligibleIds.has(itemId),
        id: eligibleMap[itemId]?.id ?? unwrapH(itemDefs[itemId])?.ID ?? null,
    }));

    return {
        eligible,
        onRack,
        missingFromRack,
        rack: rackTable,
    };
};

// The pictures the game puts in one strip (see getGamePictures), so the first strip is the hats at the top.
const STRIP = 40;
// How big a hat looks: drawn with the area of a HAT_SIZE-px square (sqrt(width x height), from its trimmed icon), so a
// flat cap looks as big as a tall hat; the longest side still fits the 56 px box (hat-rack.css). A dial set by eye,
// like the pets page's PET_SIZE.
const HAT_SIZE = 40;
const BOX = 56;

const painted = new Map();
/**
 * A hat as { url, width, height } at its even size: cut to the part it fills (alpha above 8), then drawn as the pets
 * page draws its pets (paintFrame), crisp at any screen scale. Null while its picture is on its way or when there's none.
 */
const paintHat = (itemId) => {
    const pic = art.get(`item:${itemId}`);
    if (!pic) return null;
    const ratio = window.devicePixelRatio || 1;
    const key = `${itemId}|${ratio}`;
    if (painted.has(key)) return painted.get(key);
    const cell = document.createElement("canvas");
    cell.width = pic.width;
    cell.height = pic.height;
    const pen = cell.getContext("2d");
    pen.drawImage(pic.image, pic.x, 0, pic.width, pic.height, 0, 0, pic.width, pic.height);
    const pixels = pen.getImageData(0, 0, pic.width, pic.height).data;
    let [left, top, right, bottom] = [pic.width, pic.height, -1, -1];
    for (let y = 0; y < pic.height; y++) {
        for (let x = 0; x < pic.width; x++) {
            if (pixels[(y * pic.width + x) * 4 + 3] <= 8) continue;
            left = Math.min(left, x);
            right = Math.max(right, x);
            top = Math.min(top, y);
            bottom = y;
        }
    }
    if (right < 0) [left, top, right, bottom] = [0, 0, pic.width - 1, pic.height - 1];
    const crop = document.createElement("canvas");
    crop.width = right - left + 1;
    crop.height = bottom - top + 1;
    crop.getContext("2d").drawImage(cell, left, top, crop.width, crop.height, 0, 0, crop.width, crop.height);
    const scale = Math.min(HAT_SIZE / Math.sqrt(crop.width * crop.height), BOX / Math.max(crop.width, crop.height));
    const out = document.createElement("canvas");
    out.width = Math.max(1, Math.round(crop.width * scale * ratio));
    out.height = Math.max(1, Math.round(crop.height * scale * ratio));
    paintFrame(out, crop, 0, crop.width, crop.height);
    const hat = { url: out.toDataURL("image/png"), width: out.width / ratio, height: out.height / ratio };
    painted.set(key, hat);
    return hat;
};

/**
 * The hat's icon before its name, in the pets page's 56 px box, with no frame. With no pictures from the game (or none
 * for this hat) the box goes and the row is as it always was.
 */
const HatPicture = (itemId, pictures) => {
    const hat = () => (artReady.val, paintHat(itemId));
    return span(
        {
            class: "hat-picture",
            "aria-hidden": "true",
            hidden: () => !pictures.val || (artReady.val, art.get(`item:${itemId}`) === null),
            style: () => (hat() ? `--hat-w: ${hat().width}px; --hat-h: ${hat().height}px` : ""),
        },
        img({ class: "hat-picture__art", alt: "", src: () => hat()?.url ?? NOTHING })
    );
};

// One hat: its picture, its name with what it adds under it, and an On rack switch that puts it on the rack or takes
// it off. The change log names the hat (data-change-label), not the line in the name's place.
const HatRow = ({ hat, isOn, onFlip, pictures }) =>
    AccountRow({
        rowClass: "hat-rack-row",
        rowProps: { "data-item": hat.itemId, "data-change-label": hat.name },
        info: [
            HatPicture(hat.itemId, pictures),
            hat.bonus ? RowTitles({ bonus: hat.name, name: hat.bonus }) : RowTitles({ name: hat.name }),
        ],
        badge: hat.eligible ? null : "Not a premium hat",
        controls: StateSwitch({
            checked: isOn,
            words: ["On rack", ""],
            name: `${hat.name} on rack`,
            ownStatus: true,
            onFlip,
        }),
    });

const HatRackTab = () => {
    // Changes run one at a time, each from the lists the game holds when its turn comes. A reload waits for them.
    const inTurn = oneAtATime();
    const { loading, error, run } = useAccountLoad({ label: "Hat Rack", busy: inTurn.busy });
    const currentRackIds = van.state([]);
    const hats = van.state([]);
    const bulk = useWriteStatus();
    const listNode = div({ class: "account-page-pane" });
    const rowOf = new Map();
    let itemDefsCache = null;
    // Whether the game hands hat pictures over; without them (no game yet, an image it won't share) rows show no box.
    const pictures = van.state(false);

    const applyRackState = (rackIds) => {
        const result = buildHatRackState(rackIds, itemDefsCache);
        currentRackIds.val = [...normalizeRackIds(rackIds)];
        // Every premium hat, then any other hat the rack holds.
        const eligibleIds = new Set(result.eligible.map((entry) => entry.itemId));
        const next = [
            ...result.eligible.map((entry) => ({
                itemId: entry.itemId,
                name: entry.name,
                bonus: entry.bonus,
                eligible: true,
            })),
            ...result.rack
                .filter((entry) => !eligibleIds.has(entry.itemId))
                .map((entry) => ({ itemId: entry.itemId, name: entry.name || entry.itemId, eligible: false })),
        ];
        // Rows are kept by hat: a hat the game adds gets a new row, and the others stay put, so a switch keeps its
        // focus and its save's state.
        const ids = new Set(next.map((entry) => entry.itemId));
        for (const [itemId, row] of rowOf) {
            if (ids.has(itemId)) continue;
            row.remove();
            rowOf.delete(itemId);
        }
        let at = listNode.firstChild;
        for (const entry of next) {
            if (!rowOf.has(entry.itemId)) {
                rowOf.set(
                    entry.itemId,
                    HatRow({
                        hat: entry,
                        isOn: () => currentRackIds.val.includes(entry.itemId),
                        onFlip: (on) => (on ? addHats([entry.itemId]) : removeHat(entry.itemId)),
                        pictures,
                    })
                );
            }
            const row = rowOf.get(entry.itemId);
            if (row === at) at = at.nextSibling;
            else listNode.insertBefore(row, at);
        }
        hats.val = next;
    };

    const load = async () => {
        return run(async () => {
            let nextItemDefs = itemDefsCache;
            if (!nextItemDefs) {
                const defs = await gga(ITEM_DEFS_PATH);
                nextItemDefs = defs && typeof defs === "object" ? defs : {};
            }

            const rawRack = await gga(RACK_PATH);

            itemDefsCache = nextItemDefs;
            applyRackState(rawRack);
            // The first strip comes in before the rows show, so a row never gains its box later and moves; the rest
            // follow a strip at a time. A picture the game didn't have is asked again.
            art.forEach((value, key) => value === null && art.delete(key));
            const ids = hats.val.map((entry) => entry.itemId);
            await loadArt("item", ids.slice(0, STRIP));
            pictures.val = ids.some((id) => art.get(`item:${id}`));
            if (pictures.val) void loadArt("item", ids);
        });
    };

    // The rack and the Slab as the game holds them now. Every change starts from these, so nothing the game added
    // since the page read them is written over.
    const readLists = async () => {
        const [rawRack, rawSlab] = await Promise.all([gga(RACK_PATH), gga(SLAB_HISTORY_PATH)]);
        if (rawRack === null || rawRack === undefined || rawSlab === null || rawSlab === undefined) {
            throw new Error("Couldn't read the rack. Refresh.");
        }
        return { rack: normalizeRackIds(rawRack), slab: normalizeRackIds(rawSlab), slabRead: rawSlab };
    };

    // After any outcome the page shows what the game holds.
    const showGame = async () => {
        try {
            const { rack } = await readLists();
            if (JSON.stringify(rack) !== JSON.stringify(currentRackIds.val)) applyRackState(rack);
        } catch {
            // ponytail: the picture stays as it was; the next change reads the game again before it writes.
        }
    };

    const change = (task) =>
        inTurn(async () => {
            try {
                const outcome = await task(await readLists());
                return outcome ?? { ok: true };
            } finally {
                await showGame();
            }
        });

    const appendToRack = async (baseRack, items) => {
        for (let i = 0; i < items.length; i++) {
            await writeVerified(`${RACK_PATH}[${baseRack.length + i}]`, items[i]);
        }
        await writeVerified(`${RACK_PATH}.length`, baseRack.length + items.length);
    };

    // The game refuses the Slab write ("changed since") if it added to the Slab after the read, so nothing it added
    // is written over; the page reads the game again and the next flip starts from that.
    const writeSlab = (slabRead, next) =>
        writeManyVerified([{ path: SLAB_HISTORY_PATH, value: next, expect: slabRead }]);
    // Every eligible hat on the rack goes in the Slab, so one an earlier add placed but couldn't add there (it
    // failed between the two writes) is added by the next add.
    const addToSlab = async ({ slab, slabRead }, rack) => {
        const missing = rack.filter(
            (id, i) => rack.indexOf(id) === i && !slab.includes(id) && isEligibleHat(itemDefsCache?.[id])
        );
        if (missing.length) await writeSlab(slabRead, [...slab, ...missing]);
    };

    const removeHat = (itemId) =>
        change(async ({ rack, slab, slabRead }) => {
            // The Slab first: if the rack write then fails, the hat still shows on the rack, and the switch says why.
            const nextSlab = slab.filter((id) => id !== itemId);
            if (nextSlab.length !== slab.length) await writeSlab(slabRead, nextSlab);
            if (rack.includes(itemId))
                await writeVerified(
                    RACK_PATH,
                    rack.filter((id) => id !== itemId)
                );
        });

    const addHats = (itemIds) =>
        change(async (lists) => {
            const toAdd = itemIds.filter((id) => !lists.rack.includes(id));
            if (!toAdd.length) return { cancelled: true };
            await appendToRack(lists.rack, toAdd);
            await addToSlab(lists, [...lists.rack, ...toAdd]);
            return { ok: true };
        });

    // The hats the tools act on: every one, or the ones the top bar's search shows.
    const shown = () => hats.val.filter((entry) => shownBySearch(rowOf.get(entry.itemId)));
    const offRack = () => shown().filter((entry) => entry.eligible && !currentRackIds.val.includes(entry.itemId));
    const hatWord = (n) => `hat${n === 1 ? "" : "s"}`;

    load();

    return PersistentAccountListPage({
        rootClass: "tab-container scroll-container",
        title: "Hat Rack",
        description: "Premium hats on the Hat Rack. A change here also updates the Slab.",
        actions: RefreshButton({ onRefresh: load, disabled: () => loading.val }),
        state: { loading, error },
        loadingText: "Reading the hat rack",
        errorTitle: "Couldn't read the hat rack",
        initialWrapperClass: "account-list",
        body: div(
            { class: "account-list account-list--tabbed" },
            ListPanel({
                body: listNode,
                // Adding only puts hats on, so it runs on one press.
                tools: () =>
                    div(
                        { class: "tabbed-list__tool-group" },
                        ActionButton({
                            label: "Add all",
                            status: bulk.status,
                            disabled: () => loading.val || !offRack().length,
                            onClick: (e) => {
                                e.preventDefault();
                                const ids = offRack().map((entry) => entry.itemId);
                                return bulk.run(() => addHats(ids));
                            },
                        })
                    ),
                toolsLabel: () => {
                    const n = shown().length;
                    const on = shown().filter((entry) => currentRackIds.val.includes(entry.itemId)).length;
                    return `${isSearching() ? `${n} matching ${hatWord(n)}` : `All ${n} ${hatWord(n)}`} · ${on} on the rack`;
                },
            })
        ),
    });
};

export default definePage({
    id: "w3.hatrack",
    world: 3,
    system: "Hat Rack",
    description: "Premium hats on the Hat Rack.",
    keywords: ["Hats"],
    component: HatRackTab,
});

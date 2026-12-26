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
 * Every premium hat as its picture (PressPage.js), then any other hat the rack holds: one off the rack is dim, and a
 * pressed one has its On rack switch on the right. With nothing pressed Add all puts the hats the top bar's search shows
 * on the rack. Each hat shows its own icon from the running game (assets/data/<ItemId>.png, the inventory's), never
 * saved anywhere.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { gga, readGgaEntries } from "../../../services/api.js";
import { countWord } from "../../../services/changeWords.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { art, loadArt } from "../../../services/gamePictures.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import {
    ACCOUNT,
    failedFlip,
    notSaved,
    pictureIn,
    PressHead,
    PressSide,
    PressSwitch,
    PressTile,
    usePress,
} from "../../../components/views/account/components/PressPage.js";
import {
    BigPicture,
    BoxGrid,
    PressAllLine,
    PressFrame,
    PressList,
    PressRest,
    useTiles,
} from "../../../components/views/account/components/PressParts.js";
import { shownBySearch } from "../../../menu/pageSearch.js";
import {
    cleanName,
    normalCase,
    oneAtATime,
    unwrapH,
    useWriteStatus,
    writeManyVerified,
    writeVerified,
    itemKeys,
} from "../../../components/views/account/accountShared.js";
import { toIndexedArray } from "../../../utils/index.js";

const { div } = van.tags;

const RACK_PATH = "Spelunk[46]";
const SLAB_HISTORY_PATH = "Cards[1]";
// What History says of the rack; the Slab only goes along.
const COUNTED = { word: (hats) => countWord(hats, "on the rack") };
const ITEM_DEFS_PATH = "ItemDefinitionsGET.h";

const normalizeRackIds = (rawRack) =>
    toIndexedArray(rawRack ?? [])
        .map((entry) => String(entry ?? "").trim())
        .filter((entry) => entry.length > 0);

// Every premium hat is an EquipmentHats, by number or this one by name (game version 146). Read by these keys and fields:
// the whole item list froze the game for about 80 ms.
const HAT_KEYS = [...itemKeys("EquipmentHats"), "EquipmentHatsBeg1"];
const readItemDefs = (itemIds) =>
    readGgaEntries(ITEM_DEFS_PATH, itemIds, ["displayName", "UQ1txt", "UQ2txt", "Type", "typeGen", "ID"]);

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

/** The picture's box, px: a hat's own 36 px twice as big. */
const HAT = [72, 72];
const hatWord = (n) => `hat${n === 1 ? "" : "s"}`;

const HatRackTab = () => {
    // Changes run one at a time, each from the lists the game holds when its turn comes. A reload waits for them.
    const inTurn = oneAtATime();
    const { loading, error, run } = useAccountLoad({ label: "Hat Rack", busy: inTurn.busy });
    const currentRackIds = van.state([]);
    const hats = van.state([]);
    const bulk = useWriteStatus();
    const tilesNode = div();
    const flips = new Map(); // itemId -> why its last flip failed (StateSwitch's `failed`)
    let itemDefsCache = null;
    // Whether the game hands hat pictures over; without them (no game yet, an image it won't share) names stand alone.
    const pictures = van.state(true);
    const press = usePress({ want: (names) => loadArt("item", names), whose: ACCOUNT });
    const isOn = (itemId) => currentRackIds.val.includes(itemId);
    const flipOf = (itemId) => {
        if (!flips.has(itemId)) flips.set(itemId, van.state(null));
        return flips.get(itemId);
    };
    const words = ({ bonus, eligible }) => (eligible ? bonus : "Not a premium hat");
    const tile = (hat) =>
        PressTile({
            press,
            id: hat.itemId,
            name: hat.name,
            // The right side says it with its %; here a % would stand on a line of its own.
            note: () => words(hat)?.replaceAll(" %", "") || "\u00a0",
            picture: hat.itemId,
            art: () => pictureIn(`item:${hat.itemId}`, HAT),
            search: `${hat.bonus ?? ""} ${hat.itemId}`,
            failed: () => notSaved(failedFlip(flipOf(hat.itemId), isOn(hat.itemId))),
            bare: () => !isOn(hat.itemId),
        });
    const detail = (itemId) => {
        const hat = hats.rawVal.find((each) => each.itemId === itemId);
        return div(
            { class: "press-lines" },
            PressHead({
                art: BigPicture(press, `item:${itemId}`),
                name: hat.name,
                lines: words(hat) ? [words(hat)] : [],
            }),
            PressSwitch({
                label: "On rack",
                thing: hat.name,
                checked: () => isOn(itemId),
                failed: flipOf(itemId),
                onFlip: (on) => (on ? addHats([itemId]) : removeHat(itemId)),
            })
        );
    };
    const makeTiles = useTiles(press);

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
        hats.val = next;
        // Made again only when the hats are others; what the player does on the right with one that stays, stays too.
        makeTiles({
            key: next.map(({ itemId, name }) => [itemId, name]),
            side,
            ids: next.map(({ itemId }) => itemId),
            each: new Map(next.map(({ itemId, name }) => [itemId, name])),
            make: () =>
                tilesNode.replaceChildren(
                    BoxGrid({ box: HAT, per: 7, atLeast: 96, longWords: true, wraps: true }, ...next.map(tile))
                ),
        });
    };

    // Anything on the rack that isn't one of the hats is read once by its own id, for its name.
    const readOtherDefs = async (rackIds) => {
        const others = normalizeRackIds(rackIds).filter((itemId) => !(itemId in itemDefsCache));
        if (!others.length) return;
        const defs = await readItemDefs(others);
        // A picture drawn while this read failed shows the id; it is made again with the name.
        for (const itemId of others) itemDefsCache[itemId] = defs[itemId];
    };

    const load = async () => {
        return run(async () => {
            const [defs, rawRack] = await Promise.all([itemDefsCache ?? readItemDefs(HAT_KEYS), gga(RACK_PATH)]);
            itemDefsCache = defs;
            await readOtherDefs(rawRack);
            applyRackState(rawRack);
            // The first screen's come with the page, the others as they come near (usePress).
            const first = hats.val.slice(0, 40).map((entry) => entry.itemId);
            await loadArt("item", first);
            pictures.val = first.some((itemId) => art.get(`item:${itemId}`));
            press.again();
        });
    };

    // The rack and the Slab as the game holds them now. Every change starts from these, so nothing the game added
    // since the page read them is written over.
    const readLists = async () => {
        const [rawRack, rawSlab] = await Promise.all([gga(RACK_PATH), gga(SLAB_HISTORY_PATH)]);
        if (rawRack === null || rawRack === undefined || rawSlab === null || rawSlab === undefined) {
            throw new Error("Couldn't read the rack. Refresh.");
        }
        return {
            rack: normalizeRackIds(rawRack),
            rackRead: rawRack,
            slab: normalizeRackIds(rawSlab),
            slabRead: rawSlab,
        };
    };

    // After any outcome the page shows what the game holds.
    const showGame = async () => {
        try {
            const { rack } = await readLists();
            if (JSON.stringify(rack) === JSON.stringify(currentRackIds.val)) return;
            // Without its name an item shows by its id, until a later read gets the name.
            await readOtherDefs(rack).catch(() => {});
            applyRackState(rack);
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

    // The game refuses the Slab write ("changed since") if it added to the Slab after the read, so nothing it added
    // is written over; the page reads the game again and the next flip starts from that.
    const writeSlab = (slabRead, next) =>
        writeManyVerified([{ path: SLAB_HISTORY_PATH, value: next, expect: slabRead, says: { beside: true } }]);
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
                    rack.filter((id) => id !== itemId),
                    { says: COUNTED }
                );
        });

    const addHats = (itemIds) =>
        change(async (lists) => {
            const toAdd = itemIds.filter((id) => !lists.rack.includes(id));
            if (!toAdd.length) return { cancelled: true };
            // The whole rack in one write: Undo all puts the old one back (a new place alone has no old value).
            const rack = [...lists.rack, ...toAdd];
            await writeManyVerified([{ path: RACK_PATH, value: rack, expect: lists.rackRead, says: COUNTED }]);
            await addToSlab(lists, rack);
            return { ok: true };
        });

    // ---- Nothing pressed: every hat, or the ones the top bar's search shows ----
    const shown = () => hats.val.filter(({ itemId }) => shownBySearch(press.tiles.get(itemId)?.node));
    const offRack = () => shown().filter(({ eligible, itemId }) => eligible && !isOn(itemId));
    const rest = PressRest({
        press,
        things: shown,
        word: hatWord,
        picture: ({ itemId }) => `item:${itemId}`,
        where: () => `${shown().filter(({ itemId }) => isOn(itemId)).length} on the rack`,
        busy: () => bulk.status.val === "loading",
        // Adding only puts hats on, so it runs on one press.
        tools: () => [
            div(
                { class: "press-buttons is-alone" },
                ActionButton({
                    label: "Add all",
                    status: bulk.status,
                    disabled: () => loading.val || !offRack().length,
                    onClick: async (e) => {
                        e.preventDefault();
                        const ids = offRack().map(({ itemId }) => itemId);
                        const result = await bulk.run(() => addHats(ids));
                        if (result?.ok) for (const itemId of ids) flipOf(itemId).val = null;
                    },
                })
            ),
        ],
    });
    const list = PressList({ line: PressAllLine(press), body: tilesNode });
    const side = PressSide({ press, list, name: "Hat", rest, detail });
    // Only the player's own Refresh takes back what failed.
    const refresh = () => {
        rest.clear();
        for (const flip of flips.values()) flip.val = null;
        return load();
    };

    load();

    return PressFrame({
        title: "Hat Rack",
        description: "Premium hats on the Hat Rack. A change here also updates the Slab.",
        reads: "the hat rack",
        load: refresh,
        state: { loading, error },
        pictures,
        list,
        side,
    });
};

// Its lines, for the menu's search.
const lines = async () => {
    const hats = await readItemDefs(HAT_KEYS);
    return buildHatRackState([], hats).eligible.map((hat) => [hat.name, hat.bonus]);
};

export default definePage({
    id: "w3.hatrack",
    world: 3,
    system: "Hat Rack",
    description: "Premium hats on the Hat Rack.",
    keywords: ["Hats"],
    lines,
    component: HatRackTab,
});

/**
 * W3 - Smithy Tab (Armor Set Smithy)
 *
 * Reverse-engineered from:
 *   gga.CustomMaps(.h).EquipmentSets      - set definitions
 *   gga.CustomLists(.h).RANDOlist[113]    - smithy display/order list
 *   gga.EquipmentOrder[0/1]               - currently equipped parts
 *   gga.OptionsListAccount[379]           - permanently stored/unlocked set keys (comma list)
 *
 * Every set in the game's order as its helmet, dim until it is unlocked. A pressed one shows on the right (PressPage) with
 * its bonus and its Unlocked switch; with none pressed the same place unlocks the ones the top bar's search shows.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { shownBySearch } from "../../../menu/pageSearch.js";
import { gga } from "../../../services/api.js";
import { countWord } from "../../../services/changeWords.js";
import { art, loadArt } from "../../../services/gamePictures.js";
import { toIndexedArray } from "../../../utils/index.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { FewGrid, roomOf } from "../../../components/views/account/components/PressLevels.js";
import {
    ACCOUNT,
    failedFlip,
    notSaved,
    pictureIn,
    PressHead,
    PressSide,
    PressSwitch,
    PressTile,
    tileSwitch,
    usePress,
} from "../../../components/views/account/components/PressPage.js";
import {
    BigPicture,
    PressAllLine,
    PressFrame,
    PressList,
    PressRest,
    useTiles,
} from "../../../components/views/account/components/PressParts.js";
import {
    bonusText,
    buildNodes,
    getOrCreateState,
    oneAtATime,
    unwrapH,
    useWriteStatus,
    writeVerified,
} from "../../../components/views/account/accountShared.js";

const { div, span } = van.tags;

const EQUIP_SETS_PATHS = ["CustomMaps.h.EquipmentSets", "CustomMaps.EquipmentSets"];
const SET_ORDER_PATHS = ["CustomLists.h.RANDOlist[113]", "CustomLists.RANDOlist[113]"];
const STORED_SETS_PATH = "OptionsListAccount[379]";
const EQUIPPED_MAIN_PATH = "EquipmentOrder[0]";
const EQUIPPED_EXTRA_PATH = "EquipmentOrder[1]";

const cleanText = (txt, fallback = "") =>
    String(txt ?? fallback)
        .replace(/_SET$/i, "")
        .replace(/_/g, " ")
        .toLowerCase()
        .replace(/\b\w/g, (c) => c.toUpperCase())
        .trim();

const getSetDisplayName = (setKey) => `${cleanText(setKey)} Set`.replace(/\s+Set Set$/i, " Set");

const normalizeStringList = (raw) =>
    toIndexedArray(raw ?? [])
        .map((entry) => String(entry ?? "").trim())
        .filter((entry) => entry.length > 0);

const parseStoredSets = (raw) =>
    String(raw ?? "")
        .split(",")
        .map((entry) => entry.trim())
        .filter((entry) => entry.length > 0 && entry !== "0");

const uniq = (arr) => {
    const out = [];
    const seen = new Set();
    for (const item of arr) {
        if (seen.has(item)) continue;
        seen.add(item);
        out.push(item);
    }
    return out;
};

const normalizeStoredSetKeys = (rawOrList) => {
    if (Array.isArray(rawOrList)) {
        return uniq(
            rawOrList.map((entry) => String(entry ?? "").trim()).filter((entry) => entry.length > 0 && entry !== "0")
        );
    }
    return uniq(parseStoredSets(rawOrList));
};

const toObject = (raw) => {
    const value = unwrapH(raw);
    return value && typeof value === "object" ? value : {};
};

const isSetCompletedNow = (setKey, equipSets, equippedMainSet, equippedExtraSet) => {
    const setData = toIndexedArray(unwrapH(equipSets?.[setKey]) ?? []);
    if (!Array.isArray(setData) || setData.length === 0) return false;

    const mainParts = normalizeStringList(unwrapH(setData[0]));
    const extraParts = normalizeStringList(unwrapH(setData[1]));
    const optionalParts = normalizeStringList(unwrapH(setData[2]));
    const meta = toIndexedArray(unwrapH(setData[3]) ?? []);

    const extraCap = Math.max(0, Number(meta[0] ?? 0) || 0);
    const needsOptionalOne = Number(meta[1] ?? 0) === 1;

    let partsOn = 0;
    let extraMatched = 0;

    for (const itemId of mainParts) {
        if (equippedMainSet.has(itemId)) partsOn++;
    }

    for (const itemId of extraParts) {
        if (equippedExtraSet.has(itemId) && extraMatched < extraCap) {
            partsOn++;
            extraMatched++;
        }
    }

    if (needsOptionalOne) {
        for (const itemId of optionalParts) {
            if (equippedMainSet.has(itemId)) {
                partsOn++;
                break;
            }
        }
    }

    const partsReq = mainParts.length + extraCap + (needsOptionalOne ? 1 : 0);
    return partsOn >= partsReq;
};

// The bonus with the number the game writes there ([3][2]): "{" is the number, "}" the multiplier it makes.
const givesOf = (text, amount) =>
    String(text ?? "")
        .replace("{", amount)
        .replace("}", 1 + amount / 100)
        .replace(/[_|]+/g, " ")
        .trim();

const buildSmithyState = ({ rawEquipSets, rawSetOrder, rawStoredSets, rawEquippedMain, rawEquippedExtra }) => {
    const equipSets = toObject(rawEquipSets);
    const storedSets = uniq(parseStoredSets(rawStoredSets));
    const storedSetKeys = new Set(storedSets);
    const equippedMainSet = new Set(normalizeStringList(rawEquippedMain));
    const equippedExtraSet = new Set(normalizeStringList(rawEquippedExtra));

    const normalizedSetOrder = normalizeStringList(rawSetOrder);
    const orderedSetKeys = uniq(normalizedSetOrder.length > 0 ? normalizedSetOrder : Object.keys(equipSets));

    const allSets = orderedSetKeys.map((setKey) => {
        const completedNow = isSetCompletedNow(setKey, equipSets, equippedMainSet, equippedExtraSet);
        const stored = storedSetKeys.has(setKey);
        // The set's bonus in the game's words: [3][3] of its entry ("+{%_Mining_and|Chopping_Efficiency").
        const meta = toIndexedArray(unwrapH(toIndexedArray(unwrapH(equipSets?.[setKey]) ?? [])[3]) ?? []);
        return {
            setKey,
            displayName: getSetDisplayName(setKey),
            bonus: bonusText(meta[3] ?? ""),
            gives: givesOf(meta[3], Number(meta[2])),
            // The set's picture: its helmet, the first of its parts.
            helmet: normalizeStringList(unwrapH(toIndexedArray(unwrapH(equipSets?.[setKey]) ?? [])[0]))[0] ?? "",
            completedNow,
            stored,
            unlocked: stored || completedNow,
        };
    });

    const byKey = new Map(allSets.map((entry) => [entry.setKey, entry]));

    const storedRows = storedSets.map((setKey, index) => {
        const known = byKey.get(setKey);
        return {
            index,
            setKey,
            displayName: known?.displayName ?? getSetDisplayName(setKey),
            completedNow: known?.completedNow ?? false,
            known: Boolean(known),
        };
    });

    const addableSets = allSets.filter((entry) => !entry.stored);
    const unlockedCount = allSets.filter((entry) => entry.unlocked).length;

    return {
        allSets,
        storedRows,
        addableSets,
        storedSetKeys: storedSets,
        totalSetCount: allSets.length,
        unlockedCount,
        lockedCount: allSets.length - unlockedCount,
    };
};

const encodeStoredSets = (setKeys) => {
    const normalized = uniq(
        setKeys.map((setKey) => String(setKey ?? "").trim()).filter((setKey) => setKey.length > 0 && setKey !== "0")
    );
    return normalized.length > 0 ? ["0", ...normalized].join(",") : "0";
};

const readWithFallback = async (paths) => {
    let lastError = null;
    for (const path of paths) {
        try {
            return await gga(path);
        } catch (e) {
            lastError = e;
        }
    }
    throw lastError ?? new Error("Failed to read required game data");
};

const ACROSS = [7, 6, 5, 4, 3];
const setWord = (n) => `armor set${n === 1 ? "" : "s"}`;

const SmithyTab = () => {
    // Changes run one at a time, each from the sets the game holds when its turn comes. A reload waits for them.
    const inTurn = oneAtATime();
    const { loading, error, run } = useAccountLoad({ label: "Smithy", busy: inTurn.busy });
    const storedKeys = van.state([]);
    const sets = van.state([]);
    const bulk = useWriteStatus();
    const failures = new Map(); // a set's key -> its switch's last failed save
    const failedOf = ({ setKey }) => getOrCreateState(failures, setKey, null);
    const isOn = ({ setKey }) => storedKeys.val.includes(setKey);
    const pictures = van.state(true);
    const press = usePress({ whose: ACCOUNT });
    const tiles = useTiles(press);
    const pictureOf = ({ helmet }) => (helmet ? `item:${helmet}` : "");

    /** Whether a set is unlocked: its picture's circle, and its switch on the right. */
    const switchOf = (set) => ({
        thing: set.displayName,
        checked: () => isOn(set),
        failed: failedOf(set),
        onFlip: (on) => flip(set, on),
    });
    const setTile = (set) =>
        PressTile({
            press,
            id: set.setKey,
            name: set.displayName,
            // Worn in full, a set counts in the game even when the Smithy doesn't hold it. Unlocked is clear and locked
            // dim, which only a screen reader needs in words, or a page without pictures.
            note: () =>
                set.completedNow
                    ? "Equipped"
                    : set.known
                      ? span({ class: "press-said" }, isOn(set) ? "Unlocked" : "Locked")
                      : "Not in game",
            art: () => pictureIn(pictureOf(set), roomOf(press, ACROSS).box),
            search: set.bonus,
            failed: () => notSaved(failedFlip(failedOf(set), isOn(set))),
            bare: () => !isOn(set) && !set.completedNow,
            // One the game doesn't know is gone once it is off.
            ...(set.known && tileSwitch(switchOf(set))),
        });
    const body = div();

    const load = () =>
        run(async () => {
            const [rawEquipSets, rawSetOrder, rawStoredSets, rawEquippedMain, rawEquippedExtra] = await Promise.all([
                readWithFallback(EQUIP_SETS_PATHS),
                readWithFallback(SET_ORDER_PATHS),
                gga(STORED_SETS_PATH),
                gga(EQUIPPED_MAIN_PATH),
                gga(EQUIPPED_EXTRA_PATH),
            ]);
            const { allSets, storedRows, storedSetKeys } = buildSmithyState({
                rawEquipSets,
                rawSetOrder,
                rawStoredSets,
                rawEquippedMain,
                rawEquippedExtra,
            });
            // Every set in the game's order, then any set the Smithy holds that the game no longer lists.
            const known = new Set(allSets.map((entry) => entry.setKey));
            const next = [
                ...allSets.map((entry) => ({ ...entry, known: true })),
                ...storedRows.filter((entry) => !known.has(entry.setKey)),
            ];
            // Asked before the grid shows, so no tile gains its picture's room later and moves.
            await loadArt("item", allSets.map((entry) => entry.helmet).filter(Boolean));
            pictures.val = allSets.some((entry) => art.get(pictureOf(entry)));
            storedKeys.val = storedSetKeys;
            const made = tiles({
                key: next.map(({ setKey, bonus, completedNow, known: listed }) => [
                    setKey,
                    bonus,
                    completedNow,
                    listed,
                ]),
                side,
                ids: next.map(({ setKey }) => setKey),
                make: () =>
                    body.replaceChildren(...buildNodes(() => FewGrid({ press, across: ACROSS }, ...next.map(setTile)))),
            });
            if (made) sets.val = next;
        });

    // Every change starts from the sets the game holds now, so a set the game stored since the page read them is
    // kept. After any outcome the page reads the game again.
    const change = (build) =>
        inTurn(async () => {
            try {
                const stored = normalizeStoredSetKeys(await gga(STORED_SETS_PATH));
                const next = build(stored);
                if (next.length === stored.length) return { cancelled: true };
                await writeVerified(STORED_SETS_PATH, encodeStoredSets(next), {
                    says: { word: (sets) => countWord(normalizeStoredSetKeys(sets), "unlocked") },
                });
                return { ok: true };
            } finally {
                await load();
            }
        });
    const flip = ({ setKey }, on) =>
        change((stored) =>
            on ? (stored.includes(setKey) ? stored : [...stored, setKey]) : stored.filter((key) => key !== setKey)
        );

    // A pressed set: its bonus and its switch.
    const detail = (id) => {
        const set = sets.val.find(({ setKey }) => setKey === id);
        return div(
            { class: "press-lines" },
            PressHead({
                art: BigPicture(press, pictureOf(set)),
                name: set.displayName,
                lines: [set.gives].filter(Boolean),
            }),
            PressSwitch({
                ...switchOf(set),
                label: "Unlocked",
                note: () =>
                    set.completedNow
                        ? "You wear it in full, so it counts either way."
                        : set.known
                          ? ""
                          : "The game has no set by this name any more.",
            })
        );
    };

    // ---- Nothing pressed: every set, or the ones the top bar's search shows. ----
    const shown = () => sets.val.filter(({ setKey }) => shownBySearch(press.tiles.get(setKey)?.node));
    const locked = () => shown().filter((set) => set.known && !isOn(set));
    const rest = PressRest({
        press,
        things: shown,
        word: setWord,
        picture: pictureOf,
        where: () => `${shown().filter(isOn).length} unlocked`,
        // Unlocking only adds, so it runs on one press.
        tools: () => [
            ActionButton({
                label: "Unlock all",
                status: bulk.status,
                disabled: () => loading.val || Boolean(error.val) || !locked().length,
                onClick: (e) => {
                    e.preventDefault();
                    const keys = locked().map((set) => set.setKey);
                    return bulk.run(() =>
                        change((stored) => [...stored, ...keys.filter((key) => !stored.includes(key))])
                    );
                },
            }),
        ],
    });
    const list = PressList({ line: PressAllLine(press), body });
    const side = PressSide({ press, list, name: "Armor set", rest, detail, on: () => sets.val.length > 0 });

    load();

    return PressFrame({
        title: "Armor Smithy",
        description: "Armor sets unlocked in the Smithy. A set worn in full counts too.",
        reads: "the smithy",
        // Only the player's own Refresh takes back what failed.
        load: () => {
            for (const failed of failures.values()) failed.val = null;
            return load();
        },
        busy: inTurn.busy,
        state: { loading, error },
        pictures,
        list,
        side,
    });
};

// Its lines, for the menu's search.
const lines = async () => {
    const [rawEquipSets, rawSetOrder] = await Promise.all([
        readWithFallback(EQUIP_SETS_PATHS),
        readWithFallback(SET_ORDER_PATHS),
    ]);
    return buildSmithyState({ rawEquipSets, rawSetOrder }).allSets.map(({ displayName, bonus }) => [
        displayName,
        bonus,
    ]);
};

export default definePage({
    id: "w3.armorsmithy",
    world: 3,
    system: "Armor Smithy",
    description: "Armor sets unlocked in the Armor Smithy.",
    keywords: ["Smithy", "Armor sets"],
    lines,
    component: SmithyTab,
});

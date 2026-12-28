/**
 * World 2 › Islands: which fishing islands are unlocked, and what each one holds.
 *
 *   OptionsListAccount[169] -> the unlocked islands' letters, in one string ("abcde_")
 *   OptionsListAccount[165] -> 1 once the Emporium's bonus bribe is bought (Trash Island)
 *   OptionsListAccount[161 to 184] -> the islands' currencies and upgrades (ISLANDS)
 *
 * Each island is its sign, a locked one dimmed, and under the signs stand each island's numbers. A pressed sign is
 * unlocked on the right, a pressed number typed there. With nothing pressed: Unlock all and Lock all (asks first), and a
 * level for every upgrade.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { isSearching, shownBySearch } from "../../../menu/pageSearch.js";
import { gga, readGgaEntries } from "../../../services/api.js";
import { art, loadArt } from "../../../services/gamePictures.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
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
    tileSwitch,
    usePress,
} from "../../../components/views/account/components/PressPage.js";
import {
    BigPicture,
    BoxGrid,
    fullText,
    PressAllLine,
    PressAmount,
    PressFrame,
    PressList,
    PressPart,
    PressRest,
    SetAllLevels,
    useFailures,
} from "../../../components/views/account/components/PressParts.js";
import {
    oneAtATime,
    useWriteStatus,
    writeManyVerified,
    writeVerified,
} from "../../../components/views/account/accountShared.js";

const { div } = van.tags;

const UNLOCK_PATH = "OptionsListAccount[169]";
const BRIBE = 165;
// Each island's numbers: what the player has there, and the upgrades (`upgrade`) bought with it.
const ISLANDS = [
    {
        token: "_",
        label: "Trash Island",
        numbers: [
            { index: 161, label: "Garbage", picture: "island:0_x1" },
            { index: 162, label: "Bottles", picture: "island:1_x1" },
            { index: 170, label: "Docks Bottle Days", picture: "island:1_x1" },
            { index: 163, label: "Garbage %", picture: "island:0_x1", upgrade: true },
            { index: 164, label: "Bottles %", picture: "island:1_x1", upgrade: true },
        ],
    },
    {
        token: "a",
        label: "Rando Island",
        numbers: [
            { index: 166, label: "Loot %", picture: "item:LootDice", upgrade: true },
            { index: 167, label: "Double Boss %", picture: "item:EquipmentHats52", upgrade: true },
        ],
    },
    { token: "b", label: "Crystal Island", numbers: [] },
    { token: "c", label: "Seasalt Island", numbers: [] },
    {
        token: "d",
        label: "Shimmer Island",
        numbers: [
            { index: 172, label: "Dummy DPS", picture: "item:EquipmentSword1" },
            { index: 173, label: "Shimmers", picture: "page:SignStar2a" },
            { index: 174, label: "Base STR", picture: "item:StonePremSTR", upgrade: true },
            { index: 175, label: "Base AGI", picture: "item:StonePremAGI", upgrade: true },
            { index: 176, label: "Base WIS", picture: "item:StonePremWIS", upgrade: true },
            { index: 177, label: "Base LUK", picture: "item:StonePremLUK", upgrade: true },
            { index: 178, label: "Total Damage %", picture: "item:StoneWe", upgrade: true },
            { index: 179, label: "Class EXP %", picture: "item:ExpBalloon1", upgrade: true },
            { index: 180, label: "Skill Efficiency %", picture: "item:SmithingHammerChisel2", upgrade: true },
        ],
    },
    {
        token: "e",
        label: "Fractal Isle",
        numbers: [{ index: 184, label: "AFK hours", picture: "item:Timecandy1" }],
    },
];
const NUMBERS = ISLANDS.flatMap(({ numbers }) => numbers);
const BRIBE_NAME = "Emporium Bonus Bribe";
const KINDS = Object.entries(
    NUMBERS.reduce((all, { picture }) => {
        const [kind, name] = picture.split(":");
        return { ...all, [kind]: [...(all[kind] ?? []), name] };
    }, {})
);
const inOrder = (raw) => [..."abcde_"].filter((token) => String(raw ?? "").includes(token)).join("");
const plural = (word, n) => `${word}${n === 1 ? "" : "s"}`;
const SIGN = [244, 148];
const SMALL_SIGN = [122, 74];
const NUMBER_BOX = [36, 36];

const IslandsTab = () => {
    // Every island lives in one string, so unlocks save one at a time, each from the string the game holds now. A reload
    // waits for them, and for a bulk write.
    const inTurn = oneAtATime();
    const bulk = useWriteStatus();
    const bulkRunning = () => bulk.status.val === "loading";
    const { loading, error, run, reload, pending } = useAccountLoad({
        label: "Islands",
        busy: () => bulkRunning() || inTurn.busy(),
    });
    // What the page does to all waits for a read, and for one that works after a failed one: the values may be old.
    const readPending = () => loading.val || Boolean(error.val) || pending.val;
    const pictures = van.state(true);
    const press = usePress({ whose: ACCOUNT });
    const failures = useFailures(press);
    const unlocked = van.state("");
    const bribe = van.state(false);
    const bribeFlip = van.state(null);
    const islands = ISLANDS.map((island, i) => ({
        ...island,
        id: `island-${i}`,
        picture: `island-sign:${i}`,
        flip: van.state(null),
        numbers: island.numbers.map((number) => ({
            ...number,
            id: `number-${number.index}`,
            island,
            path: `OptionsListAccount[${number.index}]`,
            valueState: van.state(0),
            max: null,
        })),
    }));
    const numbers = islands.flatMap((island) => island.numbers);
    const isUnlocked = ({ token }) => unlocked.val.includes(token);

    // ---- Saving ----
    /** `next` makes the new string from the one the game holds. */
    const writeUnlocks = (next) =>
        inTurn(async () => {
            const held = await gga(UNLOCK_PATH);
            const value = inOrder(next(inOrder(held)));
            try {
                await writeManyVerified([{ path: UNLOCK_PATH, value, expect: held }]);
                unlocked.val = value;
            } catch (caught) {
                // The write may have landed: the pictures show what the game holds now.
                unlocked.val = await gga(UNLOCK_PATH).then(inOrder, () => inOrder(held));
                throw caught;
            }
        });
    const setUnlocked = (all, on) =>
        writeUnlocks((held) =>
            on
                ? held + all.map(({ token }) => token).join("")
                : [...held].filter((token) => !all.some((island) => island.token === token)).join("")
        );

    // ---- The tiles ----
    /** Whether an island is unlocked: its picture's circle, and its switch on the right. */
    const switchOf = (island) => ({
        thing: island.label,
        checked: () => isUnlocked(island),
        failed: island.flip,
        onFlip: (on) => useWriteStatus().run(() => setUnlocked([island], on)),
    });
    const box = () => (press.narrow.val ? SMALL_SIGN : SIGN);
    const tile = (island) =>
        PressTile({
            press,
            id: island.id,
            name: island.label,
            note: () => (isUnlocked(island) ? "\u00a0" : "Locked"),
            art: () => pictureIn(island.picture, box()),
            search: island.token === "_" ? BRIBE_NAME : "",
            failed: () =>
                failures.on(island.id) ||
                notSaved(failedFlip(island.flip, isUnlocked(island))) ||
                (island.token === "_" ? notSaved(failedFlip(bribeFlip, bribe.val)) : ""),
            bare: () => !isUnlocked(island),
            ...tileSwitch(switchOf(island)),
        });
    const numberTile = (number) =>
        PressTile({
            press,
            id: number.id,
            name: number.label,
            note: () => fullText(number.valueState.val),
            art: () => pictureIn(number.picture, NUMBER_BOX),
            search: number.island.label,
            failed: () => failures.on(number.id),
            bare: () => !isUnlocked(number.island),
            small: true,
        });
    const found = ({ id }) => shownBySearch(press.tiles.get(id)?.node);
    const shown = () => islands.filter(found);
    const shownNumbers = () => numbers.filter(found);
    const shownUpgrades = () => shownNumbers().filter(({ upgrade }) => upgrade);
    const list = PressList({
        line: PressAllLine(press, () => "Change all"),
        body: [
            BoxGrid({ box, per: 3, className: "is-wide-art" }, ...islands.map(tile)),
            ...islands
                .filter((island) => island.numbers.length)
                .map((island) =>
                    PressPart(
                        { title: island.label },
                        BoxGrid(
                            { box: NUMBER_BOX, small: true, per: 5, atLeast: 140 },
                            ...island.numbers.map(numberTile)
                        )
                    )
                ),
        ],
    });

    // ---- A pressed one ----
    const detail = (id) => {
        const number = numbers.find((each) => each.id === id);
        if (number)
            return div(
                { class: "press-lines" },
                PressHead({
                    art: BigPicture(press, number.picture),
                    name: number.label,
                    lines: [number.island.label, () => (isUnlocked(number.island) ? "" : "Locked")],
                }),
                PressAmount({
                    thing: number.label,
                    label: number.upgrade ? "Level" : "Amount",
                    valueState: number.valueState,
                    write: (value) => writeVerified(number.path, value).then(() => value),
                    failure: failures.of(id),
                })
            );
        const island = islands.find((each) => each.id === id);
        const { run: runBribe } = useWriteStatus();
        return div(
            { class: "press-lines" },
            PressHead({ art: BigPicture(press, island.picture), name: island.label }),
            PressSwitch({ ...switchOf(island), label: "Unlocked" }),
            // The Emporium's bribe is Trash Island's.
            island.token === "_"
                ? PressSwitch({
                      label: BRIBE_NAME,
                      thing: island.label,
                      checked: () => bribe.val,
                      failed: bribeFlip,
                      onFlip: (on) =>
                          runBribe(async () => {
                              await writeVerified(`OptionsListAccount[${BRIBE}]`, on ? 1 : 0);
                              bribe.val = on;
                          }),
                  })
                : null
        );
    };

    // ---- Nothing pressed: the islands, or the ones the top bar's search shows ----
    const open = () => shown().filter(isUnlocked);
    const flipAll = async (all, on) => {
        const result = await bulk.run(() => setUnlocked(all, on));
        if (result?.ok) for (const { flip } of all) flip.val = null;
    };
    const rest = PressRest({
        press,
        things: () => [...shown(), ...shownNumbers()],
        label: () => (isSearching() ? `${shown().length + shownNumbers().length} matching` : "All islands"),
        picture: ({ picture }) => picture,
        where: () => (shown().length ? `${open().length} of ${shown().length} unlocked` : ""),
        busy: bulkRunning,
        fieldWord: "Upgrades",
        tools: (ask) => {
            // Locking takes away, so it asks first; unlocking runs on one press.
            const askLock = () => {
                const named = open();
                const n = named.length;
                if (!n) return;
                ask({
                    question: `Lock ${n} ${plural("island", n)}?`,
                    confirmLabel: n === 1 ? "Lock it" : "Lock them",
                    from: lockAll,
                    lowers: () => open().map(({ id }) => id),
                    again: askLock,
                    onConfirm: () => flipAll(named, false),
                });
            };
            const lockAll = ActionButton({
                label: "Lock all",
                variant: "danger",
                status: bulk.status,
                disabled: () => readPending() || !open().length,
                onClick: (e) => {
                    e.preventDefault();
                    askLock();
                },
            });
            return [
                // The upgrades have no max, so a level for all asks only before it lowers.
                SetAllLevels({
                    press,
                    ask,
                    bulk,
                    lines: shownUpgrades,
                    word: (n) => plural("upgrade", n),
                    disabled: () => readPending() || !shownUpgrades().length,
                    onDone: (result, all) => {
                        if (result?.ok) for (const { id } of all) failures.of(id).val = "";
                        // Some of it may have landed: the page shows what the game holds.
                        else if (!result?.cancelled) reload();
                    },
                }),
                div(
                    { class: "press-buttons" },
                    ActionButton({
                        label: "Unlock all",
                        status: bulk.status,
                        disabled: () => readPending() || open().length === shown().length,
                        onClick: (e) => {
                            e.preventDefault();
                            return flipAll(
                                shown().filter((island) => !isUnlocked(island)),
                                true
                            );
                        },
                    }),
                    lockAll
                ),
            ];
        },
    });
    const side = PressSide({ press, list, name: "Island", rest, detail });

    // ---- Reading ----
    const load = () =>
        run(async () => {
            const [held] = await Promise.all([
                readGgaEntries("OptionsListAccount", [...NUMBERS.map(({ index }) => index), BRIBE, 169].map(String)),
                loadArt(
                    "island-sign",
                    ISLANDS.map((_, i) => String(i))
                ),
                ...KINDS.map(([kind, names]) => loadArt(kind, names)),
            ]);
            pictures.val = Boolean(art.get("island-sign:0"));
            unlocked.val = inOrder(held["169"]);
            bribe.val = Number(held[String(BRIBE)] ?? 0) === 1;
            for (const { index, valueState } of numbers)
                valueState.val = Math.max(0, Math.round(Number(held[String(index)] ?? 0) || 0));
        });
    // Only the player's own Refresh takes back what failed: a refused undo reads the page too, and its reason stays.
    const refresh = () => {
        failures.clear();
        rest.clear();
        for (const { flip } of islands) flip.val = null;
        bribeFlip.val = null;
        return load();
    };
    load();

    return PressFrame({
        title: "Islands",
        description: "Which fishing islands are unlocked, and each island's values.",
        reads: "islands",
        load: refresh,
        busy: bulkRunning,
        state: { loading, error },
        pictures,
        list,
        side,
    });
};

// Its lines, for the menu's search.
const lines = () => ISLANDS.map(({ label }) => [label]);

export default definePage({
    id: "w2.islands",
    world: 2,
    system: "Islands",
    description: "Which fishing islands are unlocked, their currencies and upgrades.",
    keywords: ["Fishing Islands", "Trash", "Rando", "Shimmer", "Fractal"],
    lines,
    component: IslandsTab,
});

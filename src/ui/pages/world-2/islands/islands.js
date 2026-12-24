/**
 * World 2 › Islands: which fishing islands are unlocked, and what each one holds.
 *
 *   OptionsListAccount[169] -> the unlocked islands' letters, in one string ("abcde_")
 *   OptionsListAccount[165] -> 1 once the Emporium's bonus bribe is bought (Trash Island)
 *   OptionsListAccount[161 to 184] -> the islands' currencies and upgrades (ISLANDS)
 *
 * Each island is its sign, a locked one dimmed. The pressed one is unlocked on the right, with its own numbers under it.
 * With none pressed: Unlock all and Lock all (asks first), and a level for every upgrade.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { shownBySearch } from "../../../menu/pageSearch.js";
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
    usePress,
} from "../../../components/views/account/components/PressPage.js";
import {
    BigPicture,
    BoxGrid,
    PressAllLine,
    PressAmount,
    PressFrame,
    PressList,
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

const { div, p } = van.tags;

const UNLOCK_PATH = "OptionsListAccount[169]";
const BRIBE = 165;
// `says`: what the island is for, then its numbers: what the player has there, and the upgrades (`upgrade`) bought with it.
const ISLANDS = [
    {
        token: "_",
        label: "Trash Island",
        fields: [
            { index: 161, label: "Garbage" },
            { index: 162, label: "Bottles" },
            { index: 170, label: "Docks Bottle Days" },
            { index: 163, label: "Garbage %", upgrade: true },
            { index: 164, label: "Bottles %", upgrade: true },
        ],
    },
    {
        token: "a",
        label: "Rando Island",
        fields: [
            { index: 166, label: "Loot %", upgrade: true },
            { index: 167, label: "Double Boss %", upgrade: true },
        ],
    },
    { token: "b", label: "Crystal Island", fields: [] },
    { token: "c", label: "Seasalt Island", fields: [] },
    {
        token: "d",
        label: "Shimmer Island",
        fields: [
            { index: 172, label: "Dummy DPS" },
            { index: 173, label: "Shimmers" },
            { index: 174, label: "Base STR", upgrade: true },
            { index: 175, label: "Base AGI", upgrade: true },
            { index: 176, label: "Base WIS", upgrade: true },
            { index: 177, label: "Base LUK", upgrade: true },
            { index: 178, label: "Total Damage %", upgrade: true },
            { index: 179, label: "Class EXP %", upgrade: true },
            { index: 180, label: "Skill Efficiency %", upgrade: true },
        ],
    },
    { token: "e", label: "Fractal Isle", fields: [{ index: 184, label: "AFK hours" }] },
];
const NUMBERS = ISLANDS.flatMap(({ fields }) => fields.map(({ index }) => index));
const inOrder = (raw) => [..."abcde_"].filter((token) => String(raw ?? "").includes(token)).join("");
const plural = (word, n) => `${word}${n === 1 ? "" : "s"}`;
const SIGN = [244, 148];
const SMALL_SIGN = [122, 74];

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
        fields: island.fields.map((field) => ({
            ...field,
            path: `OptionsListAccount[${field.index}]`,
            valueState: van.state(0),
            max: null,
            failure: failures.of(`island-${i}`, field.label),
        })),
    }));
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
    const box = () => (press.narrow.val ? SMALL_SIGN : SIGN);
    const tile = (island) =>
        PressTile({
            press,
            id: island.id,
            name: island.label,
            note: () => (isUnlocked(island) ? "\u00a0" : "Locked"),
            art: () => pictureIn(island.picture, box()),
            search: island.fields.map(({ label }) => label).join(" "),
            failed: () =>
                failures.on(island.id) ||
                notSaved(failedFlip(island.flip, isUnlocked(island))) ||
                (island.token === "_" ? notSaved(failedFlip(bribeFlip, bribe.val)) : ""),
            bare: () => !isUnlocked(island),
        });
    const shown = () => islands.filter(({ id }) => shownBySearch(press.tiles.get(id)?.node));
    const list = PressList({
        line: PressAllLine(press, () => `Change all ${shown().length} ${plural("island", shown().length)}`),
        body: BoxGrid({ box, per: 3 }, ...islands.map(tile)),
    });

    // ---- A pressed one ----
    const detail = (id) => {
        const island = islands.find((each) => each.id === id);
        const { run: runFlip } = useWriteStatus();
        const { run: runBribe } = useWriteStatus();
        const amount = ({ label, path, valueState, failure }) =>
            PressAmount({
                thing: island.label,
                label,
                valueState,
                write: (value) => writeVerified(path, value).then(() => value),
                failure,
            });
        const upgrades = island.fields.filter(({ upgrade }) => upgrade);
        return div(
            { class: "press-lines" },
            PressHead({ art: BigPicture(press, island.picture), name: island.label }),
            PressSwitch({
                label: "Unlocked",
                thing: island.label,
                checked: () => isUnlocked(island),
                failed: island.flip,
                onFlip: (on) => runFlip(() => setUnlocked([island], on)),
            }),
            ...island.fields.filter(({ upgrade }) => !upgrade).map(amount),
            upgrades.length ? p({ class: "press-head__line is-quiet" }, "Upgrades") : null,
            ...upgrades.map(amount),
            // The Emporium's bribe is Trash Island's.
            island.token === "_"
                ? PressSwitch({
                      label: "Emporium Bonus Bribe",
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
        things: shown,
        word: (n) => plural("island", n),
        picture: ({ picture }) => picture,
        where: () => `${open().length} unlocked`,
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
                    lines: () => shown().flatMap(({ fields }) => fields.filter(({ upgrade }) => upgrade)),
                    word: (n) => plural("upgrade", n),
                    disabled: () => readPending() || !shown().some(({ fields }) => fields.some((each) => each.upgrade)),
                    onDone: (result, all) => {
                        if (result?.ok) for (const { failure } of all) failure.val = "";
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
                readGgaEntries("OptionsListAccount", [...NUMBERS, BRIBE, 169].map(String)),
                loadArt(
                    "island-sign",
                    ISLANDS.map((_, i) => String(i))
                ),
            ]);
            pictures.val = Boolean(art.get("island-sign:0"));
            unlocked.val = inOrder(held["169"]);
            bribe.val = Number(held[String(BRIBE)] ?? 0) === 1;
            for (const { index, valueState } of islands.flatMap(({ fields }) => fields))
                valueState.val = Math.max(0, Math.round(Number(held[String(index)] ?? 0) || 0));
        });
    // Only the player's own Refresh takes back what failed: a refused undo reads the page too, and its reason stays.
    const refresh = () => {
        failures.clear();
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

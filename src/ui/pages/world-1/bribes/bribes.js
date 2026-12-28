/**
 * World 1 > Bribes: which ones the account owns, without spending coins (BribeStatus: 1 owned, 0 not owned, -1 its set is
 * locked). The game's sets stand under each other; a set's last bribe is its expansion, which unlocks the next set.
 *
 * Every bribe is the letter the game shows it as (PressPage), with the game's green PAID on it once owned. The pressed
 * one's gain and its switch are on the right, and with none pressed all of them at once.
 */
import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { shownBySearch } from "../../../menu/pageSearch.js";
import { gga, readCList } from "../../../services/api.js";
import { captureGesture } from "../../../services/changeLog.js";
import { art, artReady, loadArt, NOTHING } from "../../../services/gamePictures.js";
import { readCanvas, toIndexedArray } from "../../../utils/index.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import {
    cleanName,
    linesOf,
    oneAtATime,
    useWriteStatus,
    writeManyVerified,
} from "../../../components/views/account/accountShared.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import {
    ACCOUNT,
    failedFlip,
    notSaved,
    paintAt,
    PressGrid,
    PressHead,
    PressSide,
    PressSwitch,
    PressTile,
    tileSwitch,
    usePress,
} from "../../../components/views/account/components/PressPage.js";
import {
    PressAllLine,
    PressFrame,
    PressList,
    PressPart,
    PressRest,
    useTiles,
} from "../../../components/views/account/components/PressParts.js";

const { div, img, span } = van.tags;
const STATUS_PATH = "BribeStatus";
const idAt = (index) => `bribe-${index}`;

// A letter is 315 wide; where two don't fit beside each other, and beside its name on the right, it is some pairs of its
// edge's stripes shorter, taken out in front of the postmark.
const LETTER = [315, 80];
const STRIPES = 48;
const SHORT = LETTER[0] - STRIPES;
const POSTMARK = 238;
const MARK = [62, 40];
const letterArt = (kind, paid, width) => {
    const letter = art.get(`bribe:${kind}`);
    const mark = paid ? art.get("bribe:W") : null;
    if (!letter) return (void artReady.val, NOTHING);
    return paintAt(`letter|${kind}|${Boolean(mark)}`, width, LETTER[1], () => {
        const box = readCanvas(width, LETTER[1], "source");
        const pen = box.getContext("2d");
        const put = (from, to, w) => pen.drawImage(letter.image, letter.x + from, 0, w, 80, to, 0, w, 80);
        const gone = LETTER[0] - width;
        put(0, 0, POSTMARK - gone);
        put(POSTMARK, POSTMARK - gone, LETTER[0] - POSTMARK);
        if (mark) {
            const at = [width - MARK[0] - 8, LETTER[1] - MARK[1] - 4];
            pen.drawImage(mark.image, mark.x, 0, mark.width, mark.height, ...at, ...MARK);
        }
        return box;
    });
};
const bribeWord = (n) => `bribe${n === 1 ? "" : "s"}`;

const BribesTab = () => {
    // A switch flipped while another write runs waits its turn (and reads the game again then), so it isn't lost. A
    // reload waits for them all.
    const inTurn = oneAtATime();
    const { loading, error, run: runLoad } = useAccountLoad({ label: "Bribes", busy: inTurn.busy });
    const busy = van.state(false);
    const bulk = useWriteStatus();
    const pictures = van.state(true);
    const press = usePress({ whose: ACCOUNT });
    const tiles = useTiles(press);
    /** index -> what the game holds of it, its save, and why its last flip failed */
    const states = new Map();
    let entries = [];
    const made = van.state(0);

    const isBusy = () => loading.val || busy.val;
    const cannotWrite = () => isBusy() || Boolean(error.val) || !entries.length;
    const statusOf = ({ index }) => states.get(index).value.val;
    const owned = (entry) => statusOf(entry) === 1;

    const readStatuses = async () => {
        const raw = await gga(STATUS_PATH);
        if (raw === null || raw === undefined) {
            throw new Error("Bribe ownership data is unavailable. Refresh to try again.");
        }
        const values = toIndexedArray(raw).map(Number);
        const resolvedValues = [];
        for (const entry of entries) {
            const val = values[entry.index] ?? -1;
            if (![-1, 0, 1].includes(val)) {
                throw new Error("Bribe ownership data is unavailable or invalid. Refresh to try again.");
            }
            resolvedValues[entry.index] = val;
            states.get(entry.index).value.val = val;
        }
        return resolvedValues;
    };

    const applyWrites = async (writes) => {
        if (!writes.length) return;
        try {
            await writeManyVerified(writes.map((write) => ({ ...write, thing: idAt(write.index) })));
            for (const { index, value } of writes) states.get(index).value.val = value;
        } catch (caughtError) {
            try {
                await readStatuses();
            } catch (readError) {
                error.val = readError.message;
            }
            // One value either landed or didn't; of several, some may have.
            throw writes.length > 1 ? new Error(`Some changes may have applied. ${caughtError.message}`) : caughtError;
        }
    };

    // Returns the row's save outcome, so the switch can say why a save failed.
    const setBribe = (entry, enabled) =>
        inTurn(async () => {
            if (cannotWrite() || entry.readOnly) return;
            busy.val = true;
            try {
                return await states.get(entry.index).write.run(
                    async () => {
                        const values = await readStatuses();
                        const writes = [];
                        const addWrite = (index, value) =>
                            writes.push({ index, path: `${STATUS_PATH}[${index}]`, value });
                        if (enabled) {
                            if (values[entry.index] === 1) return { cancelled: true };
                            addWrite(entry.index, 1);
                            for (let index = entry.start; index < entry.start + entry.count; index++) {
                                if (values[index] === -1) addWrite(index, 0);
                            }
                        } else {
                            if (values[entry.index] !== 1) return { cancelled: true };
                            addWrite(entry.index, 0);
                        }
                        await applyWrites(writes);
                    }
                    // The switch says why a row's save failed.
                );
            } finally {
                busy.val = false;
            }
        });

    // The bribes the tools act on: the ones the game sells, or of them the ones the top bar's search shows.
    const shown = () => {
        void made.val;
        return entries.filter(({ id, readOnly }) => !readOnly && shownBySearch(press.tiles.get(id)?.node));
    };

    // Paying adds, so it runs on one press; taking away asks first. `asked` is that question: the bribes it named, and
    // how to ask again.
    const setAll = (enabled, asked = null) =>
        inTurn(async () => {
            if (cannotWrite()) return;
            // The bulk action starts after a read: keep the press, so it's named after and offers Undo all beside the
            // button even if something else was clicked meanwhile.
            const inGesture = captureGesture();
            // The bribes shown at the press: a search typed while the game is read doesn't change them.
            const all = shown();
            busy.val = true;
            try {
                await bulk.run(async () => {
                    const values = await readStatuses();
                    const targets = all.filter(({ index }) => (values[index] === 1) !== enabled);
                    // One paid in the game that the question didn't name (the read put it on its letter): it asks again.
                    if (asked && targets.some(({ id }) => !asked.named.includes(id))) {
                        asked.again();
                        return { cancelled: true };
                    }
                    if (!targets.length) return { cancelled: true };
                    const writes = targets.map(({ index }) => ({
                        index,
                        path: `${STATUS_PATH}[${index}]`,
                        value: enabled ? 1 : 0,
                    }));
                    // Owning a set's expansion unlocks the next set's locked bribes, as its own switch does.
                    for (const { start, count } of enabled ? targets : []) {
                        for (let index = start; index < start + count; index++) {
                            if (values[index] === -1 && !writes.some((write) => write.index === index))
                                writes.push({ index, path: `${STATUS_PATH}[${index}]`, value: 0 });
                        }
                    }
                    await inGesture(() => applyWrites(writes));
                    for (const { index } of targets) states.get(index).flip.val = null;
                });
            } finally {
                busy.val = false;
            }
        });

    // ---- The letters ----
    const width = () => {
        const room = press.room.val.width - 24;
        const fits = (each) => Math.floor((room + 8) / (each + 16));
        return fits(LETTER[0]) && fits(SHORT) === fits(LETTER[0]) ? LETTER[0] : SHORT;
    };
    /** Whether a bribe is paid: its picture's circle, and its switch on the right. */
    const switchOf = (entry) => ({
        thing: entry.name,
        checked: () => owned(entry),
        failed: states.get(entry.index).flip,
        disabled: () => loading.val || Boolean(error.val),
        onFlip: (on) => setBribe(entry, on),
    });
    const letterTile = (entry) => {
        const { id, index, kind, name, bonus } = entry;
        // The mark on the letter says it is paid; without pictures, and for screen readers, words do.
        const say = () => (owned(entry) ? "Paid" : statusOf(entry) === -1 ? "Locked" : "");
        return PressTile({
            press,
            id,
            name,
            note: () => span({ class: owned(entry) && pictures.val ? "sr-only" : "" }, say()),
            art: () => letterArt(kind, owned(entry), width()),
            search: bonus,
            failed: () => notSaved(failedFlip(states.get(index).flip, owned(entry))),
            bare: () => !owned(entry),
            // Paying one that opens the next set, or one whose set is locked, isn't taken back by a second press.
            ...(!entry.count && tileSwitch({ ...switchOf(entry), shut: () => statusOf(entry) === -1 })),
        });
    };
    const host = div();
    // The game's sets: the first starts at bribe 0, and each expansion's set starts where the expansion says.
    const make = () => {
        const starts = [0, ...entries.filter(({ count }) => count > 0).map(({ start }) => start)];
        const sets = starts
            .map((first, at) =>
                entries.filter(
                    ({ index, readOnly }) =>
                        !readOnly && index >= first && (at + 1 >= starts.length || index < starts[at + 1])
                )
            )
            .filter((set) => set.length);
        host.replaceChildren(
            ...sets.map((set, at) =>
                PressPart(
                    { title: `Set ${at + 1}`, note: () => `${set.filter(owned).length} of ${set.length} paid` },
                    PressGrid({ className: "letters" }, ...set.map(letterTile))
                )
            )
        );
        made.val++;
    };

    // ---- A pressed one ----
    const sideWidth = () => LETTER[0] - STRIPES * (press.sizes.val.big >= 5 ? 3 : 4);
    const letterImg = (src) => img({ alt: "", src });
    const detail = (id) => {
        const entry = entries.find((each) => each.id === id);
        return div(
            { class: "press-lines" },
            PressHead({
                art: letterImg(() => letterArt(entry.kind, owned(entry), sideWidth())),
                name: entry.name,
                lines: [entry.bonus],
            }),
            PressSwitch({
                ...switchOf(entry),
                label: "Paid",
                note: () =>
                    entry.count
                        ? "Opens the next set. No coins spent."
                        : statusOf(entry) === -1
                          ? "Its set is still locked. No coins spent."
                          : "No coins spent.",
            })
        );
    };

    // ---- Nothing pressed: every bribe, or the ones the top bar's search shows ----
    const paid = () => shown().filter(owned);
    const rest = PressRest({
        press,
        things: shown,
        word: bribeWord,
        // The first of each kind of letter, so three different ones stand there.
        stack: () => shown().filter(({ kind }, i, all) => all.findIndex((other) => other.kind === kind) === i),
        artOf: (entry) => letterArt(entry.kind, owned(entry), LETTER[0] - STRIPES * 4),
        where: () => `${paid().length} paid`,
        busy: () => bulk.status.val === "loading",
        className: "bribes-all press-pair",
        tools: (ask) => {
            // A bribe paid while it asks is one more to take away, so it asks again; with none left it does nothing.
            const askUnpay = () => {
                const named = paid().map(({ id }) => id);
                if (!named.length) return;
                ask({
                    question: `Unpay ${named.length} ${bribeWord(named.length)}?`,
                    confirmLabel: named.length === 1 ? "Unpay it" : "Unpay them",
                    from: unpayAll,
                    lowers: () => paid().map(({ id }) => id),
                    again: askUnpay,
                    onConfirm: () => setAll(false, { named, again: askUnpay }),
                });
            };
            const unpayAll = ActionButton({
                label: "Unpay all",
                status: bulk.status,
                variant: "danger",
                disabled: () => cannotWrite() || !paid().length,
                onClick: (e) => {
                    e.preventDefault();
                    askUnpay();
                },
            });
            return [
                ActionButton({
                    label: "Pay all for free",
                    status: bulk.status,
                    disabled: () => cannotWrite() || paid().length === shown().length,
                    onClick: (e) => {
                        e.preventDefault();
                        void setAll(true);
                    },
                }),
                unpayAll,
            ];
        },
    });

    // ---- Reading ----
    const load = () => {
        if (busy.val) return;
        return runLoad(async () => {
            const definitions = toIndexedArray(await readCList("BribeDescriptions"));
            if (!definitions.length) throw new Error("Bribe definitions are unavailable.");
            entries = definitions.map((raw, index) => {
                const definition = toIndexedArray(raw);
                const expansion = definition[4] === "BribeExpansion";
                let [start, count] = expansion
                    ? String(definition[5] ?? "")
                          .split("&")
                          .map(Number)
                    : [0, 0];
                const validExpansion =
                    expansion &&
                    Number.isInteger(start) &&
                    Number.isInteger(count) &&
                    count >= 0 &&
                    (count === 0 || (start >= 0 && start + count <= definitions.length));

                const isPlaceholder = expansion && (!validExpansion || count === 0);
                if (!validExpansion) {
                    start = 0;
                    count = 0;
                }
                if (!states.has(index))
                    states.set(index, { value: van.state(-1), write: useWriteStatus(), flip: van.state(null) });
                return {
                    index,
                    id: idAt(index),
                    // Whose letter it is ("pigbank").
                    kind: `O${definition[3]}`,
                    name: cleanName(definition[0], `Bribe ${index + 1}`),
                    bonus: cleanName(definition[1]),
                    start,
                    count,
                    readOnly: isPlaceholder,
                };
            });
            await readStatuses();
            await loadArt("bribe", ["W", ...new Set(entries.map(({ kind }) => kind))]);
            pictures.val = entries.some(({ kind }) => art.get(`bribe:${kind}`));
            tiles({ key: entries, side, ids: entries.map(({ id }) => id), make });
        });
    };
    // Only the player's own Refresh takes back what failed: a refused undo reads the page too, and its reason stays.
    const refresh = () => {
        rest.clear();
        for (const { flip } of states.values()) flip.val = null;
        return load();
    };

    const list = PressList({
        line: PressAllLine(press, () => `Change all ${shown().length} ${bribeWord(shown().length)}`),
        body: host,
    });
    const side = PressSide({ press, list, name: "Bribe", rest, detail });
    load();

    const page = PressFrame({
        title: "Bribes",
        description: "Own bribes without spending coins.",
        reads: "the bribes",
        load: refresh,
        busy: () => busy.val,
        state: { loading, error },
        pictures,
        className: "bribes-page",
        list,
        side,
    });
    van.derive(() => list.style.setProperty("--letter-w", width()));
    return page;
};

// Its lines, for the menu's search. An expansion that opens no set yet isn't on the page.
const lines = async () =>
    linesOf(await readCList("BribeDescriptions"), ([name, bonus, , , kind, set]) =>
        kind === "BribeExpansion" && !Number(String(set).split("&")[1]) ? null : [cleanName(name), cleanName(bonus)]
    );

export default definePage({
    id: "w1.bribes",
    world: 1,
    system: "Bribes",
    description: "Which bribes are owned, and bribe expansions.",
    keywords: ["Expansions"],
    lines,
    component: BribesTab,
});

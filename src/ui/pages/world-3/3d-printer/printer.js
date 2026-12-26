import van from "../../../vendor/van-1.6.0.js";
import { Icons } from "../../../assets/icons.js";
import { definePage } from "../../../menu/menuModel.js";
import { captureGesture } from "../../../services/changeLog.js";
import { gga, readCList, readGgaEntries } from "../../../services/api.js";
import { art, loadArt } from "../../../services/gamePictures.js";
import { shownBySearch } from "../../../menu/pageSearch.js";
import { toIndexedArray } from "../../../utils/index.js";
import { parseNumber } from "../../../utils/numberFormat.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import {
    adjustFormattedIntInput,
    cleanName,
    largeFormatter,
    largeParser,
    oneAtATime,
    unwrapH,
    useWriteStatus,
    writeManyVerified,
} from "../../../components/views/account/accountShared.js";
import { AccountRow } from "../../../components/views/account/components/AccountRow.js";
import { PickInPlace } from "../../../components/views/account/components/PickInPlace.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { getNumberInputLiveRaw, NumberInput, setNumberInputValue } from "../../../components/NumberInput.js";
import { SaveState, saveStateClass, useAutoSave } from "../../../components/views/account/autoSave.js";
import { clickAgain } from "../../../components/inPlace.js";
import { withTooltip } from "../../../components/Tooltip.js";
import { ItemSlot, ListPicture, widthOf } from "../../../components/views/account/components/ItemSlot.js";
import {
    ACCOUNT,
    pictureIn,
    PressAll,
    PressChoices,
    PressHead,
    PressSide,
    usePress,
} from "../../../components/views/account/components/PressPage.js";
import {
    BigPicture,
    PressBlank,
    PressRest,
    SetAllLevels,
} from "../../../components/views/account/components/PressParts.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import { ListPanel } from "../../../components/views/account/tabShared.js";

const { div, img, span } = van.tags;

const slotLocation = (character, kind, slot) =>
    kind === "sample" && slot >= 5
        ? { array: "PrinterXtra", index: 10 * character + 2 * (slot - 5) }
        : { array: "Printer", index: (kind === "print" ? 15 : 5) + 14 * character + 2 * slot };

const isItem = (id) => Boolean(id) && id !== "Blank";
const slotName = ({ kind, slot }) => `${kind === "print" ? "Print" : "Sample"} ${slot + 1}`;

// A character's slots as the game's printer screen lays them out, each part under its name.
const PARTS = [
    { key: "first", label: "Samples", kind: "sample", slots: [0, 1, 2, 3, 4] },
    { key: "prints", label: "Printing", kind: "print", slots: [0, 1] },
    { key: "last", label: "Samples", kind: "sample", slots: [5, 6, 7, 8, 9] },
];
const IN_ORDER = PARTS.flatMap(({ kind, slots }) => slots.map((slot) => ({ kind, slot })));

// How the list lies at its own width (printer.css, data-fit), and how big its slots' pictures are drawn there
// (GamePicture), dials set by eye.
const FITS = [
    { fit: "full", from: 1040, sample: { box: 52, size: 36, most: 46 }, print: { box: 60, size: 46, most: 58 } },
    { fit: "wide", from: 900, sample: { box: 52, size: 36, most: 46 }, print: { box: 60, size: 46, most: 58 } },
    { fit: "line", from: 720, sample: { box: 44, size: 31, most: 40 }, print: { box: 52, size: 40, most: 50 } },
    { fit: "fold", from: 540, sample: { box: 44, size: 31, most: 40 }, print: { box: 52, size: 40, most: 50 } },
    { fit: "phone", from: 0, sample: { box: 52, size: 34, most: 44 }, print: { box: 60, size: 46, most: 58 } },
];

/** What a tool for all changes: the samples, or what prints. Its pictures' box in the pick. */
const KINDS = [
    { id: "sample", label: "Samples", one: "sample", clear: "Clear" },
    { id: "print", label: "Printing", one: "print", clear: "Stop" },
];
const CHOICE = [72, 60];

/**
 * Every character's 3D Printer at once, each on a line as the game's printer screen shows it: five samples, what's
 * printing, five samples. A slot shows what the game holds; pressed, it stands on the right (PressPage.js): its item
 * big, whose slot it is, its amount, and its buttons: Change item opens the items in their place, with a search, Print
 * puts a sample into the first empty print, and Stop or Clear saves at once, with Undo in its line. With nothing pressed
 * the same place gives all samples, or all prints, one amount, or empties them (asks first).
 */
const PrinterTab = () => {
    // Slot writes queued or running, and a Refresh. An Undo's reload waits for them, so it can't put an older value back.
    const busy = van.state(0);
    const { loading, error, pending, run: runLoad } = useAccountLoad({ label: "Printer", busy: () => busy.val > 0 });
    // Slot saves and Clears write one at a time, in the order asked, so a press made while another slot saves waits
    // its turn instead of being dropped. Each still writes under its own row's History action (captureGesture), so
    // every slot keeps its Undo even while another slot's action is open, waiting its turn.
    // ponytail: the queue is the page's, not useAutoSave's; a row's own saves still take turns there first.
    const queue = oneAtATime();
    const inTurn = (task) => {
        const inAction = captureGesture();
        busy.val++;
        return queue(() => {
            // A write that waited behind one that failed: the page shows old values until a Refresh.
            if (error.val || !snapshot.val) throw new Error("Refresh before editing Printer.");
            return task(inAction);
        }).finally(() => busy.val--);
    };
    const snapshot = van.state(null);
    const rows = new Map();
    const fit = van.state(FITS[0]);
    // A slot is known by its key ("3:sample:1").
    const press = usePress({ whose: ACCOUNT });
    const bulk = useWriteStatus();
    const pictures = van.state(true); // false while the game hands none over
    const people = div({ class: "printer-people" });
    const isBusy = () => loading.val || busy.val > 0;
    let accountIdentity = "";
    let cachedCatalogue = null;

    // Not `busy`: a save asked for while another slot saves waits its turn (inTurn), so no press is lost. But not while
    // an Undo's reload waits for them: the rows still show what the Undo put back.
    const cannotWrite = () => loading.val || Boolean(error.val) || !snapshot.val || pending.val;
    // A slot's drafts: the picked item, the quantity as typed, and the stored quantity the field showed then (its
    // rounded form, "16.2K", stands for exactly that one, even once a save in between has changed what's stored).
    // `edits` counts the player's own changes, so a reread that moves a clean row isn't taken for one.
    const draftsOf = (state) => ({
        item: state.item.val,
        rawQty: getNumberInputLiveRaw(state.quantity) ?? state.quantity.val,
        shownQty: state.baseline.qty,
        edits: state.edits,
    });
    const showsQty = ({ rawQty, shownQty }) => rawQty === String(shownQty) || rawQty === largeFormatter(shownQty);
    const isDirty = (state, drafts = draftsOf(state)) => {
        state.dirty.val;
        const { item, rawQty } = drafts;
        // The field shows a rounded quantity ("16.2K"); left as shown, it is the quantity it stood for.
        if (showsQty(drafts)) {
            return item !== state.baseline.item || String(drafts.shownQty) !== String(state.baseline.qty);
        }
        const parsed = parseNumber(rawQty);
        const qtyChanged = Number.isFinite(parsed)
            ? Math.round(parsed) !== Number(state.baseline.qty)
            : rawQty !== String(state.baseline.qty);
        return item !== state.baseline.item || qtyChanged;
    };
    const hasDrafts = () => [...rows.values()].some((state) => isDirty(state));
    const isAllowedItem = (item, state, snap = snapshot.val) =>
        Boolean(snap?.ids?.has(item)) || (item !== "Blank" && item === state.baseline.item);

    const getCatalogue = async () => {
        if (cachedCatalogue) return cachedCatalogue;
        const [monsters, fishPools, drops, nonAfk] = await Promise.all([
            gga("MonsterDefinitionsGET.h"),
            gga("CustomMaps.h.FishPools"),
            gga("CustomMaps.h.MonsterDrops"),
            readCList("NonAFKmonsters"),
        ]);
        if (!monsters || !fishPools || !drops || !nonAfk) {
            throw new Error("Printer catalogue definitions are unavailable.");
        }

        const candidates = new Set();
        const excluded = new Set(toIndexedArray(nonAfk));
        const pools = unwrapH(fishPools);
        const monsterDrops = unwrapH(drops);
        for (const [target, rawDefinition] of Object.entries(unwrapH(monsters))) {
            if (excluded.has(target)) continue;
            const definition = unwrapH(rawDefinition);
            if (["MINING", "CHOPPIN", "CATCHING", "SPELUNKING"].includes(definition.AFKtype)) candidates.add(target);
            else if (definition.AFKtype === "FISHING") {
                for (const id of toIndexedArray(toIndexedArray(pools[target])[0])) candidates.add(id);
            } else if (definition.AFKtype === "FIGHTING") {
                const firstDrop = toIndexedArray(monsterDrops[target])
                    .slice(0, 4)
                    .map(toIndexedArray)
                    .find((row) => row[3] === "N/A" && row[0] !== "COIN" && !String(row[0]).includes("Cards"));
                if (firstDrop) candidates.add(firstDrop[0]);
            }
        }

        const definitions = await readGgaEntries("ItemDefinitionsGET.h", [...candidates], ["displayName"]);
        const named = [...candidates]
            .filter((id) => definitions[id])
            .map((id) => ({ id, name: cleanName(unwrapH(definitions[id]).displayName, id) }));
        // Two items with one name keep their ids, so the pick tells them apart.
        const nameCount = new Map();
        named.forEach(({ name }) => nameCount.set(name, (nameCount.get(name) ?? 0) + 1));
        const catalogue = named
            .map((entry) => ({ ...entry, twin: nameCount.get(entry.name) > 1 }))
            .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
        if (!catalogue.length) throw new Error("Printer item catalogue is unavailable.");
        cachedCatalogue = { catalogue, ids: new Map(catalogue.map((entry) => [entry.id, entry])) };
        return cachedCatalogue;
    };

    const readSnapshot = async () => {
        const [rawNames, unlocked, gems, printer, extra, catalogueResult] = await Promise.all([
            gga("GetPlayersUsernames"),
            gga("TowerInfo[0]"),
            gga("GemItemsPurchased"),
            gga("Printer"),
            gga("PrinterXtra"),
            getCatalogue(),
        ]);
        const names = toIndexedArray(rawNames).filter(
            (name) => typeof name === "string" && name.trim().length > 0 && !name.startsWith("__")
        );
        if (
            !names.length ||
            new Set(names).size !== names.length ||
            !Number.isInteger(Number(unlocked)) ||
            Number(unlocked) < 0 ||
            !printer ||
            !extra ||
            !gems
        ) {
            throw new Error("Printer data is unavailable or invalid. Refresh to try again.");
        }

        return {
            names,
            unlocked: Math.min(Number(unlocked), names.length),
            gems: toIndexedArray(gems),
            Printer: toIndexedArray(printer),
            PrinterXtra: toIndexedArray(extra),
            ...catalogueResult,
        };
    };

    const updateRow = (state, item, qty, resetDraft = false) => {
        const drafts = draftsOf(state);
        // Typed while this row's save runs, and not taken back with Escape: a draft even when it is the old value.
        const typedWhileSaving =
            state.saving && drafts.edits !== state.saving.edits && state.escapedAt !== drafts.edits;
        const retainDraft = !resetDraft && (isDirty(state, drafts) || typedWhileSaving);
        // A kept draft keeps only the half the player changed; the other shows what the game holds now.
        const keepItem = retainDraft && drafts.item !== state.baseline.item;
        const keepQty = retainDraft && (!showsQty(drafts) || typedWhileSaving);
        state.saved.val = { item, qty };
        // A kept draft is compared with what the game holds now.
        state.baseline = { item, qty };
        if (!keepItem) state.item.val = item;
        if (!keepQty) setNumberInputValue(state.quantity, String(qty));
        state.dirty.val++;
    };

    // The items whose pictures were asked for since the last load; a reread asks for the ones the game put in since.
    const pictured = new Set();
    const syncSnapshot = (next, resetDrafts = false) => {
        snapshot.val = next;
        const found = [];
        for (let character = 0; character < next.names.length; character++) {
            for (const { kind, slot } of IN_ORDER) {
                const key = `${character}:${kind}:${slot}`;
                const location = slotLocation(character, kind, slot);
                const values = next[location.array];
                const present = values[location.index] !== undefined && values[location.index + 1] !== undefined;
                if (present && isItem(values[location.index]) && !pictured.has(values[location.index])) {
                    pictured.add(values[location.index]);
                    found.push(values[location.index]);
                }
                if (!rows.has(key)) {
                    const created = {
                        key,
                        character,
                        kind,
                        slot,
                        location,
                        baseline: { item: "Blank", qty: 0 },
                        saved: van.state({ item: "Blank", qty: 0 }),
                        item: van.state("Blank"),
                        quantity: van.state("0"),
                        dirty: van.state(0),
                        edits: 0,
                    };
                    rows.set(key, created);
                    // The item and quantity save together on Enter or on leaving the row.
                    created.write = useAutoSave({
                        // The drafts as they were at the commit, so a later one can't save in its place.
                        capture: () => draftsOf(created),
                        prepare: (drafts) => prepareSlot(created, drafts),
                        revert: () => {
                            // An Escape takes back the edits made so far, apart from a value typed back by hand.
                            created.escapedAt = created.edits;
                            updateRow(created, created.baseline.item, created.baseline.qty, true);
                        },
                    });
                }
                updateRow(
                    rows.get(key),
                    present ? values[location.index] : "Blank",
                    present ? values[location.index + 1] : 0,
                    resetDrafts
                );
            }
        }
        if (found.length)
            void loadArt("item", found).then(() => {
                pictures.val = [...pictured].some((item) => art.get(`item:${item}`));
            });
    };

    const readFresh = async () => {
        try {
            const next = await readSnapshot();
            if (JSON.stringify(next.names) !== accountIdentity) {
                throw new Error("The account or character list changed. Refresh before editing Printer.");
            }
            syncSnapshot(next);
            return next;
        } catch (caughtError) {
            error.val = `Refresh before editing Printer. ${caughtError.message}`;
            throw caughtError;
        }
    };

    // A slot's item and amount. For History: what is in it now, or the amount of what stays in it (`name`: said of what).
    const writesOf = (state, held, item, qty, name = `${nameOf(state)} ${slotName(state)} amount`) => {
        const { array, index } = state.location;
        return [
            { path: `${array}[${index}]`, value: item, says: { name: `${nameOf(state)} ${slotName(state)}` } },
            {
                path: `${array}[${index + 1}]`,
                value: qty,
                says: held === item ? { name, picture: `item:${item}` } : { beside: true },
            },
        ];
    };

    const applyWrites = async (writes) => {
        try {
            await writeManyVerified(writes);
        } catch (caughtError) {
            try {
                await readFresh();
            } catch (readError) {
                error.val = `Printer could not be reread. Refresh before editing. ${readError.message}`;
            }
            throw new Error(`Some changes may have applied or could not be verified. ${caughtError.message}`);
        }
    };

    // A slot's save: nothing when the draft matches the game, the reason when it can't be saved.
    const prepareSlot = (state, drafts = draftsOf(state)) => {
        if (cannotWrite() || state.toAmount || !isDirty(state, drafts)) return { unchanged: true };
        const { item, rawQty } = drafts;
        const parsed = Math.round(parseNumber(rawQty));
        if (!isAllowedItem(item, state)) throw new Error("pick an item");
        if (!Number.isFinite(parsed)) throw new Error("not a number");
        if (parsed <= 0) throw new Error("min 1");
        const qty = showsQty(drafts)
            ? drafts.shownQty
            : parsed === Number(state.baseline.qty)
              ? state.baseline.qty
              : typeof state.baseline.qty === "string"
                ? String(parsed)
                : parsed;
        return { write: () => inTurn((inAction) => writeSlot(state, item, qty, false, inAction, drafts)) };
    };

    // Stop and Clear take one thing out of a slot: they save at once, and the row offers Undo. The drafts at the press
    // go with it, so an item picked while it runs stays for its own save.
    const clearSlot = (state) => {
        if (cannotWrite()) return;
        const drafts = draftsOf(state);
        return state.write.run(() => inTurn((inAction) => writeSlot(state, "Blank", 0, true, inAction, drafts)));
    };

    // `inAction`: runs the write under the History action of the row that asked for it. `committed`: the drafts the
    // save was asked with. `from`: the slot whose item may be kept though the game's list lacks it (a sample's, printed).
    const writeSlot = async (state, item, qty, clear, inAction, committed = null, from = state) => {
        // The drafts this save was asked with: its own read of the game keeps what is typed after them.
        state.saving = committed;
        try {
            const next = await readFresh();
            if (state.character >= next.unlocked) throw new Error("This character's Printer is locked.");
            if (!clear && (state.slot >= capOf(state.kind) || !isAllowedItem(item, from, next))) {
                throw new Error("This slot or item is no longer available. Refresh and check the draft.");
            }
            const { array, index } = state.location;
            if (!(clear && next[array][index] === "Blank" && Number(next[array][index + 1]) === 0)) {
                await inAction(() => applyWrites(writesOf(state, next[array][index], item, qty)));
            }
            const now = draftsOf(state);
            // Typed while this save waited, and not taken back with Escape: the newer draft stays, for its own Enter,
            // even when it is the old value typed back.
            if (committed && now.edits !== committed.edits && state.escapedAt !== now.edits) {
                state.saved.val = { item, qty };
                state.baseline = { item, qty };
                state.dirty.val++;
            } else updateRow(state, item, qty, true);
        } catch (caughtError) {
            error.val = caughtError.message;
            throw caughtError;
        } finally {
            state.saving = null;
        }
    };

    // The gem shop raises how many slots of a kind a character has, the printer's level how many characters have one.
    const capOf = (kind) =>
        Math.round((kind === "print" ? 1 : 4) + Number(snapshot.val?.gems[kind === "print" ? 111 : 112] ?? 0));
    const hasPrinter = (character) => character < (snapshot.val?.unlocked ?? 0);
    const isLocked = ({ character, kind, slot }) => !hasPrinter(character) || slot >= capOf(kind);
    const labelOf = (id) => {
        const entry = snapshot.val?.ids.get(id);
        return entry ? (entry.twin ? `${entry.name} (${id})` : entry.name) : String(id);
    };

    // As in the game, a sample goes into the character's first empty print with its own amount. Both are read again
    // first, so it is the sample and the empty print the game has now.
    const printSample = (state) => {
        if (cannotWrite() || state.printing) return;
        state.printing = true;
        return state.write
            .run(() =>
                inTurn(async (inAction) => {
                    // Its amount was typed and couldn't be saved: printing the old one would be a surprise.
                    if (isDirty(state)) throw new Error("save the amount first");
                    await readFresh();
                    const { item, qty } = state.saved.val;
                    if (!isItem(item)) throw new Error("nothing to print");
                    const print = [0, 1]
                        .map((slot) => rows.get(`${state.character}:print:${slot}`))
                        .find((slot) => !isLocked(slot) && !isItem(slot.saved.val.item));
                    if (!print) throw new Error("stop a print first");
                    // What was started in that empty print and not saved gives way, with what was said about it. Typed
                    // while this writes, it stays.
                    const started = draftsOf(print);
                    await writeSlot(print, item, qty, false, inAction, started, state);
                    if (draftsOf(print).edits === started.edits) print.write.cancel();
                })
            )
            .finally(() => (state.printing = false));
    };

    // ── The pressed slot ──────────────────────────────────────────────────────

    const nameOf = (state) => snapshot.val?.names[state.character] ?? "";
    // What a slot waits for, in the game's words.
    const lockedBy = (state) =>
        hasPrinter(state.character)
            ? `Locked. The Gem Shop has more ${state.kind === "print" ? "prints" : "samples"}.`
            : "Locked. A higher 3D Printer in Construction opens it.";

    const SlotView = (state) => {
        const name = nameOf(state);
        const called = `${name} ${slotName(state)}`;
        // Fields and buttons stay enabled while a save runs (the save checks again), so they keep focus.
        const uneditable = () => loading.val || Boolean(error.val) || !snapshot.val || isLocked(state);
        const picked = () => (isItem(state.item.val) ? state.item.val : "");
        const isBlank = () => !isItem(state.saved.val.item);
        const step = (delta) => () => {
            if (uneditable()) return;
            const raw = getNumberInputLiveRaw(state.quantity) ?? state.quantity.val;
            state.quantity.val = String(adjustFormattedIntInput(raw, delta, 0, { min: 0 }));
            state.edits++;
            state.dirty.val++;
        };
        const amount = NumberInput({
            value: state.quantity,
            mode: "int",
            formatter: largeFormatter,
            parser: largeParser,
            "aria-label": `${called} quantity`,
            disabled: uneditable,
            oninput: () => {
                state.edits++;
                state.dirty.val++;
            },
            onDecrement: step(-1),
            onIncrement: step(1),
        });
        // Change item opens the items in place of the amount, with a search.
        const pick = PickInPlace({
            name: `${called} item`,
            label: () => (picked() ? labelOf(picked()) : "Empty"),
            opener: () => (picked() ? "Change item" : "Pick an item"),
            openerClass: "account-btn",
            placeholder: "Search items",
            options: () =>
                (snapshot.val?.catalogue ?? []).map(({ id }) => ({
                    id,
                    label: labelOf(id),
                    art: () => ListPicture(id),
                })),
            picked: () => state.item.val,
            onPick: (id) => {
                state.item.val = id;
                state.edits++;
                state.dirty.val++;
                void loadArt("item", [id]);
                // An empty slot has no amount yet: that is typed next, and saves both.
                if (isBlank() && !parseNumber(draftsOf(state).rawQty)) {
                    requestAnimationFrame(() => {
                        const field = amount.querySelector("input");
                        // Going there isn't leaving the slot without an amount.
                        state.toAmount = true;
                        field.focus();
                        state.toAmount = false;
                        field.select();
                    });
                    return;
                }
                // A pick is a change made: it saves at once, with the amount the field shows.
                void state.write.save();
            },
            search: true,
            limit: Infinity, // every item can be looked through, not only searched
            disabled: uneditable,
            panelClass: "press-items",
        });
        state.pick = pick;
        const row = AccountRow({
            rowClass: () =>
                `press-values press-field printer-row ${saveStateClass(state.write.status.val, state.write.undo)}`,
            info: span({ class: "press-field__word" }, "Amount"),
            controls: [SaveState(state.write), amount],
        });
        const clear = state.kind === "print" ? "Stop" : "Clear";
        const buttons = div(
            { class: "press-acts", hidden: () => isLocked(state) || pick.isOpen() },
            pick.opener,
            state.kind === "sample"
                ? ActionButton({
                      label: "Print",
                      disabled: () => uneditable() || isBlank(),
                      onClick: (e) => {
                          e.preventDefault();
                          // A double click is one press: the second would fill the other print too.
                          return e.detail > 1 ? undefined : printSample(state);
                      },
                  })
                : null,
            ActionButton({
                label: clear,
                variant: "danger",
                disabled: () => uneditable() || (isBlank() && !Number(state.saved.val.qty)),
                onClick: (e) => {
                    e.preventDefault();
                    return clearSlot(state);
                },
            })
        );
        // Its fields and buttons are one: going from one to another isn't leaving the slot, which saves it.
        return div(
            { class: "press-lines printer-slot", "data-change-label": called, ...state.write.handlers },
            PressHead({
                art: () =>
                    picked()
                        ? BigPicture(press, () => `item:${picked()}`)
                        : PressBlank(isLocked(state) ? Icons.Lock : Icons.Plus),
                name: () => (picked() ? labelOf(picked()) : isLocked(state) ? "Locked" : "Empty"),
                lines: [
                    `${name} · ${slotName(state).replace(" ", "\u00a0")}`,
                    () => (isLocked(state) ? lockedBy(state) : ""),
                ],
            }),
            div({ class: "printer-slot__amount", hidden: () => isLocked(state) || pick.isOpen() }, row),
            buttons,
            pick.panel
        );
    };

    // ── The characters and their slots ───────────────────────────────────────

    const Slot = (state, name) => {
        const held = () => (isItem(state.saved.val.item) ? state.saved.val.item : "");
        const says = () => (held() ? labelOf(held()) : isLocked(state) ? "Locked" : "Empty");
        const amount = () => `${largeFormatter(state.saved.val.qty)}${state.kind === "print" ? "/hr" : ""}`;
        // Why its last save failed, once another one is pressed.
        const failure = () => (state.write.status.val === "error" ? state.write.reason.val : "");
        const { key } = state;
        state.node = ItemSlot({
            item: held,
            name: says,
            amount,
            picture: () => fit.val[state.kind],
            state: () => (isLocked(state) ? "closed" : "open"),
            selected: () => press.open.val === key,
            props: {
                tabIndex: -1,
                "data-failed": () => String(Boolean(failure())),
                // What the page's search finds it by.
                "data-search": () => `${name} ${slotName(state)} ${says()} ${held()}`,
                "aria-pressed": () => String(press.open.val === key),
                "aria-label": () =>
                    [
                        name,
                        slotName(state),
                        says(),
                        held() && amount(),
                        held() && isLocked(state) && "Locked",
                        failure(),
                    ]
                        .filter(Boolean)
                        .join(", "),
                onclick: (e) => {
                    press.toggle(key);
                    if (press.open.rawVal !== key) return;
                    if (isItem(state.saved.val.item) || isLocked(state)) {
                        if (e.detail === 0) press.enter?.();
                        return;
                    }
                    // An empty slot has one thing to do first: pick its item. Its right side is there by then.
                    setTimeout(() => press.open.rawVal === key && !state.pick.isOpen() && state.pick.opener.click());
                },
            },
        });
        withTooltip(
            state.node,
            () => [says(), held() && isLocked(state) && "Locked", failure()].filter(Boolean).join(" · "),
            "top",
            () => says() !== "Empty" && press.open.val !== key
        );
        // The menu's search opens what it found.
        state.node.addEventListener("searchfound", () => press.open.rawVal === key || press.toggle(key));
        const tile = { node: state.node, picture: "", near: van.state(true) };
        press.tiles.set(key, tile);
        press.watch(state.node, tile);
        return state.node;
    };

    const Person = (name, character) => {
        const slots = PARTS.map(({ key, kind, slots: places }) =>
            div(
                { class: `bare-slots printer-slots printer-slots--${kind}`, "data-part": key },
                ...places.map((slot) => Slot(rows.get(`${character}:${kind}:${slot}`), name))
            )
        );
        // Without a printer there is nothing to show but that, unless something is stored all the same.
        const none = () =>
            !hasPrinter(character) &&
            IN_ORDER.every(({ kind, slot }) => !isItem(rows.get(`${character}:${kind}:${slot}`).saved.val.item));
        return div(
            {
                class: () => `account-section printer-person${none() ? " is-without" : ""}`,
                role: "group",
                "aria-label": name,
                "data-printer-character": name,
            },
            div(
                { class: "printer-person__line" },
                div({ class: "printer-person__name", title: name }, name),
                ...slots,
                span({ class: "printer-person__none", hidden: () => !none() }, "No printer yet")
            )
        );
    };

    const showPeople = (names) => {
        press.close();
        side.forget();
        people.replaceChildren(...names.map(Person));
    };
    const ColumnNames = () =>
        div(
            { class: "account-row account-row--head printer-person__line" },
            span(),
            ...PARTS.map(({ label }) => span({ class: "value-head__label" }, label))
        );

    // A Refresh discards the drafts (it asked first); the reload after an undo elsewhere keeps them.
    let discardDrafts = false;
    // `e`: REFRESH's click, which asks in place before it throws drafts away (#77).
    const load = async (e) => {
        if (
            busy.val ||
            (!loading.val &&
                hasDrafts() &&
                !clickAgain(e.currentTarget, "refresh Printer and discard every character's drafts.", { event: e }))
        )
            return;
        busy.val++;
        discardDrafts = true;
        try {
            await runLoad(async () => {
                const next = await readSnapshot();
                const identity = JSON.stringify(next.names);
                const others = identity !== accountIdentity;
                if (others) rows.clear();
                accountIdentity = identity;
                pictured.clear();
                syncSnapshot(next, discardDrafts);
                if (others) showPeople(next.names);
            });
        } finally {
            busy.val--;
            discardDrafts = false;
        }
    };

    const list = ListPanel({ className: "printer-list field-columns", body: people });
    // The column names stand over the rows' scroll and as wide as the rows, so they need no ground: the world's picture
    // stays whole behind them.
    list.insertBefore(ColumnNames(), list.firstChild);
    list.insertBefore(div({ class: "press-line", hidden: () => !press.sheet.val }, PressAll(press)), list.firstChild);

    // ── Nothing pressed: every sample, or every print, at once ───────────────

    const kind = van.state("sample");
    const kindNow = () => KINDS.find(({ id }) => id === kind.val);
    const word = (n) => (n === 1 ? kindNow().one : `${kindNow().one}s`);
    /** The slots of a kind a character has and the page's search shows; `filled`: with something in them. */
    const slotsOf = (id) => {
        void snapshot.val;
        return [...rows.values()].filter((state) => state.kind === id && !isLocked(state) && shownBySearch(state.node));
    };
    const isFilled = ({ saved }) => isItem(saved.val.item);
    const filled = (id = kind.val) => slotsOf(id).filter(isFilled);
    const isWriting = () => bulk.status.val === "loading";

    // One write for all of them, in turn with the slots' own saves. A slot that holds another item by then stays as it is.
    const writeAll = (states, valuesOf) => {
        const asked = states.map((state) => ({ state, item: state.saved.val.item }));
        return inTurn(async (inAction) => {
            const next = await readFresh();
            const still = asked.filter(
                ({ state: { location, character }, item }) =>
                    character < next.unlocked && next[location.array][location.index] === item
            );
            if (!still.length) return { cancelled: true };
            const plan = still.map(({ state }) => ({ state, ...valuesOf(state) }));
            await inAction(() =>
                applyWrites(
                    plan.flatMap(({ state, item, qty }) =>
                        writesOf(state, state.saved.val.item, item, qty, labelOf(item))
                    )
                )
            );
            for (const { state, item, qty } of plan) {
                // What was typed there and couldn't be saved gives way, with what was said about it.
                state.write.cancel();
                updateRow(state, item, qty, true);
            }
        });
    };
    const rest = PressRest({
        press,
        things: () => filled(),
        word,
        picture: ({ saved }) => `item:${saved.val.item}`,
        // Three different items, not one item three times.
        stack: () => {
            const seen = new Map();
            for (const state of filled()) {
                if (!seen.has(state.saved.val.item)) seen.set(state.saved.val.item, state);
                if (seen.size === 3) break;
            }
            return [...seen.values()];
        },
        where: () => `${slotsOf(kind.val).length - filled().length} empty`,
        activeId: kind,
        busy: isWriting,
        tools: (ask) => {
            const askEmpty = () => {
                const named = filled();
                const n = named.length;
                if (!n) return;
                const { clear } = kindNow();
                ask({
                    question: `${clear} ${n} ${word(n)}?`,
                    confirmLabel: `${clear} ${n === 1 ? "it" : "them"}`,
                    from: empty,
                    lowers: () => filled().map(({ key, saved }) => `${key} ${saved.val.item}`),
                    again: askEmpty,
                    onConfirm: () => bulk.run(() => writeAll(named, () => ({ item: "Blank", qty: 0 }))),
                });
            };
            const empty = ActionButton({
                label: () => `${kindNow().clear} all`,
                variant: "danger",
                status: bulk.status,
                disabled: () => cannotWrite() || !filled().length,
                onClick: (e) => {
                    e.preventDefault();
                    askEmpty();
                },
            });
            return [
                div(
                    { class: "press-jobs__row" },
                    PressChoices({
                        name: "Change all of",
                        className: "press-jobs",
                        box: CHOICE,
                        options: KINDS.map(({ id, label }) => ({
                            id,
                            label,
                            art: img({
                                alt: "",
                                src: () => pictureIn(`item:${filled(id)[0]?.saved.val.item ?? ""}`, CHOICE),
                            }),
                        })),
                        picked: () => kind.val,
                        onPick: (id) => (kind.val = id),
                    })
                ),
                span({ class: "press-values__label", "aria-hidden": "true" }, "Amount"),
                SetAllLevels({
                    press,
                    ask,
                    bulk,
                    big: true,
                    lines: () =>
                        filled().map((state) => ({
                            row: state.node,
                            state,
                            valueState: { val: Number(state.saved.val.qty) },
                            max: null,
                            refuse: (value) => (value < 1 ? "min 1" : ""),
                        })),
                    word,
                    isLevel: () => false,
                    disabled: () => cannotWrite() || !filled().length,
                    write: (plan) =>
                        writeAll(
                            plan.map(({ line }) => line.state),
                            ({ baseline }) => ({
                                item: baseline.item,
                                qty: typeof baseline.qty === "string" ? String(plan[0].value) : plan[0].value,
                            })
                        ),
                }),
                div({ class: "press-buttons" }, empty),
            ];
        },
    });
    const side = PressSide({ press, list, name: "Slot", rest, detail: (key) => SlotView(rows.get(key)) });
    const refresh = (e) => {
        rest.clear();
        return load(e);
    };
    load();
    new ResizeObserver(([{ contentRect }]) => {
        if (!contentRect.width) return;
        fit.val = FITS.find(({ from }) => widthOf(people) >= from);
        list.style.setProperty("--people", `${contentRect.width}px`);
    }).observe(people);
    return PersistentAccountListPage({
        rootClass: "tab-container scroll-container press-page printer-page",
        title: "3D Printer",
        description: "What every character prints, and their samples. Press a slot to change it.",
        actions: RefreshButton({ onRefresh: refresh, disabled: isBusy }),
        state: { loading, error },
        loadingText: "Reading the 3D printer",
        errorTitle: "Couldn't read the 3D printer",
        initialWrapperClass: "account-list",
        body: div(
            {
                class: () => `account-list account-list--tabbed press-boxed${pictures.val ? "" : " no-pictures"}`,
                "data-fit": () => fit.val.fit,
            },
            list,
            side
        ),
    });
};

export default definePage({
    id: "w3.printer",
    world: 3,
    system: "3D Printer",
    description: "Stored printer samples and active prints.",
    keywords: ["Printer", "Samples", "Prints"],
    component: PrinterTab,
});

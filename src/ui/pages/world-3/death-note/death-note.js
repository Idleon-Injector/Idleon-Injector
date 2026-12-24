/**
 * W3 - Death Note Tab
 *
 * World mob data sources:
 *   gga.CustomLists.h.DeathNoteMobs[worldIndex]           - array of mob IDs per world (W1=0 … W7=6)
 *   gga.CustomLists.h.MapAFKtarget[mapIndex]              - mob ID at a given map index
 *   gga.CustomLists.h.MapDetails[mapIndex][0][0]          - portal unlock kill requirement for that map
 *   gga.KillsLeft2Advance[mapIndex][0]                    - kills remaining for current character
 *   gga.PlayerDATABASE[playerName].KillsLeft2Advance[mapIndex][0]
 *                                                         - kills remaining for other characters
 *
 * Miniboss data sources:
 *   gga.CustomLists.h.NinjaInfo[30]             - array of miniboss mob IDs
 *   gga.Ninja[105]                              - array of kill counts (one per miniboss, account-wide)
 *   gga.MonsterDefinitionsGET.h[mobId].Name     - mob display name
 *
 * Celestial Skulls:
 *   gga.OptionsListAccount[670]                 - skulls claimed; skull N targets the N-th Death Note mob
 *   gga.OptionsListAccount[671]                 - Crystal Skulls found toward the next skull
 *   gga.DNSM.h.CelSkl_T                         - the mob the next skull targets, "Nah" once they run out; the game
 *                                                 works it out again from [670] whenever it's missing
 *
 * Death Note skulls (the game's DeathNoteRank, drawn with letters "0" to "7" of its font 474):
 *   gga.Rift[0]                                 - Eclipse skulls count once it reaches 20 (the rift's 4th bonus)
 *
 * The game's pages are tabs: Minibosses, then World 1 to World 7. A world's mob opens its characters' kills in place
 * under its row (one open at a time); minibosses are account-wide kill counts. The skulls sit in a short panel above.
 * Each mob shows its picture and the skull its kills earned; the skull opens a pick of the skulls, which sets the kills
 * to that skull's step (a world's mob: on its characters, each keeping its share).
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { shownBySearch } from "../../../menu/pageSearch.js";
import {
    deleteGga,
    fetchGamePictures,
    fetchMobFrames,
    gga,
    mobPictureUrl,
    readGgaEntries,
    readGgaMany,
} from "../../../services/api.js";
import { paintFrame, toIndexedArray } from "../../../utils/index.js";
import { announce } from "../../../components/inPlace.js";
import { formatNumber } from "../../../utils/numberFormat.js";
import { captureGesture, labelOf, withAction } from "../../../services/changeLog.js";
import { EditableNumberRow } from "../../../components/views/account/EditableNumberRow.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { AccountRow, RowTitles } from "../../../components/views/account/components/AccountRow.js";
import { MonsterPicture, loadMonsterFrames } from "../../../components/views/account/components/MonsterPicture.js";
import { PickInPlace } from "../../../components/views/account/components/PickInPlace.js";
import {
    SUCCESS_MS,
    SaveState,
    saveFailureReason,
    saveStateClass,
} from "../../../components/views/account/autoSave.js";
import { trayLabel } from "../../../components/views/account/BulkActionBar.js";
import {
    adjustFormattedIntInput,
    cleanName,
    getOrCreateState,
    largeFormatter,
    largeParser,
    oneAtATime,
    readCharacterInPlay,
    resolveFormattedIntInput,
    runBulkSet,
    toInt,
    unwrapH,
    useWriteStatus,
    writeManyVerified,
    writeVerified,
} from "../../../components/views/account/accountShared.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import { ListPanel, TabbedList } from "../../../components/views/account/tabShared.js";

const { button, div, img, span } = van.tags;

const MINIBOSS_WORLD_KEY = "Miniboss";
const WORLD_LABELS = ["W1", "W2", "W3", "W4", "W5", "W6", "W7"];
const SENTINEL_PLAYER_NAMES = new Set(["Player", "Current", ""]);

const DN_SUBTABS = [
    { id: "miniboss", label: "Minibosses", worldKey: MINIBOSS_WORLD_KEY },
    ...WORLD_LABELS.map((worldKey) => ({ id: worldKey.toLowerCase(), label: worldKey, worldKey })),
];

const SKULLS_PATH = "OptionsListAccount[670]";
const CRYSTAL_SKULLS_PATH = "OptionsListAccount[671]";
const SKULL_TARGET_PATH = "DNSM.h.CelSkl_T";
// The game's Celestial_SkullsReq: the Crystal Skulls the next skull needs.
const crystalSkullsNeeded = (skulls) => 1 + skulls + 2 * Math.floor(skulls / 10);
// An account option the game hasn't used yet holds 0 or "".
const readCount = (raw) => {
    const value = raw === "" || raw === null || raw === undefined ? 0 : Number(raw);
    if (!Number.isSafeInteger(value) || value < 0) throw new Error("Couldn't read the Celestial Skulls. Refresh.");
    return value;
};

const playerDbKillsLeftPath = (playerName, mapIndex) =>
    `PlayerDATABASE.h[${playerName}].h.KillsLeft2Advance[${mapIndex}][0]`;
const liveKillsLeftPath = (mapIndex) => `KillsLeft2Advance[${mapIndex}][0]`;

const createWorldSignature = (mobs) =>
    (mobs ?? [])
        .map((mob) => {
            const players = Object.keys(mob.perCharacterKills ?? {})
                .sort()
                .join(",");
            return `${mob.mobId}|${players}`;
        })
        .join("||");

const createMinibossSignature = (mobs) => (mobs ?? []).map((mob) => String(mob.mobId)).join("|");

const createPaneSignature = (worldKey, snapshot) => {
    const mobs = snapshot?.worlds?.[worldKey] ?? [];
    if (worldKey === MINIBOSS_WORLD_KEY) return createMinibossSignature(mobs);
    return `${snapshot?.currentPlayer ?? ""}::${createWorldSignature(mobs)}`;
};

const createPaneStore = () => ({ signature: null, listNode: div({ class: "account-page-pane" }), lines: [] });

/*
 * The Death Note's skulls, as the game's DeathNoteRank gives them: the kills each one needs, on every character together
 * for a world's mob and account-wide for a miniboss. Below the first there is none. Eclipse needs more than 1B kills,
 * and counts only once the rift's 4th bonus is on.
 */
const SKULL_NAMES = ["Normal", "Copper", "Iron", "Gold", "Platinum", "Dementia", "Lava", "Eclipse"];
const WORLD_SKULLS = [25e3, 1e5, 25e4, 5e5, 1e6, 5e6, 1e8];
const MINIBOSS_SKULLS = [100, 250, 1e3, 5e3, 25e3, 1e5, 1e6];
const ECLIPSE_KILLS = 1e9 + 1;
const ECLIPSE_RIFT = 20;
// The skull `kills` earned: its place in `steps`, -1 for none.
const skullOf = (kills, steps) => steps.filter((step) => kills >= step).length - 1;
// A pick's id: "none", or the skull's place ("0" Normal to "7" Eclipse), which is also its letter in the game's font.
const NONE = "none";
const idOf = (skull) => (skull < 0 ? NONE : String(skull));
const killsFor = (id, steps) => (id === NONE ? 0 : steps[Number(id)]);
// The game keeps counting after the page read it: a skull the page took for a raise lowers a mob the game has now
// counted past it. Such a save writes nothing and answers LOWERS, the row shows the new kills, and the pick asks.
const countedPast = ({ now, shown, target }) => now > target && now > shown;
const LOWERS = { cancelled: true, lowers: true };

// The skulls' pictures from the running game, each painted once at its own size, crisp at any screen scale; null
// without them (no game, or a picture the game won't hand over): then a skull shows its name.
const skullArt = van.state(null);
const SKULL_WIDTH = 22;

/**
 * The skull itself on `glyph`: its first and last painted pixels. Each letter has its own empty space around the skull
 * (Copper 7 px left, 2 right), so untrimmed the skulls stand off their slot's middle. The Eclipse letter's glow is
 * cleared first: its fill is see-through (the skulls are solid), and its two edges are lines with nothing solid above
 * or below them (checked 2026-12-21).
 */
const trimSkull = (glyph) => {
    const { width, height } = glyph;
    const ctx = glyph.getContext("2d");
    const image = ctx.getImageData(0, 0, width, height);
    const alpha = Array.from({ length: width * height }, (_, i) => image.data[i * 4 + 3]);
    const solid = (x, y) => y >= 0 && y < height && alpha[y * width + x] > 200;
    const box = { left: width, right: -1, top: height, bottom: -1 };
    for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
            const edgeLine = x > width / 2 && !solid(x, y - 1) && !solid(x, y + 1);
            if (!solid(x, y) || edgeLine) {
                image.data[(y * width + x) * 4 + 3] = 0;
                continue;
            }
            box.left = Math.min(box.left, x);
            box.right = Math.max(box.right, x);
            box.top = Math.min(box.top, y);
            box.bottom = Math.max(box.bottom, y);
        }
    ctx.putImageData(image, 0, 0);
    return box.right < 0 ? null : box;
};

const loadSkullArt = async () => {
    const strip = await fetchGamePictures(
        "skull",
        SKULL_NAMES.map((_, n) => String(n))
    ).catch(() => null);
    if (!strip?.png) return null;
    const image = new Image();
    image.src = strip.png;
    if (
        !(await image.decode().then(
            () => true,
            () => false
        ))
    )
        return null;
    const ratio = window.devicePixelRatio || 1;
    return strip.pictures.map((place) => {
        if (!place) return null;
        // The Eclipse letter's glow runs on for 86 px, behind the mob's name in the game; no skull is wider than this.
        const glyph = document.createElement("canvas");
        glyph.width = Math.min(place.width, SKULL_WIDTH);
        glyph.height = place.height;
        glyph.getContext("2d").drawImage(image, -place.x, 0);
        const box = trimSkull(glyph);
        if (!box) return null;
        const width = box.right - box.left + 1;
        const height = box.bottom - box.top + 1;
        const skull = document.createElement("canvas");
        skull.width = width;
        skull.height = height;
        skull.getContext("2d").drawImage(glyph, -box.left, -box.top);
        const out = document.createElement("canvas");
        out.width = Math.round(width * ratio);
        out.height = Math.round(height * ratio);
        paintFrame(out, skull, 0, width, height);
        return { url: out.toDataURL("image/png"), width, height };
    });
};

/**
 * A skull (`skull()`, -1 for none): the game's picture, an empty slot for none. Without pictures it says its name,
 * unless its name is said beside it already (`word` false: the pick's options).
 */
const Skull = (skull, word = true) =>
    span({ class: () => `dn-skull${skull() < 0 ? " is-none" : ""}`, "aria-hidden": "true" }, () => {
        const art = skull() < 0 ? null : skullArt.val?.[skull()];
        if (art) return img({ class: "dn-skull__art", src: art.url, width: art.width, height: art.height, alt: "" });
        return span({ class: "dn-skull__word" }, skull() < 0 || !word ? "" : SKULL_NAMES[skull()]);
    });

// The pick's skulls for `steps`: none first, then each with the kills it needs.
const skullOptions = (steps) => [
    { id: NONE, label: "None", note: "0", art: Skull(() => -1) },
    ...steps.map((step, n) => ({
        id: String(n),
        label: SKULL_NAMES[n],
        note: formatNumber(step),
        art: Skull(() => n, false),
    })),
];

/**
 * The skull a row's kills earned, as the opener of a pick of the skulls, which opens in place under the row. Picking
 * one sets the kills to its step (`save(kills, asked)`); one that lowers them asks first, in the same place, and only its
 * answer saves (`asked`). The skull already earned changes nothing. `panel` and `question` go under the row.
 */
const SkullPick = ({ name, steps, kills, save, disabled = () => false }) => {
    const skull = () => skullOf(kills(), steps());
    const asking = van.state(null);
    const ask = (question, run) => {
        asking.val = { question, run };
        announce(question);
        // A pick leaves focus on the opener; a question that comes after a save's read leaves a player who moved on alone.
        requestAnimationFrame(() => document.activeElement === pick.opener && yes.focus({ preventScroll: true }));
    };
    let picks = 0;
    const choose = async (id) => {
        const thisPick = ++picks;
        asking.val = null;
        if (id === idOf(skull())) return undefined;
        const target = killsFor(id, steps());
        // The answer saves as the pick did: a pick from a list, which offers no row Undo (#81).
        const asPick = captureGesture();
        if (target < kills())
            return ask(`Lower ${name} to ${formatNumber(target)} kills?`, () => asPick(() => save(target, true)));
        const outcome = await save(target, false);
        if (outcome?.result?.lowers && thisPick === picks) return asPick(() => choose(id));
        return outcome;
    };
    const answer = (yesPicked) => {
        const asked = asking.val;
        asking.val = null;
        pick.opener.focus({ preventScroll: true });
        if (yesPicked && asked) return asked.run();
        return undefined;
    };
    const pick = PickInPlace({
        name: `${name} skull`,
        opener: Skull(skull),
        label: () => (skull() < 0 ? "None" : SKULL_NAMES[skull()]),
        options: () => skullOptions(steps()),
        lazy: true,
        picked: () => idOf(skull()),
        onPick: choose,
        disabled,
        openerClass: "dn-skull-opener",
        panelClass: "row-detail pick-in-place--columns dn-skull-pick",
    });
    const yes = button(
        { type: "button", class: "account-btn btn-danger btn-sm", onclick: () => answer(true) },
        "Lower it"
    );
    const question = div(
        {
            class: "row-detail dn-ask",
            role: "group",
            "aria-label": () => asking.val?.question ?? "",
            hidden: () => !asking.val,
            onkeydown: (e) => {
                if (e.key !== "Escape") return;
                e.preventDefault();
                e.stopPropagation();
                answer(false);
            },
        },
        span({ class: "dn-ask__question" }, () => asking.val?.question ?? ""),
        div(
            { class: "dn-ask__answers" },
            yes,
            button({ type: "button", class: "account-btn btn-quiet btn-sm", onclick: () => answer(false) }, "Cancel")
        )
    );
    return { opener: pick.opener, panel: pick.panel, question };
};

const KillCountRow = ({
    killState,
    rowClass = "",
    controlsClass = "",
    renderInfo,
    renderBadge = null,
    badgeClass = "",
    renderExtraActions = null,
    write,
    onWriteError = null,
    setAll = null,
}) =>
    EditableNumberRow({
        valueState: killState,
        setAll,
        normalize: (rawValue) => resolveFormattedIntInput(rawValue, null, { min: 0 }),
        write: async (nextKills) => {
            try {
                return await write(nextKills);
            } catch (error) {
                if (typeof onWriteError === "function") onWriteError(error, nextKills);
                throw error;
            }
        },
        renderInfo,
        renderBadge,
        badgeClass,
        renderExtraActions,
        adjustInput: (rawValue, delta, currentValue) =>
            adjustFormattedIntInput(rawValue, delta, currentValue ?? 0, { min: 0 }),
        rowClass,
        controlsClass,
        inputProps: {
            formatter: largeFormatter,
            parser: largeParser,
        },
    });

// Its save takes its turn with the skulls' (`queue`), so neither writes over the other.
const PlayerKillRow = ({ playerName, killState, isCurrentPlayer, mob, queue }) =>
    KillCountRow({
        killState,
        rowClass: "dn-player-row",
        renderInfo: () => span({ class: "account-row__name" }, playerName),
        renderBadge: isCurrentPlayer ? () => "In play" : null,
        write: async (nextKills) => {
            if (
                !Number.isInteger(mob.mapIndex) ||
                mob.mapIndex < 0 ||
                !Number.isInteger(mob.required) ||
                mob.required < 0
            ) {
                throw new Error("Invalid map target for Death Note write");
            }

            const newKillsLeft = mob.required - nextKills;
            const dbPath = playerDbKillsLeftPath(playerName, mob.mapIndex);

            return queue(async () => {
                const inSave = captureGesture();
                // Who is in play now, not when the page read the game: the live kills belong to that character. The
                // game checks again as it writes, so a switch meanwhile refuses the save instead of changing another's
                // kills.
                if ((await readCharacterInPlay()) === playerName) {
                    const live = [{ path: liveKillsLeftPath(mob.mapIndex), value: newKillsLeft }];
                    await inSave(() => writeManyVerified(live, { character: playerName }));
                }

                await inSave(() => writeVerified(dbPath, newKillsLeft));
                return nextKills;
            });
        },
        onWriteError: (error, nextKills) => {
            console.error("[DeathNote][World SET] write failed", {
                playerName,
                mobId: mob.mobId,
                mapIndex: mob.mapIndex,
                required: mob.required,
                requestedKills: nextKills,
                error: error?.message ?? String(error),
            });
        },
    });

// A mob and its kills on all characters; its name opens each character's kills in place, under the row. Its skull sets
// the kills on all of them at once (`setTotal`), said on the row.
const MobRow = ({ mob, getKillState, isOpen, onOpen, currentPlayer, picture, steps, setTotal, queue }) => {
    const playerNames = Object.keys(mob.perCharacterKills);
    const totalKills = () => playerNames.reduce((sum, name) => sum + toInt(getKillState(mob.mobId, name).val), 0);
    // Saving… and ✓ beside the total; a failure is said under the row instead, where it stays until the next try, so
    // the words never lie over the skull the player tries again with.
    const saving = useWriteStatus({ successMs: SUCCESS_MS, errorMs: 0 });
    const shown = {
        get val() {
            return saving.status.val === "error" ? null : saving.status.val;
        },
    };
    const failure = van.state("");
    let tries = 0;
    const save = async (target, asked) => {
        const thisTry = ++tries;
        failure.val = "";
        const result = await saving.run(() => setTotal([{ mob, names: playerNames, target, asked }]));
        // A newer pick says how it went; an older one's failure would stay under its ✓.
        if (thisTry !== tries) return result;
        // As a sentence, as the tray says its tools' failures ("Game kept old value.").
        const why = result.error ? saveFailureReason(result.error) : "";
        if (why) failure.val = `${why.charAt(0).toUpperCase()}${why.slice(1)}${/[.!?]$/.test(why) ? "" : "."}`;
        return result;
    };
    const skull = SkullPick({
        name: mob.mobName,
        steps,
        kills: totalKills,
        save,
        // A mob with no map has no kills to set (none of its characters' rows can save either).
        disabled: () => !writable(mob) || !playerNames.length,
    });
    // The characters' rows, made when the mob first opens: with every mob's made up front they were most of the page.
    // From then on they stay mounted (they keep their saves and Undo); closed, they're hidden.
    const players = div({ class: "row-detail", hidden: () => !isOpen() });
    const makePlayerRows = () => {
        if (players.firstChild) return;
        players.append(
            ...playerNames.map((name) =>
                PlayerKillRow({
                    playerName: name,
                    killState: getKillState(mob.mobId, name),
                    isCurrentPlayer: name === currentPlayer,
                    mob,
                    queue,
                })
            )
        );
    };
    // Made again while open (a character more, pictures that start working): open rows come with it.
    if (isOpen()) makePlayerRows();
    const toggle = () => {
        makePlayerRows();
        onOpen();
    };
    const row = AccountRow({
        rowClass: () =>
            `dn-mob-row${picture ? " dn-row--picture" : ""}${isOpen() ? " is-open" : ""} ${saveStateClass(shown.val)}`,
        rowProps: picture ? { onmouseenter: picture.play, onmouseleave: picture.stop } : {},
        info: button(
            { type: "button", class: "row-opener", "aria-expanded": () => String(isOpen()), onclick: toggle },
            picture?.box ?? null,
            span({ class: "account-row__name" }, mob.mobName)
        ),
        badge: skull.opener,
        badgeClass: "dn-skull-slot",
        controls: [
            SaveState({ status: shown, reason: van.state("") }),
            span({ class: "dn-mob-row__total" }, () => formatNumber(totalKills())),
        ],
    });
    row.append(
        skull.panel,
        skull.question,
        div({ class: "row-detail dn-failed", role: "status", hidden: () => !failure.val }, () => failure.val),
        players
    );
    return { row, kills: totalKills, names: playerNames };
};

const MinibossRow = ({ mob, killState, picture }) => {
    const path = `Ninja[105][${mob.mobIndex}]`;
    // The skull's pick saves through the row's own field save, so the row says it (saving…, ✓, or why not).
    let applyValue = null;
    // The kills of a pick that wasn't asked about, until its save starts (LOWERS).
    let raiseTo = null;
    const skull = SkullPick({
        name: mob.mobName,
        steps: () => MINIBOSS_SKULLS,
        kills: () => toInt(killState.val),
        save: (target, asked) => {
            raiseTo = asked ? null : target;
            return applyValue(target);
        },
    });
    const row = KillCountRow({
        killState,
        rowClass: picture ? "dn-row--picture" : "",
        renderInfo: () => [picture?.box ?? null, span({ class: "account-row__name" }, mob.mobName)],
        renderBadge: () => skull.opener,
        badgeClass: "dn-skull-slot",
        renderExtraActions: (editor) => {
            applyValue = editor.applyValue;
            return null;
        },
        setAll: { path },
        write: async (nextKills) => {
            const inSave = captureGesture();
            if (raiseTo === nextKills) {
                raiseTo = null;
                const now = toInt(await gga(path));
                if (countedPast({ now, shown: toInt(killState.val), target: nextKills })) {
                    killState.val = now;
                    return LOWERS;
                }
            }
            return inSave(() => writeVerified(path, nextKills));
        },
    });
    if (picture) {
        row.addEventListener("mouseenter", picture.play);
        row.addEventListener("mouseleave", picture.stop);
    }
    row.append(skull.panel, skull.question);
    return { row, kills: () => toInt(killState.val), killState, path };
};

// A world's mob whose kills can be written: it has a map, and the map a kill count to open its portal.
const writable = (mob) =>
    Number.isInteger(mob.mapIndex) && mob.mapIndex >= 0 && Number.isInteger(mob.required) && mob.required >= 0;

/**
 * `kills` (each character's) spread so they add up to `total`: each keeps its share of what they add up to now, in
 * whole kills (the biggest leftovers get the spare ones); kills that add up to nothing split evenly.
 */
const spreadKills = (kills, total) => {
    const now = kills.map((k) => Math.max(0, k));
    const sum = now.reduce((a, b) => a + b, 0);
    const shares = now.map((k) => (sum > 0 ? (k / sum) * total : total / now.length));
    const whole = shares.map(Math.floor);
    const order = shares.map((share, i) => [share - whole[i], i]).sort((a, b) => b[0] - a[0]);
    let spare = total - whole.reduce((a, b) => a + b, 0);
    for (let n = 0; spare !== 0 && n < order.length * 2; n++) {
        const i = order[n % order.length][1];
        if (spare < 0 && whole[i] === 0) continue;
        whole[i] += Math.sign(spare);
        spare -= Math.sign(spare);
    }
    return whole;
};

const buildStaticMeta = async () => {
    const [rawDeathNoteMobs, rawMapTargets, rawMapDetails, rawMinibossIds] = await Promise.all([
        gga("CustomLists.h.DeathNoteMobs"),
        gga("CustomLists.h.MapAFKtarget"),
        gga("CustomLists.h.MapDetails"),
        gga("CustomLists.h.NinjaInfo[30]"),
    ]);

    const deathNoteGroups = toIndexedArray(rawDeathNoteMobs ?? []);
    const mapTargets = toIndexedArray(rawMapTargets ?? []);
    const mapDetails = toIndexedArray(rawMapDetails ?? []);
    const minibossIds = toIndexedArray(rawMinibossIds ?? [])
        .filter(Boolean)
        .map((mobId) => String(mobId));

    const mapIndexByMobId = new Map();
    mapTargets.forEach((target, mapIndex) => {
        const mobId = String(target ?? "");
        if (!mobId || mapIndexByMobId.has(mobId)) return;
        mapIndexByMobId.set(mobId, mapIndex);
    });

    const getRequired = (mapIndex) => {
        const row = toIndexedArray(mapDetails[mapIndex] ?? []);
        const inner = toIndexedArray(row[0] ?? []);
        return inner[0] ?? -1;
    };

    const worldMobIds = WORLD_LABELS.flatMap((_, worldIndex) =>
        toIndexedArray(deathNoteGroups[worldIndex] ?? [])
            .filter(Boolean)
            .map((mobId) => String(mobId))
    );
    const allMobIds = Array.from(new Set([...worldMobIds, ...minibossIds]));
    const monsterDefs = allMobIds.length
        ? await readGgaEntries("MonsterDefinitionsGET.h", allMobIds, ["Name", "displayName", "name"])
        : {};

    const getMobName = (mobId) => {
        const def = unwrapH(monsterDefs[mobId]) || {};
        return cleanName(def.Name || def.displayName || def.name || mobId, mobId);
    };

    const worlds = {};
    for (let worldIndex = 0; worldIndex < WORLD_LABELS.length; worldIndex++) {
        const worldKey = WORLD_LABELS[worldIndex];
        const rawGroup = toIndexedArray(deathNoteGroups[worldIndex] ?? []);
        worlds[worldKey] = rawGroup.filter(Boolean).map((rawMobId) => {
            const mobId = String(rawMobId);
            const mapIndex = mapIndexByMobId.get(mobId) ?? -1;
            return {
                type: "world",
                mobId,
                mobName: getMobName(mobId),
                mapIndex,
                required: mapIndex >= 0 ? getRequired(mapIndex) : 0,
            };
        });
    }

    worlds[MINIBOSS_WORLD_KEY] = minibossIds.map((mobId, mobIndex) => ({
        type: "miniboss",
        mobId,
        mobName: getMobName(mobId),
        mobIndex,
    }));

    // One skull per entry of every Death Note group, blanks included: the game's Celestial_TargetName counts them so.
    const skullCount = deathNoteGroups.reduce((sum, group) => sum + toIndexedArray(group ?? []).length, 0);

    return { worlds, skullCount };
};

const DeathNoteTab = () => {
    // A skull's kills are written one mob (or one tab, for All to) at a time, each from what the game holds when its
    // turn comes; a Refresh waits for them.
    const queue = oneAtATime();
    const { loading, error, run } = useAccountLoad({ label: "Death Note", busy: queue.busy });
    const killStates = new Map();
    // The mob whose characters show, one at a time.
    const openMob = van.state(null);
    const paneStores = new Map();
    let staticMeta = null;
    // Whether the game hands mob pictures over; asked before the rows show, so a row never gains its box later.
    let pictures = false;
    const pictureOf = new Map();
    // One per row (a tab's), kept across rebuilds; the game's frames are asked once per mob.
    const mobPicture = (worldKey, key) => {
        const place = `${worldKey}:${key}`;
        if (!pictureOf.has(place))
            pictureOf.set(
                place,
                MonsterPicture({
                    key: `mob:${key}`,
                    stillUrl: mobPictureUrl(key),
                    fetchFrames: () => fetchMobFrames(key),
                })
            );
        return pictureOf.get(place);
    };
    // Eclipse skulls count once the rift's bonus is on; until then a world's skulls end at Lava.
    const eclipse = van.state(false);
    const worldSteps = () => (eclipse.val ? [...WORLD_SKULLS, ECLIPSE_KILLS] : WORLD_SKULLS);
    // Goes up as a tab's rows are made, so the tray counts them again.
    const lines = van.state(0);
    const skulls = van.state(0);
    const crystalSkulls = van.state(0);
    // The skulls run out with the mobs they target; unknown until the page has read the game.
    const skullCap = van.state(null);

    const skullsRow = EditableNumberRow({
        valueState: skulls,
        cap: () => skullCap.val,
        disabled: () => skullCap.val === null,
        normalize: (raw) => {
            const next = resolveFormattedIntInput(raw, null, { min: 0 });
            if (next !== null && next > skullCap.val) throw new Error(`max ${skullCap.val}`);
            return next;
        },
        write: async (next) => {
            const [before, crystal] = (await Promise.all([gga(SKULLS_PATH), gga(CRYSTAL_SKULLS_PATH)])).map(readCount);
            let failed = null;
            try {
                // The game already holds it (the player claimed skulls since the read, or a try before saved it).
                if (before !== next) {
                    await writeManyVerified([
                        { path: SKULLS_PATH, value: next },
                        // A new skull count starts its Crystal Skulls at 0, as claiming a skull does in game.
                        { path: CRYSTAL_SKULLS_PATH, value: 0 },
                    ]);
                }
            } catch (caught) {
                failed = caught;
            }
            // The game works out the next skull's mob from the count whenever its copy is gone, so it goes after
            // every try: whatever count the game holds now, its mob follows, and Undo puts it back the same way.
            const targetCleared = await deleteGga(SKULL_TARGET_PATH).then(
                () => true,
                () => false
            );
            if (failed) {
                // Part of it may have saved: the panel shows what the game holds now.
                const now = await Promise.all([gga(SKULLS_PATH), gga(CRYSTAL_SKULLS_PATH)])
                    .then((values) => values.map(readCount))
                    .catch(() => null);
                if (now) [skulls.val, crystalSkulls.val] = now;
                throw failed;
            }
            if (!targetCleared) throw new Error("Couldn't set the next skull's mob. Try again.");
            if (before === next) {
                skulls.val = before;
                crystalSkulls.val = crystal;
                return { cancelled: true };
            }
            crystalSkulls.val = 0;
            return next;
        },
        // Progress toward the next skull, not a cap: "of", never a slash. Once the skulls run out it goes, and its line
        // stays empty so the name doesn't move.
        renderInfo: () =>
            RowTitles({
                name: "Celestial Skulls",
                note: span(() =>
                    skullCap.val !== null && skulls.val < skullCap.val
                        ? `Crystal Skulls · ${formatNumber(crystalSkulls.val)} of ${formatNumber(crystalSkullsNeeded(skulls.val))}`
                        : "\u00a0"
                ),
            }),
        adjustInput: (raw, delta, current) =>
            Math.max(0, Math.min(skullCap.val, (resolveFormattedIntInput(raw, null, { min: 0 }) ?? current) + delta)),
        inputProps: { "aria-label": "Celestial Skulls" },
    });

    const getKillState = (mobId, playerName) => getOrCreateState(killStates, `${mobId}:${playerName}`);

    // Each character's kills of a world's mob as the game holds them now: the live copy for the one in play. Null for a
    // character whose save has no such map (it counts 0, as load does), which a skull leaves out: there is no place to
    // write its kills.
    const readKills = async (plans, inPlay) => {
        const paths = plans.flatMap(({ mob, names }) =>
            names.map((name) =>
                name === inPlay ? liveKillsLeftPath(mob.mapIndex) : playerDbKillsLeftPath(name, mob.mapIndex)
            )
        );
        const reads = await readGgaMany(paths);
        if (reads.every((read) => !read.ok)) throw new Error("Couldn't read the kills. Try again.");
        let at = 0;
        return plans.map(({ mob, names }) =>
            names.map(() => {
                const { ok, value } = reads[at++];
                return ok ? mob.required - toInt(value ?? mob.required) : null;
            })
        );
    };
    const showKills = (plans, kills) =>
        plans.forEach(({ mob, names }, p) =>
            names.forEach((name, c) => {
                if (kills[p][c] !== null) getKillState(mob.mobId, name).val = kills[p][c];
            })
        );
    const sum = (kills) => kills.reduce((a, b) => a + b, 0);
    /**
     * World mobs' kills set so each one's total is its `target` (plans: `{ mob, names, target, asked }`), spread over its
     * characters (spreadKills), from what the game holds as the write starts. One write, only while the same character
     * is in play; afterwards, worked or not, the rows show what the game holds. A mob the game has counted past its
     * target since the page read it, and the player wasn't `asked` to lower, stops all of it (LOWERS).
     */
    const setTotals = (plans) =>
        // An All to with nothing left to change (every mob without a map) writes nothing.
        !plans.length
            ? Promise.resolve({ cancelled: true })
            : queue(async () => {
                  const inSave = captureGesture();
                  const inPlay = await readCharacterInPlay();
                  const before = await readKills(plans, inPlay);
                  const lowers = plans.some(({ mob, names, target, asked }, p) => {
                      const shown = sum(names.map((name) => toInt(getKillState(mob.mobId, name).val)));
                      return !asked && countedPast({ now: sum(before[p]), shown, target });
                  });
                  if (lowers) {
                      showKills(plans, before);
                      return LOWERS;
                  }
                  const writes = [];
                  plans.forEach(({ mob, names, target }, p) => {
                      const next = spreadKills(
                          before[p].filter((kills) => kills !== null),
                          target
                      );
                      names.forEach((name, c) => {
                          if (before[p][c] === null) return;
                          const kills = next.shift();
                          if (kills === before[p][c]) return;
                          const left = mob.required - kills;
                          if (name === inPlay) writes.push({ path: liveKillsLeftPath(mob.mapIndex), value: left });
                          writes.push({ path: playerDbKillsLeftPath(name, mob.mapIndex), value: left });
                      });
                  });
                  try {
                      await inSave(() => writeManyVerified(writes, { character: inPlay }));
                  } finally {
                      const now = await readCharacterInPlay()
                          .then((player) => readKills(plans, player))
                          .catch(() => null);
                      if (now) showKills(plans, now);
                  }
                  return writes.length ? true : { cancelled: true };
              });
    const getPaneStore = (worldKey) => {
        if (!paneStores.has(worldKey)) paneStores.set(worldKey, createPaneStore());
        return paneStores.get(worldKey);
    };

    const reconcilePaneRows = (worldKey, snapshot) => {
        const paneStore = getPaneStore(worldKey);
        const signature = `${pictures}::${createPaneSignature(worldKey, snapshot)}`;
        if (paneStore.signature === signature) return;
        paneStore.signature = signature;

        const mobs = snapshot.worlds[worldKey] ?? [];
        const picture = (mob) => (pictures ? mobPicture(worldKey, mob.mobId) : null);
        // Each row with what All to needs of it: its kills, and how it saves.
        paneStore.lines =
            worldKey === MINIBOSS_WORLD_KEY
                ? mobs.map((mob) =>
                      MinibossRow({ mob, killState: getKillState(mob.mobId, "_"), picture: picture(mob) })
                  )
                : mobs.map((mob) => ({
                      mob,
                      ...MobRow({
                          mob,
                          getKillState,
                          isOpen: () => openMob.val === mob.mobId,
                          onOpen: () => (openMob.val = openMob.val === mob.mobId ? null : mob.mobId),
                          currentPlayer: snapshot.currentPlayer,
                          picture: picture(mob),
                          steps: worldSteps,
                          setTotal: setTotals,
                          queue,
                      }),
                  }));
        paneStore.listNode.replaceChildren(...paneStore.lines.map((line) => line.row));
        lines.val++;
    };

    const load = async () =>
        run(async () => {
            // The mobs with their pictures, the skulls' and the kills don't wait for each other.
            const readMobs = async () => {
                if (!staticMeta) staticMeta = await buildStaticMeta();
                // Pictures that start working on a Refresh (the game got past character select) rebuild the rows; one
                // that failed is asked again.
                const firstMob = staticMeta.worlds.W1?.[0]?.mobId;
                if (!pictures && firstMob)
                    pictures = Boolean(await loadMonsterFrames(`mob:${firstMob}`, () => fetchMobFrames(firstMob)));
                pictureOf.forEach((picture) => picture.retry());
            };
            const readSkullArt = async () => (skullArt.val ??= await loadSkullArt());
            const [[currentPlayer, rawPlayerNames, rawKillsLeft, rawMinibossKills, rawSkulls, rawCrystalSkulls, rift]] =
                await Promise.all([
                    Promise.all([
                        readCharacterInPlay(),
                        gga("GetPlayersUsernames"),
                        gga("KillsLeft2Advance"),
                        gga("Ninja[105]"),
                        gga(SKULLS_PATH),
                        gga(CRYSTAL_SKULLS_PATH),
                        gga("Rift[0]"),
                    ]),
                    readMobs(),
                    readSkullArt(),
                ]);
            eclipse.val = Number(rift) >= ECLIPSE_RIFT;
            skulls.val = readCount(rawSkulls);
            crystalSkulls.val = readCount(rawCrystalSkulls);
            skullCap.val = staticMeta.skullCount;

            const currentPlayerName = String(currentPlayer ?? "");
            const hasRealCurrentPlayer = !SENTINEL_PLAYER_NAMES.has(currentPlayerName);
            const playerNames = Array.from(
                new Set([
                    ...toIndexedArray(rawPlayerNames ?? [])
                        .filter((name) => typeof name === "string" && name.trim().length > 0 && !name.startsWith("__"))
                        .map((name) => String(name)),
                    ...(hasRealCurrentPlayer ? [currentPlayerName] : []),
                ])
            );
            const rawPlayerDb = playerNames.length
                ? await readGgaEntries("PlayerDATABASE.h", playerNames, ["KillsLeft2Advance"])
                : {};
            const otherPlayers = playerNames.filter((name) => {
                if (name === currentPlayerName) return false;
                const pdata = unwrapH(rawPlayerDb[name]) || {};
                return pdata.KillsLeft2Advance !== undefined;
            });
            const killsLeftArr = toIndexedArray(rawKillsLeft ?? []);
            const minibossKills = toIndexedArray(rawMinibossKills ?? []);
            const worlds = {};

            const getCurrentKills = (mob) => {
                const left = toInt(toIndexedArray(killsLeftArr[mob.mapIndex] ?? [])[0] ?? mob.required);
                return mob.required - left;
            };

            const getOtherKills = (playerName, mob) => {
                const pdata = unwrapH(rawPlayerDb[playerName]) || {};
                const playerKillsLeft = toIndexedArray(pdata.KillsLeft2Advance ?? []);
                const left = toInt(toIndexedArray(playerKillsLeft[mob.mapIndex] ?? [])[0] ?? mob.required);
                return mob.required - left;
            };

            for (const worldKey of WORLD_LABELS) {
                worlds[worldKey] = (staticMeta.worlds[worldKey] ?? []).map((mob) => {
                    const perCharacterKills = {};
                    if (hasRealCurrentPlayer) {
                        perCharacterKills[currentPlayerName] = mob.mapIndex >= 0 ? getCurrentKills(mob) : 0;
                    }
                    for (const playerName of otherPlayers) {
                        perCharacterKills[playerName] = mob.mapIndex >= 0 ? getOtherKills(playerName, mob) : 0;
                    }

                    return { ...mob, perCharacterKills };
                });
            }

            worlds[MINIBOSS_WORLD_KEY] = (staticMeta.worlds[MINIBOSS_WORLD_KEY] ?? []).map((mob) => ({
                ...mob,
                kills: toInt(minibossKills[mob.mobIndex] ?? 0),
            }));

            for (const worldKey of WORLD_LABELS) {
                for (const mob of worlds[worldKey]) {
                    for (const [playerName, kills] of Object.entries(mob.perCharacterKills)) {
                        getKillState(mob.mobId, playerName).val = toInt(kills);
                    }
                }
            }

            for (const mob of worlds[MINIBOSS_WORLD_KEY]) {
                getKillState(mob.mobId, "_").val = toInt(mob.kills);
            }

            const snapshot = { worlds, currentPlayer: currentPlayerName };
            for (const tab of DN_SUBTABS) {
                reconcilePaneRows(tab.worldKey, snapshot);
            }
        });

    // The open tab's rows the tray acts on: every one, or those the top bar's search shows.
    const linesOn = (tabId) =>
        (lines.val, getPaneStore(DN_SUBTABS.find((tab) => tab.id === tabId).worldKey).lines).filter((line) =>
            shownBySearch(line.row)
        );
    const wordOn = (tabId) => (n) =>
        tabId === "miniboss" ? `miniboss${n === 1 ? "" : "es"}` : `mob${n === 1 ? "" : "s"}`;
    const bulk = useWriteStatus({ errorMs: 0 });

    // Minibosses' kills set to `target`, as setTotals does the world mobs': `asked` are the ones the player was asked to
    // lower.
    const setMinibosses = async (todo, target, asked) => {
        const inSave = captureGesture();
        const shown = todo.map((line) => line.kills());
        const reads = todo.length ? await readGgaMany(todo.map((line) => line.path)) : [];
        const past = todo.filter(
            (line, i) =>
                reads[i].ok &&
                !asked.includes(line) &&
                line.kills() === shown[i] && // a row saved since says its own
                countedPast({ now: toInt(reads[i].value), shown: shown[i], target })
        );
        past.forEach((line) => (line.killState.val = toInt(reads[todo.indexOf(line)].value)));
        if (past.length) return LOWERS;
        return inSave(() =>
            runBulkSet({
                entries: todo,
                getTargetValue: () => target,
                getValueState: (line) => line.killState,
                getPath: (line) => line.path,
            })
        );
    };

    /**
     * All to: every mob on the open tab to one skull, picked from the same skulls as a row's. A mob already on it keeps
     * its kills; one above it asks first, in the tray, and goes down to the skull's step.
     */
    const allTo = (activeId, ask) => {
        const stepsOn = (tabId) => (tabId === "miniboss" ? MINIBOSS_SKULLS : worldSteps());
        // The skull every row on the tab has, marked in the pick; none when they differ.
        const common = () => {
            const steps = stepsOn(activeId.val);
            const all = linesOn(activeId.val).map((line) => idOf(skullOf(line.kills(), steps)));
            return all.length && all.every((id) => id === all[0]) ? all[0] : "";
        };
        const askOrRun = (id) => {
            const tab = activeId.val;
            const steps = stepsOn(tab);
            const target = killsFor(id, steps);
            const changing = () => linesOn(tab).filter((line) => idOf(skullOf(line.kills(), steps)) !== id);
            const lowered = () => changing().filter((line) => line.kills() > target);
            const save = async (asked) => {
                const result = await bulk.run(() => {
                    const todo = changing();
                    return tab === "miniboss"
                        ? setMinibosses(todo, target, asked)
                        : setTotals(
                              todo
                                  .filter((line) => writable(line.mob) && line.names.length)
                                  .map((line) => ({
                                      mob: line.mob,
                                      names: line.names,
                                      target,
                                      asked: asked.includes(line),
                                  }))
                          );
                });
                // Asked now with the game's kills; on another tab by then, nothing changed and nothing is asked.
                if (result.result?.lowers) return tab === activeId.val ? askOrRun(id) : result;
                // A failure is said on the tray's line (and read out) by the tray itself.
                if (result.ok || result.cancelled) announce("All to: done");
                return result;
            };
            // The change is the opener's, asked first or not: its Undo all comes up beside it, and its next try takes
            // its failure away.
            const press = (asked) =>
                withAction({ label: labelOf(pick.opener), anchor: pick.opener }, () => save(asked));
            const n = lowered().length;
            if (!n) return press([]);
            return ask({
                question: `Lower ${n} ${wordOn(tab)(n)} to ${formatNumber(target)} kills?`,
                confirmLabel: n === 1 ? "Lower it" : "Lower them",
                from: pick.opener,
                lowers: () => lowered().map((line) => line.row),
                again: () => askOrRun(id),
                onConfirm: () => press(lowered()),
            });
        };
        const pick = PickInPlace({
            name: "All to",
            opener: "Skull",
            options: () => skullOptions(stepsOn(activeId.val)),
            picked: common,
            onPick: askOrRun,
            disabled: () => bulk.status.val === "loading" || !linesOn(activeId.val).length,
            openerClass: "dn-all-opener",
            panelClass: "pick-in-place--columns dn-skull-pick dn-skull-pick--tray",
        });
        return [
            div(
                { class: "tabbed-list__tool-group dn-all" },
                span({ class: "tabbed-list__tool-label" }, "All to"),
                pick.opener
            ),
            pick.panel,
        ];
    };

    const body = div(
        { class: "account-list account-list--tabbed" },
        // The skulls are one number of their own, not one of the minibosses' kills Set all fills: their own short panel.
        // Wrapped like the Player page's money row, so the list's first-row spacing lands on the wrapper, not the row.
        ListPanel({ className: "dn-skulls", body: div(skullsRow), short: true }),
        TabbedList({
            name: "Death Note",
            wrap: true,
            // The minibosses' kills are lines Set all types a number into; a world's mobs hold their characters' kills,
            // so they have none. Every tab's mobs go to one skull with All to.
            setAll: { word: (n) => `miniboss${n === 1 ? "" : "es"}`, placeholder: "Kills" },
            tools: allTo,
            toolsLabel: (activeId) => trayLabel(linesOn(activeId.val).length, wordOn(activeId.val)),
            busy: () => bulk.status.val === "loading",
            tabs: DN_SUBTABS.map((tab) => ({
                id: tab.id,
                label: tab.label,
                content: getPaneStore(tab.worldKey).listNode,
            })),
        })
    );

    load();

    return PersistentAccountListPage({
        rootClass: "tab-container scroll-container",
        title: "Death Note",
        description: "Kills of each Death Note mob on every character, miniboss kills and Celestial Skulls.",
        actions: RefreshButton({ onRefresh: load, disabled: () => loading.val }),
        state: { loading, error },
        loadingText: "Reading the death note",
        errorTitle: "Couldn't read the death note",
        initialWrapperClass: "account-list",
        body,
    });
};

// Its lines, for the menu's search.
const lines = async () =>
    Object.values((await buildStaticMeta()).worlds).flatMap((mobs) => mobs.map(({ mobName }) => [mobName]));

export default definePage({
    id: "w3.deathnote",
    world: 3,
    system: "Death Note",
    description: "Kills per map and miniboss for the Death Note.",
    keywords: ["Kills", "Minibosses", "Celestial Skulls", "Crystal Skulls"],
    lines,
    component: DeathNoteTab,
});

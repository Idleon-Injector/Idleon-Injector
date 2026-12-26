/**
 * Farming's Plots tab: the farm's field as the game draws it, nine plots to a line and plot 1 at the bottom left, with the
 * Land Rank Database's four lines beside it. Each plant shows how far it has grown, the crops on it, how often it's
 * overgrown and its plot's rank; pressing one opens a small card beside it with everything about that plot.
 *
 * Pictures: FarmPlant<6 * seed + 1 + step> (0: bare soil), FarmCrop<c>, FarmStickerM<seed> for a megacrop, RankStar<n>
 * without its bar, RankUpg<n>.
 */
import van from "../../../vendor/van-1.6.0.js";
import { searchHits, shownBySearch } from "../../../menu/pageSearch.js";
import { gga, readCList, readComputed, readComputedMany } from "../../../services/api.js";
import { art, artReady, loadArt, NOTHING } from "../../../services/gamePictures.js";
import { toIndexedArray } from "../../../utils/index.js";
import { formatNumber, parseNumber } from "../../../utils/numberFormat.js";
import { withTooltip } from "../../Tooltip.js";
import { setAllLines } from "./BulkActionBar.js";
import { ClampedLevelRow } from "./ClampedLevelRow.js";
import { EditableNumberRow, registerSetAllLine } from "./EditableNumberRow.js";
import { SimpleNumberRow } from "./SimpleNumberRow.js";
import { AccountRow, RowTitles } from "./components/AccountRow.js";
import { ActionButton } from "./components/ActionButton.js";
import { GamePicture } from "./components/GamePicture.js";
import { widthOf } from "./components/ItemSlot.js";
import { PickInPlace } from "./components/PickInPlace.js";
import { notSaved, pictureIn, PressChoices } from "./components/PressPage.js";
import { PressRest, SetAllLevels } from "./components/PressParts.js";
import { StateSwitch } from "./components/StateSwitch.js";
import { StepPicker } from "./components/StepPicker.js";
import {
    bonusText,
    joinClasses,
    largeParser,
    normalCase,
    oneAtATime,
    resolveNumberInput,
    toInt,
    toNum,
    useWriteStatus,
    writeManyVerified,
    writeVerified,
} from "./accountShared.js";
import { SaveState, useAutoSave } from "./autoSave.js";
import {
    CROP,
    GROWN,
    KEEP,
    MOST_TIMES,
    OVER,
    PLOT_COUNT,
    RIPE,
    SEED,
    cleared,
    needsOf,
    overOf,
    readBed,
    timesOf,
    withCrop,
    withKeep,
    withOver,
    withStage,
    writesOf,
} from "./farmBeds.js";
import { cropsOf, readSeeds } from "./farmCrops.js";

const { button, div, h2, img, span } = van.tags;

const LEVELS = "FarmRank[2]";
export const UPGRADE_COUNT = 20;
// The database is five columns wide; only the 5th column has a max level.
const isFifthColumn = (n) => n % 5 === 4;

const STEPS = ["Just planted", "20% grown", "40% grown", "60% grown", "80% grown", "Ready to harvest"];
// While the field is in view it reads the plots again this often, so a crop that ripens in the game does here too.
const WATCH_MS = 5000;

// ---- The game's pictures at the field's size -----------------------------------------------------------------------

const drawn = new Map();
/** A whole picture, uncut so a plant keeps its place on its soil: three times its size, which CSS brings down smoothly. */
const pictureUrl = (kind, name) => {
    const key = `${kind}:${name}`;
    const pic = art.get(key);
    if (!pic) {
        void artReady.val;
        return NOTHING;
    }
    if (!drawn.has(key)) {
        const canvas = document.createElement("canvas");
        canvas.width = pic.width * 3;
        canvas.height = pic.height * 3;
        const pen = canvas.getContext("2d", { willReadFrequently: true });
        pen.imageSmoothingEnabled = false;
        pen.drawImage(pic.image, pic.x, 0, pic.width, pic.height, 0, 0, canvas.width, canvas.height);
        drawn.set(key, canvas.toDataURL("image/png"));
    }
    return drawn.get(key);
};
const Picture = (className, kind, name, props = {}) =>
    img({ ...props, class: className, alt: "", draggable: false, src: () => pictureUrl(kind, name) });
/** Whether the game has no such picture, so its words stand there (false while it's on its way). */
const lacks = (kind, name) => {
    void artReady.val;
    return art.get(`${kind}:${name}`) === null;
};

/** Whole up to a hundred thousand (1024), then short (1.05M): an overgrowth doubles, and a tile holds five digits. */
const timesText = (raw) => {
    const n = toNum(parseNumber(String(raw)), 1);
    return n < 1e5 ? String(n) : formatNumber(n);
};

const plantName = (seed, stage) => String(seed < 0 ? 0 : 6 * seed + 1 + stage);
// The star turns at these ranks, as the game's rank bar does.
const starName = (rank) => String([4, 9, 24, 49, 74, 99].filter((from) => rank > from).length);

// Where the crops hang on a plant, in the plant picture's own px (86 by 78): the first five fill it evenly.
const SPOTS = [
    [14, 26],
    [46, 22],
    [30, 10],
    [24, 38],
    [42, 38],
    [12, 12],
    [50, 8],
    [33, 20],
    [54, 34],
    [20, 20],
];
/** Each plot's crops hang a little differently, and the same each time. */
const spotsOf = (plot) => {
    let seed = plot * 991 + 77;
    const roll = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    return SPOTS.map(([x, y]) => [x + roll() * 6 - 3, y + roll() * 6 - 3]);
};

/**
 * What shows of `node`'s list, top to bottom: in a low window the page scrolls and the list inside it cuts off what
 * stands over its own top, as the scrolling box does.
 */
const shownPart = (node, scroller) => {
    let { top, bottom } = scroller.getBoundingClientRect();
    for (let box = node.parentElement; box && box !== scroller; box = box.parentElement) {
        if (getComputedStyle(box).overflowY === "visible") continue;
        const own = box.getBoundingClientRect();
        [top, bottom] = [Math.max(top, own.top), Math.min(bottom, own.bottom)];
    }
    return { top, bottom, height: bottom - top };
};

/** The box around `node` that scrolls. */
const scrollerOf = (node) => {
    let box = node.parentElement;
    while (box?.parentElement && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
    return box;
};

export const FarmField = ({ pictures: picturesOf }) => {
    // Every read and change of the plots takes its turn, so an answer can't come after a newer one, and each change
    // starts from what the game holds then.
    const inTurn = oneAtATime();
    let turns = 0;
    const takeTurn = (task) => {
        turns++;
        return inTurn(task);
    };

    // What the game says about its seeds, and how much each has to grow now: the plots are read with them.
    const farm = { seeds: [], needOf: () => 0 };
    const crops = van.state([]);
    const beds = Array.from({ length: PLOT_COUNT }, () => van.state(null));
    const times = beds.map((bed) => van.derive(() => timesOf(bed.val?.over ?? 0)));
    const ranks = beds.map(() => van.state(0));
    const exps = beds.map(() => van.state(0));
    const upgrades = van.state([]);
    const levels = Array.from({ length: UPGRADE_COUNT }, () => van.state(0));
    // The open card's tile: "plot:13", "up:4", "" for none.
    const open = van.state("");

    const plants = picturesOf({ kind: "farm-plant" });
    const cropPictures = picturesOf({ kind: "crop" });
    const megas = picturesOf({ kind: "megacrop" });
    const stars = picturesOf({ kind: "rank-star" });
    const landRanks = picturesOf({ kind: "land-rank" });
    // Asked for only when the field shows other ones: a picture the game doesn't have would be asked for at every read.
    let pictured = "";
    const loadPictures = async () => {
        const planted = beds.map((bed) => bed.val).filter(Boolean);
        const wanted = [
            [plants, ["0", ...planted.map((bed) => plantName(bed.seed, bed.stage))]],
            [cropPictures, planted.filter((bed) => bed.crop !== null).map((bed) => String(bed.crop))],
            [megas, planted.filter((bed) => bed.mega).map((bed) => String(bed.seed))],
            [stars, ranks.map((rank) => starName(rank.val))],
            [landRanks, upgrades.val.map((upgrade) => String(upgrade.n))],
        ].map(([pictures, names]) => [pictures, [...new Set(names)]]);
        const key = JSON.stringify(wanted.map(([, names]) => names));
        if (key === pictured) return;
        pictured = key;
        await Promise.all(wanted.map(([pictures, names]) => pictures.load(names)));
    };

    const cropOf = (id) => crops.val[id - (crops.val[0]?.id ?? 0)] ?? crops.val.find((crop) => crop.id === id);
    const cropName = (bed) => (!bed ? "Not yours yet" : bed.crop === null ? "Nothing planted" : cropOf(bed.crop)?.name);
    const grownWords = (bed) =>
        !bed || bed.crop === null
            ? "Bare soil"
            : bed.stage === RIPE
              ? "Ready to harvest"
              : bed.part * 100 < 1
                ? "Just planted"
                : `${Math.floor(bed.part * 100)}% grown`;

    // ---- Reading and changing the plots ----------------------------------------------------------------------------

    const readPlots = async () => {
        const [rawPlots, mega, rate, reqs] = await Promise.all([
            gga("FarmPlot"),
            gga("Research[10]"),
            readComputed("farming", "GrowthRate", [0, 0]),
            readComputedMany(
                "farming",
                "GrowthReq",
                beds.map((_, p) => [p, 0])
            ),
        ]);
        const plots = toIndexedArray(rawPlots ?? []);
        // A plot that isn't there yet has no answer.
        const needOf = needsOf(
            plots,
            reqs.map((req) => (req?.ok ? Number(req.value) : NaN)),
            Math.max(1, toNum(rate, 1))
        );
        return [plots, toIndexedArray(mega ?? []), needOf];
    };
    const showPlots = ([plots, mega, needOf]) => {
        farm.needOf = needOf;
        beds.forEach((bed, p) => {
            const next = readBed(plots[p], { ...farm, mega: mega[p] });
            if (JSON.stringify(next) !== JSON.stringify(bed.val)) bed.val = next;
        });
    };
    const reread = async () => {
        showPlots(await readPlots());
        void loadPictures();
    };

    /** The `writes` of one plot's change, said once for History: its crop, its growth, or what else of it changed. */
    const saidOf = (p, bed, next, writes) => {
        const told = writes.find(({ runs, expect, value }) => runs || value !== expect);
        const seed = next[SEED] ?? bed.seed;
        const crop = seed < 0 ? null : farm.seeds[seed].first + (next[CROP] ?? bed.row[CROP]);
        const nameOf = (id) => (id === null ? "Empty" : cropOf(id).name);
        const grown = (part) => (part >= 1 ? "Ripe" : `${Math.floor(part * 100)}% grown`);
        const [from, to] =
            crop !== bed.crop
                ? [bed.crop, crop].map(nameOf)
                : next[KEEP] !== undefined
                  ? [bed.keep, next[KEEP]].map((on) => (on ? "On" : "Off"))
                  : next[GROWN] !== undefined
                    ? [bed.part, next[GROWN] / bed.need].map(grown)
                    : [bed.over, next[OVER]].map((over) => `${timesOf(over).toLocaleString("en-US")}x`);
        const word = (value) => (value === told.value ? to : from);
        return writes.map((write) => ({
            ...write,
            says:
                write === told
                    ? { name: `Plot ${p + 1}`, picture: `crop:${crop ?? bed.crop}`, word }
                    : { beside: true },
        }));
    };

    /**
     * Changes the plots in `list`: `plan(bed, p)` gives what each should hold (null: leave it), from what the game
     * holds when its turn comes. The page then reads the game again, whether it worked or not.
     */
    const change = (list, plan) =>
        takeTurn(async () => {
            showPlots(await readPlots());
            const writes = [];
            // The game draws a ripe plant again only when its plant changes: one whose crop alone does is told to.
            const stale = [];
            for (const p of list) {
                const bed = beds[p].val;
                if (!bed) throw new Error("not your plot yet");
                const next = await plan(bed, p);
                if (!next) continue;
                const mine = writesOf(p, bed, next);
                writes.push(...saidOf(p, bed, next, mine));
                if (mine.length && bed.stage === RIPE) stale.push(p);
            }
            if (!writes.length) return { cancelled: true };
            try {
                await writeManyVerified(writes);
            } finally {
                await reread().catch(() => {});
            }
            // Only the picture in the game hangs on it, so a game that isn't at the farm just doesn't take it.
            if (stale.length)
                await writeManyVerified(
                    stale.map((p) => ({
                        path: `PixelHelperActor[24].behaviors.behaviors[0].script._GenINFO[52][${p}]`,
                        value: -1,
                    })),
                    { log: false }
                ).catch(() => {});
            return { ok: true };
        });

    const vineOf = (p) => readComputed("farming", "CropsOnVine", [p, 0]).then((n) => toInt(n, { min: 1 }));

    // What a step back took off a plant, so stepping to ripe again puts it back: { crop, over, mega } by plot.
    const taken = new Map();
    const setStage = async (p, stage) => {
        const result = await change([p], async (bed) => {
            if (bed.crop === null) throw new Error("nothing planted");
            if (bed.stage === stage) return null;
            if (stage !== RIPE) {
                const [over, mega] = [bed.row[OVER], bed.heldMega === 1];
                if (over || mega) taken.set(p, { crop: bed.crop, over, mega });
                return withStage(bed, stage);
            }
            const before = taken.get(p);
            return withStage(bed, stage, {
                vine: await vineOf(p),
                lost: before?.crop === bed.crop ? before : {},
            });
        });
        // Kept until it's really back: one that couldn't be saved can be pressed again.
        if (stage === RIPE) taken.delete(p);
        return result;
    };
    // Every overgrowth doubles the crops, so a number in between goes to the nearest double.
    const setTimes = async (p, typed) => {
        const next = timesOf(overOf(typed));
        const result = await change([p], (bed) => {
            if (bed.stage !== RIPE) throw new Error("not ripe yet");
            return timesOf(bed.over) === next ? null : withOver(overOf(next));
        });
        return result.cancelled ? result : next;
    };

    const growing = (p) => beds[p].val && beds[p].val.crop !== null && beds[p].val.stage !== RIPE;
    const growAll = (list) =>
        takeTurn(async () => {
            const vines = await readComputedMany(
                "farming",
                "CropsOnVine",
                list.map((p) => [p, 0])
            );
            return list.map((p, i) => {
                if (!vines[i]?.ok) throw new Error(vines[i]?.error || "couldn't read the crops");
                return [p, toInt(vines[i].value, { min: 1 })];
            });
        }).then((vines) => {
            const vine = new Map(vines);
            return change(list, (bed, p) => {
                if (bed.crop === null || bed.stage === RIPE) return null;
                return withStage(bed, RIPE, { vine: vine.get(p) });
            });
        });

    // ---- The tiles -------------------------------------------------------------------------------------------------

    // Tab reaches one tile, the last one used, and then its card; the arrow keys move to the one that lies that way.
    const tiles = new Map();
    let tabTile = null;
    const moveTab = (node) => {
        if (tabTile) tabTile.tabIndex = -1;
        tabTile = node;
        node.tabIndex = 0;
    };
    const DIRECTIONS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const onTileKey = (e) => {
        const way = DIRECTIONS[e.key];
        if (!way) return;
        e.preventDefault();
        const middle = (node) => {
            const box = node.getBoundingClientRect();
            return [box.left + box.width / 2, box.top + box.height / 2];
        };
        const [x, y] = middle(e.currentTarget);
        let best = null;
        for (const { node } of tiles.values()) {
            if (node === e.currentTarget || !shownBySearch(node)) continue;
            const [dx, dy] = middle(node).map((at, i) => at - [x, y][i]);
            const along = dx * way[0] + dy * way[1];
            const across = Math.abs(dx * way[1]) + Math.abs(dy * way[0]);
            if (along > 4 && across <= along * 2 && (!best || along + across * 3 < best.far))
                best = { node, far: along + across * 3 };
        }
        best?.node.focus();
    };
    const press = (key, e) => {
        const opening = open.val !== key;
        if (opening) showCard(key);
        open.val = opening ? key : "";
        // Opened by keyboard, the card has the focus next.
        if (opening && e.detail === 0)
            requestAnimationFrame(() =>
                [...card.querySelectorAll("button:not(:disabled), input:not(:disabled)")]
                    .find((control) => control.offsetParent && control.tabIndex >= 0)
                    ?.focus({ preventScroll: true })
            );
    };
    /** A plot or an upgrade as a button: `says()` is its name for the tooltip and assistive technology. */
    const Tile = (key, className, says, props, ...inside) => {
        const failed = van.state("");
        const node = button(
            {
                ...props,
                type: "button",
                class: () => joinClasses("game-tile", className, open.val === key && "is-open"),
                tabindex: "-1",
                // A change that couldn't be saved is said in its card; closed, its tile still shows there is one.
                "data-failed": () => String(failed.val),
                "aria-expanded": () => String(open.val === key),
                "aria-label": () => [...says(), failed.val].filter(Boolean).join(", "),
                onclick: (e) => press(key, e),
                onfocus: (e) => moveTab(e.currentTarget),
                onkeydown: onTileKey,
            },
            ...inside
        );
        withTooltip(
            node,
            () => [...says(), failed.val].filter(Boolean).join(" · "),
            "top",
            () => open.val !== key
        );
        tiles.set(key, { node, failed });
        return node;
    };

    const Plant = (p) => {
        const spots = spotsOf(p);
        // Made again only when it looks different, not each time it has grown a little.
        const look = van.derive(() => {
            const bed = beds[p].val;
            return bed ? [bed.seed, bed.stage, bed.crop, bed.mega ? -1 : Math.min(bed.vine, SPOTS.length)].join() : "";
        });
        return () => {
            if (!look.val) return span({ class: "plot__plant" }, span({ class: "plot__dot" }));
            const [seed, stage, crop, vine] = look.val.split(",").map(Number);
            const plant = plantName(seed, stage);
            return span(
                { class: "plot__plant" },
                Picture("plot__soil", "farm-plant", plant),
                vine < 0 ? Picture("plot__mega", "megacrop", String(seed)) : null,
                // A lone crop hangs in the middle.
                ...(vine === 1 ? [spots[7]] : spots.slice(0, Math.max(0, vine))).map(([x, y], n) =>
                    Picture("plot__crop", "crop", String(crop), {
                        style: `--x: ${x.toFixed(1)}; --y: ${y.toFixed(1)}; --n: ${n}`,
                    })
                )
            );
        };
    };
    const Plot = (p) => {
        const bed = () => beds[p].val;
        const isPlanted = () => Boolean(bed()) && bed().crop !== null;
        const isOvergrown = () => bed()?.stage === RIPE && bed().over > 0;
        const node = Tile(
            `plot:${p}`,
            "plot",
            () => [
                `Plot ${p + 1}`,
                cropName(bed()),
                isPlanted() && grownWords(bed()),
                isOvergrown() && `${timesText(times[p].val)}× overgrown`,
                `Rank ${ranks[p].val}`,
            ],
            {
                // The game's order at nine to a line; CSS uses it only there.
                style: `--desk: ${(3 - Math.floor(p / 9)) * 9 + (p % 9)}`,
                "data-search": () => {
                    const crop = isPlanted() && cropOf(bed().crop);
                    return `Plot ${p + 1} ${cropName(bed())} ${crop ? crop.place : ""}`;
                },
            },
            span({ class: "plot__times" }, () => (isOvergrown() ? `${timesText(times[p].val)}×` : "")),
            Plant(p),
            // No pictures from the game: its words.
            span({ class: "plot__words", hidden: () => !bed() || !lacks("farm-plant", "0") }, () => cropName(bed())),
            span(
                {
                    class: () => joinClasses("plot__rank", !ranks[p].val && "is-none"),
                    // A plot that isn't the player's yet is only its dot.
                    hidden: () => !bed() && !ranks[p].val,
                },
                () =>
                    lacks("rank-star", starName(ranks[p].val))
                        ? span()
                        : Picture("plot__star", "rank-star", starName(ranks[p].val)),
                () => timesText(ranks[p].val)
            )
        );
        registerSetAllLine(node, {
            row: node,
            column: "rank",
            name: `Plot ${p + 1}`, // for History
            ownColumn: true,
            valueState: ranks[p],
            cap: () => null,
            min: () => 0,
            path: () => `FarmRank[0][${p}]`,
            write: (rank) => writeVerified(`FarmRank[0][${p}]`, rank),
            unset: null,
            disabled: () => false,
        });
        return node;
    };
    const levelWords = ({ n, max }) => `Level ${levels[n].val}${max === null ? "" : ` of ${max}`}`;
    const Upgrade = (n) => {
        const upgrade = () => upgrades.val[n];
        const node = Tile(
            `up:${n}`,
            "land-up",
            () => (upgrade() ? [upgrade().name, upgrade().bonus, levelWords(upgrade())] : []),
            { "data-search": () => (upgrade() ? `Land Rank ${upgrade().name} ${upgrade().bonus}` : "") },
            Picture("land-up__art", "land-rank", String(n)),
            span(
                { class: "land-up__words", hidden: () => !lacks("land-rank", String(n)) },
                () => upgrade()?.name ?? ""
            ),
            span({ class: "land-up__level" }, () => timesText(levels[n].val))
        );
        registerSetAllLine(node, {
            row: node,
            column: "level",
            get name() {
                return upgrade()?.name;
            },
            ownColumn: true,
            valueState: levels[n],
            cap: () => upgrade()?.max ?? null,
            min: () => 0,
            path: () => `${LEVELS}[${n}]`,
            write: (level) => writeVerified(`${LEVELS}[${n}]`, level),
            unset: null,
            disabled: () => !upgrade(),
        });
        return node;
    };

    // ---- The cards -------------------------------------------------------------------------------------------------

    const CropPicture = (name, box, size) =>
        GamePicture({ kind: "crop", name, shown: cropPictures.shown, box, size, keepsRoom: true });

    /** A card's row, named for the History after its plot or upgrade too: its own words are only "Rank". */
    const namedRow = (name, row) => {
        row.setAttribute("data-change-label", name);
        return row;
    };

    const SoilPicture = () => GamePicture({ kind: "farm-plant", name: "0", shown: plants.shown, box: 44, size: 24 });

    const PlotCard = (p) => {
        const called = `Plot ${p + 1}`;
        const bed = () => beds[p].val;
        const isBare = () => !bed() || bed().crop === null;
        // The picks, Clear and the switch save each on its own; this says how the last of them went.
        const plant = useAutoSave({ prepare: () => ({ unchanged: true }) });

        // The step pressed last shows at once; several presses save one after another.
        const pressed = van.state(null);
        let presses = 0;
        const pickStage = async (stage) => {
            pressed.val = stage;
            presses++;
            await plant.run(() => setStage(p, stage));
            if (--presses === 0) pressed.val = null;
        };
        const steps = StepPicker({
            name: `${called} growth`,
            className: "growth",
            steps: STEPS.map((label, stage) => ({
                value: stage,
                label,
                art: () => {
                    const plant = plantName(Math.max(0, bed()?.seed ?? 0), stage);
                    return lacks("farm-plant", plant)
                        ? span({ class: "growth__words" }, stage === RIPE ? "Ripe" : `${stage * 20}%`)
                        : Picture("growth__art", "farm-plant", plant);
                },
            })),
            picked: () => (isBare() ? null : (pressed.val ?? bed().stage)),
            onPick: pickStage,
            disabled: isBare,
        });
        // The six steps of the seed that stands there, when it's another one.
        const seed = van.derive(() => bed()?.seed ?? -1);
        van.derive(
            () =>
                void loadArt(
                    "farm-plant",
                    [0, 1, 2, 3, 4, 5].map((n) => plantName(Math.max(0, seed.val), n))
                )
        );

        // The crops are listed once the list first opens: there are hundreds.
        const listed = van.state(false);
        const pick = PickInPlace({
            name: `${called} crop`,
            look: "row",
            search: true,
            limit: Infinity,
            placeholder: "Search crops",
            label: () => cropName(bed()),
            opener: [
                () => (isBare() ? SoilPicture() : CropPicture(String(bed().crop), 44, 34)),
                RowTitles({ bonus: () => cropName(bed()), name: called }),
            ],
            options: () =>
                listed.val
                    ? crops.val.map((crop) => ({
                          id: String(crop.id),
                          label: crop.name,
                          group: farm.seeds[crop.seed].name,
                          art: () => CropPicture(String(crop.id), 28, 24),
                      }))
                    : [],
            picked: () => (isBare() ? "" : String(bed().crop)),
            onPick: (id) =>
                plant.run(() =>
                    change([p], (now) => {
                        const crop = cropOf(Number(id));
                        return crop.id === now.crop ? null : withCrop(now, crop, farm);
                    })
                ),
            disabled: () => !bed(),
            openerClass: "field-card__crop",
            panelClass: "field-card__crops",
        });
        pick.opener.addEventListener("click", () => {
            if (!listed.val) {
                listed.val = true;
                void loadArt(
                    "crop",
                    crops.val.map((crop) => String(crop.id))
                );
            }
            // The list opens at the crop that stands there.
            setTimeout(() => {
                const now = pick.panel.querySelector(".is-picked");
                const list = now?.parentElement;
                if (list)
                    list.scrollTop = now.offsetTop - list.offsetTop - list.clientHeight / 2 + now.offsetHeight / 2;
            });
        });

        return div(
            { class: "field-card__view", "data-change-label": called },
            pick.opener,
            div(
                { class: "field-card__growth", hidden: () => !bed() },
                steps,
                div(
                    { class: "field-card__state" },
                    span({ class: "field-card__grown" }, () => grownWords(bed())),
                    SaveState(plant)
                )
            ),
            div(
                { class: "field-card__rows" },
                div(
                    { hidden: () => !bed() },
                    namedRow(
                        `${called} · Overgrowth`,
                        EditableNumberRow({
                            valueState: times[p],
                            renderInfo: () => [
                                span({ class: "account-row__name" }, "Overgrowth"),
                                // Why it can't be changed yet.
                                span({ class: "field-card__when" }, () =>
                                    isBare() || bed().stage === RIPE ? "" : "once ripe"
                                ),
                            ],
                            normalize: (raw) =>
                                resolveNumberInput(raw, { formatted: true, min: 1, max: MOST_TIMES, strict: true }),
                            adjustInput: (raw, delta, now) =>
                                timesOf(overOf(resolveNumberInput(raw, { formatted: true, fallback: now })) + delta),
                            write: (next) => setTimes(p, next),
                            disabled: () => bed()?.stage !== RIPE,
                            dropWhenOff: true,
                            inputProps: {
                                formatter: timesText,
                                parser: largeParser,
                                "aria-label": `${called} overgrowth`,
                            },
                        })
                    )
                ),
                namedRow(
                    `${called} · Rank`,
                    SimpleNumberRow({
                        entry: {
                            name: "Rank",
                            path: `FarmRank[0][${p}]`,
                            formatted: false,
                            inputProps: { "aria-label": `${called} rank` },
                        },
                        valueState: ranks[p],
                    })
                ),
                namedRow(
                    `${called} · Rank EXP`,
                    SimpleNumberRow({
                        entry: {
                            name: "Rank EXP",
                            path: `FarmRank[1][${p}]`,
                            float: true,
                            inputProps: { "aria-label": `${called} rank EXP` },
                        },
                        valueState: exps[p],
                    })
                ),
                div(
                    { hidden: () => !bed() },
                    namedRow(
                        `${called} · Keep this crop`,
                        AccountRow({
                            info: span({ class: "account-row__name" }, "Keep this crop"),
                            controls: StateSwitch({
                                checked: () => Boolean(bed()?.keep),
                                words: ["", ""],
                                name: `${called} keeps this crop`,
                                ownStatus: true,
                                disabled: isBare,
                                onFlip: (on) => plant.run(() => change([p], () => withKeep(on)), "switch"),
                            }),
                        })
                    )
                )
            ),
            div(
                { class: "field-card__end", hidden: () => !bed() },
                ActionButton({
                    label: "Clear",
                    variant: "danger",
                    disabled: isBare,
                    onClick: (e) => {
                        e.preventDefault();
                        return plant.run(() => change([p], () => cleared()));
                    },
                })
            ),
            pick.panel
        );
    };

    const UpgradeCard = (n) => {
        const { name, bonus, max } = upgrades.val[n];
        const info = span({ class: "account-row__name" }, "Level");
        const inputProps = { "aria-label": `${name} level` };
        return div(
            { class: "field-card__view" },
            div({ class: "field-card__head" }, landRanks.of(String(n)), RowTitles({ bonus, name })),
            div(
                { class: "field-card__rows" },
                max === null
                    ? namedRow(
                          name,
                          SimpleNumberRow({
                              entry: { name: "Level", path: `${LEVELS}[${n}]`, formatted: false, inputProps },
                              valueState: levels[n],
                          })
                      )
                    : namedRow(
                          name,
                          ClampedLevelRow({
                              valueState: levels[n],
                              writePath: `${LEVELS}[${n}]`,
                              max,
                              integerMode: "round",
                              renderInfo: () => info,
                              inputProps,
                          })
                      )
            )
        );
    };

    // One card, over the tiles beside its own. Each plot's insides are made when it first opens and stay, so a save, its
    // Undo and a reason it failed are still there when it's opened again.
    // `row-detail`: its rows aren't lines of the list, so Set all takes a rank once, from its plot.
    const card = div({ class: "field-card row-detail", role: "group", hidden: () => !open.val });
    const views = new Map();
    const showCard = (key) => {
        if (!views.has(key)) {
            const [kind, n] = key.split(":");
            const view = kind === "plot" ? PlotCard(Number(n)) : UpgradeCard(Number(n));
            views.set(key, view);
            van.derive(() => (view.hidden = open.val !== key));
            card.append(view);
            const { failed } = tiles.get(key);
            new MutationObserver(() => {
                const wrong = view.querySelector(".is-save-failed, .save-state--error, .is-failed");
                failed.val = wrong ? notSaved(wrong.textContent || "failed") : "";
            }).observe(view, { subtree: true, attributes: true, attributeFilter: ["class"] });
        }
        card.setAttribute("aria-label", key.startsWith("plot") ? `Plot ${Number(key.slice(5)) + 1}` : "Land Rank");
    };
    const close = (back = false) => {
        const tile = tiles.get(open.val)?.node;
        // A number still being typed saves, as leaving its field does (Escape has put it back by now).
        if (card.contains(document.activeElement)) document.activeElement.blur();
        open.val = "";
        if (back) tile?.focus({ preventScroll: true });
    };

    // The narrowest the card gets to stand beside its plant.
    const LEAST_CARD = 228;
    const GAP = 8;
    /**
     * The card stands beside its plant, on the side with room, or under or over it. Where the list is too low for that
     * (a phone), it stands still in the window, from under the search bar down, and the plant comes up under it.
     */
    const place = () => {
        const tile = tiles.get(open.val)?.node;
        const scroller = scrollerOf(node);
        scroller?.removeAttribute("data-uncut");
        // Measured as it stands by itself, not as it was placed last.
        card.classList.remove("is-sheet");
        card.style.cssText = "";
        node.style.minHeight = node.style.paddingTop = "";
        if (!tile || !card.offsetHeight) return;
        const wrap = node.getBoundingClientRect();
        const view = shownPart(node, scroller);
        const box = tile.getBoundingClientRect();
        // A plant is wider than its place.
        const plant = tile.querySelector(".plot__plant")?.getBoundingClientRect() ?? box;
        // `still`: placed in the window, not in the field.
        const put = (x, y, still = false) => {
            card.classList.toggle("is-sheet", still);
            // The list's melting edge would cut it as well, though it stands in the window.
            scroller.toggleAttribute("data-uncut", still);
            card.style.left = `${Math.round(still ? x : x - wrap.left)}px`;
            card.style.top = `${Math.round(still ? y : y - wrap.top)}px`;
            // How far a failure's words may reach.
            card.style.setProperty("--card", `${card.offsetWidth}px`);
            if (still) card.style.maxHeight = `${Math.floor(window.innerHeight - y - GAP)}px`;
        };
        const page = Math.max(0, node.closest(".tab-pane, #pages-tab")?.getBoundingClientRect().top ?? 0) + GAP;

        const rooms = { right: wrap.right - plant.right - GAP, left: plant.left - GAP - wrap.left };
        const side = rooms.right >= card.offsetWidth || rooms.right >= rooms.left ? "right" : "left";
        // Land Rank's row holds Max too, so its card is never narrower.
        const beside = rooms[side] >= (open.val.startsWith("plot:") ? LEAST_CARD : card.offsetWidth);
        if (beside) card.style.width = `${Math.floor(Math.min(card.offsetWidth, rooms[side]))}px`;
        const [width, height] = [card.offsetWidth, card.offsetHeight];
        if (beside) {
            const x = side === "right" ? plant.right + GAP : plant.left - GAP - width;
            if (height + 2 * GAP > view.height)
                return put(x, Math.max(page, Math.min(box.top, window.innerHeight - GAP - height)), true);
            return put(x, Math.max(view.top + GAP, Math.min(box.top, view.bottom - GAP - height)));
        }
        if (box.height + height + 3 * GAP <= view.height) {
            const x = Math.max(wrap.left, Math.min(box.left + (box.width - width) / 2, wrap.right - width));
            if (box.top - view.top - 2 * GAP >= height) return put(x, box.top - GAP - height);
            put(x, box.bottom + GAP);
            // The list scrolls until the whole card shows.
            node.style.minHeight = `${Math.ceil(box.bottom + 2 * GAP + height - wrap.top)}px`;
            scroller.scrollTop += Math.max(0, box.bottom + 2 * GAP + height - view.bottom);
            return undefined;
        }
        card.style.width = `${wrap.width}px`;
        put(wrap.left, page, true);
        const under = card.getBoundingClientRect().bottom + GAP;
        // The list scrolls until the plant shows under the card. The first ones have nothing over them to scroll away: the
        // field starts that much lower while the card is open.
        const missing = Math.ceil(under - box.top - scroller.scrollTop);
        if (missing > 0) node.style.paddingTop = `${missing}px`;
        node.style.minHeight = `${Math.ceil(box.bottom - wrap.top + GAP)}px`;
        if (box.top < under) scroller.scrollTop += box.top + Math.max(0, missing) - under;
        else scroller.scrollTop += Math.max(0, box.bottom + GAP - view.bottom);
        return undefined;
    };

    // ---- The field ---------------------------------------------------------------------------------------------------

    // The field's size goes by the list's own width: nine to a line with Land Rank beside it while a plot keeps a
    // finger's width, then Land Rank under it, then six and four to a line (plot 1 first, as a list reads).
    const fit = van.state({ columns: 9, beside: true, pitch: 104 });
    const LEAST = 69;
    const RANKS_WIDE = 34 + 5 * 54;
    const fitTo = (width) => {
        const beside = Math.floor((width - RANKS_WIDE) / 9) >= LEAST;
        // A plant reaches an eighth of its place over the side, which the last ones have no neighbour's for.
        const pitchOf = (columns) => Math.floor(beside ? (width - RANKS_WIDE) / columns : width / (columns + 0.25));
        const columns = beside ? 9 : ([9, 6].find((n) => pitchOf(n) >= LEAST) ?? 4);
        fit.val = { columns, beside, pitch: Math.min(104, pitchOf(columns)) };
    };
    const node = div(
        {
            class: () =>
                joinClasses("field", fit.val.beside && "field--beside", fit.val.columns === 9 && "field--game"),
            style: () => `--columns: ${fit.val.columns}; --pitch: ${fit.val.pitch}px; --s: ${fit.val.pitch / 69.33}`,
        },
        div(
            { class: "field__plots", role: "group", "aria-label": "Plots" },
            ...Array.from({ length: PLOT_COUNT }, (_, p) => Plot(p))
        ),
        div(
            { class: "field__ranks", role: "group", "aria-label": "Land Rank" },
            h2({ class: "field__title" }, "Land Rank"),
            div({ class: "field__upgrades" }, ...Array.from({ length: UPGRADE_COUNT }, (_, n) => Upgrade(n)))
        ),
        card
    );
    moveTab(tiles.get("plot:0").node);

    // A scrollbar's room is always kept, so one that comes or goes changes no size.
    const SCROLLBAR = 10;
    new ResizeObserver(() => node.clientWidth && fitTo(widthOf(node) - SCROLLBAR)).observe(node);
    new ResizeObserver(place).observe(card);
    van.derive(() => {
        void fit.val;
        void open.val;
        requestAnimationFrame(place);
    });
    van.derive(() => {
        const hits = searchHits.val;
        requestAnimationFrame(() => {
            if (!hits) return;
            // Tab needs a tile the search shows.
            if (!hits.has(tabTile)) {
                const first = [...tiles.values()].find((tile) => hits.has(tile.node));
                if (first) moveTab(first.node);
            }
            // Typing in the search bar is done with the card; a change made in the card can move its plot out of the search.
            if (open.rawVal && !node.contains(document.activeElement)) close();
        });
    });
    // Escape closes the card (a list open in it first, by itself) and goes back to its plant; a press outside closes it.
    document.addEventListener("keydown", (e) => {
        if (e.key !== "Escape" || e.defaultPrevented || !open.val || !card.getClientRects().length) return;
        // The Cheats panel closes what's open in it by its own Escape.
        if (e.target?.closest?.(".system-cheats")) return;
        e.preventDefault();
        close(true);
    });
    document.addEventListener("pointerdown", (e) => {
        if (open.val && !card.contains(e.target) && !e.target.closest?.(".game-tile")) close();
    });

    // A crop that ripens, is harvested or changes in the game does so here too. Read outside the queue, and dropped when a
    // change or a load began meanwhile: theirs is newer.
    // ponytail: never cleared; the page stays for the session, and one out of view skips every tick.
    let watching = false;
    setInterval(async () => {
        if (watching || inTurn.busy() || !crops.val.length || document.hidden || !node.offsetParent) return;
        watching = true;
        const at = turns;
        try {
            const read = await readPlots();
            if (at !== turns) return;
            showPlots(read);
            void loadPictures();
        } catch {
            // The game is away for a moment: the next one reads it.
        } finally {
            watching = false;
        }
    }, WATCH_MS);

    const readUpgrades = async () => {
        const [names, bonuses, max] = await Promise.all([
            readCList("NinjaInfo[34]"),
            readCList("NinjaInfo[35]"),
            readComputed("farming", "LandRank5thColumnMaxLV", [0, 0]),
        ]);
        const next = Array.from({ length: UPGRADE_COUNT }, (_, n) => ({
            n,
            name: normalCase(toIndexedArray(names ?? [])[n] ?? `Upgrade ${n + 1}`),
            bonus: bonusText(toIndexedArray(bonuses ?? [])[n]),
            max: isFifthColumn(n) ? toInt(max, { min: 0 }) : null,
        }));
        if (JSON.stringify(next) === JSON.stringify(upgrades.val)) return;
        upgrades.val = next;
        // Their cards say the old max.
        for (const key of [...views.keys()].filter((each) => each.startsWith("up:"))) {
            if (open.val === key) open.val = "";
            views.get(key).remove();
            views.delete(key);
        }
    };

    // ---- With nothing pressed, on the right: the plots' ranks or Land Rank's levels for all, and Grow all. ----
    const ripening = useWriteStatus();
    const ALL = [
        { id: "rank", label: "Plots", field: "Rank", word: (n) => (n === 1 ? "plot" : "plots") },
        { id: "level", label: "Land Rank", field: "Level", word: (n) => (n === 1 ? "upgrade" : "upgrades") },
    ];
    const pickedAll = van.state("rank");
    const linesOf = (id) => setAllLines(node).filter((line) => line.column === id);
    // Where the search leaves none of the picked ones, the others.
    const allNow = () =>
        [...ALL]
            .sort((a, b) => (b.id === pickedAll.val) - (a.id === pickedAll.val))
            .find(({ id }) => linesOf(id).length) ?? ALL.find(({ id }) => id === pickedAll.val);
    const linesNow = () => linesOf(allNow().id);
    // The first three crops on the plots it is for, or upgrades.
    const signsOf = (id) => {
        if (id === "level") return upgrades.val.slice(0, 3).map(({ n }) => `land-rank:${n}`);
        const planted = beds.map((bed) => bed.val?.crop ?? null).filter((crop) => crop !== null);
        return [...new Set(planted)].slice(0, 3).map((crop) => `crop:${crop}`);
    };
    const signIn = (key, box) => (key ? pictureIn(key, box) : NOTHING);
    const doneNow = () => {
        if (allNow().id === "rank") return `${beds.filter((bed) => bed.val?.stage === RIPE).length} ready to harvest`;
        const capped = linesNow().filter(({ max }) => max !== null);
        return capped.length ? `${capped.filter(({ max, valueState }) => valueState.val >= max).length} at max` : "";
    };
    const rest = ({ press: side, activeId, hidden }) =>
        PressRest({
            press: side,
            activeId,
            hidden,
            things: linesNow,
            word: (n) => allNow().word(n),
            stack: () => signsOf(allNow().id),
            artOf: signIn,
            where: doneNow,
            className: "press-pair",
            tools: (ask) => [
                div(
                    { class: "press-jobs__row" },
                    PressChoices({
                        name: "Change all of",
                        className: "press-jobs is-words",
                        options: ALL.map(({ id, label }) => ({ id, label, art: null })),
                        picked: () => allNow().id,
                        onPick: (id) => (pickedAll.val = id),
                        disabled: (id) => !linesOf(id).length,
                    })
                ),
                span({ class: "press-values__label", "aria-hidden": "true" }, () => allNow().field),
                SetAllLevels({
                    press: side,
                    ask,
                    lines: linesNow,
                    word: (n) => allNow().word(n),
                    isLevel: () => allNow().id === "level",
                    disabled: () => !linesNow().length,
                }),
                ActionButton({
                    label: "Grow all",
                    className: "is-under",
                    buttonProps: { hidden: () => allNow().id !== "rank" },
                    status: ripening.status,
                    disabled: () => !beds.some((_, p) => growing(p)),
                    onClick: (e) => {
                        e.preventDefault();
                        // The plots the search shows, as Set all takes them.
                        const list = beds
                            .map((_, p) => p)
                            .filter((p) => growing(p) && shownBySearch(tiles.get(`plot:${p}`).node));
                        return ripening.run(() => growAll(list));
                    },
                }),
            ],
        });
    return {
        content: node,
        busy: inTurn.busy,
        rest,
        load: async () => {
            await takeTurn(async () => {
                const [seeds, farmRank, plots] = await Promise.all([
                    readSeeds(),
                    gga("FarmRank"),
                    readPlots(),
                    readUpgrades(),
                ]);
                farm.seeds = seeds;
                const next = cropsOf(seeds);
                if (JSON.stringify(next) !== JSON.stringify(crops.val)) crops.val = next;
                const [rank, exp, level] = toIndexedArray(farmRank ?? []).map((raw) => toIndexedArray(raw ?? []));
                ranks.forEach((state, p) => (state.val = toInt(rank?.[p], { min: 0 })));
                exps.forEach((state, p) => (state.val = toNum(exp?.[p], 0)));
                levels.forEach((state, n) => (state.val = toInt(level?.[n], { min: 0 })));
                showPlots(plots);
            });
            // Refresh asks again for pictures the game didn't answer for.
            pictured = "";
            await loadPictures();
        },
    };
};

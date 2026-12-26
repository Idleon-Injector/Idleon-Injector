/**
 * W2 - Bubbles Tab (Alchemy Bubbles)
 *
 * Levels: CauldronInfo[cauldron][bubble]. Each cauldron is a tab, its bubbles in the game's order.
 * Bubble definitions: cList.AlchemyDescription[cauldron][bubble]: [0] name, [9] the bonus in the game's words,
 * [10] 1 = big bubble (prisma blocked).
 *
 * Prisma format in OptionsListAccount[384]:
 *   "0"         -> no prisma bubbles
 *   "_0,"       -> orange bubble index 0 is prisma
 *   "_0,_1,a3," -> orange[0], orange[1], green[3] are prisma
 *
 * Every bubble is its picture, a prisma one in the game's glow; the pressed one's level and prisma are on the right, and
 * with none pressed the open cauldron's bubbles all at once.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { shownBySearch } from "../../../menu/pageSearch.js";
import { gga, readCList } from "../../../services/api.js";
import { art, loadArt } from "../../../services/gamePictures.js";
import { toIndexedArray } from "../../../utils/index.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { TabbedList } from "../../../components/views/account/tabShared.js";
import {
    ACCOUNT,
    bigBox,
    failedFlip,
    layersIn,
    notSaved,
    PressHead,
    PressSide,
    PressSwitch,
    PressTile,
    usePress,
} from "../../../components/views/account/components/PressPage.js";
import {
    BoxGrid,
    PressAllLine,
    PressField,
    PressFrame,
    PressRest,
    SetAllLevels,
    useFailures,
    useTiles,
} from "../../../components/views/account/components/PressParts.js";
import {
    bonusText,
    normalCase,
    oneAtATime,
    readLevelDefinitions,
    sortPrefixedNumericCodes,
    useWriteStatus,
    writeManyVerified,
    linesOf,
} from "../../../components/views/account/accountShared.js";

const { div, img, span } = van.tags;

const CAULDRONS = [
    { id: "orange", label: "Orange", index: 0, prismaKey: "_", pictures: "O" },
    { id: "green", label: "Green", index: 1, prismaKey: "a", pictures: "G" },
    { id: "purple", label: "Purple", index: 2, prismaKey: "b", pictures: "P" },
    { id: "yellow", label: "Yellow", index: 3, prismaKey: "c", pictures: "Y" },
];
// A bubble's picture by its cauldron's letter and its number (O12), a prisma one in its cauldron's glow (Glow0).
const SIZE = [70, 70];
const bubbleArt = ({ cauldron, index }, prisma, box) =>
    layersIn(
        [[`bubble:${cauldron.pictures}${index}`, 0, 0], ...(prisma ? [[`bubble:Glow${cauldron.index}`, 0, 0]] : [])],
        SIZE,
        box
    );
// A bubble's name and bonus; none for the game's empty places ("BUBBLE").
const bubbleTitles = (bubble) => {
    const name = normalCase(bubble[0] ?? "");
    return name && name !== "Bubble" ? [name, bonusText(bubble[9])] : null;
};
const PRISMA_PATH = "OptionsListAccount[384]";

function parsePrisma(str) {
    if (!str || str === "0") return new Set();

    return new Set(
        String(str)
            .split(",")
            .filter((s) => s.length > 1)
            .map((s) => {
                const key = s[0];
                const num = parseInt(s.slice(1), 10);
                return isNaN(num) ? null : key + String(num);
            })
            .filter(Boolean)
    );
}

const prismaCode = ({ cauldron, index }) => `${cauldron.prismaKey}${index}`;

function encodePrisma(set) {
    if (set.size === 0) return "0,";
    return [...set].sort(sortPrefixedNumericCodes).join(",") + ",";
}

const BOX = [72, 72];

const BubblesTab = () => {
    // Prisma flips save in turn (setPrisma); a reload waits for them.
    const prismaInTurn = oneAtATime();
    const { loading, error, run } = useAccountLoad({ label: "Bubbles", busy: prismaInTurn.busy });
    const prismaSet = van.state(new Set());
    const pictures = van.state(true);
    const press = usePress({ whose: ACCOUNT });
    const failures = useFailures(press);
    const tiles = useTiles(press);
    const activeTab = van.state(CAULDRONS[0].id);
    // Every bubble by its id ("orange-0"): its cauldron, number, name, bonus, level and last failed prisma flip.
    const bubbles = van.state([]);
    const isPrisma = (bubble) => prismaSet.val.has(prismaCode(bubble));

    // ---- Saving ----
    const readPrisma = async () => (prismaSet.val = parsePrisma(await gga(PRISMA_PATH)));
    // Every bubble's prisma lives in one string, so flips save one at a time, each from the string the game holds now: a
    // bubble made prisma in the game, or by a flip still saving, isn't written over, and the game refuses the write if the
    // string changed after the read. Either way the pictures then show what the game holds.
    const setPrisma = (codes, prisma) =>
        prismaInTurn(async () => {
            try {
                const read = await gga(PRISMA_PATH);
                const next = parsePrisma(read);
                codes.forEach((code) => (prisma ? next.add(code) : next.delete(code)));
                await writeManyVerified([{ path: PRISMA_PATH, value: encodePrisma(next), expect: read }]);
                prismaSet.val = next;
            } finally {
                await readPrisma().catch(() => {});
            }
        });

    // ---- The tiles ----
    const bubbleTile = (bubble) =>
        PressTile({
            press,
            id: bubble.id,
            name: bubble.name,
            note: () =>
                span(
                    bubble.level.val.toLocaleString("en-US"),
                    isPrisma(bubble) ? span({ class: pictures.val ? "sr-only" : "" }, " · Prisma") : null
                ),
            art: () => bubbleArt(bubble, isPrisma(bubble), BOX),
            search: bubble.bonus,
            failed: () => failures.on(bubble.id) || notSaved(failedFlip(bubble.flip, isPrisma(bubble))),
            bare: () => bubble.level.val === 0,
        });
    const grids = CAULDRONS.map(() => BoxGrid({ box: BOX }));

    // ---- A pressed one ----
    const detail = (id) => {
        const bubble = bubbles.val.find((each) => each.id === id);
        const { run: runFlip } = useWriteStatus();
        return div(
            { class: "press-lines" },
            PressHead({
                art: img({ alt: "", src: () => bubbleArt(bubble, isPrisma(bubble), bigBox(press)) }),
                name: bubble.name,
                lines: [bubble.bonus].filter(Boolean),
            }),
            PressField({
                thing: bubble.name,
                label: "Level",
                valueState: bubble.level,
                max: Infinity,
                writePath: bubble.path,
                failure: failures.of(id),
            }),
            PressSwitch({
                label: "Prisma",
                thing: bubble.name,
                note: () => (bubble.isBig ? "A big bubble can't be prisma." : "Raises what the bubble gives."),
                checked: () => isPrisma(bubble),
                failed: bubble.flip,
                disabled: () => bubble.isBig,
                onFlip: (on) => runFlip(() => setPrisma([prismaCode(bubble)], on)),
            })
        );
    };

    // ---- Nothing pressed: the open cauldron's bubbles, or the ones the top bar's search shows ----
    // The tools share one status, so a bulk write runs alone.
    const bulk = useWriteStatus();
    const cauldronNow = () => CAULDRONS.find(({ id }) => id === activeTab.val);
    const shown = () =>
        bubbles.val.filter(
            ({ id, cauldron }) => cauldron === cauldronNow() && shownBySearch(press.tiles.get(id)?.node)
        );
    const bubbleWord = (n) => `${cauldronNow().id} bubble${n === 1 ? "" : "s"}`;
    const canBePrisma = () => shown().filter(({ isBig }) => !isBig);
    const prismaOnes = () => canBePrisma().filter(isPrisma);

    // Every prisma lives in one string: the tab's bubbles go in (or out) in one write, in turn with the switches.
    const prismaAll = (all, on) =>
        bulk.run(async () => {
            await setPrisma(all.map(prismaCode), on);
            for (const { flip } of all) flip.val = null;
        });
    const rest = PressRest({
        press,
        things: shown,
        word: bubbleWord,
        artOf: (bubble, box) => bubbleArt(bubble, isPrisma(bubble), box),
        where: () => `${prismaOnes().length} prisma`,
        activeId: activeTab,
        busy: () => bulk.status.val === "loading",
        fieldWord: "Level",
        tools: (ask) => {
            // Taking prisma away asks first; once none is left to take, it does nothing.
            const askUnprisma = () => {
                const named = prismaOnes();
                const n = named.length;
                if (!n) return;
                ask({
                    question: `Unprisma ${n} ${bubbleWord(n)}?`,
                    confirmLabel: n === 1 ? "Unprisma it" : "Unprisma them",
                    from: unprismaAll,
                    lowers: () => prismaOnes().map(({ id }) => id),
                    again: askUnprisma,
                    onConfirm: () => prismaAll(named, false),
                });
            };
            const unprismaAll = ActionButton({
                label: "Unprisma all",
                status: bulk.status,
                variant: "danger",
                disabled: () => !prismaOnes().length,
                onClick: (e) => {
                    e.preventDefault();
                    askUnprisma();
                },
            });
            return [
                // Bubbles have no max, so a level for all asks only before it lowers.
                SetAllLevels({
                    press,
                    ask,
                    bulk,
                    lines: () => shown().map(({ line }) => line),
                    word: bubbleWord,
                    disabled: () => !shown().length,
                    onDone: (result, all) => {
                        if (result?.ok) for (const { bubble } of all) failures.of(bubble.id).val = "";
                    },
                }),
                div(
                    { class: "press-buttons" },
                    ActionButton({
                        label: "Prisma all",
                        status: bulk.status,
                        disabled: () => prismaOnes().length === canBePrisma().length,
                        onClick: (e) => {
                            e.preventDefault();
                            return prismaAll(canBePrisma(), true);
                        },
                    }),
                    unprismaAll
                ),
            ];
        },
    });

    // ---- Reading ----
    const load = () =>
        run(async () => {
            const [rawPrisma, read] = await Promise.all([
                gga(PRISMA_PATH),
                readLevelDefinitions({
                    levelsPath: "CauldronInfo",
                    definitionsPath: "AlchemyDescription",
                    mapEntry: ({ definition, rawLevel, index }) => {
                        const cauldron = CAULDRONS[index];
                        if (!cauldron) return null;
                        const levels = toIndexedArray(rawLevel ?? []);
                        return definition.map((entry, at) => {
                            const fields = toIndexedArray(entry ?? []);
                            const [name, bonus] = bubbleTitles(fields) ?? [""];
                            return {
                                id: `${cauldron.id}-${at}`,
                                cauldron,
                                index: at,
                                name,
                                bonus,
                                isBig: Number(fields[10] ?? 0) === 1,
                                now: Number(levels[at] ?? 0),
                            };
                        });
                    },
                }),
            ]);
            const all = read.flat().filter((bubble) => bubble?.name);
            prismaSet.val = parsePrisma(rawPrisma);
            const known = new Map(bubbles.val.map((bubble) => [bubble.id, bubble]));
            for (const { id, now } of all) if (known.has(id)) known.get(id).level.val = now;
            await loadArt("bubble", [
                ...all.map(({ cauldron, index }) => `${cauldron.pictures}${index}`),
                ...CAULDRONS.map(({ index }) => `Glow${index}`),
            ]);
            pictures.val = all.some(({ cauldron, index }) => art.get(`bubble:${cauldron.pictures}${index}`));
            tiles({
                key: all.map(({ id, name, bonus, isBig }) => [id, name, bonus, isBig]),
                side,
                ids: all.map(({ id }) => id),
                make: () => {
                    const made = all.map(({ now, ...each }) => {
                        const bubble = {
                            ...each,
                            path: `CauldronInfo[${each.cauldron.index}][${each.index}]`,
                            level: known.get(each.id)?.level ?? van.state(now),
                            flip: van.state(null),
                        };
                        // One line each and kept, so a question can tell whether its bubbles changed while it was open.
                        bubble.line = { bubble, valueState: bubble.level, max: null, path: bubble.path };
                        return bubble;
                    });
                    CAULDRONS.forEach((cauldron, i) =>
                        grids[i].replaceChildren(...made.filter((each) => each.cauldron === cauldron).map(bubbleTile))
                    );
                    bubbles.val = made;
                },
            });
        });
    // Only the player's own Refresh takes back what failed: a refused undo reads the page too, and its reason stays.
    const refresh = () => {
        failures.clear();
        rest.clear();
        for (const { flip } of bubbles.val) flip.val = null;
        return load();
    };

    const list = TabbedList({
        name: "Bubbles",
        page: "w2.bubbles",
        activeId: activeTab,
        onTab: press.close,
        tabs: CAULDRONS.map(({ id, label }, i) => ({
            id,
            label,
            content: [
                PressAllLine(press, () => `Change all ${shown().length} ${bubbleWord(shown().length)}`),
                grids[i],
            ],
        })),
    });
    const side = PressSide({ press, list, name: "Bubble", rest, detail });
    load();

    return PressFrame({
        title: "Bubbles",
        automation: { page: "automation.alchemy" },
        description: "Bubble levels and prisma bubbles in all four cauldrons.",
        reads: "bubbles",
        load: refresh,
        busy: () => bulk.status.val === "loading",
        state: { loading, error },
        pictures,
        className: "bubbles-page",
        list,
        side,
    });
};

// Its lines, for the menu's search.
const lines = async () => {
    const cauldrons = toIndexedArray((await readCList("AlchemyDescription")) ?? []);
    return CAULDRONS.flatMap(({ index }) => linesOf(cauldrons[index], bubbleTitles));
};

export default definePage({
    id: "w2.bubbles",
    world: 2,
    system: "Alchemy",
    tab: "Bubbles",
    description: "Bubble levels and prisma bubbles in all four cauldrons.",
    keywords: ["Alchemy", "Brewing", "Prisma", "Orange", "Green", "Purple", "Yellow"],
    lines,
    component: BubblesTab,
});

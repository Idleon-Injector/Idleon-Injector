/**
 * W2 - Sigils Tab (Alchemy)
 *
 * Data paths (within CauldronP2W[4]):
 *   [4][2*i + 1] -> tier for sigil i (-1=Locked .. 4=Eclectic)
 *   [4][2*i]     -> EXP for sigil i (not displayed; tier-only UI)
 *
 * Sigil names come from cList.SigilDesc[i][0], their bonus in the game's words from [6] ("Boosts_base_STR_by_+{").
 *
 * Every sigil is its picture in its tier's colour, a locked one dimmed; the pressed one's tiers are on the right, and with
 * none pressed a tier for all of them.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { shownBySearch } from "../../../menu/pageSearch.js";
import { gga, readCList } from "../../../services/api.js";
import { art, loadArt, NOTHING } from "../../../services/gamePictures.js";
import { AllToTool } from "../../../components/views/account/BulkActionBar.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import {
    ACCOUNT,
    bigBox,
    pictureIn,
    PressHead,
    PressSide,
    PressTile,
    stackBox,
    usePress,
} from "../../../components/views/account/components/PressPage.js";
import {
    BoxGrid,
    PressAllLine,
    PressFrame,
    PressList,
    PressPick,
    PressRest,
    useFailures,
    useTiles,
} from "../../../components/views/account/components/PressParts.js";
import {
    bonusText,
    joinClasses,
    normalCase,
    readLevelDefinitions,
    runBulkSet,
    toNum,
    useWriteStatus,
    writeVerified,
    linesOf,
} from "../../../components/views/account/accountShared.js";

const { div, img } = van.tags;

// `turn`: how far the game turns its blue picture for the tier (createHueFilter 202, 150, 80 and 260, game 146).
const TIERS = [
    { value: -1, label: "Locked", turn: 0 },
    { value: 0, label: "Unlocked", turn: 0 },
    { value: 1, label: "Boosted", turn: 202 },
    { value: 2, label: "Ionized", turn: 150 },
    { value: 3, label: "Ethereal", turn: 80 },
    { value: 4, label: "Eclectic", turn: 260 },
];
const tierOf = (value) => TIERS.find((tier) => tier.value === value) ?? TIERS[0];
const BOX = [72, 72];
const CHOICE = [54, 54];
const sigilWord = (n) => `sigil${n === 1 ? "" : "s"}`;

/** A sigil in a tier's colour; `box` and `tier` may be functions. */
const SigilPicture = ({ key, tier, box, ...props }) => {
    const now = (value) => (typeof value === "function" ? value() : value);
    return img({
        ...props,
        class: joinClasses("sigil-picture", props.class),
        alt: "",
        src: () => (now(key) ? pictureIn(now(key), now(box)) : NOTHING),
        style: () => `--tier-turn: ${tierOf(now(tier)).turn}deg`,
    });
};
// What stands for a tier in a pick: the sigil in its colour, the game's lock for a locked one.
const tierPicture = (index, { value }, props = {}) =>
    SigilPicture({
        ...props,
        key: () => (value < 0 ? "page:aSigLOCK" : index() === undefined ? "" : `sigil:${index()}`),
        tier: value,
        box: CHOICE,
    });

const SigilTab = () => {
    const { loading, error, run } = useAccountLoad({ label: "Sigils" });
    // Each sigil the game lists: its place, name, bonus and tier.
    const sigils = van.state([]);
    const pictures = van.state(true);
    const press = usePress({ whose: ACCOUNT });
    const failures = useFailures(press);
    const tiles = useTiles(press);
    const shown = () => sigils.val.filter(({ id }) => shownBySearch(press.tiles.get(id)?.node));

    const save = async (sigil, tier) => {
        try {
            await writeVerified(sigil.path, tier);
            sigil.tier.val = tier;
        } catch (caught) {
            // The picture shows the tier the game holds, so the same pick can be tried again.
            sigil.tier.val = toNum(await gga(sigil.path).catch(() => sigil.tier.val), -1);
            throw caught;
        }
    };

    // ---- The tiles ----
    const tile = (sigil) =>
        PressTile({
            press,
            id: sigil.id,
            name: sigil.name,
            note: () => tierOf(sigil.tier.val).label,
            picture: `sigil:${sigil.index}`,
            drawn: SigilPicture({ key: `sigil:${sigil.index}`, tier: () => sigil.tier.val, box: BOX }),
            search: sigil.bonus,
            failed: () => failures.on(sigil.id),
            bare: () => sigil.tier.val < 0,
        });
    const grid = BoxGrid({ box: BOX });
    const list = PressList({
        line: PressAllLine(press, () => `Change all ${shown().length} ${sigilWord(shown().length)}`),
        body: grid,
    });

    // ---- A pressed one ----
    const detail = (id) => {
        const sigil = sigils.val.find((each) => each.id === id);
        return div(
            { class: "press-lines" },
            PressHead({
                art: SigilPicture({
                    key: `sigil:${sigil.index}`,
                    tier: () => sigil.tier.val,
                    box: () => bigBox(press),
                }),
                name: sigil.name,
                lines: [sigil.bonus].filter(Boolean),
            }),
            PressPick({
                thing: sigil.name,
                label: "Tier",
                className: "sigil-tiers",
                box: CHOICE,
                options: TIERS.map((tier) => ({
                    id: tier.value,
                    label: tier.label,
                    art: tierPicture(() => sigil.index, tier),
                })),
                picked: () => sigil.tier.val,
                save: (tier) => save(sigil, tier),
                failure: failures.of(id),
            })
        );
    };

    // ---- Nothing pressed: a tier for all of them, or for the ones the top bar's search shows; lowering asks first ----
    const bulk = useWriteStatus();
    const stack = [2, 1, 0].map((i) =>
        SigilPicture({
            hidden: () => !shown()[i],
            key: () => (shown()[i] ? `sigil:${shown()[i].index}` : ""),
            tier: () => shown()[i]?.tier.val ?? 0,
            box: () => stackBox(press),
        })
    );
    const rest = PressRest({
        press,
        things: shown,
        word: sigilWord,
        drawn: stack,
        where: () => `${shown().filter(({ tier }) => tier.val >= 0).length} unlocked`,
        busy: () => bulk.status.val === "loading",
        className: "sigils-all",
        tools: (ask) => [
            AllToTool({
                ask,
                bulk,
                ordered: true,
                steps: TIERS.map((tier) => ({
                    value: tier.value,
                    label: tier.label,
                    verb: tier.value < 0 ? "Lock" : undefined,
                    art: tierPicture(() => shown()[0]?.index, tier, { class: "press-choice__art" }),
                })),
                word: sigilWord,
                lines: shown,
                pickedOf: ({ tier }) => tier.val,
                write: async (all, tier) => {
                    await runBulkSet({
                        entries: all,
                        getTargetValue: () => tier,
                        getValueState: (sigil) => sigil.tier,
                        getPath: ({ path }) => path,
                    });
                    for (const { id } of all) failures.of(id).val = "";
                },
            }),
        ],
    });
    const side = PressSide({ press, list, name: "Sigil", rest, detail });

    // ---- Reading ----
    const load = () =>
        run(async () => {
            const all = await readLevelDefinitions({
                levelsPath: "CauldronP2W",
                definitionsPath: "SigilDesc",
                selectLevels: (_, levels) => levels[4],
                mapEntry: ({ definition, levels, index }) => ({
                    id: String(index),
                    index,
                    name: normalCase(definition[0] ?? `Sigil ${index}`),
                    bonus: bonusText(definition[6]),
                    now: toNum(levels[2 * index + 1], -1),
                }),
            });
            const known = new Map(sigils.val.map((sigil) => [sigil.id, sigil]));
            for (const { id, now } of all) if (known.has(id)) known.get(id).tier.val = now;
            await Promise.all([
                loadArt(
                    "sigil",
                    all.map(({ id }) => id)
                ),
                loadArt("page", ["aSigLOCK"]),
            ]);
            pictures.val = all.some(({ id }) => art.get(`sigil:${id}`));
            tiles({
                key: all.map(({ id, name, bonus }) => [id, name, bonus]),
                side,
                ids: all.map(({ id }) => id),
                make: () => {
                    sigils.val = all.map(({ now, ...each }) => ({
                        ...each,
                        path: `CauldronP2W[4][${2 * each.index + 1}]`,
                        tier: known.get(each.id)?.tier ?? van.state(now),
                    }));
                    grid.replaceChildren(...sigils.val.map(tile));
                },
            });
        });
    // Only the player's own Refresh takes back what failed: a refused undo reads the page too, and its reason stays.
    const refresh = () => {
        failures.clear();
        rest.clear();
        return load();
    };
    load();

    return PressFrame({
        title: "Sigils",
        description: "Each sigil's tier, from locked to eclectic.",
        reads: "sigils",
        load: refresh,
        busy: () => bulk.status.val === "loading",
        state: { loading, error },
        pictures,
        className: "sigils-page",
        list,
        side,
    });
};

// Its lines, for the menu's search.
const lines = async () => linesOf(await readCList("SigilDesc"), (sigil) => [normalCase(sigil[0]), bonusText(sigil[6])]);

export default definePage({
    id: "w2.sigils",
    world: 2,
    system: "Alchemy",
    tab: "Sigils",
    description: "Each sigil's tier, from locked to eclectic.",
    keywords: ["Alchemy", "Unlocked", "Boosted", "Ionized", "Ethereal", "Eclectic"],
    lines,
    component: SigilTab,
});

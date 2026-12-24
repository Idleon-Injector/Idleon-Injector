/**
 * W1 - Statues Tab
 *
 * Data sources:
 *   cList.StatueInfo[i]  -> [name, bonusDesc, ...]
 *   gga.StatueLevels[i]  -> [level, deposited]
 *   gga.StatueG[i]       -> tier: 0=Stone, 1=Gold, 2=Onyx, 3=Zenith
 *   gga.RoyalG[22][i]   -> Statue Flair level: 0..4
 *
 * Every statue is its picture in its tier, with its level (PressPage). The pressed one's tier, level, deposit and Flair
 * are on the right, each saved by itself; with none pressed the same place changes all of them.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { isSearching, shownBySearch } from "../../../menu/pageSearch.js";
import { deleteGga, gga, readCList } from "../../../services/api.js";
import { art, loadArt, NOTHING } from "../../../services/gamePictures.js";
import { toIndexedArray } from "../../../utils/index.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import {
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
    PressField,
    PressFrame,
    PressList,
    PressPick,
    PressRest,
    SetAllLevels,
    useFailures,
    useTiles,
} from "../../../components/views/account/components/PressParts.js";
import { AllToTool } from "../../../components/views/account/BulkActionBar.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import {
    NO_CHARACTER,
    cleanName,
    linesOf,
    readCharacterInPlay,
    runBulkSet,
    toInt,
    useWriteStatus,
    writeVerified,
} from "../../../components/views/account/accountShared.js";

const { div, img } = van.tags;

const TIERS = [
    { value: 0, label: "Stone" },
    { value: 1, label: "Gold" },
    { value: 2, label: "Onyx" },
    { value: 3, label: "Zenith" },
];
// A statue's picture in its tier: its tier's letter and its place, from 1 (StatueG4), 41 x 50 px each.
const TIER_PICTURES = ["", "G", "O", "Z"];
const pictureOf = (index, tier) => `${TIER_PICTURES[tier]}${index + 1}`;
const CHOICE = [62, 75];
const FLAIR_MAX_LEVEL = 4;
const FLAIR_UNLOCK_PATH = "RoyalG[2][78]";

// The game writes statue names and bonuses in capitals (THICC_SKIN, %@MOVE_SPEED); the page shows them in normal case
// ("Thicc Skin"), keeping EXP in capitals as the game writes it everywhere else.
const normalCase = (text) =>
    text
        .toLowerCase()
        .replace(/(^|\s)\S/g, (start) => start.toUpperCase())
        .replace(/\bExp\b/g, "EXP");
const statueName = (raw) => normalCase(cleanName(raw));

// A statue's bonus in the game's words: "%@MOVE_SPEED" -> "Move Speed %", "@BASE_DAMAGE" -> "Base Damage". The number
// is the game's (levels, tiers and more), so only the words show.
const statueBonus = (pattern = "") => {
    const words = normalCase(pattern.replace(/[%@]/g, "").replace(/_/g, " ").trim());
    return words && pattern.startsWith("%") ? `${words} %` : words;
};

const statueValues = (levels, tier, flair) => ({
    level: toInt(levels?.[0]),
    deposited: toInt(levels?.[1]),
    tier: Math.min(TIERS.length - 1, toInt(tier, { min: 0 })),
    flair: toInt(flair, { min: 0 }),
});

// Where each of a statue's values is. The levels and deposits are the character in play's own.
const PATHS = {
    level: (index) => `StatueLevels[${index}][0]`,
    deposited: (index) => `StatueLevels[${index}][1]`,
    tier: (index) => `StatueG[${index}]`,
    flair: (index) => `RoyalG[22][${index}]`,
};
const KEYS = Object.keys(PATHS);
const statueWord = (n) => `statue${n === 1 ? "" : "s"}`;

const StatuesTab = () => {
    const { loading, error, run } = useAccountLoad({ label: "Statues" });
    // The character the page read: its saves go to it only while it is in play, and none go before a read.
    const character = van.state(null);
    const getCharacter = () => {
        if (character.val === null) throw new Error(NO_CHARACTER);
        return character.val;
    };
    const flairUnlocked = van.state(false);
    const flairFailed = van.state(null);
    // Each statue the game lists: its place, name, bonus and a state for each of its values.
    const statues = van.state([]);
    const pictures = van.state(true);
    const press = usePress({ whose: () => character.val });
    const failures = useFailures(press);
    const tiles = useTiles(press);
    const shown = () => statues.val.filter(({ id }) => shownBySearch(press.tiles.get(id)?.node));

    // ---- Saving: only the value that was changed, so what the game gained since the page read it (deposits, a tier)
    // stays; the statue then shows what the game holds. ----
    const readNow = async (statue) => {
        const { index } = statue;
        const [levels, tier, flair] = await Promise.all(
            [`StatueLevels[${index}]`, PATHS.tier(index), PATHS.flair(index)].map((path) => gga(path))
        );
        await readCharacterInPlay(getCharacter());
        const now = statueValues(levels, tier, flair);
        for (const key of KEYS) statue[key].val = now[key];
        return now;
    };
    const save = async (statue, key, value) => {
        const owner = getCharacter();
        try {
            await writeVerified(PATHS[key](statue.index), value, { character: owner });
        } catch (caught) {
            // Another one's values (a save refused because the character changed) stay out of this statue.
            await readCharacterInPlay(owner)
                .then(() => readNow(statue))
                .catch(() => {});
            throw caught;
        }
        const now = await readNow(statue).catch(() => null);
        return now ? now[key] : value;
    };

    // ---- The tiles ----
    const box = () => (press.narrow.val || press.sheet.val ? CHOICE : [82, 100]);
    const tile = (statue) =>
        PressTile({
            press,
            id: statue.id,
            name: statue.name,
            note: () => statue.level.val.toLocaleString("en-US"),
            art: () => pictureIn(`statue:${pictureOf(statue.index, statue.tier.val)}`, box()),
            search: statue.bonus,
            failed: () => failures.on(statue.id),
            bare: () => statue.level.val === 0,
        });
    const grid = BoxGrid({ box });
    const list = PressList({ line: PressAllLine(press, () => `Change all ${shown().length} statues`), body: grid });

    // ---- A pressed statue ----
    const tierArt = (index, tier) =>
        img({ alt: "", class: "statue-tier", src: () => pictureIn(`statue:${pictureOf(index, tier)}`, CHOICE) });
    const detail = (id) => {
        const statue = statues.val.find((each) => each.id === id);
        const { index, name, bonus } = statue;
        const field = (key, label) => ({
            thing: name,
            label,
            valueState: statue[key],
            write: (value) => save(statue, key, value),
            failure: failures.of(id, key),
        });
        return div(
            { class: "press-lines" },
            PressHead({
                art: BigPicture(press, () => `statue:${pictureOf(index, statue.tier.val)}`),
                name,
                lines: [bonus],
            }),
            PressPick({
                thing: name,
                label: "Tier",
                box: CHOICE,
                options: TIERS.map(({ value, label }) => ({ id: value, label, art: tierArt(index, value) })),
                picked: () => statue.tier.val,
                save: (tier) => save(statue, "tier", tier),
                failure: failures.of(id, "tier"),
            }),
            PressField({ ...field("level", "Level"), max: Infinity, integerMode: "trunc" }),
            PressAmount(field("deposited", "Deposited")),
            PressField({ ...field("flair", "Flair"), max: FLAIR_MAX_LEVEL, integerMode: "trunc" })
        );
    };

    // ---- Nothing pressed: all of them, or the ones the top bar's search shows. One status, so a bulk write runs alone;
    // lowering asks first, for the character it was asked about. ----
    const bulk = useWriteStatus();
    const writeAll = async (key, plan) => {
        await runBulkSet({
            character: getCharacter(),
            shownCharacter: () => character.val,
            entries: plan,
            getTargetValue: ({ value }) => value,
            getValueState: ({ statue }) => statue[key],
            getPath: ({ statue }) => PATHS[key](statue.index),
        });
        for (const { statue } of plan) failures.of(statue.id, key).val = "";
    };
    const allTo = (key, all, value) =>
        writeAll(
            key,
            all.map((statue) => ({ statue, value }))
        );
    const every = PressRest({
        press,
        things: shown,
        word: statueWord,
        picture: ({ index, tier }) => `statue:${pictureOf(index, tier.val)}`,
        busy: () => bulk.status.val === "loading",
        fieldWord: "Level",
        className: "statues-all",
        tools: (ask) => [
            AllToTool({
                ask,
                bulk,
                ordered: true,
                steps: TIERS.map(({ value, label }) => ({
                    value,
                    label,
                    art: img({
                        class: "press-choice__art",
                        alt: "",
                        src: () =>
                            shown().length
                                ? pictureIn(`statue:${pictureOf(shown()[0].index, value)}`, CHOICE)
                                : NOTHING,
                    }),
                })),
                word: statueWord,
                lines: shown,
                pickedOf: ({ tier }) => tier.val,
                write: (all, tier) => allTo("tier", all, tier),
            }),
            // Statue levels have no max, so Set all asks only before it lowers.
            SetAllLevels({
                press,
                ask,
                bulk,
                lines: shown,
                word: statueWord,
                stateOf: ({ level }) => level,
                maxOf: () => null,
                disabled: () => !shown().length,
                write: (plan) =>
                    writeAll(
                        "level",
                        plan.map(({ line, value }) => ({ statue: line, value }))
                    ),
            }),
            div(
                { class: "press-buttons" },
                ActionButton({
                    label: "Max Flair",
                    status: bulk.status,
                    disabled: () => shown().every(({ flair }) => flair.val === FLAIR_MAX_LEVEL),
                    onClick: (e) => {
                        e.preventDefault();
                        const all = shown();
                        return bulk.run(() => allTo("flair", all, FLAIR_MAX_LEVEL));
                    },
                })
            ),
        ],
    });
    // Statue Flair is unlocked in the game by one value; off keeps the saved Flair levels and their bonuses.
    const flairSwitch = PressSwitch({
        label: "Statue Flair",
        thing: "Statues",
        note: () => (flairUnlocked.val ? "Unlocked in the game." : "On unlocks it. The levels stay either way."),
        checked: () => flairUnlocked.val,
        failed: flairFailed,
        disabled: () => loading.val,
        onFlip: async (on) => {
            await writeVerified(FLAIR_UNLOCK_PATH, on ? 1 : 0);
            flairUnlocked.val = on;
            await deleteGga("DNSM.h.rArmoryTotLV");
            return { ok: true };
        },
    });
    const rest = div(every, div({ class: "statues-flair", hidden: () => isSearching() }, flairSwitch));
    const side = PressSide({ press, list, name: "Statue", rest, detail });

    // ---- Reading ----
    const load = () =>
        run(async () => {
            const loadedCharacter = await readCharacterInPlay();
            const [rawInfo, ...raw] = await Promise.all([
                readCList("StatueInfo"),
                gga("StatueLevels"),
                gga("StatueG"),
                gga("RoyalG[22]"),
                gga(FLAIR_UNLOCK_PATH),
            ]);
            const [levels, tiers, flair] = raw.slice(0, 3).map(toIndexedArray);
            const known = new Map(statues.val.map((statue) => [statue.index, statue]));
            const all = toIndexedArray(rawInfo)
                .map((entry, index) => ({ index, rawName: String(entry?.[0] ?? "").trim(), bonus: entry?.[1] }))
                .filter(({ rawName }) => rawName)
                .map(({ index, rawName, bonus }) => ({
                    index,
                    id: String(index),
                    name: statueName(rawName),
                    bonus: statueBonus(bonus),
                    now: statueValues(levels[index], tiers[index], flair[index]),
                }));
            // Each statue in its tier first; the other tiers follow, so a picked tier shows at once.
            await loadArt(
                "statue",
                all.map(({ index, now }) => pictureOf(index, now.tier))
            );
            void loadArt(
                "statue",
                TIERS.flatMap(({ value }) => all.map(({ index }) => pictureOf(index, value)))
            );
            // Still the same character once the reads are in, so an edit saves for the one whose values it shows.
            await readCharacterInPlay(loadedCharacter);
            pictures.val = all.some(({ index, now }) => art.get(`statue:${pictureOf(index, now.tier)}`));
            flairUnlocked.val = Number(raw[3]) >= 1;
            character.val = loadedCharacter;
            for (const { index, now } of all)
                if (known.has(index)) for (const key of KEYS) known.get(index)[key].val = now[key];
            tiles({
                key: all.map(({ index, name, bonus }) => [index, name, bonus]),
                side,
                ids: all.map(({ id }) => id),
                make: () => {
                    statues.val = all.map(
                        ({ now, ...statue }) =>
                            known.get(statue.index) ??
                            Object.assign(statue, Object.fromEntries(KEYS.map((key) => [key, van.state(now[key])])))
                    );
                    grid.replaceChildren(...statues.val.map(tile));
                },
            });
        });
    // Only the player's own Refresh takes back what failed: a refused undo reads the page too, and its reason stays.
    const refresh = () => {
        failures.clear();
        every.clear();
        flairFailed.val = null;
        return load();
    };
    load();

    return PressFrame({
        title: "Statues",
        description: "Levels, deposits, tiers and Flair. A tier set here gives its full bonus, no tools needed.",
        reads: "the statues",
        load: refresh,
        busy: () => bulk.status.val === "loading",
        state: { loading, error },
        pictures,
        className: "statues-page",
        list,
        side,
    });
};

// Its lines, for the menu's search.
const lines = async () =>
    linesOf(await readCList("StatueInfo"), ([name, bonus]) => [statueName(name), statueBonus(bonus)]);

export default definePage({
    id: "w1.statues",
    world: 1,
    system: "Statues",
    description: "Statue levels, deposits, tiers and Statue Flair.",
    keywords: ["Statue Flair", "Tiers"],
    lines,
    component: StatuesTab,
});

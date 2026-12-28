/**
 * World 2 › Weekly Bosses: the trophies, the main bar's skins and who wears which.
 *
 *   OptionsListAccount[188] -> trophies
 *   OptionsListAccount[189] -> the furthest stage beaten this week, up to 5
 *   WeeklySHOP[0][n]        -> skin n: name, price in trophies, ..., words
 *   WeeklyBoss.h.UI_<l>     -> 1 once skin n is unlocked; l is Number2Letter[n + 1]
 *   WeeklyBoss.h.set<c>     -> the skin character c wears: n + 1, 0 the game's own bar
 *
 * Every skin is a piece of the bar itself, a locked one dimmed. The pressed one is unlocked on the right, and put on the
 * characters there; with none pressed, Unlock all and Lock all.
 */
import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { shownBySearch } from "../../../menu/pageSearch.js";
import { gga, readCList } from "../../../services/api.js";
import { art, loadArt } from "../../../services/gamePictures.js";
import { toIndexedArray } from "../../../utils/index.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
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
    stackBox,
    usePress,
} from "../../../components/views/account/components/PressPage.js";
import {
    BigPicture,
    BoxGrid,
    PressAllLine,
    PressFrame,
    PressAmount,
    PressList,
    PressRest,
    useFailures,
    useTiles,
} from "../../../components/views/account/components/PressParts.js";
import { PressFaces, readPeople } from "../../../components/views/account/components/PressFaces.js";
import {
    cleanName,
    linesOf,
    oneAtATime,
    runBulkSet,
    unwrapH,
    useWriteStatus,
    writeVerified,
} from "../../../components/views/account/accountShared.js";

const { div, img, span } = van.tags;

const TROPHIES = "trophies";
/** The game's own bar, which every character can wear. */
const PLAIN = { key: "plain", picture: "skin:plain", selection: 0, name: "Default", cost: 0, description: "" };
const BAR = [262, 58];
const CUP = [40, 40];
const skinWord = (n) => `skin${n === 1 ? "" : "s"}`;
const wearsPath = (number) => `WeeklyBoss.h.set${number - 1}`;

// The skins the shop sells. Anything the page doesn't know is said, never guessed: a key decides what a save changes.
const readShop = (rawShop, rawLetters) => {
    const shop = unwrapH(rawShop);
    const letters = toIndexedArray(unwrapH(rawLetters));
    const entries = Object.keys(shop && typeof shop === "object" ? shop : {})
        .map((key) => ({ place: Number(key), raw: shop[key] }))
        .filter(({ place, raw }) => Number.isInteger(place) && place >= 0 && raw)
        .sort((a, b) => a.place - b.place);
    if (!entries.length || !letters.length) throw new Error("Weekly Boss data is unavailable. Refresh to try again.");
    const skins = entries.map(({ place, raw }) => {
        const [name, price, , words] = toIndexedArray(unwrapH(raw));
        const letter = letters[place + 1];
        const cost = Number(price);
        if (typeof name !== "string" || !name || !/^\w+$/.test(letter ?? "") || !(cost >= 0))
            throw new Error("Weekly Boss skin definitions changed or are invalid. Refresh to try again.");
        return {
            key: `UI_${letter}`,
            picture: `skin:${letter}`,
            selection: place + 1,
            name: cleanName(name),
            cost,
            description: !words || words === "filler" ? "" : cleanName(words),
        };
    });
    if (new Set(skins.map(({ key }) => key)).size !== skins.length)
        throw new Error("Weekly Boss skin keys are ambiguous. Refresh to try again.");
    return skins;
};
const whole = (raw) => (raw === null || raw === undefined || raw === "" ? NaN : Number(raw));

const WeeklyBossTab = () => {
    // A change made while another one saves waits its turn; a reload waits for them all.
    const inTurn = oneAtATime();
    const { loading, error, run } = useAccountLoad({ label: "Weekly Boss", busy: inTurn.busy });
    const trophies = van.state(0);
    const best = van.state(0);
    const pictures = van.state(true);
    const press = usePress({ whose: ACCOUNT });
    const failures = useFailures(press);
    const tiles = useTiles(press);
    // Each skin of the shop, with whether it is unlocked and its last failed flip.
    const skins = van.state([]);
    const people = van.state([]);
    /** The skin each character wears, by the character's number. */
    const worn = van.state({});
    const skinOf = (key) => (key === PLAIN.key ? PLAIN : skins.val.find((skin) => skin.key === key));
    const wearers = (skin) => people.val.filter(({ number }) => wears(skin, number));
    const wears = ({ selection }, number) => (worn.val[number] ?? 0) === selection;
    /** Who wears a skin the page doesn't know (set by hand, or new since a game update). */
    const strangers = () =>
        people.val.filter(({ number }) => ![PLAIN, ...skins.val].some((skin) => wears(skin, number)));
    const isUnlocked = ({ unlocked }) => !unlocked || unlocked.val;

    // ---- Saving ----
    const setSkin = (skin, on) =>
        inTurn(async () => {
            const path = `WeeklyBoss.h.${skin.key}`;
            try {
                await writeVerified(path, on ? 1 : 0);
                skin.unlocked.val = on;
            } catch (caught) {
                // The write may have landed: the switch shows what the game holds now.
                await gga(path).then(
                    (held) => (skin.unlocked.val = Number(held) === 1),
                    () => {}
                );
                throw caught;
            }
        });
    // Puts the skin on a character, or takes it off (the game's own bar is back): what the press meant when it was made,
    // so one that waited its turn takes nothing off that another press or the game put on since.
    const wear = (skin, { number, name }) => {
        const off = wears(skin, number);
        return inTurn(async () => {
            const [names, weekly] = (await Promise.all([gga("GetPlayersUsernames"), gga("WeeklyBoss")])).map(unwrapH);
            if (names?.[number - 1] !== name) throw new Error("The characters changed. Refresh.");
            const held = Number(weekly?.[`set${number - 1}`] ?? 0);
            worn.val = { ...worn.val, [number]: held };
            if ((held === skin.selection) !== off) return { cancelled: true };
            if (!off && skin !== PLAIN && Number(weekly?.[skin.key]) !== 1) {
                skin.unlocked.val = false;
                throw new Error("Unlock it first.");
            }
            const next = off ? 0 : skin.selection;
            const path = wearsPath(number);
            await writeVerified(path, next);
            // The game may have changed it again meanwhile: the faces show what it holds now.
            const now = await gga(path).then(Number, () => next);
            worn.val = { ...worn.val, [number]: now };
        });
    };

    // ---- The tiles ----
    /** Whether a skin is unlocked: its picture's circle, and its switch on the right. */
    const switchOf = (skin) => ({
        thing: skin.name,
        checked: () => skin.unlocked.val,
        failed: skin.flip,
        onFlip: (on) => useWriteStatus().run(() => setSkin(skin, on)),
    });
    const skinTile = (skin) =>
        PressTile({
            press,
            id: skin.key,
            name: skin.name,
            note: () => {
                const wear = (n, what) => (n ? `${n} wear${n === 1 ? "s" : ""} ${what}` : "");
                const who = [
                    wear(wearers(skin).length, "it"),
                    skin === PLAIN ? wear(strangers().length, "an unknown skin") : "",
                ];
                return span(
                    who.filter(Boolean).join(", ") || "\u00a0",
                    isUnlocked(skin) ? null : span({ class: pictures.val ? "sr-only" : "" }, " Locked")
                );
            },
            art: () => pictureIn(skin.picture, BAR, 1),
            search: skin.description,
            failed: () => failures.on(skin.key) || (skin.flip ? notSaved(failedFlip(skin.flip, isUnlocked(skin))) : ""),
            bare: () => !isUnlocked(skin),
            ...(skin !== PLAIN && tileSwitch(switchOf(skin))),
        });
    const grid = BoxGrid({ box: BAR, className: "skins is-wide-art" });
    const cup = BoxGrid(
        { box: CUP, small: true },
        PressTile({
            press,
            id: TROPHIES,
            name: "Trophies",
            note: () => trophies.val.toLocaleString("en-US"),
            art: () => pictureIn("trophy:cup", CUP),
            failed: () => failures.on(TROPHIES),
            small: true,
        })
    );
    const shown = () => skins.val.filter(({ key }) => shownBySearch(press.tiles.get(key)?.node));
    const list = PressList({
        line: PressAllLine(press, () => `Change all ${shown().length} ${skinWord(shown().length)}`),
        body: [cup, grid],
    });

    // ---- A pressed one ----
    const detail = (id) => {
        if (id === TROPHIES)
            return div(
                { class: "press-lines" },
                PressHead({
                    art: BigPicture(press, "trophy:cup", 4),
                    name: "Trophies",
                    lines: ["They buy the skins in the weekly shop.", () => `Best stage this week: ${best.val} of 5`],
                }),
                PressAmount({
                    thing: "Trophies",
                    label: "Amount",
                    valueState: trophies,
                    write: (value) => inTurn(() => writeVerified("OptionsListAccount[188]", value).then(() => value)),
                    failure: failures.of(TROPHIES),
                })
            );
        const skin = skinOf(id);
        const isWorn = (number) => wears(skin, number);
        return div(
            { class: "press-lines skin-detail" },
            PressHead({
                art: img({ alt: "", src: () => pictureIn(skin.picture, BAR, 1) }),
                name: skin.name,
                lines: [
                    skin === PLAIN
                        ? "The game's own bar."
                        : `${skin.cost} ${skin.cost === 1 ? "trophy" : "trophies"} in the game.`,
                    skin.description,
                    "Change maps in the game to see a new one.",
                    skin === PLAIN &&
                        (() =>
                            strangers().length
                                ? `Unknown skin: ${strangers()
                                      .map(({ name }) => name)
                                      .join(", ")}`
                                : ""),
                ].filter(Boolean),
            }),
            skin === PLAIN
                ? null
                : PressSwitch({
                      ...switchOf(skin),
                      label: "Unlocked",
                      note: () =>
                          !skin.unlocked.val && wearers(skin).length
                              ? "Locked, but still picked by who is lit below."
                              : "No trophies spent.",
                  }),
            PressFaces({
                people: people.val,
                thing: skin.name,
                label: "Who wears it",
                failure: (number) => failures.of(id, number),
                on: isWorn,
                // The game's own bar comes back by taking another one off; a locked one can only be taken off.
                disabled: (number) => (skin === PLAIN ? isWorn(number) : !skin.unlocked.val && !isWorn(number)),
                save: (number) =>
                    wear(
                        skin,
                        people.val.find((each) => each.number === number)
                    ),
            })
        );
    };

    // ---- Nothing pressed: the skins, or the ones the top bar's search shows ----
    const bulk = useWriteStatus();
    const open = () => shown().filter(isUnlocked);
    const setAll = (all, on) =>
        bulk.run(() =>
            inTurn(async () => {
                await runBulkSet({
                    entries: all,
                    getTargetValue: () => on,
                    getValueState: ({ unlocked }) => unlocked,
                    getWrites: ({ entry }) => [{ path: `WeeklyBoss.h.${entry.key}`, value: on ? 1 : 0, missing: 0 }],
                });
                for (const { flip } of all) flip.val = null;
            })
        );
    const rest = PressRest({
        press,
        things: shown,
        word: skinWord,
        artOf: ({ picture }) => pictureIn(picture, stackBox(press), 1),
        where: () => `${open().length} unlocked`,
        busy: () => bulk.status.val === "loading",
        className: "press-pair",
        tools: (ask) => {
            // Unlocking adds, so it runs on one press; locking takes away, so it asks first.
            const askLock = () => {
                const named = open();
                const n = named.length;
                if (!n) return;
                ask({
                    question: `Lock ${n} ${skinWord(n)}?`,
                    confirmLabel: n === 1 ? "Lock it" : "Lock them",
                    from: lockAll,
                    lowers: () => open().map(({ key }) => key),
                    again: askLock,
                    onConfirm: () => setAll(named, false),
                });
            };
            const lockAll = ActionButton({
                label: "Lock all",
                variant: "danger",
                status: bulk.status,
                disabled: () => loading.val || !open().length,
                onClick: (e) => {
                    e.preventDefault();
                    askLock();
                },
            });
            return [
                ActionButton({
                    label: "Unlock all",
                    status: bulk.status,
                    disabled: () => loading.val || open().length === shown().length,
                    onClick: (e) => {
                        e.preventDefault();
                        return setAll(
                            shown().filter((skin) => !isUnlocked(skin)),
                            true
                        );
                    },
                }),
                lockAll,
            ];
        },
    });
    const side = PressSide({ press, list, name: "Skin", rest, detail });

    // ---- Reading ----
    const load = () =>
        run(async () => {
            const [rawShop, rawLetters, rawWeekly, held, rawBest, who] = await Promise.all([
                readCList("WeeklySHOP[0]"),
                gga("Number2Letter"),
                gga("WeeklyBoss"),
                gga("OptionsListAccount[188]"),
                gga("OptionsListAccount[189]"),
                readPeople(),
            ]);
            const all = readShop(rawShop, rawLetters);
            const weekly = unwrapH(rawWeekly);
            if (!weekly || typeof weekly !== "object")
                throw new Error("Weekly Boss data is unavailable. Refresh to try again.");
            if (!(whole(held) >= 0) || !Number.isFinite(whole(rawBest)))
                throw new Error("Weekly Boss trophy or progress data is invalid. Refresh to try again.");
            for (const { key, name } of all)
                if (![0, 1].includes(Number(weekly[key] ?? 0))) throw new Error(`Invalid unlock value for ${name}.`);
            await Promise.all([
                loadArt(
                    "skin",
                    [PLAIN, ...all].map(({ picture }) => picture.slice("skin:".length))
                ),
                loadArt("trophy", ["cup"]),
            ]);
            pictures.val = Boolean(art.get(all[0].picture));
            trophies.val = Number(held);
            best.val = Number(rawBest);
            worn.val = Object.fromEntries(who.map(({ number }) => [number, Number(weekly[`set${number - 1}`] ?? 0)]));
            const known = new Map(skins.val.map((skin) => [skin.key, skin]));
            for (const { key } of all) if (known.has(key)) known.get(key).unlocked.val = Number(weekly[key]) === 1;
            people.val = who;
            tiles({
                key: [all, who],
                side,
                ids: [TROPHIES, PLAIN.key, ...all.map(({ key }) => key)],
                make: () => {
                    skins.val = all.map((each) => ({
                        ...each,
                        unlocked: known.get(each.key)?.unlocked ?? van.state(Number(weekly[each.key]) === 1),
                        flip: van.state(null),
                    }));
                    grid.replaceChildren(...[PLAIN, ...skins.val].map(skinTile));
                },
            });
        });
    // Only the player's own Refresh takes back what failed: a refused undo reads the page too, and its reason stays.
    const refresh = () => {
        failures.clear();
        rest.clear();
        for (const { flip } of skins.val) flip.val = null;
        return load();
    };
    load();

    return PressFrame({
        title: "Weekly Bosses",
        description: "Trophies, main-bar skins and the skin each character wears.",
        reads: "weekly bosses",
        load: refresh,
        busy: () => bulk.status.val === "loading",
        state: { loading, error },
        pictures,
        className: "weekly-page",
        list,
        side,
    });
};

// Its lines, for the menu's search.
const lines = async () =>
    linesOf(unwrapH(await readCList("WeeklySHOP[0]")), (skin) => [
        cleanName(skin[0]),
        skin[3] === "filler" ? "" : cleanName(skin[3]),
    ]);

export default definePage({
    id: "w2.weeklybosses",
    world: 2,
    system: "Weekly Bosses",
    description: "Weekly Boss trophies, cosmetic unlocks and each character's main-bar skin.",
    keywords: ["Weekly Boss"],
    lines,
    component: WeeklyBossTab,
});

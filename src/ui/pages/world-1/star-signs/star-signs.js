/**
 * W1 - Star Signs
 *
 * Data sources:
 *   cList.StarQuests[i]     - [mapId, x, y, req1, req2, playersNeeded, starPoints, task, type]
 *   gga.StarSignProg[i][0]  - the letters of the players who completed it, in order (e.g. "_ab")
 *   gga.StarSignProg[i][1]  - claimed flag (1 = claimed, 0 = not claimed)
 *   OptionsListAccount[40]  - star points to spend: claiming a sign adds its points (StarQuests[i][6]), unlocking a
 *                             star sign in the game spends them (SSignInfoUI[i][4])
 *
 * Player → letter mapping (Number2Letter):
 *   Player 1 → "_", Player 2 → "a", Player 3 → "b", ... Player 10 → "i"
 *
 * Signs are named and grouped by the world of their map: mapId < 50 → World 1 ("A-1", "A-2"...), < 100 → World 2
 * ("B-n"), < 150 → World 3, < 200 → World 4, < 250 → World 5, the rest → World 6. Each world is a tab. A sign is its
 * map's monster (cList.MapAFKtarget, a town's the sign's own star) with the map's name under it (PressPage). The pressed
 * one's task, its Unlocked switch and who did it are on the right, and with none pressed the open tab's all at once.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { shownBySearch } from "../../../menu/pageSearch.js";
import { gga, readCList } from "../../../services/api.js";
import { listText } from "../../../services/changeWords.js";
import { art, loadArt } from "../../../services/gamePictures.js";
import { toIndexedArray } from "../../../utils/index.js";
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
    PressFrame,
    PressRest,
    useFailures,
    useTiles,
} from "../../../components/views/account/components/PressParts.js";
import { PressFaces, readPeople } from "../../../components/views/account/components/PressFaces.js";
import { TabbedList } from "../../../components/views/account/tabShared.js";
import {
    cleanName,
    oneAtATime,
    toInt,
    toNum,
    useWriteStatus,
    writeManyVerified,
} from "../../../components/views/account/accountShared.js";
import { announce } from "../../../components/inPlace.js";

const { div } = van.tags;

// The game's own letters (Number2Letter), for the most characters an account can have.
const PLAYER_LETTERS = ["_", "a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k"];
const PLAYER_NUMBERS = PLAYER_LETTERS.map((_, index) => index + 1);
const letterToPlayer = (l) => PLAYER_LETTERS.indexOf(l) + 1;
const playerToLetter = (n) => PLAYER_LETTERS[n - 1] ?? null;

const GROUPS = ["A", "B", "C", "D", "E", "F"];
const groupOf = (mapId) =>
    mapId < 50 ? "A" : mapId < 100 ? "B" : mapId < 150 ? "C" : mapId < 200 ? "D" : mapId < 250 ? "E" : "F";
const worldOf = (group) => `World ${GROUPS.indexOf(group) + 1}`;

function computeLabels(quests) {
    const counters = Object.fromEntries(GROUPS.map((group) => [group, 0]));
    return quests.map((q) => {
        const group = groupOf(parseInt(q[0], 10));
        counters[group]++;
        return `${group}-${counters[group]}`;
    });
}

const cleanDesc = (s) =>
    (s ?? "")
        .replace(/_@_Progress.*$/, "")
        .replace(/_/g, " ")
        .trim();

const parseProgress = (str) =>
    (str ?? "")
        .split("")
        .map(letterToPlayer)
        .filter((n) => n > 0);

const encodeProgress = (players) => players.map(playerToLetter).filter(Boolean).join("");
const isUnlockedByProgress = (players, playersNeeded) => players.length >= playersNeeded;

// A sign with the progress the game holds for it (StarSignProg[i]).
const withProgress = (sign, prog) => {
    const players = parseProgress(prog?.[0]);
    return {
        ...sign,
        players,
        claimed: toInt(prog?.[1], 0),
        unlocked: isUnlockedByProgress(players, sign.playersNeeded),
    };
};

// A sign with these players, unlocked and claimed when there are enough of them.
const withPlayers = (sign, players) => {
    const unlocked = isUnlockedByProgress(players, sign.playersNeeded);
    return { ...sign, players, unlocked, claimed: unlocked ? 1 : 0 };
};

const shuffled = (list) => {
    const pool = [...list];
    for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool;
};

const getClaimedRewardTotal = (list) =>
    list.reduce((total, sign) => total + (toInt(sign.claimed, 0) ? toNum(sign.rewardPoints, 0) : 0), 0);

// OptionsListAccount[40] is the star points balance the game spends on star signs (claiming a sign adds its points,
// unlocking a star sign takes its cost), so a change moves it by what the signs give or take back, never below zero:
// points already spent on star signs stay spent.
// A save reads the balance BEFORE the signs, so both come from one moment: a sign the game claims in between changes
// the balance after this read, and the write's `expect` refuses it instead of counting its points twice. An account
// that never had points holds nothing there yet (0).
const readStarPoints = async () => {
    const read = await gga("OptionsListAccount[40]");
    return { read, balance: read === undefined || read === null || read === "" ? 0 : Number(read) };
};

// The balance write for a change, or null when the claims don't change. A balance that isn't a number is refused, not
// saved over.
const starPointsWrite = (points, list, nextSigns) => {
    const change = getClaimedRewardTotal(nextSigns) - getClaimedRewardTotal(list);
    if (!change) return null;
    if (!Number.isFinite(points.balance)) throw new Error("Star points unreadable. Nothing changed.");
    return {
        path: "OptionsListAccount[40]",
        value: Math.max(0, points.balance + change),
        expect: points.read,
        says: { beside: true },
    };
};

const BOX = [84, 84];
const STAR = "page:SignStar2a";
const signWord = (n) => `star sign${n === 1 ? "" : "s"}`;

const StarSignsTab = () => {
    const signs = van.state(null);
    const characters = van.state([]);
    // Every save reads the game first, so they save one at a time; a reload waits for them.
    const inTurn = oneAtATime();
    const { loading, error, run } = useAccountLoad({ label: "Star Signs", busy: inTurn.busy });
    const bulk = useWriteStatus();
    const pictures = van.state(true);
    const press = usePress({ whose: ACCOUNT });
    const failures = useFailures(press);
    const tiles = useTiles(press);
    /** index -> why its Unlocked switch's last flip failed */
    const flips = new Map();
    const worlds = GROUPS.map(worldOf);
    const activeTab = van.state(worlds[0]);
    const grids = new Map(worlds.map((world) => [world, BoxGrid({ box: BOX, className: "signs-grid" })]));

    const signOf = (index) => signs.val?.find((sign) => sign.index === index);
    const pictureOf = ({ mob }) => (art.get(`mob:${mob}`) ? `mob:${mob}` : STAR);

    const nameOf = (number) =>
        characters.val.find((character) => character.number === number)?.name ?? `Character ${number}`;

    // ---- Saving ----
    // Saves read the game's progress first, so what changed in the game since the page read it isn't written over.
    const readSigns = async () => {
        const prog = toIndexedArray((await gga("StarSignProg")) ?? []);
        return signs.val.map((sign) => withProgress(sign, prog[sign.index]));
    };

    // Every change goes through here: `change` gets the signs as the game holds them and gives them as they should be.
    // Only what differs is written, with the star points to match. A failed save reads the game again.
    const commit = (change) =>
        inTurn(async () => {
            try {
                const starPoints = await readStarPoints(); // before the signs: one moment for both
                const list = await readSigns();
                const nextSigns = change(list);
                const writes = [];
                nextSigns.forEach((next, at) => {
                    const was = list[at];
                    const progress = encodeProgress(next.players);
                    // As many as before, so who did it says what changed.
                    const who = (done) => listText(parseProgress(done).map((n) => nameOf(n))) || "Nobody";
                    const count = (done) => `${parseProgress(done).length} of ${next.playersNeeded} characters`;
                    if (progress !== encodeProgress(was.players)) {
                        writes.push({
                            path: `StarSignProg[${next.index}][0]`,
                            value: progress,
                            thing: next.index,
                            says: { word: next.players.length === was.players.length ? who : count },
                        });
                    }
                    if (toInt(was.claimed, 0) !== toInt(next.claimed, 0)) {
                        writes.push({
                            path: `StarSignProg[${next.index}][1]`,
                            value: next.claimed,
                            says: { beside: true },
                        });
                    }
                });
                const points = starPointsWrite(starPoints, list, nextSigns);
                if (points) writes.push(points);
                if (writes.length) await writeManyVerified(writes);
                signs.val = nextSigns;
                return writes.length ? undefined : { cancelled: true };
            } catch (error) {
                await readSigns().then(
                    (read) => (signs.val = read),
                    (reloadError) => console.error("[StarSigns] reload after write failure also failed", reloadError)
                );
                throw error;
            }
        });
    const commitOne = (index, change) =>
        commit((list) => list.map((sign) => (sign.index === index ? change(sign) : sign)));

    // The characters there are, first; a sign that needs more than the account has gets the next numbers too.
    const order = () => [...new Set([...characters.val.map(({ number }) => number), ...PLAYER_NUMBERS])];
    // Keeps who has the sign and adds the first players it still needs; a full sign stays as it is.
    const filled = (sign) => {
        if (sign.unlocked) return sign;
        const others = order().filter((num) => !sign.players.includes(num));
        return withPlayers(sign, [...sign.players, ...others].slice(0, Math.max(sign.playersNeeded, 1)));
    };

    // ---- The tiles ----
    const signTile = ({ index, label, place, desc }) =>
        PressTile({
            press,
            id: String(index),
            name: label,
            note: () => place,
            art: () => pictureIn(pictureOf(signOf(index)), BOX),
            search: desc,
            failed: () =>
                failures.on(index) || notSaved(failedFlip(flips.get(index), Boolean(signOf(index)?.unlocked))),
            bare: () => !signOf(index)?.unlocked,
        });

    // ---- A pressed one ----
    const detail = (id) => {
        const index = Number(id);
        const { label, desc, place, playersNeeded } = signOf(index);
        const { run: runFlip } = useWriteStatus();
        const players = () => signOf(index)?.players ?? [];
        // A character the account doesn't have can be on it still (a sign unlocked here that needs more).
        const known = characters.val.map(({ number }) => number);
        const extra = van.derive(() => players().filter((number) => !known.includes(number)).length);
        return div(
            { class: "press-lines" },
            PressHead({ art: BigPicture(press, () => pictureOf(signOf(index))), name: label, lines: [desc, place] }),
            PressSwitch({
                label: "Unlocked",
                thing: label,
                note: () =>
                    `${players().length} of ${playersNeeded} character${playersNeeded === 1 ? "" : "s"} did it${
                        extra.val && players().length ? `, ${extra.val} not on this account` : ""
                    }.`,
                checked: () => Boolean(signOf(index)?.unlocked),
                failed: flips.get(index),
                // On keeps who did it and adds the ones it still needs; off clears it.
                onFlip: (on) =>
                    runFlip(async () => {
                        const done = await commitOne(index, on ? filled : (sign) => withPlayers(sign, []));
                        failures.saved(index);
                        return done;
                    }),
            }),
            PressFaces({
                people: characters.val,
                thing: label,
                label: "Who did it",
                failure: (number) => failures.of(index, number),
                on: (number) => players().includes(number),
                // The game takes no more characters than it needs.
                disabled: (number) => !players().includes(number) && players().length >= playersNeeded,
                save: (number) => {
                    const take = players().includes(number);
                    return commitOne(index, (sign) => {
                        const rest = sign.players.filter((each) => each !== number);
                        if (take) return withPlayers(sign, rest);
                        return sign.players.includes(number) || sign.unlocked
                            ? sign
                            : withPlayers(sign, [...rest, number]);
                    });
                },
            })
        );
    };

    // ---- Nothing pressed: the open tab's signs, or the ones the top bar's search shows ----
    const shown = (world = activeTab.val) =>
        (press.made.val, signs.val ?? []).filter(
            (sign) => sign.world === world && shownBySearch(press.tiles.get(String(sign.index))?.node)
        );
    // `change` applied to the tab's signs as the game holds them now.
    const changeAll = (world, change) =>
        bulk.run(async () => {
            const indices = new Set(shown(world).map(({ index }) => index));
            const done = await commit((list) => list.map((sign) => (indices.has(sign.index) ? change(sign) : sign)));
            for (const index of indices) {
                failures.saved(index);
                flips.get(index).val = null;
            }
            return done;
        });
    // Unlock all fills the empty places only; Randomize all puts characters picked at random on every sign.
    const randomized = (sign) => {
        const own = shuffled(characters.val.map(({ number }) => number));
        return withPlayers(sign, [...new Set([...own, ...PLAYER_NUMBERS])].slice(0, sign.playersNeeded));
    };

    // The question's Yes runs the change after the press ended, so the press can't say how it went (ActionButton): this
    // does.
    const said = (name, change) => () => change().then(({ ok }) => announce(`${name}: ${ok ? "done" : "failed"}`));
    const rest = PressRest({
        press,
        things: shown,
        word: signWord,
        picture: pictureOf,
        // Three with a monster of their own, not a town's star.
        stack: () => [...shown()].sort((a, b) => (pictureOf(a) === STAR) - (pictureOf(b) === STAR)),
        where: () => `${shown().filter(({ unlocked }) => unlocked).length} unlocked`,
        activeId: activeTab,
        busy: () => bulk.status.val === "loading",
        tools: (ask) => {
            const started = () => shown().filter(({ players, claimed }) => players.length || toInt(claimed, 0));
            // A sign started while it asks is one more to reset, so it asks again; with none left it does nothing.
            const askReset = () => {
                const world = activeTab.val;
                const n = started().length;
                if (!n) return;
                ask({
                    question: `Reset ${n} ${signWord(n)} in ${world}?`,
                    confirmLabel: n === 1 ? "Reset it" : "Reset them",
                    from: resetButton,
                    lowers: () => started().map(({ index }) => index),
                    again: askReset,
                    // Lowers the star points to match; the star signs already unlocked with them stay.
                    onConfirm: said("Reset all", () => changeAll(world, (sign) => withPlayers(sign, []))),
                });
            };
            const resetButton = ActionButton({
                label: "Reset all",
                status: bulk.status,
                variant: "danger",
                disabled: () => !started().length,
                onClick: (e) => {
                    e.preventDefault();
                    askReset();
                },
            });
            const randomizeButton = ActionButton({
                label: "Randomize all",
                status: bulk.status,
                disabled: () => !shown().length,
                onClick: (e) => {
                    e.preventDefault();
                    const world = activeTab.val;
                    const n = shown().length;
                    ask({
                        question: `Randomize ${n} ${signWord(n)} in ${world}?`,
                        confirmLabel: n === 1 ? "Randomize it" : "Randomize them",
                        from: randomizeButton,
                        onConfirm: said("Randomize all", () => changeAll(world, randomized)),
                    });
                },
            });
            return [
                div(
                    { class: "press-buttons" },
                    ActionButton({
                        label: "Unlock all",
                        status: bulk.status,
                        disabled: () => shown().every(({ unlocked }) => unlocked),
                        onClick: (e) => {
                            e.preventDefault();
                            return changeAll(activeTab.val, filled);
                        },
                    }),
                    randomizeButton,
                    resetButton
                ),
            ];
        },
    });

    // ---- Reading ----
    const load = () =>
        run(async () => {
            const [rawQuests, rawProg, rawPlaces, rawMobs, people] = await Promise.all([
                readCList("StarQuests"),
                gga("StarSignProg"),
                readCList("MapDispName"),
                readCList("MapAFKtarget"),
                readPeople(),
            ]);
            const quests = toIndexedArray(rawQuests ?? []);
            const prog = toIndexedArray(rawProg ?? []);
            const places = toIndexedArray(rawPlaces ?? []);
            const mobs = toIndexedArray(rawMobs ?? []);
            const labels = computeLabels(quests);
            const read = quests
                .map((q, i) =>
                    withProgress(
                        {
                            index: i,
                            label: labels[i],
                            world: worldOf(labels[i][0]),
                            place: cleanName(places[q[0]]),
                            mob: String(mobs[q[0]] ?? ""),
                            desc: cleanDesc(q[7]),
                            playersNeeded: parseInt(q[5], 10) || 1,
                            rewardPoints: toNum(q[6], 0),
                        },
                        prog[i]
                    )
                )
                .filter(({ desc }) => desc.length > 0);
            for (const { index } of read) if (!flips.has(index)) flips.set(index, van.state(null));
            signs.val = read;
            characters.val = people;
            await Promise.all([
                loadArt(
                    "mob",
                    [...new Set(read.map(({ mob }) => mob))].filter((mob) => mob && mob !== "Nothing")
                ),
                loadArt("page", ["SignStar2a"]),
            ]);
            pictures.val = read.some(({ mob }) => art.get(`mob:${mob}`));
            tiles({
                key: [read.map(({ index, label, place }) => [index, label, place]), people],
                side,
                ids: read.map(({ index }) => String(index)),
                make: () => {
                    for (const [world, grid] of grids)
                        grid.replaceChildren(...read.filter((sign) => sign.world === world).map(signTile));
                },
            });
        });
    // Only the player's own Refresh takes back what failed: a refused undo reads the page too, and its reason stays.
    const refresh = () => {
        failures.clear();
        rest.clear();
        for (const flip of flips.values()) flip.val = null;
        return load();
    };

    const list = TabbedList({
        name: "Star Signs",
        activeId: activeTab,
        onTab: press.close,
        tabs: worlds.map((world) => ({
            id: world,
            label: world,
            content: [
                PressAllLine(press, () => `Change all ${shown().length} ${signWord(shown().length)}`),
                grids.get(world),
            ],
        })),
    });
    const side = PressSide({ press, list, name: "Star sign", rest, detail });
    load();

    return PressFrame({
        title: "Star Signs",
        description: "Which characters completed each star sign.",
        reads: "the star signs",
        load: refresh,
        busy: () => bulk.status.val === "loading",
        state: { loading, error },
        pictures,
        className: "signs-page",
        list,
        side,
    });
};

// Its lines, for the menu's search.
const lines = async () => {
    const quests = toIndexedArray((await readCList("StarQuests")) ?? []);
    const labels = computeLabels(quests);
    return quests.map((quest, i) => cleanDesc(quest[7]) && [labels[i], cleanDesc(quest[7])]);
};

export default definePage({
    id: "w1.starsigns",
    world: 1,
    system: "Star Signs",
    description: "Which characters completed each star sign.",
    keywords: ["Starsigns", "Constellations"],
    lines,
    component: StarSignsTab,
});

/**
 * World 2 › Killroy: his shop, the Skull Shop, the records and the best kills by monster.
 *
 * OptionsListAccount:
 *   [105]              -> Killroy's skulls
 *   [106..111]         -> shop upgrade levels
 *   [112]              -> total finished runs
 *   [115]              -> airhorn reset toggle (0/1)
 *   [204]              -> highest killroy score on warrior
 *   [205]              -> highest killroy score on archer
 *   [206]              -> highest killroy score on mage
 *   [227]              -> 3rd weekly fight unlocked (0/1)
 *   [228..230]         -> times each Skull Shop boost was bought
 *   [467..470]         -> times each Skull Shop item was bought
 *
 * KRbest.h[mobId]      -> the best kills of a monster
 * cList.DeathNoteMobs  -> the monsters of each world, a tile each
 *
 * The shops and the records are a picture each, then every monster's best kills. The pressed one's numbers are changed on
 * the right; with none pressed, one group at once.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { isSearching, shownBySearch } from "../../../menu/pageSearch.js";
import { gga, readCList, readGgaEntries } from "../../../services/api.js";
import { art, loadArt } from "../../../services/gamePictures.js";
import { toIndexedArray } from "../../../utils/index.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import {
    ACCOUNT,
    failedFlip,
    notSaved,
    pictureIn,
    PressChoices,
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
    PressPart,
    PressRest,
    SetAllLevels,
    useFailures,
    useTiles,
} from "../../../components/views/account/components/PressParts.js";
import { cleanName, toNum, useWriteStatus, writeVerified } from "../../../components/views/account/accountShared.js";

const { div, img } = van.tags;

// Each of Killroy's own places: its picture in the menu's town, its numbers and its switch. `lead` is the number its tile
// shows; the others are what "change all" sets there (`all`).
const PLACES = [
    {
        id: "shop",
        name: "Shop",
        picture: "page:KillsSkullB",
        word: (n) => (n === 1 ? "shop upgrade" : "shop upgrades"),
        note: "skulls",
        lead: { index: 105, label: "Killroy skulls" },
        fields: [
            { index: 106, label: "Timer" },
            { index: 107, label: "Talent drops" },
            { index: 108, label: "Bonus skulls" },
            { index: 109, label: "Respawn" },
            { index: 110, label: "Dungeon drops" },
            { index: 111, label: "Pearl drops" },
        ],
        flip: { index: 115, label: "Airhorn reset" },
    },
    {
        id: "skull-shop",
        name: "Skull Shop",
        picture: "town:Skull",
        word: (n) => (n === 1 ? "Skull Shop item" : "Skull Shop items"),
        says: "How many times each was bought.",
        note: "bought",
        fields: [
            { index: 228, label: "Artifact find" },
            { index: 229, label: "Crop evolution" },
            { index: 230, label: "Jade gain" },
            { index: 467, label: "Gallery items" },
            { index: 468, label: "Masterclass bonus" },
            { index: 469, label: "W7 skill EXP" },
            { index: 470, label: "W7 daily coral" },
        ],
        flip: { index: 227, label: "3rd weekly fight" },
    },
    {
        id: "records",
        name: "Records",
        picture: "town:Tome",
        word: (n) => (n === 1 ? "record" : "records"),
        note: "runs",
        lead: { index: 112, label: "Finished runs" },
        fields: [
            { index: 204, label: "Best on a warrior" },
            { index: 205, label: "Best on an archer" },
            { index: 206, label: "Best on a mage" },
        ],
    },
];
const PLACE_BOX = [72, 72];
const MOB_BOX = [88, 76];
const CHOICE = [48, 48];
const KILLS = "kills";
const mobWord = (n) => `monster${n === 1 ? "" : "s"}`;

const KillroyTab = () => {
    const { loading, error, run } = useAccountLoad({ label: "Killroy" });
    const pictures = van.state(true);
    const press = usePress({ want: (names) => loadArt("mob", names), whose: ACCOUNT });
    const failures = useFailures(press);
    const tiles = useTiles(press);
    const field = (id, { index, ...own }) => ({
        ...own,
        index,
        path: `OptionsListAccount[${index}]`,
        valueState: van.state(0),
        max: null,
        failure: failures.of(id, own.label),
    });
    const places = PLACES.map((place) => ({
        ...place,
        lead: place.lead && field(place.id, place.lead),
        fields: place.fields.map((each) => field(place.id, each)),
        flip: place.flip && { ...place.flip, on: van.state(false), failed: van.state(null) },
    }));
    const allOf = ({ lead, fields }) => (lead ? [lead, ...fields] : fields);
    // Every monster: its id, name, world and best kills.
    const mobs = van.state([]);

    // ---- The tiles ----
    const placeTile = (place) =>
        PressTile({
            press,
            id: place.id,
            name: place.name,
            note: () => {
                const { val } = place.lead?.valueState ?? {
                    val: place.fields.reduce((sum, { valueState }) => sum + valueState.val, 0),
                };
                return `${val.toLocaleString("en-US")} ${place.note}`;
            },
            art: () => pictureIn(place.picture, PLACE_BOX),
            search: [...allOf(place), place.flip].map((each) => each?.label ?? "").join(" "),
            failed: () =>
                failures.on(place.id) || (place.flip ? notSaved(failedFlip(place.flip.failed, place.flip.on.val)) : ""),
        });
    const mobTile = (mob) =>
        PressTile({
            press,
            id: mob.id,
            name: mob.name,
            picture: mob.mobId,
            note: () => mob.valueState.val.toLocaleString("en-US"),
            art: () => pictureIn(`mob:${mob.mobId}`, MOB_BOX),
            failed: () => failures.on(mob.id),
            bare: () => mob.valueState.val === 0,
        });
    const isShown = ({ id }) => shownBySearch(press.tiles.get(id)?.node);
    const worlds = div();
    const list = PressList({
        line: PressAllLine(press, "Change all of one kind"),
        body: [BoxGrid({ box: PLACE_BOX }, ...places.map(placeTile)), worlds],
    });

    // ---- A pressed one ----
    const amount = (thing, { label, path, valueState, failure }, word = label) =>
        PressAmount({
            thing,
            label: word,
            valueState,
            write: (value) => writeVerified(path, value).then(() => value),
            failure,
        });
    const detail = (id) => {
        const mob = mobs.val.find((each) => each.id === id);
        if (mob)
            return div(
                { class: "press-lines" },
                PressHead({
                    art: BigPicture(press, `mob:${mob.mobId}`),
                    name: mob.name,
                    lines: ["Most kills in one Killroy."],
                }),
                amount(mob.name, mob, "Kills")
            );
        const place = places.find((each) => each.id === id);
        const { run: runFlip } = useWriteStatus();
        return div(
            { class: "press-lines" },
            PressHead({
                art: BigPicture(press, place.picture),
                name: place.name,
                lines: place.says ? [place.says] : [],
            }),
            ...allOf(place).map((each) => amount(place.name, each)),
            place.flip
                ? PressSwitch({
                      label: place.flip.label,
                      thing: place.name,
                      checked: () => place.flip.on.val,
                      failed: place.flip.failed,
                      onFlip: (on) =>
                          runFlip(async () => {
                              await writeVerified(`OptionsListAccount[${place.flip.index}]`, on ? 1 : 0);
                              place.flip.on.val = on;
                          }),
                  })
                : null
        );
    };

    // ---- Nothing pressed: one group at once (never the skulls or the runs), or what the top bar's search shows ----
    const bulk = useWriteStatus();
    const group = van.state(KILLS);
    const groupNow = () => places.find(({ id }) => id === group.val);
    const things = () =>
        isSearching()
            ? [...places.filter(isShown).flatMap(({ fields }) => fields), ...mobs.val.filter(isShown)]
            : (groupNow()?.fields ?? mobs.val);
    const word = (n) => (isSearching() ? (n === 1 ? "line" : "lines") : (groupNow()?.word ?? mobWord)(n));
    const choice = (id, label, key) => ({
        id,
        label,
        art: img({ alt: "", src: () => (key() ? pictureIn(key(), CHOICE) : "") }),
    });
    const firstMob = () => mobs.val[0] && `mob:${mobs.val[0].mobId}`;
    const rest = PressRest({
        press,
        things,
        word,
        stack: () => (isSearching() || !groupNow() ? mobs.val.filter(isShown).slice(0, 3) : [groupNow()]),
        picture: ({ picture, mobId }) => picture ?? `mob:${mobId}`,
        activeId: group,
        busy: () => bulk.status.val === "loading",
        tools: (ask) => [
            PressChoices({
                name: "Change all of",
                box: CHOICE,
                options: [
                    choice(KILLS, "Best kills", firstMob),
                    ...places.map(({ id, name, picture }) => choice(id, name, () => picture)),
                ],
                picked: () => (isSearching() ? null : group.val),
                onPick: (id) => (group.val = id),
                disabled: isSearching,
            }),
            // Nothing here has a max, so a number for all asks only before it lowers.
            SetAllLevels({
                press,
                ask,
                bulk,
                lines: things,
                word,
                isLevel: () => false,
                disabled: () => loading.val || !things().length,
                onDone: (result, all) => {
                    if (result?.ok) for (const { failure } of all) failure.val = "";
                },
            }),
        ],
        fieldWord: "Number",
    });
    const side = PressSide({ press, list, name: "Killroy", rest, detail });

    // ---- Reading ----
    const load = () =>
        run(async () => {
            const numbers = places.flatMap(allOf);
            const flips = places.map(({ flip }) => flip).filter(Boolean);
            const [held, best, byWorld] = await Promise.all([
                readGgaEntries(
                    "OptionsListAccount",
                    [...numbers, ...flips].map(({ index }) => String(index))
                ),
                gga("KRbest.h"),
                readCList("DeathNoteMobs"),
                Promise.all([loadArt("page", ["KillsSkullB"]), loadArt("town", ["Skull", "Tome"])]),
            ]);
            const seen = new Set();
            const all = toIndexedArray(byWorld).flatMap((group, world) =>
                toIndexedArray(group)
                    .filter((mobId) => typeof mobId === "string" && mobId.trim() && !seen.has(mobId) && seen.add(mobId))
                    .map((mobId) => ({ mobId, world }))
            );
            const names = all.length
                ? await readGgaEntries(
                      "MonsterDefinitionsGET.h",
                      all.map(({ mobId }) => mobId),
                      ["Name"]
                  )
                : {};
            const read = all.map(({ mobId, world }) => ({
                mobId,
                world,
                name: cleanName(names?.[mobId]?.Name || mobId),
                kills: toNum(best?.[mobId], 0),
            }));
            // The first monster tells whether the game hands them over; the others come as they are scrolled to.
            await loadArt(
                "mob",
                read.slice(0, 3).map(({ mobId }) => mobId)
            );
            pictures.val = Boolean(art.get("page:KillsSkullB") || (read[0] && art.get(`mob:${read[0].mobId}`)));
            for (const { index, valueState } of numbers) valueState.val = toNum(held?.[String(index)], 0);
            for (const { index, on } of flips) on.val = toNum(held?.[String(index)], 0) !== 0;
            const known = new Map(mobs.val.map((mob) => [mob.mobId, mob]));
            for (const { mobId, kills } of read) if (known.has(mobId)) known.get(mobId).valueState.val = kills;
            tiles({
                key: read.map(({ mobId, name, world }) => [mobId, name, world]),
                side,
                ids: [...places.map(({ id }) => id), ...read.map(({ mobId }) => `mob-${mobId}`)],
                make: () => {
                    mobs.val = read.map(({ kills, ...mob }) => {
                        const id = `mob-${mob.mobId}`;
                        return {
                            ...mob,
                            id,
                            path: `KRbest.h[${mob.mobId}]`,
                            max: null,
                            valueState: known.get(mob.mobId)?.valueState ?? van.state(kills),
                            failure: failures.of(id),
                        };
                    });
                    worlds.replaceChildren(
                        ...[...new Set(read.map(({ world }) => world))].map((world) => {
                            const own = mobs.val.filter((mob) => mob.world === world);
                            return PressPart(
                                { title: `Best kills, World ${world + 1}`, hidden: () => !own.some(isShown) },
                                BoxGrid({ box: MOB_BOX }, ...own.map(mobTile))
                            );
                        })
                    );
                },
            });
        });
    // Only the player's own Refresh takes back what failed: a refused undo reads the page too, and its reason stays.
    const refresh = () => {
        failures.clear();
        for (const { flip } of places) if (flip) flip.failed.val = null;
        return load();
    };
    load();

    return PressFrame({
        title: "Killroy",
        description: "Killroy's skulls, shop, records and best kills.",
        reads: "Killroy",
        load: refresh,
        busy: () => bulk.status.val === "loading",
        state: { loading, error },
        pictures,
        className: "killroy-page",
        list,
        side,
    });
};

export default definePage({
    id: "w2.killroy",
    world: 2,
    system: "Killroy",
    description: "Killroy skulls, shop upgrades, best scores and bonuses.",
    keywords: ["Skulls", "Skull Shop", "Best kills", "Airhorn"],
    component: KillroyTab,
});

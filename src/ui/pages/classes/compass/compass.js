/**
 * Classes - Compass (Wind Walker)
 *
 * One page, the Compass's paths as its tabs (Elemental, Fighter, Survival, Nomadic, Abominations), then the dust that
 * buys them and the medallions.
 *
 * Data sources:
 *   gga.Compass[0][n]               - Compass upgrade n's level (cList.CompassUpg: [0] name, [4] max level, 999999 for
 *                                     none, [10] its path, [11] its line; abominations past the last real one say
 *                                     "Titan_doesnt_exist")
 *   gga.Compass[3]                  - the medallions the player has: monster ids, as the game pushes them when one is
 *                                     picked up; the medallion bonuses count them live (Compass[3].length)
 *   cList.RANDOlist[112]            - the monsters that drop a medallion, in the order the game's medallion screen shows
 *   cList.MapAFKtarget[m]           - the monster map m fights, for a medallion's world
 *   gga.MonsterDefinitionsGET.h[id] - the monster's name
 *   gga.OptionsListAccount[357-362] - dust: Stardust, Moondust, Solardust, Cooldust, Novadust, collected in all
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { isSearching, shownBySearch } from "../../../menu/pageSearch.js";
import { gga, readCList, readGgaEntries } from "../../../services/api.js";
import { artReady } from "../../../services/gamePictures.js";
import { toIndexedArray } from "../../../utils/index.js";
import { NumberList } from "../../../components/views/account/components/NumberList.js";
import { AccountSection } from "../../../components/views/account/components/AccountSection.js";
import { AccountToggleRow } from "../../../components/views/account/components/AccountToggleRow.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { MobPicture } from "../../../components/views/account/components/MobPicture.js";
import {
    MasterclassPage,
    UpgradesPart,
    plural,
    readCompassPictures,
    readUpgrades,
} from "../../../components/views/account/masterclassParts.js";
import {
    cleanName,
    createStaticRowReconciler,
    oneAtATime,
    toNum,
    writeManyVerified,
} from "../../../components/views/account/accountShared.js";

const { div, span } = van.tags;

// The paths in the game's order, by the number in an upgrade's [10].
const PATHS = [
    { id: "elemental", label: "Elemental", keywords: ["Pathfinder", "Elemental Path"] },
    { id: "fighter", label: "Fighter", keywords: ["Fighter Path", "Tempest Damage"] },
    { id: "survival", label: "Survival", keywords: ["Survival Path", "Tempest Defence"] },
    { id: "nomadic", label: "Nomadic", keywords: ["Nomadic Path", "Moon of"] },
    {
        id: "abominations",
        label: "Abominations",
        keywords: ["Abomination Slayer"],
        words: ["abomination", "abominations"],
    },
];

const pathTab = (path, p) => ({
    ...path,
    part: ({ pending, reload, bulk, pictures, rowsOf, share }) =>
        UpgradesPart({
            levelsPath: "Compass[0]",
            definitions: "CompassUpg",
            only: (def) => Number(def[10]) === p,
            pictures: pictures({ kind: "compass" }),
            pictureNames: readCompassPictures,
            rowsOf,
            share,
            words: path.words ?? [`${path.label} upgrade`, `${path.label} upgrades`],
            pending,
            reload,
            bulk,
        }),
});

const DUST = [
    { key: "stardust", name: "Stardust", index: 357, picture: "0_x1" },
    { key: "moondust", name: "Moondust", index: 358, picture: "1_x1" },
    { key: "solardust", name: "Solardust", index: 359, picture: "2_x1" },
    { key: "cooldust", name: "Cooldust", index: 360, picture: "3_x1" },
    { key: "novadust", name: "Novadust", index: 361, picture: "4_x1" },
    { key: "total", name: "Dust collected", index: 362, picture: "" },
];

const DustTab = ({ pictures: picturesOf }) => {
    const pictures = picturesOf({ kind: "dust" });
    const list = NumberList({ pictures });
    return {
        content: list.node,
        load: async () => {
            const values = await Promise.all(DUST.map((dust) => gga(`OptionsListAccount[${dust.index}]`)));
            await pictures.load(DUST.map((dust) => dust.picture));
            list.show(
                DUST.map((dust, i) => ({
                    key: dust.key,
                    name: dust.name,
                    picture: dust.picture,
                    path: `OptionsListAccount[${dust.index}]`,
                    value: toNum(values[i], 0),
                }))
            );
        },
    };
};

const MEDALLIONS = "Compass[3]";
const WORLDS = 7;
const MEDAL_WORDS = ["medallion", "medallions"];

// A medallion's world (null: a boss or an event, which no world holds). The game's list runs world by world, each
// closed by its world's crystal (Crystal0 for World 1); after the last crystal, a world named in the id (mini3a,
// ChestA1, the game's "Bronze Chest (W1)"), else the world of a map that fights it (50 maps a world).
const worldsOf = (ids, mapTargets) => {
    const lastCrystal = ids.reduce((last, id, i) => (/^Crystal\d+$/.test(id) ? i : last), -1);
    let crystals = 0;
    return ids.map((id, i) => {
        if (i <= lastCrystal) return 1 + (/^Crystal\d+$/.test(id) ? crystals++ : crystals);
        const named = /^(?:w|mini|Chest[A-Z])(\d)/.exec(id);
        if (named) return Number(named[1]);
        const map = mapTargets.indexOf(id);
        return map >= 0 ? Math.floor(map / 50) + 1 : null;
    });
};

const readMedallions = async () => {
    const [rawList, rawTargets] = await Promise.all([
        gga("CustomLists.h.RANDOlist[112]"),
        gga("CustomLists.h.MapAFKtarget"),
    ]);
    const ids = toIndexedArray(rawList ?? []).map(String);
    const worlds = worldsOf(ids, toIndexedArray(rawTargets ?? []).map(String));
    const monsters = ids.length ? await readGgaEntries("MonsterDefinitionsGET.h", ids, ["Name"]) : {};
    // The game's chests say their world ("Bronze_Chest(W1)"); here the heading says it.
    const nameOf = (id) => cleanName(monsters[id]?.Name ?? monsters[id]?.h?.Name ?? id, id).replace(/\s*\(W\d+\)$/, "");
    return ids.map((id, i) => ({ id, name: nameOf(id), world: worlds[i] }));
};

// One switch per medallion (Owned or not), under its world. Every change starts from the list the game holds then and
// is refused if the game added one since (a medallion picked up meanwhile), so nothing it added is written over.
// Unlock all and a world's Unlock world add on one press; Lock all asks in the tray. All act on what the search shows.
const MedallionsTab = ({ pending, bulk, pictures: picturesOf }) => {
    // Its monster on each line, alive while the line is pointed at (as on the Death Note).
    const pictures = picturesOf({ kind: "mob" });
    const pictureOf = new Map();
    van.derive(() => {
        void artReady.val;
        pictureOf.forEach((picture) => picture.retry());
    });
    const owned = van.state([]);
    const medallions = van.state([]);
    const rowOf = new Map();
    const groups = [...Array.from({ length: WORLDS }, (_, w) => w + 1), null].map((world) => {
        const node = div();
        return { world, node, reconcile: createStaticRowReconciler(node), ids: van.state([]) };
    });
    const isOwned = (id) => owned.val.includes(id);
    const shown = (ids = medallions.val.map((medal) => medal.id)) => ids.filter((id) => shownBySearch(rowOf.get(id)));

    const readOwned = async () => {
        const raw = await gga(MEDALLIONS);
        if (raw === null || raw === undefined) throw new Error("Couldn't read the medallions. Refresh.");
        return { raw, held: toIndexedArray(raw).map(String) };
    };
    // One change at a time, each from what the game holds when its turn comes; after it, worked or not, the switches
    // show what the game holds.
    const inTurn = oneAtATime();
    const change = (ids, on) =>
        inTurn(async () => {
            try {
                const { raw, held } = await readOwned();
                const next = on
                    ? [...held, ...ids.filter((id) => !held.includes(id))]
                    : held.filter((id) => !ids.includes(id));
                if (next.length === held.length) return { cancelled: true };
                await writeManyVerified([{ path: MEDALLIONS, value: next, expect: raw }]);
                owned.val = next; // read back by the write, so a failed read after it can't leave the switches stale
                return { ok: true };
            } finally {
                await readOwned().then(
                    ({ held }) => (owned.val = held),
                    () => {}
                );
            }
        });

    const MedalRow = (medal) => {
        const picture = pictures.shown.val ? MobPicture(medal.id) : null;
        if (picture) pictureOf.set(medal.id, picture);
        const row = AccountToggleRow({
            info: [picture?.box, span({ class: "account-row__name" }, medal.name)],
            rowProps: picture ? { onmouseenter: picture.play, onmouseleave: picture.stop } : {},
            // Only an owned one says so; the switch already shows the rest aren't.
            words: ["Owned", ""],
            name: medal.name,
            checked: () => isOwned(medal.id),
            write: (on) => change([medal.id], on),
        });
        rowOf.set(medal.id, row);
        return row;
    };

    let read = [];
    const showRows = () =>
        groups.forEach((group) => {
            const own = read.filter((medal) => medal.world === group.world);
            group.reconcile(`${pictures.shown.val}|${own.map((medal) => `${medal.id}:${medal.name}`).join("|")}`, () =>
                own.map(MedalRow)
            );
            group.ids.val = own.map((medal) => medal.id);
        });
    // The open tab's pictures may tell only after this one's rows stand that the game hands them over: the rows get
    // their boxes then, before anyone sees them.
    van.derive(showRows);

    const unlockButton = (label, ids) =>
        ActionButton({
            label,
            status: bulk.status,
            // Nothing to unlock comes first: a heading's button is built with the page, before it can say it's reading.
            disabled: () => shown(ids()).every(isOwned) || pending(),
            onClick: (e) => {
                e.preventDefault();
                return bulk.run(() => change(shown(ids()), true));
            },
        });

    const Group = (group) =>
        div(
            { hidden: () => !group.ids.val.length },
            AccountSection({
                title: group.world ? `World ${group.world}` : "Bosses and events",
                // The count beside the name; the section's own button at the right end, short enough to
                // stay on the heading's line at 400 px.
                note: () => `${group.ids.val.filter(isOwned).length} / ${group.ids.val.length}`,
                meta: unlockButton(group.world ? "Unlock world" : "Unlock", () => group.ids.val),
                body: group.node,
            })
        );

    return {
        content: div({ class: "account-page-pane" }, ...groups.map(Group)),
        // A reload waits for the changes queued or running (#470).
        busy: () => bulk.status.val === "loading" || inTurn.busy(),
        load: async () => {
            const next = await readMedallions();
            await pictures.load(next.map((medal) => medal.id));
            read = next;
            showRows();
            medallions.val = next;
            // Read in turn with the changes, so a read from before a switch's save never lands after it.
            await inTurn(async () => (owned.val = (await readOwned()).held));
        },
        toolsLabel: () => {
            const n = shown().length;
            return isSearching() ? `${n} matching ${MEDAL_WORDS[n === 1 ? 0 : 1]}` : `All ${plural(n, MEDAL_WORDS)}`;
        },
        tools: (ask) => {
            const lockAll = ActionButton({
                label: "Lock all",
                variant: "danger",
                status: bulk.status,
                disabled: () => pending() || !shown().some(isOwned),
                onClick: (e) => {
                    e.preventDefault();
                    const ids = shown().filter(isOwned);
                    ask({
                        question: `Lock ${plural(ids.length, MEDAL_WORDS)}?`,
                        confirmLabel: ids.length === 1 ? "Lock it" : "Lock them",
                        from: lockAll,
                        onConfirm: () => bulk.run(() => change(ids, false)),
                    });
                },
            });
            return div(
                { class: "tabbed-list__tool-group" },
                unlockButton("Unlock all", () => medallions.val.map((medal) => medal.id)),
                lockAll
            );
        },
    };
};

const TABS = [
    ...PATHS.map(pathTab),
    { id: "dust", label: "Dust", part: DustTab, keywords: ["Stardust", "Novadust"] },
    { id: "medallions", label: "Medallions", part: MedallionsTab, keywords: ["Medallion", "Tempest Medallions"] },
];

// Its lines, for the menu's search, each with its tab: a hit opens there, with all of that tab's rows.
const lines = async () => {
    const definitions = readCList("CompassUpg");
    const ofPath = async ({ id }, p) =>
        (
            await readUpgrades({
                definitions: "CompassUpg",
                only: (def) => Number(def[10]) === p,
                share: () => definitions,
            })
        ).map(({ name, bonus }) => [name, bonus, id]);
    return [
        ...(await Promise.all(PATHS.map(ofPath))).flat(),
        ...(await readMedallions()).map(({ name }) => [name, "", "medallions"]),
    ];
};

export default definePage({
    id: "classes.compass",
    world: "classes",
    system: "Compass",
    description: "The Wind Walker's Compass upgrades, dust and medallions.",
    keywords: ["Wind Walker", "Windwalker", "Tempest", "Masterclass"],
    tabs: TABS.map(({ id, label, keywords }) => ({ id, label, keywords })),
    lines,
    component: () =>
        MasterclassPage({
            name: "Compass",
            page: "classes.compass",
            description: "The Wind Walker's Compass upgrades, dust and medallions.",
            automation: { page: "automation.masterclasses", tab: "compass" },
            tabs: TABS,
            // Seven tabs, wider still with the search's counts: they wrap rather than run off the panel.
            wrap: true,
        }),
});

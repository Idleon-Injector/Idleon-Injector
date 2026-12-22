/**
 * W4 - Breeding › Mobs (the game's code, the id and this file still say pets)
 *
 * Data sources:
 *   cList.PetStats[w][p][0]   - the monster id of world w's mob p
 *   gga.Breeding[4 + w][p]    - its DNA level
 *   gga.Breeding[13 + w][p]   - its breedability
 *   gga.Breeding[22 + w][p]   - its shiny days
 *   gga.MonsterDefinitionsGET - the monster's name
 *
 * The game's worlds are tabs; one mob per line, its DNA level, then breedability and shiny days (the progress the game
 * counts toward the next multi and shiny level, so the quiet columns).
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { gga } from "../../../services/api.js";
import { loadArt } from "../../../services/gamePictures.js";
import { toIndexedArray } from "../../../utils/index.js";
import { ValueTableHead, ValueTableRow } from "../../../components/views/account/EditableFieldsRow.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { loadPictures } from "../../../components/views/account/components/GamePicture.js";
import { MobPicture } from "../../../components/views/account/components/MobPicture.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import { readMobs } from "../../../components/views/account/mobs.js";
import { TabbedList } from "../../../components/views/account/tabShared.js";
import { createStaticRowReconciler, toInt, toNum } from "../../../components/views/account/accountShared.js";

const { div, span } = van.tags;

// The breeding screen's four worlds of mobs.
const WORLDS = [1, 2, 3, 4];
const FIELDS = [
    { key: "dna", label: "DNA", base: 4 },
    { key: "breedability", label: "Breedability", base: 13, formatted: true, quiet: true },
    { key: "shiny", label: "Shiny days", base: 22, formatted: true, quiet: true },
];

const PetsTab = () => {
    const { loading, error, run } = useAccountLoad({ label: "Breeding mobs" });
    const states = new Map();
    const stateOf = (key) => {
        if (!states.has(key)) states.set(key, Object.fromEntries(FIELDS.map((field) => [field.key, van.state(0)])));
        return states.get(key);
    };
    const listNodes = WORLDS.map(() => div());
    const reconcilers = listNodes.map((node) => createStaticRowReconciler(node));

    // Each mob as it stands in the game, alive while its row is pointed at (as on the Death Note). A tab's stills are
    // asked for when it opens; its rows keep their room for them.
    const activeTab = van.state(`w${WORLDS[0]}`);
    const pictures = van.state(false);
    const mobs = WORLDS.map(() => []);
    const pictureOf = WORLDS.map(() => new Map());
    const showPictures = async (w) => {
        await loadArt(
            "mob",
            mobs[w].map((mob) => mob.id)
        );
        pictureOf[w].forEach((picture) => picture.retry());
    };

    const PetRow = ({ world, index, id, name }) => {
        const picture = pictures.val ? MobPicture(id) : null;
        if (picture) pictureOf[world].set(index, picture);
        const at = (field) => `Breeding[${field.base + world}][${index}]`;
        return ValueTableRow({
            name,
            info: [picture?.box, span({ class: "account-row__name" }, name)],
            rowProps: picture ? { onmouseenter: picture.play, onmouseleave: picture.stop } : {},
            fields: FIELDS.map((field) => ({
                ...field,
                valueState: stateOf(`${world}:${index}`)[field.key],
                paths: [at(field)],
            })),
            read: async () => {
                const values = await Promise.all(FIELDS.map((field) => gga(at(field))));
                return Object.fromEntries(FIELDS.map((field, i) => [field.key, toNum(values[i], 0)]));
            },
            // Set all sets each mob's DNA; its breedability and shiny days stay its own.
            setAll: "dna",
        });
    };

    const load = async () =>
        run(async () => {
            const [rawBreeding, worlds] = await Promise.all([gga("Breeding"), readMobs()]);
            const breeding = toIndexedArray(rawBreeding ?? []);
            worlds.forEach((pets, w) => (mobs[w] = pets));
            const open = WORLDS.findIndex((world) => `w${world}` === activeTab.val);
            await loadPictures(
                "mob",
                mobs[open].map((mob) => mob.id),
                pictures
            );

            worlds.forEach((pets, w) => {
                reconcilers[w](`${pictures.val}|${pets.map((pet) => `${pet.index}:${pet.id}`).join("|")}`, () =>
                    pets.map((pet) => PetRow({ ...pet, world: w }))
                );
                for (const pet of pets) {
                    const state = stateOf(`${w}:${pet.index}`);
                    for (const field of FIELDS) {
                        const raw = toIndexedArray(breeding[field.base + w] ?? [])[pet.index];
                        state[field.key].val = field.formatted ? toNum(raw, 0) : toInt(raw, { min: 0 });
                    }
                }
            });
            // The open world's rows show what came in, a picture that failed last time too; the tab may have changed.
            if (pictures.val) void showPictures(WORLDS.findIndex((world) => `w${world}` === activeTab.val));
        });

    load();

    return PersistentAccountListPage({
        rootClass: "tab-container scroll-container breeding-pets-tab",
        title: "Mobs",
        description: "Each breeding mob's DNA level, breedability and shiny days.",
        actions: RefreshButton({ onRefresh: load, disabled: () => loading.val }),
        state: { loading, error },
        loadingText: "Reading the mobs",
        errorTitle: "Couldn't read the mobs",
        initialWrapperClass: "account-list",
        body: div(
            { class: "account-list account-list--tabbed" },
            TabbedList({
                name: "Breeding mobs",
                activeId: activeTab,
                onTab: (id) => pictures.val && void showPictures(WORLDS.findIndex((world) => `w${world}` === id)),
                setAll: { word: (n) => `mob${n === 1 ? "" : "s"}`, placeholder: "DNA" },
                tabs: WORLDS.map((world, w) => ({
                    id: `w${world}`,
                    label: `World ${world}`,
                    content: [
                        ValueTableHead({ name: "Mob", columns: FIELDS.map((field) => field.label) }),
                        listNodes[w],
                    ],
                })),
            })
        ),
    });
};

// Its lines, for the menu's search.
const lines = async () => (await readMobs()).flat().map(({ name }) => [name]);

export default definePage({
    id: "w4.breeding.pets",
    world: 4,
    system: "Breeding",
    tab: "Mobs",
    description: "Each mob's DNA level, breedability and shiny days.",
    keywords: ["Shiny mobs", "Breedability", "DNA"],
    lines,
    component: PetsTab,
});

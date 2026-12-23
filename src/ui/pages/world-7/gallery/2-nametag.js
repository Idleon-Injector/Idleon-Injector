import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { gga, readGgaEntries } from "../../../services/api.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { rowPictures } from "../../../components/views/account/components/GamePicture.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import { ListPanel } from "../../../components/views/account/tabShared.js";
import { SimpleNumberRow } from "../../../components/views/account/SimpleNumberRow.js";
import {
    cleanName,
    createStaticRowReconciler,
    getOrCreateState,
    toInt,
    itemKeys,
} from "../../../components/views/account/accountShared.js";
import { toIndexedArray } from "../../../utils/index.js";

const { div } = van.tags;

const NAMETAG_COUNTS_PATH = "Spelunk[17]";
const ITEM_DEFS_PATH = "ItemDefinitionsGET.h";
// The game names nametag 6 "EquipmentNametag6b" (there is no EquipmentNametag6); its count is still Spelunk[17][6].
const NAMETAG_KEY_PATTERN = /^EquipmentNametag(\d+)b?$/;

const buildNametagCatalog = (rawItemDefs) =>
    Object.entries(rawItemDefs && typeof rawItemDefs === "object" ? rawItemDefs : {})
        .map(([itemId, raw]) => {
            const def = raw?.h ?? raw;
            const match = itemId.match(NAMETAG_KEY_PATTERN);
            if (!match) return null;

            return {
                itemId,
                nametagNumber: Number(match[1]),
                name: cleanName(
                    def?.displayName || def?.DisplayName || def?.name || def?.Name || def?.desc_line1 || itemId
                ),
                defId: def?.ID ?? null,
            };
        })
        .filter(Boolean)
        .sort((a, b) => a.nametagNumber - b.nametagNumber);

// Only the nametags' names: the game's whole item table is most of a megabyte.
const NAMETAG_KEYS = [...itemKeys("EquipmentNametag"), "EquipmentNametag6b"];
const readNametags = async () =>
    buildNametagCatalog(await readGgaEntries(ITEM_DEFS_PATH, NAMETAG_KEYS, ["displayName", "desc_line1"]));

const NametagRow = ({ row, amountState, pictures }) =>
    SimpleNumberRow({
        entry: {
            ...row,
            path: `${NAMETAG_COUNTS_PATH}[${row.nametagNumber}]`,
            formatted: false,
            leading: () => pictures.of(row.itemId),
            rowClass: () => `account-row--wide-controls ${pictures.rowClass()}`,
        },
        valueState: amountState,
    });

const NametagTab = () => {
    const { loading, error, run } = useAccountLoad({ label: "Nametags" });
    const amountStates = new Map();
    const catalogState = van.state([]);
    const pictures = rowPictures({ kind: "item", box: 48, size: 40 });
    const listNode = div();
    const reconcileNametagRows = createStaticRowReconciler(listNode);
    let catalogCache = [];

    const reconcileRows = () => {
        reconcileNametagRows(catalogCache.map((row) => row.itemId).join("|"), () =>
            catalogCache.map((row) =>
                NametagRow({
                    row,
                    pictures,
                    amountState: getOrCreateState(amountStates, row.nametagNumber),
                })
            )
        );
    };

    const load = async () =>
        run(async () => {
            const [catalog, rawCounts] = await Promise.all([readNametags(), gga(NAMETAG_COUNTS_PATH)]);
            catalogCache = catalog;
            await pictures.load(catalogCache.map((row) => row.itemId));
            catalogState.val = catalogCache;

            const counts = toIndexedArray(rawCounts ?? []);
            for (const row of catalogCache) {
                getOrCreateState(amountStates, row.nametagNumber).val = toInt(counts[row.nametagNumber], { min: 0 });
            }

            reconcileRows();
        });

    load();

    return PersistentAccountListPage({
        rootClass: "tab-container scroll-container",
        title: "Nametag",
        description: "How many of each nametag you have delivered.",
        actions: RefreshButton({ onRefresh: load, disabled: () => loading.val }),
        state: { loading, error },
        loadingText: "Reading nametags",
        errorTitle: "Couldn't read nametags",
        initialWrapperClass: "account-list",
        body: div(
            { class: "account-list account-list--tabbed" },
            ListPanel({
                body: listNode,
                empty: () => (catalogState.val.length ? null : "No nametags found"),
                setAll: { word: (n) => (n === 1 ? "nametag" : "nametags"), placeholder: "Amount" },
            })
        ),
    });
};

// Its lines, for the menu's search.
const lines = async () => (await readNametags()).map(({ name }) => [name]);

export default definePage({
    id: "w7.gallery.nametag",
    world: 7,
    system: "Gallery",
    tab: "Nametag",
    description: "How many of each nametag you have delivered.",
    keywords: ["Nametags"],
    lines,
    component: NametagTab,
});

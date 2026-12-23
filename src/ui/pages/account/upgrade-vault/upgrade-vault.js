/**
 * Account - Upgrade Vault
 *
 * The game's vault: every upgrade as its picture, in the game's order (cList.UpgradeVault), each with its level
 * (gga.UpgVault, by index) against its real max. The game's three Vault Masteries close a part each. A pressed upgrade
 * shows on the right (PressPage): what it gives at its level, and its level. With none pressed the same place maxes all of
 * them, or the ones the top bar's search shows.
 *
 *   UpgradeVault[i]: [0] name, [4] base max, [9] and [10] the game's two lines about it
 *   VaultUpgMaxLV = the real max (with every bonus that raises it); VaultUpgBonus = what the upgrade gives now
 */
import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { readCList, readComputedMany } from "../../../services/api.js";
import { art, loadArt, NOTHING } from "../../../services/gamePictures.js";
import { isSearching, shownBySearch } from "../../../menu/pageSearch.js";
import { ClampedLevelRow } from "../../../components/views/account/ClampedLevelRow.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import {
    pictureAt,
    PressAll,
    PressGrid,
    PressHead,
    PressSide,
    PressTile,
    usePress,
} from "../../../components/views/account/components/PressPage.js";
import { ToolsTray } from "../../../components/views/account/tabShared.js";
import { EmptyState } from "../../../components/EmptyState.js";
import {
    bonusText,
    cleanName,
    createIndexedStateGetter,
    getOrCreateState,
    largeFormatter,
    linesOf,
    readLevelDefinitions,
    runBulkSet,
    sentencesOf,
    toNum,
    useWriteStatus,
    writeVerified,
} from "../../../components/views/account/accountShared.js";

const { div, h2, img, span } = van.tags;

// An upgrade's picture in the game (VaultUpg0.png), and how big it is drawn: in the grid, and on the right (`big` is
// what the right side gives a small picture).
const WIDTH = 51;
const HEIGHT = 56;
const TILE = 1.5;
const bigScale = (big) => Math.max(2, big - 2);
const stackScale = (big) => Math.max(TILE, big - 3);

/** An upgrade's name: some end in "$", where the game writes a live count ("Mining Payday - 12M ores mined"). */
const nameOf = (definition) => cleanName(definition[0], "", { stripMarker: true }).replace(/\$$/, "");

/*
 * What the game says of an upgrade, in sentences: its two lines are one text, which breaks where the first ran full
 * ("Sword, Heart," / "Target, and Shield Stamps"). A sentence, or the brackets in one, about what the game counts live
 * goes ("$% Coins", "(Total:+^%)"): the menu has no number for it. Only the discount's `$` is worked out from its level.
 */
const LIVE = /[$^~&]/;
const DISCOUNT = 13;
const saysOf = (definition, index) => {
    const first = String(definition[9] ?? "");
    const second = String(definition[10] ?? "").replace(/^_$/, "");
    // Some second lines start a sentence the first didn't end, and one goes on with a capital.
    const stop = /^(You'll|Go|\$%)_/.test(second) && !/[.!?]$/.test(first) ? "." : "";
    const text = `${first}${stop}_${second.replace(/^You've/, "you've")}`.replace(/_?\([^)]*[$^~&][^)]*\)/g, "");
    return sentencesOf(index === DISCOUNT ? text.replace("$", "{") : text).filter((sentence) => !LIVE.test(sentence));
};
/** Its first sentence without the number, as a search and a page without the game's answer say it. */
const bonusOf = (says) => bonusText(says[0]);
/** The same with the number the game writes there: `{` is the bonus, `}` the multiplier it makes. */
const bonusNow = (says, index, bonus) => {
    const plain = (n) => (n < 1e6 ? n.toLocaleString("en-US", { maximumFractionDigits: 2 }) : largeFormatter(n));
    // The vault's discount as the game writes it: a bonus of 100 halves the price.
    const shown = index === DISCOUNT ? 100 * (1 - 1 / (1 + bonus / 100)) : bonus;
    return says[0]
        .replace("{", plain(shown))
        .replace("}", plain(1 + bonus / 100))
        .replace(/\.$/, "");
};

const upgradeWord = (n) => `vault upgrade${n === 1 ? "" : "s"}`;
const levelPath = (upgrade) => `UpgVault[${upgrade.index}]`;

const UpgradeVaultTab = () => {
    const upgrades = van.state([]);
    const { loading, error, run } = useAccountLoad({ label: "Upgrade Vault" });
    const { status: maxAllStatus, run: runMaxAll } = useWriteStatus();
    const getLevelState = createIndexedStateGetter();
    const getRealMaxState = createIndexedStateGetter();
    const bonuses = createIndexedStateGetter(null);
    const failures = new Map();
    const failureOf = (upgrade) => getOrCreateState(failures, upgrade.index, "");
    const levelOf = (upgrade) => getLevelState(upgrade.index).val;
    const maxOf = (upgrade) => getRealMaxState(upgrade.index).val;
    const full = (upgrade) => levelOf(upgrade) >= maxOf(upgrade);
    // Whether the game hands its pictures over; without them (no game yet) names and levels stand alone.
    const pictures = van.state(false);
    const press = usePress({ want: (names) => loadArt("vault", names) });
    const picture = (upgrade, scale) => pictureAt(`vault:${upgrade.index}`, WIDTH * scale, HEIGHT * scale);

    // What each upgrade gives at its level. A Mastery raises the others, so all are read after any level changed; the
    // newest read wins. Without an answer the bonus shows without its number.
    let reads = 0;
    const readBonuses = async (rows = upgrades.val) => {
        const mine = ++reads;
        const read = await readComputedMany(
            "summoning",
            "VaultUpgBonus",
            rows.map(({ index }) => [index, 0])
        ).catch(() => []);
        if (mine !== reads) return;
        rows.forEach(({ index }, i) => (bonuses(index).val = read[i]?.ok ? toNum(read[i].value) : null));
    };

    // ---- The grid ----
    const upgradeTile = (upgrade) =>
        PressTile({
            press,
            id: String(upgrade.index),
            name: upgrade.name,
            // At its max the level steps back; one that can still go up reads first.
            note: () =>
                span(
                    { class: full(upgrade) ? "vault-level" : "vault-level is-short" },
                    span(levelOf(upgrade).toLocaleString("en-US")),
                    ` / ${maxOf(upgrade).toLocaleString("en-US")}`
                ),
            picture: String(upgrade.index),
            art: () => picture(upgrade, TILE),
            search: upgrade.says.join(" "),
            failed: () => (failureOf(upgrade).val ? "Not saved" : ""),
            bare: () => levelOf(upgrade) === 0,
        });
    const parts = div();
    // The parts end where the game's own colours for them do: at each Mastery, which raises the ones above it.
    const makeParts = (rows) => {
        const made = [[]];
        for (const upgrade of rows) {
            made[made.length - 1].push(upgrade);
            if (/^Vault Mastery/.test(upgrade.name)) made.push([]);
        }
        return made
            .filter((part) => part.length)
            .map((part) => {
                const last = part[part.length - 1].name;
                const tiles = part.map(upgradeTile);
                return div(
                    {
                        class: "account-section press-part",
                        hidden: () => isSearching() && !tiles.some((tile) => shownBySearch(tile)),
                    },
                    div(
                        { class: "account-section__header" },
                        h2(
                            { class: "account-section__title" },
                            /^Vault Mastery/.test(last) ? `Up to ${last}` : "Upgrades"
                        ),
                        span(
                            { class: "account-section__note" },
                            () => `${part.filter(full).length} of ${part.length} at max`
                        )
                    ),
                    PressGrid({}, ...tiles)
                );
            });
    };

    // ---- A pressed upgrade: what it gives, its level up to its max. ----
    const upgradeDetail = (upgrade) => {
        const [, ...more] = upgrade.says;
        return ClampedLevelRow({
            valueState: getLevelState(upgrade.index),
            write: async (level) => {
                const saved = await writeVerified(levelPath(upgrade), level);
                void readBonuses();
                return saved;
            },
            max: () => maxOf(upgrade),
            maxAction: true,
            more: false,
            failure: failureOf(upgrade),
            rowClass: "press-values",
            renderInfo: () =>
                PressHead({
                    art: img({ alt: "", src: () => picture(upgrade, bigScale(press.sizes.val.big)) }),
                    name: upgrade.name,
                    lines: [
                        () => {
                            const bonus = bonuses(upgrade.index).val;
                            return bonus === null
                                ? bonusOf(upgrade.says)
                                : bonusNow(upgrade.says, upgrade.index, bonus);
                        },
                        ...(more.length ? [more.join(" ")] : []),
                    ],
                }),
            renderExtraActions: () => span({ class: "press-values__label", "aria-hidden": "true" }, "Level"),
            inputProps: { "aria-label": `${upgrade.name} level` },
        });
    };

    // ---- Nothing pressed: all of them, or the ones the top bar's search shows. ----
    const shown = () => upgrades.val.filter(({ index }) => shownBySearch(press.tiles.get(String(index))?.node));
    const atMax = (upgrade) => levelOf(upgrade) === maxOf(upgrade);
    // Max all only raises (and brings a level above its max down to it), so it runs on one press.
    // Not while the vault is read again: the max a bonus moved shows only after that read.
    const unread = () => loading.val || Boolean(error.val);
    const doMaxAll = () =>
        runMaxAll(async () => {
            if (unread()) return { cancelled: true };
            const rows = shown();
            await runBulkSet({
                entries: rows,
                getTargetValue: maxOf,
                getValueState: (upgrade) => getLevelState(upgrade.index),
                getPath: levelPath,
            }).finally(() => {
                // One that is at its max now is saved, whatever its own last save said.
                for (const upgrade of rows) if (atMax(upgrade)) failureOf(upgrade).val = "";
                void readBonuses();
            });
        });
    const firstArt = (i) => {
        const upgrade = shown()[i];
        return upgrade ? picture(upgrade, stackScale(press.sizes.val.big)) : NOTHING;
    };
    const tray = ToolsTray({
        activeId: van.state(""),
        toolsLabel: () => {
            const n = shown().length;
            return isSearching() ? `${n} matching ${upgradeWord(n)}` : `All ${n} ${upgradeWord(n)}`;
        },
        tools: () => [
            ActionButton({
                label: "Max all",
                status: maxAllStatus,
                disabled: () => unread() || !shown().length || shown().every(atMax),
                onClick: (e) => {
                    e.preventDefault();
                    return doMaxAll();
                },
            }),
            span({ class: "press-values__line", "data-undo-line": "" }),
        ],
    });
    const rest = div(
        { class: "press-values press-values--all" },
        div(
            { class: "press-head__art press-stack", "aria-hidden": "true" },
            ...[2, 1, 0].map((i) => img({ alt: "", hidden: () => !shown()[i], src: () => firstArt(i) }))
        ),
        div({ class: "press-values__where" }, () => `${shown().filter(full).length} at max`),
        tray.node
    );

    const list = div(
        { class: () => `tabbed-list no-tabs has-tools${isSearching() ? " is-searching" : ""}` },
        div(
            { class: "tabbed-list__head" },
            div(
                { class: "press-line", hidden: () => !press.sheet.val },
                PressAll(press, () => `Change all ${shown().length} ${upgradeWord(shown().length)}`)
            )
        ),
        div({ class: "tabbed-list__body" }, parts, () =>
            loading.val || upgrades.val.length
                ? span({ hidden: true })
                : EmptyState({ title: "No vault upgrades found" })
        )
    );
    const side = PressSide({
        press,
        list,
        name: "Vault upgrade",
        rest,
        detail: (id) => upgradeDetail(upgrades.val.find(({ index }) => String(index) === id)),
        on: () => upgrades.val.length > 0,
    });

    let signature = "";
    const load = () =>
        run(async () => {
            const rows = await readLevelDefinitions({
                levelsPath: "UpgVault",
                definitionsPath: "UpgradeVault",
                mapEntry: ({ definition, rawLevel, index }) => {
                    const name = nameOf(definition);
                    if (!name || toNum(definition[4]) <= 0) return null;
                    return { index, name, says: saysOf(definition, index), level: toNum(rawLevel) };
                },
            });
            const maxes = await readComputedMany(
                "summoning",
                "VaultUpgMaxLV",
                rows.map(({ index }) => [index, 0])
            );
            const failed = maxes.findIndex((item) => !item?.ok);
            if (failed >= 0) throw new Error(`VaultUpgMaxLV failed for upgrade ${rows[failed].index}`);

            // The first ones are asked before the grid shows, so no tile gains its picture's room later and moves.
            await loadArt(
                "vault",
                rows.slice(0, 40).map(({ index }) => String(index))
            );
            pictures.val = rows.some(({ index }) => art.get(`vault:${index}`));
            void press.again();
            rows.forEach(({ index, level }, i) => {
                getLevelState(index).val = level;
                getRealMaxState(index).val = Math.max(0, toNum(maxes[i].value));
            });
            const now = JSON.stringify(rows.map(({ index, name, says }) => [index, name, says]));
            if (now !== signature) {
                signature = now;
                side.forget();
                if (!rows.some(({ index }) => String(index) === press.open.val)) press.close();
                parts.replaceChildren(...makeParts(rows));
                upgrades.val = rows;
            }
            void readBonuses(rows);
        });
    load();
    // Only the player's own Refresh takes back what failed: a refused undo reads the page too, and its reason stays.
    const refresh = () => {
        for (const failure of failures.values()) failure.val = "";
        return load();
    };

    return PersistentAccountListPage({
        rootClass: "tab-container scroll-container press-page",
        title: "Upgrade Vault",
        description: "Vault upgrade levels, each up to its real max with every bonus counted.",
        actions: RefreshButton({
            onRefresh: refresh,
            disabled: () => loading.val || maxAllStatus.val === "loading",
        }),
        state: { loading, error },
        loadingText: "Reading the vault",
        errorTitle: "Couldn't read the vault",
        initialWrapperClass: "account-list",
        body: div(
            { class: () => `account-list account-list--tabbed vault-page${pictures.val ? "" : " no-pictures"}` },
            list,
            side
        ),
    });
};

// Its lines, for the menu's search.
const lines = async () =>
    linesOf(
        await readCList("UpgradeVault"),
        (upgrade, index) => toNum(upgrade[4]) > 0 && [nameOf(upgrade), bonusOf(saysOf(upgrade, index))]
    );

export default definePage({
    id: "account.upgradevault",
    world: "account",
    system: "Upgrade Vault",
    description: "Upgrade Vault upgrade levels, up to their real max.",
    keywords: ["Vault"],
    lines,
    component: UpgradeVaultTab,
});

/**
 * Orion's and Poppy's page, as their screens in the game show them: on a line of its own what the clicker has (feathers,
 * fish) as small pictures with their number, and under it its upgrades as the game's pictures in the game's lines
 * (PressPage.js). A pressed one shows on the right: its picture, what it gives in the game's words, its number. With none
 * pressed, the same place sets a whole group, never what the clicker has.
 */
import van from "../../../../vendor/van-1.6.0.js";
import { isSearching, shownBySearch } from "../../../../menu/pageSearch.js";
import { readGgaEntries } from "../../../../services/api.js";
import { art, loadArt, NOTHING } from "../../../../services/gamePictures.js";
import { formatNumber, formattedStep, noCommas } from "../../../../utils/numberFormat.js";
import { useAccountLoad } from "../accountLoadPolicy.js";
import {
    getOrCreateState,
    isOverLimit,
    joinClasses,
    largeFormatter,
    largeParser,
    resolveNumberInput,
    useWriteStatus,
    writeVerified,
} from "../accountShared.js";
import { SetAllTool, trayLabel } from "../BulkActionBar.js";
import { ClickerRow } from "../ClickerRow.js";
import { ListPanel, TabbedList, ToolsTray } from "../tabShared.js";
import { RefreshButton } from "./AccountPageChrome.js";
import { PersistentAccountListPage } from "./PersistentAccountListPage.js";
import {
    bigBox,
    pictureIn,
    notSaved,
    PressAll,
    PressChoices,
    PressGrid,
    PressHead,
    PressSide,
    PressTile,
    stackBox,
    stepFor,
    usePress,
} from "./PressPage.js";

const { div, h2, img, span } = van.tags;

/** A number under a picture: in full below 100,000, shortened above it (3.48T), as on Cards. */
export const amountText = (raw) => {
    const n = Number(raw);
    return n < 1e5 ? (Math.round(100 * n) / 100).toLocaleString("en-US") : largeFormatter(raw);
};

// The pressed one's field shows its number in full, up to one too long to read, and − and + move it by one, as on Cards.
export const FULL_BELOW = 1e15;
export const fullText = (raw) => (Number(raw) < FULL_BELOW ? Number(raw).toLocaleString("en-US") : largeFormatter(raw));
const toNumber = (raw, strict, float) => resolveNumberInput(noCommas(raw), { formatted: true, float, min: 0, strict });

/** The picture of what the clicker has, in its small tile. */
const SIGN = [52, 50];
/** The narrowest small tile a name like "Lifetime Bluefin" fits in, on two lines. */
const SIGN_FROM = 160;

/** How a group's tiles fit the list's room: how many to a line, how wide each is, and its picture's box and step. */
const fitTiles = ({ width, height }, { columns, narrow = columns, size, wide = null, tall = null }, count) => {
    const inner = Math.max(0, width - 16);
    const phone = inner < 480;
    const across = phone ? narrow : columns;
    // The groups' tiles are as wide as each other where the list has the room, so their pictures stand under each other.
    const tile = Math.floor(Math.min(inner / across, wide ?? Math.max(inner / 6, 190)));
    const room = tall ?? Math.max(80, (height - 190) / Math.ceil(count / across) - 74);
    const scale = stepFor(size, tile - 4, room);
    return { across, tile, scale, phone, box: size.map((side) => Math.round(side * scale)) };
};

/**
 * @param {object} opts
 * @param {string} opts.title
 * @param {string} opts.name what the list is, for its tabs ("Kangaroo")
 * @param {string} opts.description
 * @param {{ page: string, tab: string }} opts.automation
 * @param {object[]} opts.tabs each { id, label, values, parts }. `values`: what the clicker has, no upgrade
 *   (`amount`: its number's word, "Count" when not given). `parts`: its
 *   groups, each { id, label, word(n), fields, amount ("Level"), columns, narrow?, size: [w, h] of its biggest picture in
 *   the game's pixels, tall?: the most px a picture takes, wide?: the most px a tile takes }. A value or field is
 *   { index (OptionsListAccount), label, picture: "kind:name", formatted?, float?, search?, limit? }; `limit`: the most the
 *   save can take, where the game has no max (it only refuses more, as UpgradesPage's)
 * @param {() => Promise<Array<[number, string]>>} opts.gives what each field gives now, in the game's words, by index;
 *   read again after every save
 */
export const ClickerPage = ({ title, name, description, automation, tabs, gives }) => {
    const { loading, error, run } = useAccountLoad({ label: title });
    const bulk = useWriteStatus();
    const press = usePress();
    const activeTab = van.state(tabs[0].id);
    const tabNow = () => tabs.find(({ id }) => id === activeTab.val);
    const parts = tabs.flatMap((tab) => tab.parts);
    const fields = parts.flatMap((part) => part.fields);
    const values = tabs.flatMap((tab) => tab.values);

    const states = new Map([...values, ...fields].map(({ index }) => [index, van.state(undefined)]));
    const stateOf = ({ index }) => states.get(index);
    const failures = new Map();
    const failureOf = ({ index }) => getOrCreateState(failures, index, "");
    const lines = new Map();
    const lineOf = ({ index }) => getOrCreateState(lines, index, "");
    // The newest read wins, whichever answers last.
    let asked = 0;
    const readGives = async () => {
        const mine = ++asked;
        const read = await gives().catch(() => []);
        if (mine === asked) for (const [index, text] of read) lineOf({ index }).val = text;
    };

    const pathOf = ({ index }) => `OptionsListAccount[${index}]`;
    const onWrite = async (index, value) => {
        await writeVerified(pathOf({ index }), value);
        void readGives();
        return true;
    };

    // Whether the game hands the pictures over; without them (no game yet, an image it won't share) names stand alone.
    const pictures = van.state(false);
    const loadPictures = async () => {
        const byKind = {};
        for (const { picture } of [...values, ...fields]) {
            const [kind, each] = picture.split(":");
            (byKind[kind] ??= []).push(each);
        }
        await Promise.all(Object.entries(byKind).map(([kind, names]) => loadArt(kind, names)));
        pictures.val = fields.every(({ picture }) => art.get(picture));
    };

    const load = () =>
        run(async () => {
            const all = [...states.keys()];
            const [read] = await Promise.all([readGgaEntries("OptionsListAccount", all.map(String)), loadPictures()]);
            for (const index of all) states.get(index).val = read[String(index)] ?? 0;
            void readGives();
        });

    // Refresh also takes back why a save failed. The reading after an Undo the game refused doesn't: it says why there.
    const refresh = () => {
        for (const failure of failures.values()) failure.val = "";
        return load();
    };

    // ---- The list: what the clicker has, then its groups. ----
    const fits = new Map(
        parts.map((part) => [part, van.derive(() => fitTiles(press.room.val, part, part.fields.length))])
    );
    const tileOf = (field, opts) =>
        PressTile({
            press,
            id: String(field.index),
            name: field.label,
            note: () => amountText(stateOf(field).val ?? 0),
            search: field.search,
            failed: () => notSaved(failureOf(field).val),
            ...opts,
        });
    const valueLine = (tab) =>
        PressGrid(
            {
                className: "clicker-values",
                // Each over a tile of the first group, or over two of them where a name needs it; two to a line on a phone.
                style: () => {
                    const { tile, across, phone } = fits.get(tab.parts[0]).val;
                    const wide = phone ? Math.floor((tile * across) / 2) : tile < SIGN_FROM ? 2 * tile : tile;
                    return `--value: ${wide}px; --art-w: ${SIGN[0]}; --art-h: ${SIGN[1]}`;
                },
            },
            ...tab.values.map((field) => tileOf(field, { small: true, art: () => pictureIn(field.picture, SIGN) }))
        );
    const tiles = new Map(); // index -> tile
    // The group set at once with nothing pressed, by tab.
    const picked = new Map(tabs.map((tab) => [tab.id, van.state(tab.parts[0].id)]));
    const partNow = () => tabNow().parts.find(({ id }) => id === picked.get(activeTab.val).val);
    const partList = (tab, part) => {
        const fit = fits.get(part);
        const levels = part.amount === "Level";
        for (const field of part.fields)
            tiles.set(
                field.index,
                tileOf(field, {
                    ...(levels && { note: () => `Lv ${amountText(stateOf(field).val ?? 0)}` }),
                    art: () => pictureIn(field.picture, fit.val.box, fit.val.scale),
                })
            );
        const all = PressAll(press);
        all.addEventListener("click", () => (picked.get(tab.id).val = part.id));
        return div(
            { class: "account-section press-part clicker-part" },
            div({ class: "account-section__header" }, h2({ class: "account-section__title" }, part.label), all),
            PressGrid(
                {
                    style: () =>
                        `--columns: ${fit.val.across}; --tile: ${fit.val.tile}px; --art-w: ${fit.val.box[0]}; --art-h: ${fit.val.box[1]}`,
                },
                ...part.fields.map((field) => tiles.get(field.index))
            )
        );
    };
    const content = (tab) => [valueLine(tab), ...tab.parts.map((part) => partList(tab, part))];
    const list =
        tabs.length > 1
            ? TabbedList({
                  name,
                  activeId: activeTab,
                  onTab: press.close,
                  tabs: tabs.map((tab) => ({ id: tab.id, label: tab.label, content: content(tab) })),
              })
            : ListPanel({ body: content(tabs[0]) });

    // ---- The right side ----
    const partOf = (field) => parts.find((part) => part.fields.includes(field));
    // An upgrade as big as the biggest of its group allows; what the clicker has as big as itself allows.
    const bigArt = (field, box = bigBox(press)) =>
        pictureIn(field.picture, box, partOf(field) ? stepFor(partOf(field).size, ...box) : null);

    const detail = (id) => {
        const field = [...values, ...fields].find(({ index }) => String(index) === id);
        const word = partOf(field)?.amount ?? field.amount ?? "Count";
        return ClickerRow({
            field,
            fieldState: stateOf(field),
            onWrite,
            rowClass: "press-values",
            more: false,
            failure: failureOf(field),
            normalize: (raw) => {
                const next = toNumber(raw, true, field.float);
                if (isOverLimit(next, field.limit, stateOf(field).val))
                    throw new Error(`max ${formatNumber(field.limit)}`);
                return next;
            },
            adjustInput: (raw, delta, current) => {
                const from = toNumber(raw, false, field.float) ?? current;
                // One that stands above the limit already stays there.
                const within = (next) => Math.min(Math.max(field.limit ?? Infinity, from), Math.max(0, next));
                // Trillions of feathers go up by what their tile shows (1.69T to 1.7T), a bar by a tenth.
                if (!partOf(field))
                    return within(from + delta * (field.float && from < 1000 ? 0.1 : formattedStep(from)));
                return within(from < FULL_BELOW ? from + delta : from * (1 + delta / 100));
            },
            inputMode: field.float ? "float" : "int",
            inputProps: {
                formatter: fullText,
                parser: (text) => largeParser(noCommas(text)),
                "aria-label": `${field.label} ${word.toLowerCase()}`,
            },
            renderInfo: () =>
                PressHead({
                    art: img({ alt: "", src: () => bigArt(field) }),
                    name: field.label,
                    lines: [() => lineOf(field).val],
                }),
            renderExtraActions: () => span({ class: "press-values__label", "aria-hidden": "true" }, word),
        });
    };

    // With the top bar's search: what it shows, whichever group it stands in.
    const now = () =>
        isSearching()
            ? tabNow()
                  .parts.flatMap((part) => part.fields)
                  .filter((field) => shownBySearch(tiles.get(field.index)))
            : partNow().fields;
    const line = new Map(
        fields.map((field) => [
            field,
            {
                index: field.index,
                row: tiles.get(field.index),
                valueState: stateOf(field),
                max: null,
                min: 0,
                refuse: (value) => (value > (field.limit ?? Infinity) ? `max ${formatNumber(field.limit)}` : null),
                path: pathOf(field),
            },
        ])
    );
    const word = (n) => {
        const found = new Set(now().map(partOf));
        return found.size === 1 ? [...found][0].word(n) : n === 1 ? "line" : "lines";
    };
    const groupChoices = (tab) =>
        div(
            { class: "clicker-groups", hidden: () => activeTab.val !== tab.id },
            PressChoices({
                name: "Change all of",
                className: "press-jobs is-words",
                options: tab.parts.map(({ id, label }) => ({ id, label, art: null })),
                picked: () => (isSearching() ? null : picked.get(tab.id).val),
                onPick: (id) => (picked.get(tab.id).val = id),
                disabled: isSearching,
            })
        );
    const tray = ToolsTray({
        activeId: activeTab,
        busy: () => bulk.status.val === "loading",
        toolsLabel: () => trayLabel(now().length, word),
        tools: (activeId, ask) => {
            const amount = SetAllTool({
                ask,
                bulk,
                lines: () => now().map((field) => line.get(field)),
                word,
                placeholder: "Same for all",
                // A search can leave only what the clicker has, which it never sets.
                disabled: () => !now().length,
                onDone: (result, all) => {
                    if (result?.ok) for (const { index } of all) failureOf({ index }).val = "";
                    void readGives();
                },
            });
            // Enter in the field is its button.
            amount.addEventListener("keydown", (e) => {
                if (e.key !== "Enter" || e.target.tagName !== "INPUT") return;
                e.preventDefault();
                amount.querySelector(".account-btn").click();
            });
            return [
                ...tabs.filter((tab) => tab.parts.length > 1).map(groupChoices),
                span({ class: "press-values__label", "aria-hidden": "true" }, () => partNow().amount),
                amount,
                span({ class: "press-values__line", "data-undo-line": "" }),
            ];
        },
    });
    // A question is about the group it was asked for.
    van.derive(() => {
        void partNow();
        tray.drop();
    });
    const rest = div(
        { class: "press-values press-values--all" },
        div(
            { class: "press-head__art press-stack", "aria-hidden": "true" },
            ...[2, 1, 0].map((i) =>
                img({
                    alt: "",
                    hidden: () => !now()[i],
                    src: () => (now()[i] ? bigArt(now()[i], stackBox(press)) : NOTHING),
                })
            )
        ),
        tray.node
    );
    const side = PressSide({ press, list, name: "Upgrade", rest, detail });

    load();

    return PersistentAccountListPage({
        rootClass: "tab-container scroll-container press-page",
        title,
        automation,
        description,
        actions: RefreshButton({ onRefresh: refresh, disabled: () => loading.val || bulk.status.val === "loading" }),
        state: { loading, error },
        loadingText: `Reading ${title}`,
        errorTitle: `Couldn't read ${title}`,
        initialWrapperClass: "account-list",
        body: div(
            {
                class: () =>
                    joinClasses(
                        "account-list account-list--tabbed clicker-page press-boxed",
                        !pictures.val && "no-pictures"
                    ),
            },
            list,
            side
        ),
    });
};

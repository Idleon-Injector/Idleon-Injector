/**
 * Account - Cards
 *
 * Every card's amount (gga.Cards[0].h, by monster id), in the game's card regions (cList.CardStuff). A region is
 * picked on the list's head ("Region [Blunder Hills]", 14 of them, more than tabs hold); each card's line has its
 * amount and its tier, a step picker that sets the amount to the tier's least (base cards needed x 1, 3, 5, 16, 459,
 * 14645, plus one). The tray's All to gives the region's cards one tier, asking first when that lowers one; Set all
 * gives them one amount. Cards the game names nowhere are a last "Other cards" part.
 */
import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { fetchGamePictures, gga, readCList, readGgaEntries } from "../../../services/api.js";
import { paintFrame, toIndexedArray } from "../../../utils/index.js";
import { isSearching, shownBySearch } from "../../../menu/pageSearch.js";
import { EditableNumberRow } from "../../../components/views/account/EditableNumberRow.js";
import { AllToTool } from "../../../components/views/account/BulkActionBar.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import {
    cleanName,
    createStaticRowReconciler,
    getOrCreateState,
    resolveNumberInput,
    runBulkSet,
    toInt,
    unwrapH,
    useWriteStatus,
    writeVerified,
} from "../../../components/views/account/accountShared.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { RowTitles } from "../../../components/views/account/components/AccountRow.js";
import { StepPicker } from "../../../components/views/account/components/StepPicker.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import { TabbedList } from "../../../components/views/account/tabShared.js";

const { div, span, img } = van.tags;

const CARD_PATH = "Cards[0].h";
const TIER_MULTIPLIERS = [1, 3, 5, 16, 459, 14645];
const TIERS = TIER_MULTIPLIERS.map((_, i) => ({ value: i + 1, label: String(i + 1) }));
// The game's card regions in its order, each known by the letter of its first card's picture (CardsA0, CardsK1), so a
// region the game puts in (v145's Extreme Resources at 10) can't shift the names. A world's region is that world's
// name, as in the sidebar.
// ponytail: a region not listed here shows its cards in Other cards, by id, until it's added.
const CARD_REGIONS = [
    ["A", "Blunder Hills"],
    ["B", "Yum-Yum Desert"],
    ["C", "Easy Resources"],
    ["D", "Medium Resources"],
    ["E", "Frostbite Tundra"],
    ["F", "Hard Resources"],
    ["G", "Hyperion Nebula"],
    ["H", "Smolderin' Plateau"],
    ["I", "Spirited Valley"],
    ["J", "Shimmerfin Deep"],
    ["K", "Extreme Resources"],
    ["X", "Dungeons"],
    ["Z", "Bosses and Nightmares"],
    ["Y", "Events"],
].map(([letter, name]) => ({ key: `region-${letter}`, letter, name }));
const OTHER = { key: "other", name: "Other cards" };

const toUnwrappedIndexedArray = (value) => toIndexedArray(unwrapH(value));
// The last tier reached, 0 below the first. Chromium 87 (the Steam client) has no findLastIndex.
const tierOf = (amount, thresholds) =>
    thresholds.reduce((last, threshold, i) => (Number(amount) >= threshold ? i + 1 : last), 0);
const nextTierLine = (amount, thresholds) => {
    const tier = tierOf(amount, thresholds);
    const next = thresholds[tier];
    if (next === undefined) return "Top tier";
    return `${tier ? "Next tier" : "Tier 1"} at ${next.toLocaleString("en-US")}`;
};

/*
 * Card pictures, from the player's running game (never saved anywhere): the card inside the frame the game's card
 * screen gives its tier (CardsBorder2 for tier 1 up to CardsBorder7 for tier 6, no frame below tier 1), so the stars
 * read from the picture. A card the account has none of shows the game's blank card.
 */
const FRAMES = TIERS.map((tier) => String(tier.value + 1));
// The frame pictures' size in the game: the card (28x36) sits at its top left, the frame's line on the card's edge.
const FRAME_WIDTH = 31;
const FRAME_HEIGHT = 43;
// The most pictures the game puts in one strip (see getGamePictures).
const STRIP = 40;
const NOTHING = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
// The game's pictures by "kind:name": { image, x, width, height } in a strip, null for none, undefined while asked.
// Kept while the menu is open; a picture that came back null is asked again on the next load.
const art = new Map();
// Ticks as pictures come in, so the rows paint them.
const artReady = van.state(0);

/** Asks the game for the pictures not asked yet, STRIP at a time; each strip shows as soon as it's in. */
const loadArt = async (kind, names) => {
    const wanted = [...new Set(names)].filter((name) => !art.has(`${kind}:${name}`));
    wanted.forEach((name) => art.set(`${kind}:${name}`, undefined));
    for (let at = 0; at < wanted.length; at += STRIP) {
        const batch = wanted.slice(at, at + STRIP);
        const strip = await fetchGamePictures(kind, batch).catch(() => null);
        let image = null;
        if (strip?.png) {
            image = new Image();
            image.src = strip.png;
            await image.decode().catch(() => (image = null));
        }
        batch.forEach((name, i) => {
            const place = image && strip.pictures?.[i];
            art.set(`${kind}:${name}`, place ? { image, ...place } : null);
        });
        artReady.val++;
    }
};

const painted = new Map();
/**
 * A card, and its frame when it has one, as an image URL at the box's size: put together at the game's size, then
 * drawn as the pets page draws its pets (paintFrame), crisp at any screen scale. NOTHING while a picture is on its way.
 */
const paintCard = (cardKey, frameKey) => {
    const card = art.get(cardKey);
    const frame = frameKey ? art.get(frameKey) : null;
    if (!card || (frameKey && !frame)) return NOTHING;
    const ratio = window.devicePixelRatio || 1;
    const key = `${cardKey}|${frameKey}|${ratio}`;
    if (painted.has(key)) return painted.get(key);
    const base = document.createElement("canvas");
    base.width = FRAME_WIDTH;
    base.height = FRAME_HEIGHT;
    const pen = base.getContext("2d");
    pen.drawImage(card.image, card.x, 0, card.width, card.height, 0, 0, card.width, card.height);
    // The blank card is see-through black, drawn for the game's light card screen: on that light it's a grey card,
    // which stays plain on the menu's dark rows.
    if (cardKey === "card:Blank") {
        const shown = pen.getImageData(0, 0, card.width, card.height);
        for (let i = 0; i < shown.data.length; i += 4) {
            const alpha = shown.data[i + 3] / 255;
            if (!alpha) continue;
            for (let c = 0; c < 3; c++) shown.data[i + c] = Math.round(shown.data[i + c] * alpha + 255 * (1 - alpha));
            shown.data[i + 3] = 255;
        }
        pen.putImageData(shown, 0, 0);
    }
    if (frame) pen.drawImage(frame.image, frame.x, 0, frame.width, frame.height, 0, 0, frame.width, frame.height);
    // The box's art is 40x56 (cards.css).
    const out = document.createElement("canvas");
    out.width = Math.round(40 * ratio);
    out.height = Math.round(56 * ratio);
    paintFrame(out, base, 0, base.width, base.height);
    const url = out.toDataURL("image/png");
    painted.set(key, url);
    return url;
};

/**
 * The card's picture before its name, in the pets page's 56 px box on every row. Picking a tier changes only the
 * picture. With no pictures from the game (or none for this card) the box goes and the row is as it always was; that
 * hangs on the card's own picture, not its amount, so the name doesn't move when the amount crosses 0. The frames
 * and the blank card are all there when pictures is on.
 */
const CardPicture = (card, valueState, pictures) => {
    const shown = () => {
        artReady.val;
        const amount = Number(valueState.val);
        const tier = tierOf(amount, card.thresholds);
        return [amount > 0 ? `card:${card.picture}` : "card:Blank", tier > 0 ? `card-frame:${tier + 1}` : null];
    };
    return span(
        {
            class: "card-picture",
            "aria-hidden": "true",
            hidden: () => !pictures.val || (artReady.val, art.get(`card:${card.picture}`) === null),
        },
        img({ class: "card-picture__art", alt: "", src: () => paintCard(...shown()) })
    );
};

// A card: its picture, its name, how far the next tier is, its amount, and its tier as a step picker that sets the
// amount.
const CardRow = ({ card, valueState, pictures }) =>
    EditableNumberRow({
        valueState,
        normalize: (rawValue) => resolveNumberInput(rawValue, { min: 0, fallback: null }),
        write: (nextValue) => writeVerified(card.path, nextValue),
        renderInfo: () => [
            card.picture ? CardPicture(card, valueState, pictures) : null,
            RowTitles({
                name: card.name,
                note: card.thresholds ? () => nextTierLine(valueState.val, card.thresholds) : null,
            }),
        ],
        renderExtraActions: card.thresholds
            ? ({ applyValue }) =>
                  div(
                      { class: () => `card-tier${tierOf(valueState.val, card.thresholds) ? "" : " is-base"}` },
                      span({ class: "card-tier__label", "aria-hidden": "true" }, "Tier"),
                      StepPicker({
                          name: `${card.name} tier`,
                          steps: TIERS,
                          picked: () => tierOf(valueState.val, card.thresholds),
                          onPick: (tier) => void applyValue(card.thresholds[tier - 1]),
                      })
                  )
            : null,
        rowClass: "card-row",
        inputProps: { "aria-label": `${card.name} amount` },
        setAll: { min: 0, path: card.path },
    });

const buildCardData = async (rawCards, rawCardStuff) => {
    const accountCards = unwrapH(rawCards) ?? {};
    const accountIds = Object.keys(accountCards);
    const matchedIds = new Set();

    const gameRegions = toUnwrappedIndexedArray(rawCardStuff).map(toUnwrappedIndexedArray);
    const letterOf = (region) => /^[A-Z]*/.exec(toUnwrappedIndexedArray(region[0])[1] ?? "")[0];
    const regions = CARD_REGIONS.map(({ key, letter, name }) => {
        const cards = (gameRegions.find((region) => letterOf(region) === letter) ?? [])
            .map((rawDefinition) => {
                const definition = toUnwrappedIndexedArray(rawDefinition);
                const monsterId = String(definition[0] ?? "").trim();
                if (!monsterId || monsterId === "Blank" || matchedIds.has(monsterId)) return null;

                matchedIds.add(monsterId);
                const baseRequirement = toInt(definition[2], { min: 0 });
                let amountRequired = 1;
                return {
                    monsterId,
                    baseRequirement,
                    // Its picture's name, A0 for CardsA0.png.
                    picture: String(definition[1] ?? ""),
                    thresholds: TIER_MULTIPLIERS.map((multiplier) => (amountRequired += baseRequirement * multiplier)),
                    amount: toInt(accountCards[monsterId] ?? 0, { min: 0 }),
                    path: `${CARD_PATH}.${monsterId}`,
                };
            })
            .filter(Boolean);

        return { key, name, cards };
    });

    const monsterIds = regions.flatMap((region) => region.cards.map((card) => card.monsterId));
    const monsterDefinitions = monsterIds.length
        ? await readGgaEntries("MonsterDefinitionsGET.h", monsterIds, ["Name"])
        : {};
    const unresolved = [];

    regions.forEach((region) => {
        region.cards = region.cards.filter((card) => {
            const name = cleanName(monsterDefinitions[card.monsterId]?.Name, "");
            if (!name) {
                unresolved.push({ monsterId: card.monsterId, amount: card.amount, path: card.path });
                return false;
            }

            card.name = name;
            return true;
        });
    });

    accountIds.forEach((monsterId) => {
        if (matchedIds.has(monsterId)) return;
        unresolved.push({
            monsterId,
            amount: toInt(accountCards[monsterId], { min: 0 }),
            path: `${CARD_PATH}.${monsterId}`,
        });
    });

    return {
        regions,
        unresolved,
        total: regions.reduce((sum, region) => sum + region.cards.length, unresolved.length),
    };
};

const CardsTab = () => {
    const { loading, error, run: runLoad } = useAccountLoad({ label: "Cards" });
    const bulk = useWriteStatus();
    const amountStates = new Map();
    const parts = van.state([]);
    // Whether the game hands card pictures over; without them (no game yet, an image it won't share) rows show no box.
    const pictures = van.state(false);
    // A pane per part, kept: its rows keep their saves and Undo across a refresh.
    const panes = [...CARD_REGIONS, OTHER].map(({ key }) => {
        const node = div({ class: "account-page-pane" });
        return { key, node, reconcile: createStaticRowReconciler(node), cards: [] };
    });
    const paneOf = (key) => panes.find((pane) => pane.key === key);

    const load = () =>
        runLoad(async () => {
            const [rawCards, rawCardStuff] = await Promise.all([gga(CARD_PATH), readCList("CardStuff")]);
            const data = await buildCardData(rawCards, rawCardStuff);
            const read = [
                ...data.regions,
                { ...OTHER, cards: data.unresolved.map((card) => ({ ...card, name: card.monsterId })) },
            ];
            // The frames and the blank card are asked before the rows show, so a row never gains its box later and
            // moves; the cards' own pictures follow, a strip at a time. A picture the game didn't have is asked again.
            art.forEach((value, key) => value === null && art.delete(key));
            await loadArt("card-frame", FRAMES);
            await loadArt("card", ["Blank"]);
            pictures.val = Boolean(art.get("card:Blank")) && FRAMES.every((name) => art.get(`card-frame:${name}`));
            for (const part of read)
                for (const card of part.cards) getOrCreateState(amountStates, card.monsterId).val = card.amount;
            for (const part of read) {
                const pane = paneOf(part.key);
                const signature = JSON.stringify(
                    part.cards.map((card) => [card.monsterId, card.name, card.baseRequirement, card.picture])
                );
                pane.reconcile(signature, () => {
                    pane.cards = part.cards.map((card) => ({
                        card,
                        row: CardRow({ card, valueState: getOrCreateState(amountStates, card.monsterId), pictures }),
                    }));
                    return pane.cards.map(({ row }) => row);
                });
            }
            parts.val = read;
            const names = data.regions.flatMap((region) => region.cards.map((card) => card.picture)).filter(Boolean);
            if (pictures.val) void loadArt("card", names);
        });

    // The open part's cards the tools act on: every one, or the ones the top bar's search shows.
    const shownCards = (key) => (parts.val, paneOf(key).cards).filter(({ row }) => shownBySearch(row));
    const cardWord = (n) => `card${n === 1 ? "" : "s"}`;
    const partName = (key) => parts.val.find((part) => part.key === key)?.name ?? "";

    load();

    return PersistentAccountListPage({
        rootClass: "tab-container scroll-container",
        title: "Cards",
        description: "Card amounts and tiers, by the game's card regions.",
        actions: RefreshButton({ onRefresh: load, disabled: () => loading.val || bulk.status.val === "loading" }),
        state: { loading, error },
        loadingText: "Reading cards",
        errorTitle: "Couldn't read cards",
        initialWrapperClass: "account-list",
        body: div(
            { class: "account-list account-list--tabbed cards-tab" },
            TabbedList({
                name: "Card regions",
                pick: "Region",
                busy: () => bulk.status.val === "loading",
                setAll: { word: cardWord, placeholder: "Amount" },
                tabs: [
                    ...[...CARD_REGIONS, OTHER].map(({ key, name }) => ({
                        id: key,
                        label: name,
                        content: paneOf(key).node,
                    })),
                ],
                // A region's cards to one tier: each card's least amount for it. Lowering asks first.
                tools: (activeId, ask) =>
                    AllToTool({
                        ask,
                        bulk,
                        ordered: true,
                        steps: TIERS,
                        stepName: (step) => `tier ${step.label}`,
                        word: cardWord,
                        lines: () => shownCards(activeId.val).filter(({ card }) => card.thresholds),
                        pickedOf: ({ card }) =>
                            tierOf(getOrCreateState(amountStates, card.monsterId).val, card.thresholds),
                        write: (lines, tier) =>
                            runBulkSet({
                                entries: lines,
                                getTargetValue: ({ card }) => card.thresholds[tier - 1],
                                getValueState: ({ card }) => getOrCreateState(amountStates, card.monsterId),
                                getPath: ({ card }) => card.path,
                            }),
                    }),
                toolsOn: (key) => key !== OTHER.key,
                toolsLabel: (activeId) => {
                    const n = shownCards(activeId.val).length;
                    const where = partName(activeId.val);
                    return isSearching()
                        ? `${n} matching ${cardWord(n)} in ${where}`
                        : `All ${n} ${cardWord(n)} in ${where}`;
                },
            })
        ),
    });
};

export default definePage({
    id: "account.cards",
    world: "account",
    system: "Cards",
    description: "Card amounts and tiers, by card region.",
    keywords: ["Card Search", "Card tiers"],
    component: CardsTab,
});

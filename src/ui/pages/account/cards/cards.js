/**
 * Account - Cards
 *
 * The game's card screen: every card as its picture, eight to a line, in the game's card regions one under the other
 * (cList.CardStuff), each with its amount (gga.Cards[0].h, by monster id). A row of the regions' pictures jumps to one and
 * follows the scroll. A pressed card shows on the right (PressPage): what it gives, its tier picked as the card in the
 * game's six frames, each with the amount it needs (base cards needed x 1, 3, 5, 16, 459, 14645, plus one), and its
 * amount. With none pressed the same place changes the region's cards at once: one tier (asking first when that lowers
 * one), or one amount. Cards the game names nowhere are a last "Other cards" part.
 */
import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { gga, readCList, readComputedMany, readGgaEntries } from "../../../services/api.js";
import { art, artReady, loadArt, NOTHING } from "../../../services/gamePictures.js";
import { toIndexedArray } from "../../../utils/index.js";
import { isSearching, shownBySearch } from "../../../menu/pageSearch.js";
import { EditableNumberRow } from "../../../components/views/account/EditableNumberRow.js";
import { AllToTool, SetAllTool } from "../../../components/views/account/BulkActionBar.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import {
    adjustFormattedIntInput,
    bonusText,
    cleanName,
    createStaticRowReconciler,
    getOrCreateState,
    joinClasses,
    largeFormatter,
    largeParser,
    resolveNumberInput,
    runBulkSet,
    toInt,
    unwrapH,
    useWriteStatus,
    writeManyVerified,
} from "../../../components/views/account/accountShared.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import { GamePicture, loadPictures } from "../../../components/views/account/components/GamePicture.js";
import { PictureRow, ROW_PICTURE } from "../../../components/views/account/components/PictureRow.js";
import {
    paintAt,
    PressAll,
    PressChoices,
    PressGrid,
    PressHead,
    PressSide,
    PressTile,
    usePress,
} from "../../../components/views/account/components/PressPage.js";
import { ToolsTray } from "../../../components/views/account/tabShared.js";

const { canvas, div, h2, img, span } = van.tags;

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
/** Picked in the Region list: the right side changes every card. Scrolling leaves it picked. */
const ALL = "all";
const ALL_NAME = "All regions";

/** The cards made with the page: more than a tall screen holds. */
const AT_ONCE = 40;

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
// The card's size in the game, and how far its frame reaches under it. The frame pictures are 3 px wider than their line.
const CARD_WIDTH = 28;
const CARD_HEIGHT = 43;
/** A card, in its frame when it has one, as an image URL at `scale` times the game's size; NOTHING while it's on its way. */
const paintCard = (cardKey, frameKey, scale) => {
    const card = art.get(cardKey);
    const frame = frameKey ? art.get(frameKey) : null;
    // It follows the pictures coming in only while one of its own is missing: the others leave it alone.
    if (!card || (frameKey && !frame)) {
        void artReady.val;
        return NOTHING;
    }
    return paintAt(`${cardKey}|${frameKey}`, CARD_WIDTH * scale, CARD_HEIGHT * scale, () => {
        const base = canvas({ width: CARD_WIDTH, height: CARD_HEIGHT });
        const pen = base.getContext("2d", { willReadFrequently: true });
        pen.drawImage(card.image, card.x, 0, card.width, card.height, 0, 0, card.width, card.height);
        // The blank card is see-through black, drawn for the game's light card screen: on that light it's a grey card,
        // which stays plain on the menu's dark page.
        if (cardKey === "card:Blank") {
            const shown = pen.getImageData(0, 0, card.width, card.height);
            for (let i = 0; i < shown.data.length; i += 4) {
                const alpha = shown.data[i + 3] / 255;
                if (!alpha) continue;
                for (let c = 0; c < 3; c++)
                    shown.data[i + c] = Math.round(shown.data[i + c] * alpha + 255 * (1 - alpha));
                shown.data[i + 3] = 255;
            }
            pen.putImageData(shown, 0, 0);
        }
        if (frame) pen.drawImage(frame.image, frame.x, 0, frame.width, frame.height, 0, 0, frame.width, frame.height);
        return base;
    });
};
/** The card at `amount` cards: in its tier's frame, or the blank card for none. */
const cardAt = (card, amount, scale) => {
    const tier = card.thresholds ? tierOf(amount, card.thresholds) : 0;
    return paintCard(
        Number(amount) > 0 ? `card:${card.picture}` : "card:Blank",
        tier ? `card-frame:${tier + 1}` : null,
        scale
    );
};
const cardInTier = (card, tier, scale) => paintCard(`card:${card.picture}`, `card-frame:${tier + 1}`, scale);

// Under a card and under its tiers a big amount is shortened (3.48T); below 100,000 every card counts. Its field shows
// it in full, up to a number too long to read.
const FULL_BELOW = 1e15;
const inFull = (n) => n.toLocaleString("en-US");
const amountText = (raw) => (Number(raw) < 1e5 ? inFull(Number(raw)) : largeFormatter(raw));
const fieldText = (raw) => (Number(raw) < FULL_BELOW ? inFull(Number(raw)) : largeFormatter(raw));
const noCommas = (raw) => String(raw).replace(/,/g, "");
const toAmount = (raw) => resolveNumberInput(noCommas(raw), { formatted: true, min: 0, fallback: null });
// − and + move the last digit shown: one card, or one step of a shortened amount.
const stepAmount = (raw, delta, current) => {
    const next = (toAmount(raw) ?? current) + delta;
    return next < FULL_BELOW ? Math.max(0, next) : adjustFormattedIntInput(noCommas(raw), delta, current);
};
const cardWord = (n) => `card${n === 1 ? "" : "s"}`;

const buildCardData = async (rawCards, rawCardStuff, rawCardSets = []) => {
    const accountCards = unwrapH(rawCards) ?? {};
    const accountIds = Object.keys(accountCards);
    const matchedIds = new Set();

    const gameRegions = toUnwrappedIndexedArray(rawCardStuff).map(toUnwrappedIndexedArray);
    const letterOf = (region) => /^[A-Z]*/.exec(toUnwrappedIndexedArray(region[0])[1] ?? "")[0];
    const sets = toUnwrappedIndexedArray(rawCardSets).map(toUnwrappedIndexedArray);
    const regions = CARD_REGIONS.map(({ key, letter, name }) => {
        const at = gameRegions.findIndex((region) => letterOf(region) === letter);
        const cards = (gameRegions[at] ?? [])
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
                    // What it gives, and how much of it each of its levels adds.
                    bonus: String(definition[3] ?? ""),
                    perLevel: Number(definition[4]) || 0,
                    thresholds: TIER_MULTIPLIERS.map((multiplier) => (amountRequired += baseRequirement * multiplier)),
                    amount: toInt(accountCards[monsterId] ?? 0, { min: 0 }),
                    path: `${CARD_PATH}.${monsterId}`,
                };
            })
            .filter(Boolean);

        // The picture the game's card screen gives the region, "8" for CardSet8.png: its set stands at the same place.
        const set = /^CardSet(\d+)\.png$/.exec(sets[at]?.[2] ?? "")?.[1] ?? "";
        return { key, name, set, cards };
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

/**
 * Over the cards: the game's card regions as its own pictures for them, one press to jump to a region; the one at the top
 * of the list is picked. "All regions" stands first. Where the right side is a sheet, a line under them opens it for the
 * picked one's cards.
 */
const Regions = ({ press, regions, region, onPick }) => {
    const matching = (part) => part.cards.val.filter(({ tile }) => shownBySearch(tile)).length;
    const some = (key) => regions.filter((part) => key === ALL || part.key === key);
    const count = (key) => some(key).reduce((sum, part) => sum + (isSearching() ? matching(part) : part.count.val), 0);
    const counted = (key) => `${count(key)} ${isSearching() ? "matching" : cardWord(count(key))}`;
    const shown = van.state(false);
    // Asked as the game says which picture each region has.
    van.derive(() => {
        const names = regions.map((part) => part.set.val).filter(Boolean);
        if (names.length) void loadPictures("card-set", names, shown);
    });
    const picture = (set) => GamePicture({ kind: "card-set", name: () => set.val, shown, ...ROW_PICTURE });
    // Cards the game's screen has no set for: its blank card.
    const blank = () => img({ alt: "", width: 36, height: 56, src: () => paintCard("card:Blank", null, 2) });
    const option = (key, name, art) => ({
        id: key,
        // Two lines at most.
        label: name.replace(" and ", " & "),
        note: () => inFull(count(key)),
        say: () => `${name}, ${counted(key)}`,
        art,
    });
    return div(
        PictureRow({
            name: "Region",
            className: "region-row",
            options: () => [
                // The game has no picture for all of them: its first three, one behind the other.
                option(
                    ALL,
                    ALL_NAME,
                    span({ class: "picture-row__stack" }, ...[2, 1, 0].map((i) => picture(regions[i].set)))
                ),
                ...regions
                    .filter((part) => part.count.val)
                    .map(({ key, name, set }) => option(key, name, key === OTHER.key ? blank() : picture(set))),
            ],
            picked: () => region.val,
            // The picked one goes back to its top.
            again: true,
            onPick,
        }),
        div(
            { class: "press-line", hidden: () => !press.sheet.val },
            span(() => `${counted(region.val)} in ${partName(regions, region.val)}`),
            PressAll(press, "Change all")
        )
    );
};
/** A region's name in a sentence. */
const partName = (regions, key) => regions.find((part) => part.key === key)?.name ?? "all regions";

const CardsTab = () => {
    const { loading, error, run: runLoad } = useAccountLoad({ label: "Cards" });
    const bulk = useWriteStatus();
    const amountStates = new Map();
    const levelStates = new Map();
    const failures = new Map();
    const amountOf = (card) => getOrCreateState(amountStates, card.monsterId);
    const levelOf = (card) => getOrCreateState(levelStates, card.monsterId, null);
    const failureOf = (card) => getOrCreateState(failures, card.monsterId, "");
    // Whether the game hands card pictures over; without them (no game yet, an image it won't share) names stand alone.
    const pictures = van.state(false);
    const press = usePress({ want: (names) => loadArt("card", names) });

    // A section per region, kept: its cards keep what they show across a refresh.
    const regions = [...CARD_REGIONS, OTHER].map(({ key, name }) => {
        const count = van.state(0);
        const set = van.state("");
        const cards = van.state([]); // [{ card, tile, line }], in as they are made
        const grid = PressGrid();
        const node = div(
            { class: "account-section press-part", hidden: () => !cards.val.length },
            div(
                { class: "account-section__header" },
                h2({ class: "account-section__title" }, name),
                span({ class: "account-section__note" }, () => `${cards.val.length} ${cardWord(cards.val.length)}`)
            ),
            grid
        );
        return { key, name, set, count, cards, grid, node, reconcile: createStaticRowReconciler(grid) };
    });
    const region = van.state(regions[0].key);

    /*
     * The region at the top of the list follows the scroll; one picked near the list's end, which can't come that far up,
     * stays picked until the player scrolls on.
     */
    const body = div({ class: "tabbed-list__body" }, ...regions.map(({ node }) => node));
    let jumpedTo = null;
    const topOf = (part) => part.node.getBoundingClientRect().top;
    const listTop = () => Math.max(body.getBoundingClientRect().top, press.scroller?.getBoundingClientRect().top ?? 0);
    const follow = () => {
        if (region.rawVal === ALL) return;
        if (jumpedTo !== null && Math.abs(press.scroller.scrollTop - jumpedTo) < 2) return;
        jumpedTo = null;
        const line = listTop() + 40;
        const passed = regions.filter((part) => part.node.getClientRects().length && topOf(part) <= line);
        region.val = (passed[passed.length - 1] ?? regions[0]).key;
    };
    const jump = (key) => {
        makeAll();
        region.val = key;
        if (key === ALL) {
            // The right side is about all of them then, not about the one that was open.
            press.close();
            if (press.scroller) press.scroller.scrollTop = 0;
            return;
        }
        const part = regions.find((each) => each.key === key);
        if (!press.scroller) return;
        press.scroller.scrollTop += topOf(part) - listTop();
        jumpedTo = press.scroller.scrollTop;
    };
    document.addEventListener("scroll", (e) => e.target === press.scroller && follow(), {
        capture: true,
        passive: true,
    });

    // How strong each card's bonus is now: the game's own level of the card. Without it the bonus shows alone.
    // The newest read of a card wins, whichever answers last.
    const asked = new Map();
    const readLevels = async (cards) => {
        const mine = {};
        cards.forEach((card) => asked.set(card.monsterId, mine));
        const read = await readComputedMany(
            "runCode",
            "CardLv",
            cards.map((card) => [card.monsterId])
        ).catch(() => []);
        cards.forEach((card, i) => {
            if (asked.get(card.monsterId) === mine) levelOf(card).val = read[i]?.ok ? Number(read[i].value) || 0 : null;
        });
    };
    const bonusOf = (card) => {
        // As the game's card screen writes it: its level times what a level adds, down to a tenth.
        const gives = Math.floor(10 * card.perLevel * levelOf(card).val) / 10;
        return bonusText(card.bonus, gives ? inFull(gives) : null);
    };

    const cardTile = (card) =>
        PressTile({
            press,
            id: card.monsterId,
            name: card.name,
            note: () => amountText(amountOf(card).val),
            picture: card.picture,
            art: () => (card.picture ? cardAt(card, amountOf(card).val, press.sizes.val.tile) : NOTHING),
            search: card.bonus ? bonusText(card.bonus) : "",
            failed: () => (failureOf(card).val ? "Not saved" : ""),
        });

    // A pressed card: what it gives and how far the next tier is, its tier as the card in the six frames, its amount.
    const cardDetail = (card) =>
        EditableNumberRow({
            valueState: amountOf(card),
            normalize: toAmount,
            adjustInput: stepAmount,
            write: async (nextValue) => {
                await writeManyVerified([{ path: card.path, value: nextValue, missing: 0 }]);
                void readLevels([card]);
                return nextValue;
            },
            failure: failureOf(card),
            more: false,
            rowClass: "press-values",
            renderInfo: () =>
                PressHead({
                    art: card.picture
                        ? img({ alt: "", src: () => cardAt(card, amountOf(card).val, press.sizes.val.big) })
                        : null,
                    name: card.name,
                    lines: card.thresholds
                        ? [() => bonusOf(card), () => nextTierLine(amountOf(card).val, card.thresholds)]
                        : [],
                }),
            renderExtraActions: ({ applyValue }) => [
                card.thresholds
                    ? PressChoices({
                          name: `${card.name} tier`,
                          className: "press-tiers",
                          options: TIERS.map(({ value, label }, i) => ({
                              id: value,
                              art: img({ alt: "", src: () => cardInTier(card, value, press.sizes.val.choice) }),
                              label,
                              note: amountText(card.thresholds[i]),
                              say: `Tier ${label}, ${inFull(card.thresholds[i])} cards`,
                          })),
                          picked: () => tierOf(amountOf(card).val, card.thresholds),
                          onPick: (tier) => void applyValue(card.thresholds[tier - 1]),
                      })
                    : null,
                span({ class: "press-values__label", "aria-hidden": "true" }, "Amount"),
            ],
            inputProps: {
                formatter: fieldText,
                parser: (text) => largeParser(noCommas(text)),
                "aria-label": `${card.name} amount`,
            },
        });

    // ---- Nothing pressed: the region's cards at once, or the ones the top bar's search shows. ----
    const partNow = () => regions.find(({ key }) => key === region.val);
    const everyCard = () => regions.flatMap(({ cards }) => cards.val);
    const allCards = () =>
        isSearching() ? everyCard().filter(({ tile }) => shownBySearch(tile)) : (partNow()?.cards.val ?? everyCard());
    // One line per card and kept, so a question can tell whether its cards changed while it was open.
    const lineOf = (card, tile) => ({
        card,
        row: tile,
        valueState: amountOf(card),
        max: null,
        min: 0,
        path: card.path,
    });
    const allLines = () => allCards().map(({ line }) => line);
    const tiered = () => allLines().filter(({ card }) => card.thresholds);
    const firstOf = (i) => allCards()[i]?.card;
    const cardArt = (i) => {
        const card = firstOf(i);
        return card?.picture ? cardAt(card, amountOf(card).val, press.sizes.val.big) : NOTHING;
    };
    // The cards that now have their amount are saved, whatever their own last save said.
    const writeAll = async (plan) => {
        try {
            await runBulkSet({
                entries: plan,
                getTargetValue: ({ value }) => value,
                getValueState: ({ line }) => line.valueState,
                // A card the account never had isn't in the game's list: it counts as 0, also for Undo.
                getWrites: ({ entry, currentValue, targetValue }) =>
                    Number(currentValue) === targetValue
                        ? null
                        : { path: entry.line.path, value: targetValue, missing: 0 },
            });
        } finally {
            for (const { line, value } of plan)
                if (Number(line.valueState.val) === value) failureOf(line.card).val = "";
            void readLevels(plan.map(({ line }) => line.card));
        }
    };
    const tray = ToolsTray({
        activeId: van.state(""),
        busy: () => bulk.status.val === "loading",
        toolsLabel: () => {
            const n = allCards().length;
            return isSearching() ? `${n} matching ${cardWord(n)}` : `All ${n} ${cardWord(n)}`;
        },
        tools: (activeId, ask) => {
            // One tier for all of them: each card's least amount for it. Lowering asks first.
            const tiers = AllToTool({
                ask,
                bulk,
                ordered: true,
                steps: TIERS.map((step) => ({
                    ...step,
                    art: img({
                        class: "press-choice__art",
                        alt: "",
                        src: () => {
                            const card = tiered()[0]?.card;
                            return card ? cardInTier(card, step.value, press.sizes.val.choice) : NOTHING;
                        },
                    }),
                })),
                stepName: (step) => `tier ${step.label}`,
                word: cardWord,
                lines: tiered,
                pickedOf: ({ card }) => tierOf(amountOf(card).val, card.thresholds),
                write: (lines, tier) =>
                    writeAll(lines.map((line) => ({ line, value: line.card.thresholds[tier - 1] }))),
            });
            const amount = SetAllTool({
                ask,
                bulk,
                lines: allLines,
                word: cardWord,
                placeholder: "Same for all",
                disabled: () => !allLines().length,
                write: writeAll,
            });
            // Enter in the field is its button.
            amount.addEventListener("keydown", (e) => {
                if (e.key !== "Enter" || e.target.tagName !== "INPUT") return;
                e.preventDefault();
                amount.querySelector(".account-btn").click();
            });
            return [
                tiers,
                span({ class: "press-values__label", "aria-hidden": "true" }, "Amount"),
                amount,
                span({ class: "press-values__line", "data-undo-line": "" }),
            ];
        },
    });
    // A question is about the cards it was asked for.
    van.derive(() => {
        void region.val;
        tray.drop();
    });
    const rest = div(
        { class: "press-values press-values--all" },
        div(
            { class: "press-head__art press-stack", "aria-hidden": "true" },
            ...[2, 1, 0].map((i) => img({ alt: "", hidden: () => !firstOf(i), src: () => cardArt(i) }))
        ),
        div(
            { class: "press-values__where", hidden: () => isSearching() || Boolean(tray.asking.val) },
            () => partNow()?.name ?? ALL_NAME
        ),
        tray.node
    );

    const list = div(
        { class: () => joinClasses("tabbed-list no-tabs has-tools", isSearching() && "is-searching") },
        div({ class: "tabbed-list__head" }, Regions({ press, regions, region, onPick: jump })),
        body
    );
    const side = PressSide({
        press,
        list,
        name: "Card",
        rest,
        detail: (id) => {
            const { card } = everyCard().find((each) => each.card.monsterId === id);
            return cardDetail(card);
        },
    });

    let signature = "";
    let toMake = []; // the regions still to come, one function each
    const makeRest = async () => {
        while (toMake.length) {
            await new Promise((resolve) => setTimeout(resolve, 0));
            toMake.shift()?.();
        }
    };
    const makeAll = () => {
        while (toMake.length) toMake.shift()();
    };
    // A search's tools change every card it finds, so none may be missing.
    van.derive(() => isSearching() && queueMicrotask(makeAll));
    const load = () =>
        runLoad(async () => {
            const [rawCards, rawCardStuff, rawCardSets] = await Promise.all([
                gga(CARD_PATH),
                readCList("CardStuff"),
                // Only the regions' pictures: without them the names pick.
                readCList("CardSets").catch(() => []),
            ]);
            const data = await buildCardData(rawCards, rawCardStuff, rawCardSets);
            data.regions.forEach((part, i) => (regions[i].set.val = part.set));
            const read = [
                ...data.regions,
                { ...OTHER, cards: data.unresolved.map((card) => ({ ...card, name: card.monsterId })) },
            ];
            // The frames and the blank card are asked before the cards show, so no card gains its picture's room later
            // and moves; the cards' own pictures follow as they come near the screen.
            await loadArt("card-frame", FRAMES);
            await loadArt("card", ["Blank"]);
            pictures.val = Boolean(art.get("card:Blank")) && FRAMES.every((name) => art.get(`card-frame:${name}`));
            void press.again();
            for (const part of read) for (const card of part.cards) amountOf(card).val = card.amount;
            const keyOf = ({ monsterId, name, baseRequirement, picture, bonus, perLevel }) => [
                monsterId,
                name,
                baseRequirement,
                picture,
                bonus,
                perLevel,
            ];
            const now = JSON.stringify(read.map((part) => part.cards.map(keyOf)));
            if (now !== signature) {
                signature = now;
                side.forget();
                if (!read.some((part) => part.cards.some((card) => card.monsterId === press.open.val))) press.close();
                read.forEach((part, i) => (regions[i].count.val = part.cards.length));
                toMake = read.map((part, i) => () => {
                    const cards = part.cards.map((card) => {
                        const tile = cardTile(card);
                        return { card, tile, line: lineOf(card, tile) };
                    });
                    regions[i].reconcile(now, () => cards.map(({ tile }) => tile));
                    regions[i].cards.val = cards;
                });
                // What a screen shows with the page, the rest a region at a time with a pause before each: all at once
                // they hold the page up. A jump or a search makes them all first, as do tools that change all of them.
                if (region.rawVal === ALL || isSearching()) makeAll();
                while (toMake.length && press.tiles.size < AT_ONCE) toMake.shift()();
                void makeRest();
            }
            void readLevels(data.regions.flatMap((part) => part.cards));
        });
    load();
    // Only the player's own Refresh takes back what failed: a refused undo reads the page too, and its reason stays.
    const refresh = () => {
        for (const failure of failures.values()) failure.val = "";
        return load();
    };

    return PersistentAccountListPage({
        rootClass: "tab-container scroll-container press-page",
        title: "Cards",
        description: "Card amounts and tiers, by the game's card regions.",
        actions: RefreshButton({ onRefresh: refresh, disabled: () => loading.val || bulk.status.val === "loading" }),
        state: { loading, error },
        loadingText: "Reading cards",
        errorTitle: "Couldn't read cards",
        initialWrapperClass: "account-list",
        body: div(
            { class: () => `account-list account-list--tabbed cards-page${pictures.val ? "" : " no-pictures"}` },
            list,
            side
        ),
    });
};

// Its lines, for the menu's search.
const lines = async () =>
    (await buildCardData({}, await readCList("CardStuff"))).regions.flatMap(({ cards }) =>
        cards.map(({ name }) => [name])
    );

export default definePage({
    id: "account.cards",
    world: "account",
    system: "Cards",
    description: "Card amounts and tiers, by card region.",
    keywords: ["Card Search", "Card tiers"],
    lines,
    component: CardsTab,
});

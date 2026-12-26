/**
 * Account - Daily Gifts
 *
 * The gift codes the gift menu takes (cList.GiftCodes), each as a picture of what it gives, with the code first and what
 * it gives under it. A pressed one is redeemed on the right (PressPage), with the game's own rewards, once, as typing it in
 * the menu does (the "giftcode" cheat); DailyGifts[6] holds a 1 for each code used. A used code can't be taken back: its
 * picture stands back and it says "Redeemed". With none pressed the same place redeems all that are left.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { executeCheatAction, gga, readCList } from "../../../services/api.js";
import { art, artReady, loadArt, NOTHING } from "../../../services/gamePictures.js";
import { isSearching, shownBySearch } from "../../../menu/pageSearch.js";
import { toIndexedArray } from "../../../utils/index.js";
import { saveFailureReason } from "../../../components/views/account/autoSave.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import { AccountRow } from "../../../components/views/account/components/AccountRow.js";
import {
    paintAt,
    PressAll,
    PressGrid,
    PressHead,
    PressSide,
    PressTile,
    usePress,
} from "../../../components/views/account/components/PressPage.js";
import { ToolsTray } from "../../../components/views/account/tabShared.js";
import { cleanName, oneAtATime, unwrapH, useWriteStatus } from "../../../components/views/account/accountShared.js";

const { canvas, div, img, p, span } = van.tags;

/*
 * What the codes give, by the game's words for it: how the page says it, and its picture in the game. Anything else keeps
 * the game's words and stands as a gift box.
 */
const THINGS = [
    [/^Event PTS$/i, "event points", "item:Quest89"],
    [/^Event Plays$/i, "event plays", "item:Quest89"],
    [/^Arcade Cosmic Balls$/i, "cosmic balls", "arcade-ball:cosmic"],
    [/^Arcade Omega Balls$/i, "omega balls", "arcade-ball:omega"],
    [/^Mining Gifts$/i, "mining gifts", "page:DG_Gift0"],
    [/^Gems$/i, "gems", "item:PremiumGem"],
];
const GIFT = "page:DG_Gift0";
// A code that gives nothing, only a line from the game's maker: a letter.
const LETTER = "meritocracy:2";

/** A code's text as what it gives ([{ says, picture }]), or a text without any number: a message. */
const readGives = (raw) => {
    const text = cleanName(raw);
    if (!/\d/.test(text)) return { message: text, things: [{ says: "Just a message", picture: LETTER }] };
    const things = text.split(" & ").map((part) => {
        const [, amount, what] = part.match(/^(\d+) (.+)$/) ?? [null, "", part];
        const known = THINGS.find(([words]) => words.test(what));
        return { says: known ? `${amount} ${known[1]}` : part, picture: known?.[2] ?? GIFT };
    });
    return { message: "", things };
};
const saysOf = ({ things }) => things.map(({ says }) => says).join(", ");

// One picture for all a code gives: the first thing large, up to two more small at its feet.
const WIDTH = 96;
const HEIGHT = 76;
const LARGE = 72;
const SMALL = 36;
const giftAt = ({ things }, scale) => {
    const keys = things.slice(0, 3).map(({ picture }) => (art.get(picture) ? picture : GIFT));
    if (!art.get(keys[0])) return (void artReady.val, NOTHING);
    return paintAt(`gift:${keys.join("+")}`, WIDTH * scale, HEIGHT * scale, () => {
        const own = canvas({ width: WIDTH, height: HEIGHT });
        const pen = own.getContext("2d");
        pen.imageSmoothingEnabled = false;
        const put = (key, box, left, top) => {
            const { image, x, width, height } = art.get(key);
            const fit = box / Math.max(width, height);
            const [w, h] = [Math.round(width * fit), Math.round(height * fit)];
            pen.save();
            // An arcade ball has a square of sparks around it: only the ball.
            if (key.startsWith("arcade-ball:")) {
                pen.beginPath();
                pen.arc(left + box / 2, top + box / 2, box / 2 - 1, 0, Math.PI * 2);
                pen.clip();
            }
            pen.drawImage(image, x, 0, width, height, left + ((box - w) >> 1), top + ((box - h) >> 1), w, h);
            pen.restore();
        };
        put(keys[0], LARGE, (WIDTH - LARGE) / 2, 0);
        if (keys[1]) put(keys[1], SMALL, WIDTH - SMALL, HEIGHT - SMALL);
        if (keys[2]) put(keys[2], SMALL, 0, HEIGHT - SMALL);
        return own;
    });
};
const loadPictures = async (codes) => {
    const names = new Map();
    for (const key of [GIFT, ...codes.flatMap(({ things }) => things.map(({ picture }) => picture))]) {
        const [kind, name] = key.split(":");
        names.set(kind, (names.get(kind) ?? new Set()).add(name));
    }
    await Promise.all([...names].map(([kind, own]) => loadArt(kind, [...own])));
};
const tileScale = (room) => (room.width < 480 ? 1 : 1.5);
/** How big one is on the right, from how it draws there (PressPage's sizes). */
const bigScale = ({ big, choice }) => Math.max(1, Math.min(big / 2 - 0.5, choice * 2 - 2));

const readSnapshot = async () => {
    const [rawCodes, rawUsed] = await Promise.all([readCList("GiftCodes"), gga("DailyGifts[6]")]);
    const codes = toIndexedArray(unwrapH(rawCodes)).map((entry) => toIndexedArray(unwrapH(entry)));
    const used = toIndexedArray(unwrapH(rawUsed));
    if (!codes.length || codes.some(([code, gives]) => typeof code !== "string" || typeof gives !== "string"))
        throw new Error("The game sent no gift codes. Refresh.");
    return codes.map(([code, gives], index) => ({
        code,
        ...readGives(gives),
        redeemed: Number(used[index]) === 1,
    }));
};

/** Said of a code whose redeem got no answer while the game couldn't be read after it either. */
const UNSURE = " It may have been redeemed. Refresh.";

const codeWord = (n) => `code${n === 1 ? "" : "s"}`;

const DailyGiftsTab = () => {
    // A code redeemed while another one runs waits its turn (and reads the game again then). A reload waits for them.
    const inTurn = oneAtATime();
    const { loading, error, run: runLoad } = useAccountLoad({ label: "Daily Gifts", busy: inTurn.busy });
    const busy = van.state(false);
    const ready = van.state(false);
    const bulk = useWriteStatus();
    const rows = new Map(); // code -> { entry, redeemed, failure, node }
    const codes = van.state([]);
    // Whether the game hands its pictures over; without them (no game yet) the words stand alone.
    const pictures = van.state(false);
    const press = usePress();
    const grid = PressGrid();

    const codeTile = (entry) => {
        const { redeemed, failure } = rows.get(entry.code);
        return PressTile({
            press,
            id: entry.code,
            name: entry.code,
            note: () => (redeemed.val ? "Redeemed" : saysOf(entry)),
            art: () => giftAt(entry, tileScale(press.room.val)),
            search: `${saysOf(entry)} ${entry.message}`,
            failed: () => failure.val && (failure.val.endsWith(UNSURE) ? "Maybe redeemed" : "Not redeemed"),
            bare: () => redeemed.val,
        });
    };

    const codeDetail = (entry) => {
        const { code, message } = entry;
        const { redeemed, failure } = rows.get(code);
        const write = useWriteStatus();
        return AccountRow({
            rowClass: "press-values",
            rowProps: { "data-code": code },
            info: PressHead({
                art: img({ alt: "", src: () => giftAt(entry, bigScale(press.sizes.val)) }),
                name: code,
                lines: [message ? `"${message}"` : saysOf(entry)],
            }),
            controls: [
                ActionButton({
                    label: () => (redeemed.val ? "Redeemed" : "Redeem"),
                    status: write.status,
                    variant: "quiet",
                    className: "gift-redeem",
                    disabled: () => !ready.val || redeemed.val,
                    onClick: (e) => {
                        e.preventDefault();
                        return redeem([code], write);
                    },
                }),
                p({ class: "gift-failure", role: "alert", hidden: () => !failure.val }, () => failure.val),
                message
                    ? p({ class: "gift-note", hidden: () => Boolean(failure.val) }, "Only a message, it gives nothing.")
                    : null,
            ],
        });
    };

    let signature = "";
    const applySnapshot = (entries) => {
        for (const code of rows.keys()) if (!entries.some((entry) => entry.code === code)) rows.delete(code);
        for (const { code, redeemed } of entries) {
            if (!rows.has(code)) rows.set(code, { redeemed: van.state(false), failure: van.state("") });
            const row = rows.get(code);
            row.redeemed.val = redeemed;
            row.failure.val = redeemed ? "" : row.failure.val.replace(UNSURE, "");
        }
        const now = JSON.stringify(entries.map(({ code, things, message }) => [code, things, message]));
        if (now !== signature) {
            signature = now;
            side.forget();
            if (!rows.has(press.open.val)) press.close();
            grid.replaceChildren(...entries.map((entry) => (rows.get(entry.code).node = codeTile(entry))));
            codes.val = entries;
        }
        ready.val = true;
    };

    const load = async () => {
        if (busy.val) return;
        busy.val = true;
        ready.val = false;
        try {
            await runLoad(async () => {
                const snapshot = await readSnapshot();
                await loadPictures(snapshot);
                pictures.val = Boolean(art.get(GIFT));
                applySnapshot(snapshot);
            });
        } finally {
            busy.val = false;
        }
    };

    // Redeems the codes the game hasn't yet, one after the other, then shows what the game holds.
    const redeem = (wanted, write) =>
        inTurn(() =>
            write.run(async () => {
                busy.val = true;
                let now = "";
                try {
                    const before = await readSnapshot();
                    applySnapshot(before);
                    const left = before.filter((entry) => wanted.includes(entry.code) && !entry.redeemed);
                    if (!left.length) return { cancelled: true };
                    for (const { code } of left) {
                        now = code;
                        rows.get(code).failure.val = "";
                        await executeCheatAction(`giftcode ${code}`);
                        rows.get(code).redeemed.val = true;
                    }
                    // The game said each one is redeemed, so a read that fails here takes nothing back.
                    await readSnapshot().then(applySnapshot, () => {});
                } catch (caught) {
                    const reason = saveFailureReason(caught);
                    let why = `${reason.charAt(0).toUpperCase()}${reason.slice(1)}${/[.!?]$/.test(reason) ? "" : "."}`;
                    // A redeem that failed may have landed: the page shows what the game holds now. When that can't be
                    // read either, the codes wait for a Refresh instead of showing what may be old.
                    const after = now && (await readSnapshot().catch(() => null));
                    if (after) applySnapshot(after);
                    else if (now) {
                        ready.val = false;
                        why += UNSURE;
                    }
                    // Before any was tried, only a code pressed by itself can say why; Redeem all says it in its tray.
                    const row = rows.get(now || (wanted.length === 1 && wanted[0]));
                    if (row && !row.redeemed.val) row.failure.val = why;
                    throw after || !now ? caught : new Error(why);
                } finally {
                    busy.val = false;
                }
            })
        );

    // ---- Nothing pressed: every code, or the ones the top bar's search shows. ----
    const shown = () => codes.val.filter(({ code }) => shownBySearch(rows.get(code)?.node));
    const left = () => shown().filter(({ code }) => !rows.get(code).redeemed.val);
    const counted = () => {
        const n = shown().length;
        return isSearching() ? `${n} matching ${codeWord(n)}` : `All ${n} ${codeWord(n)}`;
    };
    // The different things they give behind one another, each alone.
    const stack = () => {
        const seen = new Map(shown().map(({ things: [first] }) => [first.picture, { things: [first] }]));
        return [...seen.values()].slice(0, 3);
    };
    const tray = ToolsTray({
        activeId: van.state(""),
        toolsLabel: counted,
        tools: () => [
            // Redeeming only gives, so it runs on one press.
            ActionButton({
                label: "Redeem all",
                status: bulk.status,
                disabled: () => !ready.val || !left().length,
                onClick: (e) => {
                    e.preventDefault();
                    return redeem(
                        left().map(({ code }) => code),
                        bulk
                    );
                },
            }),
            span({ class: "press-values__line", "data-undo-line": "" }),
        ],
    });
    const rest = div(
        { class: "press-values press-values--all" },
        div(
            { class: "press-head__art press-stack", "aria-hidden": "true" },
            ...[2, 1, 0].map((i) =>
                img({ alt: "", hidden: () => !stack()[i], src: () => (stack()[i] ? giftAt(stack()[i], 1) : NOTHING) })
            )
        ),
        div({ class: "press-values__where" }, () => `${shown().length - left().length} redeemed`),
        tray.node
    );

    const list = div(
        { class: () => `tabbed-list no-tabs has-tools${isSearching() ? " is-searching" : ""}` },
        div(
            { class: "tabbed-list__head" },
            div({ class: "press-line", hidden: () => !press.sheet.val }, PressAll(press, counted))
        ),
        div({ class: "tabbed-list__body" }, grid)
    );
    const side = PressSide({
        press,
        list,
        name: "Gift code",
        rest,
        detail: (id) => codeDetail(codes.val.find(({ code }) => code === id)),
        on: () => codes.val.length > 0,
    });

    load();
    // Only the player's own Refresh takes back what failed: a reload from elsewhere leaves why it did.
    const refresh = () => {
        for (const row of rows.values()) row.failure.val = "";
        return load();
    };

    return PersistentAccountListPage({
        rootClass: "tab-container scroll-container press-page",
        title: "Daily Gifts",
        description: "Gift codes, redeemed for what the game gives. A used code stays used.",
        actions: RefreshButton({
            onRefresh: refresh,
            disabled: () => loading.val || busy.val,
        }),
        state: { loading, error },
        loadingText: "Reading the gift codes",
        errorTitle: "Couldn't read the gift codes",
        initialWrapperClass: "account-list",
        body: div(
            { class: () => `account-list account-list--tabbed gifts-page${pictures.val ? "" : " no-pictures"}` },
            list,
            side
        ),
    });
};

// Its lines, for the menu's search.
const lines = async () => (await readSnapshot()).map((entry) => [entry.code, saysOf(entry)]);

export default definePage({
    id: "account.dailygifts",
    world: "account",
    system: "Daily Gifts",
    description: "Which gift codes are redeemed.",
    keywords: [
        "Gift codes",
        "Codes",
        "Redeem",
        "Giftbox",
        "DOGGIEFTW",
        "DIGDUGWOW",
        "IREADGOOD",
        "GRIFFYBIT",
        "MERRYXMAS",
    ],
    lines,
    component: DailyGiftsTab,
});

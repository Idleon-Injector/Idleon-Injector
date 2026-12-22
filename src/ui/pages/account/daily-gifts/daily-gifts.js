/**
 * Account - Daily Gifts
 *
 * The gift codes the gift menu takes (cList.GiftCodes), each with a switch. On redeems the code with the game's own
 * rewards, once, as typing it in the menu does (the "giftcode" cheat); DailyGifts[6] holds a 1 for each code used.
 * A used code can't be taken back, so its switch stays on and locked, "Redeemed". Each row shows what the code gives,
 * in the game's words, with the code under it.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { executeCheatAction, gga, readCList } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import { AccountRow, RowTitles } from "../../../components/views/account/components/AccountRow.js";
import { StateSwitch } from "../../../components/views/account/components/StateSwitch.js";
import { ListPanel } from "../../../components/views/account/tabShared.js";
import {
    cleanName,
    createStaticRowReconciler,
    oneAtATime,
    unwrapH,
    useWriteStatus,
} from "../../../components/views/account/accountShared.js";

const { div } = van.tags;

const readSnapshot = async () => {
    const [rawCodes, rawUsed] = await Promise.all([readCList("GiftCodes"), gga("DailyGifts[6]")]);
    const codes = toIndexedArray(unwrapH(rawCodes)).map((entry) => toIndexedArray(unwrapH(entry)));
    const used = toIndexedArray(unwrapH(rawUsed));
    if (!codes.length || codes.some(([code, gives]) => typeof code !== "string" || typeof gives !== "string"))
        throw new Error("The game sent no gift codes. Refresh.");
    return codes.map(([code, gives], index) => ({
        code,
        gives: cleanName(gives),
        redeemed: Number(used[index]) === 1,
    }));
};

const DailyGiftsTab = () => {
    // A switch flipped while another redeem runs waits its turn (and reads the game again then). A reload waits for them.
    const inTurn = oneAtATime();
    const { loading, error, run: runLoad } = useAccountLoad({ label: "Daily Gifts", busy: inTurn.busy });
    const busy = van.state(false);
    const ready = van.state(false);
    const rows = new Map();
    const listNode = div();
    const reconcileRows = createStaticRowReconciler(listNode);

    const applySnapshot = (codes) => {
        for (const entry of codes) {
            if (!rows.has(entry.code)) rows.set(entry.code, { entry: van.state(entry) });
            rows.get(entry.code).entry.val = entry;
        }
        reconcileRows(codes.map((entry) => entry.code).join(","), () =>
            codes.map(({ code }) => {
                const row = rows.get(code);
                return AccountRow({
                    rowClass: "daily-gift-row",
                    rowProps: { "data-code": code },
                    info: RowTitles({ name: () => row.entry.val.gives, note: code }),
                    controls: StateSwitch({
                        checked: () => row.entry.val.redeemed,
                        // The word shows only when on: "Not redeemed" would repeat down the list.
                        words: ["Redeemed", ""],
                        name: () => `Redeem ${code}`,
                        // A used code can't be taken back.
                        disabled: () => !ready.val || row.entry.val.redeemed,
                        ownStatus: true,
                        onFlip: (on) => redeem(on, code),
                    }),
                });
            })
        );
        ready.val = true;
    };

    const load = async () => {
        if (busy.val) return;
        busy.val = true;
        ready.val = false;
        try {
            await runLoad(async () => applySnapshot(await readSnapshot()));
        } finally {
            busy.val = false;
        }
    };

    // Redeems `code` when the game hasn't yet, then shows what the game holds. Returns the outcome for the switch.
    const redeem = (on, code) =>
        inTurn(() =>
            useWriteStatus().run(async () => {
                busy.val = true;
                let attempted = false;
                try {
                    const before = await readSnapshot();
                    applySnapshot(before);
                    if (!on || before.find((entry) => entry.code === code)?.redeemed !== false)
                        return { cancelled: true };
                    attempted = true;
                    await executeCheatAction(`giftcode ${code}`);
                    applySnapshot(await readSnapshot());
                } catch (caught) {
                    // A redeem that failed may have landed: the list shows what the game holds now.
                    if (attempted) await readSnapshot().then(applySnapshot, () => {});
                    throw caught;
                } finally {
                    busy.val = false;
                }
            })
        );

    load();

    return PersistentAccountListPage({
        rootClass: "tab-container scroll-container",
        title: "Daily Gifts",
        description: "Gift codes, redeemed for what the game gives. A used code stays used.",
        actions: RefreshButton({ onRefresh: load, disabled: () => loading.val || busy.val }),
        state: { loading, error },
        loadingText: "Reading the gift codes",
        errorTitle: "Couldn't read the gift codes",
        initialWrapperClass: "account-list",
        body: div({ class: "account-list account-list--tabbed" }, ListPanel({ body: listNode })),
    });
};

// Its lines, for the menu's search.
const lines = async () => (await readSnapshot()).map(({ gives, code }) => [gives, code]);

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

import van from "../../../vendor/van-1.6.0.js";
import { toInt } from "./accountShared.js";
import { AmountLeft } from "./components/AccountPageChrome.js";

const { span } = van.tags;

/**
 * Points the game works out, beside a page's title (UpgradesPage's `total`). `refresh()` after a save that spends them, and
 * in the page's own read: the save already landed, so a failed read doesn't fail it, and the points say they may be off
 * until the next good one.
 */
export const usePointsLeft = ({ read, ...words }) => {
    const points = van.state(0);
    const off = van.state(false);
    let newest = 0;
    return {
        refresh: async () => {
            const mine = ++newest;
            try {
                const next = await read();
                // An older read answering last would show the points from before the newer save.
                if (mine !== newest) return;
                points.val = toInt(next, { min: 0 });
                off.val = false;
            } catch {
                if (mine === newest) off.val = true;
            }
        },
        total: () =>
            off.val
                ? span({ class: "amount-left" }, "Points may be off. Refresh.")
                : AmountLeft({ value: () => points.val, ...words }),
    };
};

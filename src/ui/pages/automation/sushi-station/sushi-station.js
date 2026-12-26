/**
 * Automation › Sushi Station: Auto Play and Sort on the in-game sushi board, with Auto Play's settings. Knowledge XP
 * isn't automation (it adds XP from nothing), so it stays on Sushi Station's own Tools page.
 *
 * On the left what it buys and what it makes, each a sushi with its numbers when pressed, and under them what lies on
 * the board while it is open in the game. On the right, where every automation page has them: Auto Play's switch with
 * what it is doing, its other settings and Sort. Each setting saves on its own: a number on Enter or on leaving its
 * field, a switch on flip.
 */
import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { executeCheatAction, fetchConfig, saveConfigPart } from "../../../services/api.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { PressSwitch } from "../../../components/views/account/components/PressPage.js";
import { useAutoSave } from "../../../components/views/account/autoSave.js";
import { useStillWaiting } from "../../../components/views/account/automation.js";
import {
    AutomationPress,
    FieldLine,
    GroupPart,
    factThing,
    useAutomationPress,
} from "../../../components/views/account/automationPress.js";
import { announce } from "../../../components/inPlace.js";
import { formatNumber } from "../../../utils/numberFormat.js";
import { onScreen } from "../../../state/onScreen.js";
const { div, span } = van.tags;

// The numbers Auto Play needs, with their names in a reason and their lowest value; the highest comes from the board.
const NUMBERS = {
    tier: ["Purchase tier", 1],
    targetTier: ["Target tier", 1],
    targetCount: ["Target quantity", 1],
    reserveSlots: ["Empty slots", 0],
};
const SWITCHES = {
    extendChain: ["Extended East Wind chain", "Past the game's 25 tiles"],
    higherTier: ["Higher East Wind tier limit", "Up to one tier below the highest"],
    ingameButtons: ["Show in-game buttons", "Sort and Auto Play on the Sushi board"],
};
// A tier's sushi: tier 1 is the game's first, 0.
const sushiOf = (tier) => `sushi:${Math.max(1, Number(tier) || 1) - 1}`;

function SushiAutomation() {
    const page = useAutomationPress();
    const goals = page.group("goals");
    const board = page.group("board");
    const enabled = van.state(false);
    const state = van.state({});
    const pending = van.state(false);
    const settingsLoaded = van.state(false);
    const loading = van.state(true);
    const error = van.state(null);
    // A number as its field shows it (text); a switch as true or false.
    const settings = Object.fromEntries(
        [...Object.keys(NUMBERS), ...Object.keys(SWITCHES)].map((key) => [key, van.state(key in NUMBERS ? "" : false)])
    );
    // What the last press or read said, on Auto Play's line in place of the game's words: a failure in red. It takes
    // the line's place, so nothing under it moves.
    const feedback = van.state("");
    const failed = van.state(false);
    const say = (text, isFailure = false) => {
        feedback.val = text;
        failed.val = isFailure;
    };
    let saved = null; // the settings as the config holds them
    const saves = []; // every setting's save, to know when one is running
    const settingsSaving = () => saves.some((save) => save.isBusy() || save.status.val === "loading");
    const show = (key) => (settings[key].val = key in NUMBERS ? String(saved[key] ?? "") : Boolean(saved[key]));
    // The settings as the config holds them, remembered as what is saved.
    const remember = (config) => {
        saved = { ...config.cheatConfig.w7.sushitools };
        return saved;
    };
    // How many of each sushi lie on the board now, the highest tier first; none while it is closed.
    const showBoard = () => {
        const counts = new Map();
        for (const tier of state.val.board ?? []) if (tier >= 0) counts.set(tier, (counts.get(tier) ?? 0) + 1);
        board.show([...counts.keys()].sort((a, b) => b - a).map(boardThing));
    };
    const onBoard = (tier) => (state.val.board ?? []).filter((other) => other === tier).length;

    let actions = 0; // counts refreshes and clicks, so a status poll that started before one doesn't undo it
    async function refresh() {
        actions++;
        pending.val = true;
        settingsLoaded.val = false;
        try {
            // A settings save running now holds the player's settings, and this read may come back from before it.
            const keepSettings = settingsSaving();
            const config = await fetchConfig();
            if (!keepSettings && !settingsSaving()) {
                remember(config);
                Object.keys(settings).forEach(show);
            }
            state.val = await command("status");
            await page.ready([sushiOf(settings.tier.val), sushiOf(settings.targetTier.val)]);
            goals.show([buys, makes]);
            showBoard();
            settingsLoaded.val = true;
            enabled.val = state.val.enabled;
            say("");
            error.val = null;
        } catch (caught) {
            // Before the first read the page has nothing to show: the shared failure says it. After it, the line does.
            if (!saved) error.val = caught.message;
            else {
                goals.show([buys, makes]);
                say(caught.message, true);
            }
        } finally {
            pending.val = false;
            loading.val = false;
        }
    }

    // The saved settings (`base`) with `keys` as the page shows them (or as `typed` gives them); throws a short reason
    // for one of those that can't be. Only the numbers being saved are checked, so a saved one the board no longer allows
    // doesn't hold back another's save.
    const draftWith = (keys, base = saved, typed = (key) => settings[key].val) => {
        const draft = { ...base };
        for (const key of keys) draft[key] = typed(key);
        const max = {
            tier: state.val.maxPurchaseTier,
            targetTier: state.val.maxTier + 1,
            targetCount: 120,
            reserveSlots: 119,
        };
        for (const key of keys.filter((key) => key in NUMBERS)) {
            const [name, min] = NUMBERS[key];
            const value = Number(draft[key]);
            if (String(draft[key]).trim() === "" || !Number.isInteger(value) || value < min || value > max[key])
                throw new Error(`${name}: ${min} to ${max[key]}`);
            draft[key] = value;
        }
        // The board's unlocked slots, once the status has read the board.
        const slots = state.val.working && state.val.working.length + state.val.reserved.length;
        if (slots && keys.includes("reserveSlots") && draft.reserveSlots >= slots)
            throw new Error(`Empty slots: ${slots - 1} at most on this board`);
        if (slots && keys.some((key) => key === "targetCount" || key === "reserveSlots"))
            if (draft.targetCount > slots - draft.reserveSlots)
                throw new Error(`Target quantity: ${slots - draft.reserveSlots} at most on this board`);
        return Object.fromEntries(Object.keys(settings).map((key) => [key, draft[key]]));
    };
    const same = (draft) => Object.keys(settings).every((key) => draft[key] === saved[key]);
    // `recheck(held)`, when given, checks the save again against the settings the file holds when its turn comes, so
    // two rows saved at once can't leave a pair that doesn't fit the board (#323 review).
    async function saveSettings(draft, recheck = null) {
        const { result, config } = await saveConfigPart((now) => {
            recheck?.(now.cheatConfig.w7.sushitools);
            return { cheatConfig: { w7: { sushitools: draft } } };
        });
        remember(config);
        if (result.message.includes("kept its old settings"))
            throw new Error("Saved, but the running game kept its old settings");
    }

    async function command(action) {
        const response = await executeCheatAction("w7 sushitools" + (action ? " " + action : ""));
        // An answer that isn't the game's JSON is said plainly, never as the parser's words.
        try {
            return JSON.parse(response.message);
        } catch {
            throw new Error("Couldn't read Sushi. Try again.");
        }
    }
    async function run(action) {
        actions++;
        pending.val = true;
        try {
            // Auto Play starts with the settings as the page shows them.
            if (action === "" && !enabled.val) {
                const draft = draftWith(Object.keys(settings));
                if (!same(draft)) await saveSettings(draft);
            }
            const result = await command(action);
            enabled.val = result.enabled;
            state.val = { ...state.val, error: null };
            say(result.message);
            announce(result.message);
        } catch (caught) {
            say(caught.message, true);
            announce(caught.message);
        } finally {
            pending.val = false;
        }
    }

    // The settings change only while Auto Play is off, and once they were read.
    const locked = () => enabled.val || !settingsLoaded.val;
    const busy = () => pending.val || loading.val;

    const saveNumber = (key) => {
        const value = settings[key];
        const save = useAutoSave({
            prepare: () => {
                if (locked()) return { unchanged: true };
                const draft = draftWith([key]);
                if (draft[key] === saved[key]) return { unchanged: true };
                // Saved: the field shows what the config now holds, unless the player typed on meanwhile.
                const typed = value.val;
                // Only this setting goes: another row's save still running keeps its own value (#323 review).
                return {
                    write: () =>
                        saveSettings({ [key]: draft[key] }, (held) => draftWith([key], held, () => draft[key])).then(
                            () => value.val === typed && show(key)
                        ),
                };
            },
            // Escape: the saved number comes back.
            revert: () => saved && show(key),
        });
        saves.push(save);
        return save;
    };
    // One save for each number, however often its line is made (each press makes its own).
    const numberSaves = Object.fromEntries(Object.keys(NUMBERS).map((key) => [key, saveNumber(key)]));

    /** A number of Auto Play's on its own line, saved on Enter or on leaving the field. */
    const NumberLine = (key, word, note = "") => {
        const [name, min] = NUMBERS[key];
        const [value, save] = [settings[key], numberSaves[key]];
        const step = (delta) => () => {
            if (locked()) return;
            const now = Number.parseInt(value.val, 10);
            value.val = String(Math.max(min, (Number.isNaN(now) ? min : now) + delta));
        };
        return FieldLine({
            field: { status: save.status, reason: save.reason, save },
            draft: value,
            word,
            thing: "Auto Play",
            note,
            "aria-label": name,
            disabled: locked,
            onDecrement: step(-1),
            onIncrement: step(1),
        });
    };

    /** A switch of Auto Play's, saved on flip; it goes back when the save fails. In-game buttons save on their own. */
    const SwitchLine = (key) => {
        const save = useAutoSave({ prepare: () => ({ unchanged: true }) });
        saves.push(save);
        let flips = 0;
        return PressSwitch({
            label: SWITCHES[key][0],
            note: () => SWITCHES[key][1],
            thing: "Auto Play",
            checked: () => settings[key].val,
            disabled: locked,
            onFlip: async (on) => {
                const mine = ++flips;
                settings[key].val = on;
                // Each flip saves only its own state, in the order flipped, so the last one wins.
                const outcome = await save.run(() => saveSettings({ [key]: on }), "toggle");
                // A refused flip shows what the config holds, unless a newer flip is still to say its own.
                if (!outcome.ok && saved && mine === flips) show(key);
                return outcome;
            },
        });
    };

    const num = (key) => formatNumber(Number(settings[key].val));
    const paused = () => (enabled.val ? "Switch Auto Play off to change it" : "");
    const buys = factThing({
        id: "buys",
        name: "Buys",
        label: "What it buys",
        picture: () => sushiOf(settings.tier.val),
        search: "purchase tier",
        bare: () => !enabled.val,
        note: () => span(`Tier ${num("tier")}`),
        facts: [() => `Sushi of tier ${num("tier")}`, paused],
        lines: () => [NumberLine("tier", "Tier", "What it buys, over and over")],
    });
    const makes = factThing({
        id: "makes",
        name: "Makes",
        label: "What it makes",
        picture: () => sushiOf(settings.targetTier.val),
        search: "target tier quantity",
        bare: () => !enabled.val,
        note: () => span(`${num("targetCount")} of tier ${num("targetTier")}`),
        facts: [() => `${num("targetCount")} sushi of tier ${num("targetTier")} or higher`, paused],
        lines: () => [
            NumberLine("targetTier", "Tier", "It merges up to this tier, or higher"),
            NumberLine("targetCount", "How many", "It stops there: switch it off and on to run again"),
        ],
    });
    const boardThing = (tier) =>
        factThing({
            id: String(tier),
            name: `Tier ${tier + 1}`,
            picture: `sushi:${tier}`,
            note: () => span(`${onBoard(tier)} on it`),
            facts: [() => `${onBoard(tier)} on the board`],
        });

    // Auto Play's own switch: what it is doing now, in the game's words, or what the last press said.
    const main = PressSwitch({
        label: "Auto Play",
        thing: "Sushi Station",
        note: () =>
            pending.val ? "Working…" : feedback.val || state.val.error || state.val.message || "Reading the board…",
        checked: () => enabled.val,
        disabled: () => busy() || (!enabled.val && !settingsLoaded.val),
        onFlip: async (on) => {
            if (on !== enabled.val) await run("");
            return { ok: enabled.val === on, cancelled: enabled.val !== on };
        },
    });

    const root = AutomationPress({
        page,
        title: "Sushi Station",
        description: "Buys sushi and merges it on the board, up to the tier you pick.",
        what: "Sushi Station",
        name: "Sushi",
        views: [
            {
                tab: {
                    entries: [],
                    switches: div({ class: () => (failed.val && !pending.val ? "is-said-failed" : "") }, main),
                    waiting: useStillWaiting(),
                },
                title: "Sushi board",
                where: () =>
                    state.val.board
                        ? `${state.val.board.filter((tier) => tier >= 0).length} sushi on it`
                        : "Closed in the game",
                things: goals.things,
                settings: [
                    NumberLine("reserveSlots", "Empty slots", "Slots it leaves free on the board"),
                    ...Object.keys(SWITCHES).map(SwitchLine),
                ],
                bulk: {
                    said: van.state(null),
                    tools: () => [
                        div(
                            { class: "tabbed-list__tool-group" },
                            ActionButton({
                                label: "Sort the board",
                                disabled: () => busy() || locked(),
                                onClick: () => run("sort"),
                            })
                        ),
                    ],
                },
            },
        ],
        body: div(goals.node, GroupPart({ title: "On the board", hidden: () => !board.ids.val.length }, board.node)),
        state: { loading, error },
        load: refresh,
        busy,
    });
    refresh();
    // Follow Auto Play started, stopped or progressing elsewhere (the in-game buttons) while this page is on screen.
    let polling = false;
    let pollFailed = false;
    setInterval(async () => {
        if (polling || pending.val || !settingsLoaded.val || root.offsetParent === null || !onScreen()) return;
        polling = true;
        const started = actions;
        try {
            const status = await command("status");
            if (started !== actions) return; // a click's own answer is newer
            if (pollFailed || status.message !== state.val.message || status.enabled !== enabled.val) say("");
            pollFailed = false;
            state.val = status;
            enabled.val = status.enabled;
            showBoard();
        } catch (caught) {
            if (started !== actions) return;
            pollFailed = true;
            say(caught.message, true);
        } finally {
            polling = false;
        }
    }, 2000);
    return root;
}

export default definePage({
    id: "automation.sushi",
    world: "automation",
    system: "Sushi Station",
    description: "Sort and Auto Play for the in-game sushi board.",
    keywords: ["Sushi", "Auto Play", "Sort", "Sushi tools", "Tools", "East Wind", "Purchase tier", "Target tier"],
    component: SushiAutomation,
});

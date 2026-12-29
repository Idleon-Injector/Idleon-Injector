/**
 * Settings: only what is about the injector itself, on one page: each group's name on the left, its settings on the
 * right, the few nobody touches behind More. How strong a cheat is gets set at the cheat (Strength.js); every setting
 * there is, as the config file has it, is in Advanced › Raw settings.
 */
import van from "../../vendor/van-1.6.0.js";
import store from "../../state/store.js";
import { VIEWS } from "../../state/constants.js";
import { fetchAppInfo, fetchConfig, inConfigTurn } from "../../services/api.js";
import { BAR_NAMES, INJECTOR_NAMES } from "../../menu/settingPlaces.js";
import { isSearching } from "../../menu/pageSearch.js";
import { strengthRow } from "../../config/strengthWords.js";
import { revealFound } from "../../utils/index.js";
import { Icons } from "../../assets/icons.js";
import { Loader } from "../Loader.js";
import { SettingRow } from "../config/SettingRow.js";
import { AccountTabHeader } from "./account/components/AccountTabHeader.js";

const { button, div, h3, section, span } = van.tags;

const Group = (title, ...rows) =>
    section(
        { class: "account-section settings-group" },
        div({ class: "settings-group__head" }, h3({ class: "account-section__title" }, title)),
        div({ class: "settings-group__rows" }, ...rows)
    );

/**
 * The config, read again each time the view `id` shows (another page, or the game, may have changed a setting).
 * `failed` holds while the newest read didn't work.
 */
export const useShownConfig = (id, alsoRead = () => {}) => {
    const config = van.state(null);
    const failed = van.state(false);
    const load = () => {
        alsoRead();
        return inConfigTurn(fetchConfig).then(
            (read) => {
                config.val = read;
                failed.val = false;
            },
            () => (failed.val = true)
        );
    };
    van.derive(() => {
        // The injector gone or back: what the view shows may no longer be so.
        void store.app.heartbeat;
        if (store.app.activeTab === id) void load();
    });
    return { config, failed, load };
};

/** The view's list once the config is read, built once so nothing the player types is dropped; until then its state. */
export const WithConfig = ({ config, failed, load }, build) => {
    const ready = van.derive(() => Boolean(config.val));
    let built = null;
    const again = () => button({ type: "button", class: "btn-quiet btn-sm", onclick: load }, "Try again");
    return div(
        { class: "settings-list" },
        div(
            { class: "settings-failed", role: "status", hidden: () => !ready.val || !failed.val },
            span("Couldn't read the settings. These may be old."),
            again()
        ),
        () => {
            if (ready.val) return (built ??= build());
            if (failed.val)
                return div({ class: "settings-failed", role: "status" }, span("Couldn't read the settings."), again());
            return div({ class: "account-loader" }, Loader({ text: "Reading the settings" }));
        }
    );
};

export const Config = () => {
    // What the injector started with, and this PC's address on the home network.
    const app = van.state(null);
    const read = useShownConfig(VIEWS.CONFIG.id, () =>
        fetchAppInfo().then(
            (info) => (app.val = info),
            () => {} // no address and no "Restart to use this" then; the settings' own read says what failed
        )
    );
    const { config } = read;
    const startedWith = van.derive(() => app.val?.startedWith ?? null);

    const Switch = (name, note) =>
        SettingRow({ part: "cheatConfig", name, label: strengthRow(`cheatConfig.${name}`).name, note, config });
    const Own = (name, { note = "", placeholder = "" } = {}) =>
        SettingRow({
            part: "injectorConfig",
            name,
            label: INJECTOR_NAMES[name],
            note,
            placeholder,
            config,
            startedWith,
        });
    const Bar = (name, note = "") => SettingRow({ part: "cheatConfig", name, label: BAR_NAMES[name], note, config });
    // The Cheats button's own rows are away while there is no button, unless one of them was looked for.
    const lookedFor = van.state(false);
    const WithButton = (row) => {
        van.derive(
            () => (row.hidden = config.val?.cheatConfig?.ingameUI === false && !lookedFor.val && !isSearching())
        );
        return row;
    };
    const phoneNote = () => {
        const port = config.val?.injectorConfig?.webPort ?? 8080;
        const how = app.val?.address
            ? `Open ${app.val.address}:${port} on the phone.`
            : `Open your PC's address on the phone, with :${port} at the end.`;
        return `${how} Anyone on your Wi-Fi can do the same, and control your PC.`;
    };

    const build = () => {
        const more = van.state(false);
        const moreShown = () => more.val || isSearching();
        const behindMore = div(
            { class: "settings-more__groups", hidden: () => !moreShown() },
            Group(
                "In the browser",
                Own("webUrl"),
                Own("browserPath", { placeholder: "Found by itself" }),
                Own("browserUserDataDir", { placeholder: "The injector's own" })
            ),
            Group("This menu", Own("webPort", { note: "Change it if another program uses it." }), Own("logLevel"))
        );
        const page = div(
            { class: "tabbed-list no-tabs settings-page" },
            div(
                { class: "tabbed-list__body" },
                Group(
                    "The game",
                    Own("target"),
                    Switch("ingameUI", "Cheats, at the top of the game, opens this menu."),
                    WithButton(Bar("barPlace")),
                    WithButton(Bar("barPins", "The rest are behind +N.")),
                    Bar("barColor", "Only on Steam."),
                    Switch("unban", "It can't stop every kind of ban."),
                    Switch("steamachieve", "Off: nothing new unlocks on Steam."),
                    Switch("fpsLimit", "Less work for your PC. Game speed stays the same.")
                ),
                Group("Phone", Own("webUiOnNetwork", { note: phoneNote })),
                div(
                    { class: "settings-more" },
                    button(
                        {
                            type: "button",
                            class: "settings-more__toggle",
                            "aria-expanded": () => String(moreShown()),
                            onclick: () => (more.val = !more.val),
                        },
                        Icons.Chevron(),
                        "More"
                    ),
                    button(
                        { type: "button", onclick: () => store.openMenu({ view: "RAW" }) },
                        "Raw settings",
                        Icons.Arrow()
                    )
                ),
                behindMore
            )
        );
        // A setting the menu search found: shown in its row, More opened for it.
        let shown = 0;
        van.derive(() => {
            const { key, focus, n } = store.app.settingFocus;
            if (n === shown) return;
            shown = n;
            const row = page.querySelector(`[data-config-key="${CSS.escape(key)}"]`);
            if (!row) return;
            if (behindMore.contains(row)) more.val = true;
            if (row.hidden) lookedFor.val = true;
            revealFound(() => row, focus);
        });
        return page;
    };

    return div(
        { id: VIEWS.CONFIG.id, class: "tab-pane", "data-page": "settings" },
        div(
            { class: "settings-view" },
            div({ class: "account-page-top" }, AccountTabHeader({ title: "Settings" })),
            WithConfig(read, build)
        )
    );
};

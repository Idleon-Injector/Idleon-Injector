/**
 * The injector's own settings: the core half of config.js (the cheats' settings are in their defineCheat rows).
 *
 * Each setting is `{ default, description }`, or `{ example, description }` for one config.js only shows
 * commented out. After a change run `npm run config:generate`: it rewrites config.js and the WebUI's setting
 * descriptions, and npm run check fails until you do.
 */
module.exports = {
    startupCheats: [],
    cheatConfig: {
        unban: {
            default: true,
            description: "Prevents accounts from being banned. May not work due to multiple ban methods",
        },
        freezeGuard: {
            default: true,
            description: "Keeps the game going when one of its timers fails, instead of freezing for good",
        },
        fastHpText: {
            default: true,
            description: "Shows your HP and MP without working out the maximums twice a frame",
        },
        fastQuestList: { default: true, description: "Sorts the quest list without a freeze on map changes" },
        ingameUI: { default: true, description: "Enables the in-game UI overlay" },
        barPlace: {
            default: "middle",
            description: "Where the Cheats button sits in the game's top bar: left, middle or right",
        },
        barPins: {
            default: null, // a number typed in stays at the next start: the start check asks a null default for no type
            description:
                "How many pinned cheats the top bar shows; the rest are behind +N. Empty: as many as look good",
        },
        barColor: {
            default: "black",
            description: "The top bar's color: black, game (the game's own), lavender, red, brown or blue",
        },
        smallSave: {
            default: true,
            description: "Leaves the game's fixed lists out of its save on this PC, so saving doesn't freeze the game",
        },
        fpsLimit: {
            default: false,
            description: "Draws the game 60 times a second at most. Game speed stays the same",
        },
        restMinimized: { default: true, description: "Draws one picture a second while the game is minimized" },
        fastActors: { default: true, description: "Makes monsters and items faster and with less memory" },
        sharedTints: { default: true, description: "Recolors monsters of the same color only once" },
        steamachieve: { default: true, description: "Allows unlocking Steam achievements" },
        quickStart: {
            default: true,
            description:
                "Loads songs and animation pictures when they're first used, for a faster start on less memory",
        },
        fewerDrops: {
            default: true,
            description: "Draws only some of the items on a crowded floor. All of them stay there",
        },
        chng_enabled: {
            default: false,
            description: "Makes the risky chng command available. Leave it off unless you know what chng does",
        },
    },
    injectorConfig: {
        logLevel: { default: "info", description: "Log verbosity level: debug, info, warn, or error" },
        injreg: {
            default: "\\w+\\.ApplicationMain\\s*?=",
            description: "Regex pattern used to find the injection point in the game code",
        },
        interceptPattern: { default: "*N.js", description: "Script filename pattern to intercept (N.js)" },
        enableUI: { default: true, description: "Enable/disable the webui" },
        webPort: { default: 8080, description: "Port for the webui" },
        webUiOnNetwork: {
            default: false,
            description:
                "Let phones and other devices on your network open the webui. Anyone on that network can then control the injector and your PC.",
        },
        crashRescue: {
            default: true,
            description:
                "Loads the game again when it crashes, its picture stops or its screen stays black, twice in a row at most",
        },
        onLinuxTimeout: { default: 60000, description: "Timeout in milliseconds for Linux-specific operations" },
        target: { default: "web", description: "Injection target platform (steam or web)" },
        webUrl: {
            default: "https://www.legendsofidleon.com/ytGl5oc/",
            description: "Idleon web URL when using browser injection",
        },
        browserPath: { default: "", description: "Browser executable path for web injection (auto if empty)" },
        browserUserDataDir: { default: "", description: "Browser user data dir for web injection (optional)" },
        pinnedCheats: {
            default: [],
            description: "Cheats pinned to Home. The pin on any cheat row adds and removes them",
        },
        gameExePath: {
            example: "C:/Path/To/LegendsOfIdleon.exe",
            description: "Optional: set this to override EXE search on Windows",
        },
    },
};

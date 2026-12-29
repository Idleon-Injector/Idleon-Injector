import van from "../vendor/van-1.6.0.js";

const { svg, path, circle, line, rect, polygon, text: svgText } = van.tags("http://www.w3.org/2000/svg");

const SvgBase = (content, props = {}) => {
    const { class: className, ...rest } = props;
    const classes = ["icon-base", className].filter(Boolean).join(" ");

    return svg(
        {
            viewBox: "0 0 24 24",
            fill: "none",
            stroke: "currentColor",
            "stroke-width": "2",
            "stroke-linecap": "round",
            "stroke-linejoin": "round",
            width: "1em",
            height: "1em",
            class: classes,
            ...rest,
        },
        content
    );
};

export const Icons = {
    /*
     * The icon set (DESIGN.md): lines and dots, round ends and joins, no frames. Marks you act on are 2.4, outlines
     * 2.0, the warning mark 2.8. Everything else is a word, or nothing.
     */
    Check: (props) =>
        SvgBase(path({ d: "M5.5 12.6 8.7 15.8Q9.7 16.8 10.6 15.7L18.5 7.4", "stroke-width": "2.4" }), {
            "aria-hidden": "true",
            ...props,
        }),

    Undo: (props) =>
        SvgBase(
            [
                path({ d: "M10 16.5H14a4.5 4.5 0 0 0 0-9H7.6", "stroke-width": "2.4" }),
                path({ d: "M3.9 7.5 7.6 5V10Z", fill: "currentColor", "stroke-width": "1.4" }),
            ],
            { "aria-hidden": "true", ...props }
        ),

    Settings: (props) =>
        SvgBase(
            [
                path({ d: "M4.5 8h2.3M12 8h7.5M4.5 16h7.9M17.6 16h1.9" }),
                circle({ cx: "9.4", cy: "8", r: "2.6" }),
                circle({ cx: "15", cy: "16", r: "2.6" }),
            ],
            { "aria-hidden": "true", ...props }
        ),

    Warning: (props) =>
        SvgBase(
            [
                path({ d: "M12 5.5v8.6", "stroke-width": "2.8" }),
                circle({ cx: "12", cy: "18.4", r: "1.75", fill: "currentColor", stroke: "none" }),
            ],
            { "aria-hidden": "true", ...props }
        ),

    Search: (props) =>
        SvgBase(
            [circle({ cx: "10.6", cy: "10.6", r: "5.2" }), path({ d: "M14.6 14.6 17.8 17.8", "stroke-width": "2.4" })],
            { "aria-hidden": "true", ...props }
        ),

    Close: (props) =>
        SvgBase(path({ d: "M8.5 8.5l7 7M15.5 8.5l-7 7", "stroke-width": "2.4" }), { "aria-hidden": "true", ...props }),

    Minus: (props) => SvgBase(path({ d: "M7.5 12h9", "stroke-width": "2.4" }), { "aria-hidden": "true", ...props }),

    Plus: (props) =>
        SvgBase(path({ d: "M12 7.5v9M7.5 12h9", "stroke-width": "2.4" }), { "aria-hidden": "true", ...props }),

    /** An item slot the player locked in the game, or doesn't own yet. */
    Lock: (props) =>
        SvgBase(
            [
                rect({ x: "5.5", y: "10.5", width: "13", height: "9", rx: "2.5" }),
                path({ d: "M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" }),
            ],
            {
                "aria-hidden": "true",
                ...props,
            }
        ),

    /** Goes to another place (a system's page to its automation page): the plus's weight, a soft head. */
    Arrow: (props) =>
        SvgBase(path({ d: "M7 12h10M13 8l4 4-4 4", "stroke-width": "2.2" }), { "aria-hidden": "true", ...props }),

    /** One soft bend for a group that opens and closes; `dir` turns it ("down", "right", "up", "left"). */
    Chevron: ({ dir = "down", ...props } = {}) =>
        SvgBase(
            path({
                d: "M7.5 10 10.6 13.1Q12 14.5 13.4 13.1L16.5 10",
                "stroke-width": "2.4",
                transform: `rotate(${{ down: 0, left: 90, up: 180, right: -90 }[dir]} 12 12)`,
            }),
            { "aria-hidden": "true", ...props }
        ),

    /**
     * A push pin: a cap, a soft body and the needle. Its body fills (`.icon-pin__body`, `fill: currentColor`) when the
     * cheat is pinned, the same exception the favourite's star had.
     */
    Pin: ({ class: className, ...props } = {}) =>
        SvgBase(
            [
                path({ d: "M8.8 4.5h6.4" }),
                path({
                    class: "icon-pin__body",
                    d: "M10.3 4.5h3.4v4.4q0 1.1.8 1.9l1.9 1.9q.9 1-.4 1.1H8q-1.3-.1-.4-1.1l1.9-1.9q.8-.8.8-1.9z",
                }),
                path({ d: "M12 13.8v5.7" }),
            ],
            { "aria-hidden": "true", class: ["icon-pin", className].filter(Boolean).join(" "), ...props }
        ),

    /** Autostart: an open ring and the short bar that starts it. */
    Autostart: (props) =>
        SvgBase([path({ d: "M12 4v6.6", "stroke-width": "2.4" }), path({ d: "M7.2 7a7.2 7.2 0 1 0 9.6 0" })], {
            "aria-hidden": "true",
            ...props,
        }),

    /** Soft, rounded points. An outline at rest; a favourite fills it (CSS `fill: currentColor` on `.icon-star`). */
    Star: ({ class: className, ...props } = {}) =>
        SvgBase(
            path({
                d: "M12.79 6.31L13.88 8.72Q14.29 9.63 15.29 9.74L17.91 10.04Q19.8 10.25 18.4 11.53L16.45 13.31Q15.71 13.99 15.91 14.97L16.44 17.56Q16.82 19.42 15.17 18.48L12.87 17.18Q12 16.68 11.13 17.18L8.83 18.48Q7.18 19.42 7.56 17.56L8.09 14.97Q8.29 13.99 7.55 13.31L5.6 11.53Q4.2 10.25 6.09 10.04L8.71 9.74Q9.71 9.63 10.12 8.72L11.21 6.31Q12 4.58 12.79 6.31Z",
            }),
            { "aria-hidden": "true", class: ["icon-star", className].filter(Boolean).join(" "), ...props }
        ),

    Copy: (props) =>
        SvgBase(
            [
                rect({ x: "9.5", y: "9.5", width: "9", height: "9", rx: "2.2" }),
                path({ d: "M6 14.5V8a2 2 0 0 1 2-2h6.5" }),
            ],
            { "aria-hidden": "true", ...props }
        ),

    /** The sidebar, open or folded: a window with its bar on the left. */
    Panel: (props) =>
        SvgBase(path({ d: "M6 4h12a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3zM9.5 4v16" }), {
            "stroke-width": "1.7",
            "aria-hidden": "true",
            ...props,
        }),

    /** Three dots: a row's other controls, on a touch screen. */
    More: (props) =>
        SvgBase(
            [5, 12, 19].map((cx) => circle({ cx, cy: 12, r: 1.7, fill: "currentColor", stroke: "none" })),
            { "aria-hidden": "true", ...props }
        ),

    // The brand and the game's own marks (Crown on Rat King, CardTier on Cards) keep their drawings.
    GitHub: (props) =>
        SvgBase(
            path({
                d: "M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z",
            }),
            { fill: "currentColor", width: "18", height: "18", stroke: "none", "aria-hidden": "true", ...props }
        ),

    // Discord's own mark, from simple-icons 13.21.0 (icons/discord.svg).
    Discord: (props) =>
        SvgBase(
            path({
                d: "M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.54-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z",
            }),
            { fill: "currentColor", width: "18", height: "18", stroke: "none", "aria-hidden": "true", ...props }
        ),

    CardTier: (tier, props = {}) => {
        const label = Math.min(6, Math.max(1, Math.round(Number(tier) || 1)));

        return SvgBase(
            [
                polygon({ points: "12 1.75 20.88 6.88 20.88 17.12 12 22.25 3.12 17.12 3.12 6.88" }),
                svgText(
                    {
                        x: "12",
                        y: "12.5",
                        fill: "currentColor",
                        stroke: "none",
                        "text-anchor": "middle",
                        "dominant-baseline": "middle",
                        "font-family": "sans-serif",
                        "font-size": "10",
                        "font-weight": "700",
                    },
                    String(label)
                ),
            ],
            { "stroke-width": "1.75", "aria-hidden": "true", ...props }
        );
    },

    Crown: (props) =>
        SvgBase([path({ d: "m2 4 3 12h14l3-12-6 7-4-7-4 7-6-7z" }), line({ x1: "5", y1: "20", x2: "19", y2: "20" })], {
            "stroke-width": "2",
            "aria-hidden": "true",
            ...props,
        }),

    /**
     * A system's own line drawing (the sidebar's lists, the page title), or null when it has none yet. Thinner
     * than the controls' icons: these name a place, they aren't pressed.
     */
    System: ({ name, ...props } = {}) => {
        // A world without the game's picture: its portal in lines, its number in it.
        const world = /^World ([1-7])$/.exec(name)?.[1];
        if (world)
            return SvgBase(
                [
                    path({ d: "M5 21V11a7 7 0 0 1 14 0v10z" }),
                    svgText(
                        {
                            x: 12,
                            y: 17.2,
                            "text-anchor": "middle",
                            "font-size": 10,
                            "font-weight": 600,
                            fill: "currentColor",
                            stroke: "none",
                        },
                        world
                    ),
                ],
                { "stroke-width": "1.7", "aria-hidden": "true", ...props }
            );
        const key = Object.keys(SYSTEM_ICONS).find((k) => k.toLowerCase() === String(name).toLowerCase());
        const parts = key && SYSTEM_ICONS[key];
        if (!parts) return null;
        return SvgBase(
            parts.map((part) =>
                Array.isArray(part)
                    ? circle({ cx: part[0], cy: part[1], r: part[2] })
                    : typeof part === "string"
                      ? path({ d: part })
                      : path({ d: part.d, transform: part.t })
            ),
            { "stroke-width": "1.7", "aria-hidden": "true", ...props }
        );
    },

    /** The mark in a list's icon column for a system that has no drawing yet. */
    Waypoint: (props) =>
        SvgBase(path({ d: "M12 8.5 15.5 12 12 15.5 8.5 12z" }), {
            "stroke-width": "1.7",
            "aria-hidden": "true",
            ...props,
        }),
};

// Drawn on the 24 grid: a string is a path, [cx, cy, r] a circle, { d, t } a turned path.
const ELLIPSE = "M3 12a9 3.6 0 1 0 18 0 9 3.6 0 1 0-18 0z";
const SYSTEM_ICONS = {
    // The raw values: code's two brackets. What changed: a clock turning back.
    Advanced: ["M8 7.5 3.5 12 8 16.5", "M16 7.5l4.5 4.5-4.5 4.5", "M13.6 5.5l-3.2 13"],
    "Raw settings": [
        "M9.5 4.5C7.4 4.5 7 5.6 7 7v2.2c0 1.5-.8 2.3-2.2 2.8C6.2 12.5 7 13.3 7 14.8V17c0 1.4.4 2.5 2.5 2.5",
        "M14.5 4.5C16.6 4.5 17 5.6 17 7v2.2c0 1.5.8 2.3 2.2 2.8-1.4.5-2.2 1.3-2.2 2.8V17c0 1.4-.4 2.5-2.5 2.5",
    ],
    History: ["M4.6 12a7.5 7.5 0 1 0 2.3-5.4", "M4.6 4.4v4.1h4.1", "M12 8v4.3l2.8 1.7"],
    // The groups' own marks where the game's pictures aren't there: a figure, an open book, a piggy bank.
    Account: [[12, 7, 3.6], "M5 20.5v-1.6a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1.6"],
    Classes: [
        "M12 6.5C10 5 7 4.6 3.5 5v13.5c3.5-.4 6.5 0 8.5 1.5 2-1.5 5-1.9 8.5-1.5V5C17 4.6 14 5 12 6.5z",
        "M12 6.5V20",
    ],
    Home: ["M4 10.5 12 4l8 6.5", "M6 9v10.5h4.5V15h3v4.5H18V9"],
    // The settings: two sliders, each at its own place.
    Settings: ["M4.5 8h2.3M12 8h7.5M4.5 16h7.9M17.6 16h1.9", [9.4, 8, 2.6], [15, 16, 2.6]],
    // What a cheat does, where the game has no picture of the very thing (menu/cheatPictures.js): one drawing per meaning.
    Drop: ["M12 4.5v9.2", "M8.2 10.2 12 14l3.8-3.8", "M4.5 15v2.7a2.3 2.3 0 0 0 2.3 2.3h10.4a2.3 2.3 0 0 0 2.3-2.3V15"],
    Add: ["M12 5.5v13M5.5 12h13"],
    More: ["M4 17l5.4-5.4 3.6 3.6 6.8-7.4", "M14.8 7.5h5.2v5.2"],
    Faster: ["M5.5 6.5 11 12l-5.5 5.5", "M13 6.5l5.5 5.5-5.5 5.5"],
    Sure: [
        [12, 12, 7.8],
        [12, 12, 3.6],
        [12, 12, 0.4],
    ],
    "No limit": [
        "M12 12c1.9-2.7 3.4-4.1 5.3-4.1a4.1 4.1 0 0 1 0 8.2c-1.9 0-3.4-1.4-5.3-4.1s-3.4-4.1-5.3-4.1a4.1 4.1 0 0 0 0 8.2c1.9 0 3.4-1.4 5.3-4.1z",
    ],
    Free: [
        "M4.5 6.2v5.1a2.2 2.2 0 0 0 .65 1.55l6.4 6.4a2.2 2.2 0 0 0 3.1 0l4.6-4.6a2.2 2.2 0 0 0 0-3.1l-6.4-6.4a2.2 2.2 0 0 0-1.55-.65H6.2a1.7 1.7 0 0 0-1.7 1.7z",
        [8.7, 8.7, 0.6],
    ],
    Unlock: [
        "M8 11h8a2.5 2.5 0 0 1 2.5 2.5v4A2.5 2.5 0 0 1 16 20H8a2.5 2.5 0 0 1-2.5-2.5v-4A2.5 2.5 0 0 1 8 11z",
        "M8.5 11V7.8a3.5 3.5 0 0 1 6.8-1.2",
    ],
    Again: ["M19.4 12a7.4 7.4 0 1 1-2.2-5.3", "M19.4 4.3v4.1h-4.1"],
    Fix: [
        "M19.6 7.4a4.8 4.8 0 0 1-6.3 5.9l-6 6a1.9 1.9 0 0 1-2.7-2.7l6-6a4.8 4.8 0 0 1 5.9-6.3L13.6 7.2l.5 2.7 2.7.5z",
    ],
    Wipe: [
        "M4.5 7.2h15",
        "M9.3 7.2V5.7A1.7 1.7 0 0 1 11 4h2a1.7 1.7 0 0 1 1.7 1.7v1.5",
        "M6.6 7.2l.6 10.7A2.2 2.2 0 0 0 9.4 20h5.2a2.2 2.2 0 0 0 2.2-2.1l.6-10.7",
        "M10.3 11v5M13.7 11v5",
    ],
    Stop: [[12, 12, 7.8], "M6.6 6.6l10.8 10.8"],
    Hide: [
        "M3.5 12c2-3.8 4.9-5.7 8.5-5.7s6.5 1.9 8.5 5.7c-2 3.8-4.9 5.7-8.5 5.7S5.5 15.8 3.5 12z",
        [12, 12, 2.5],
        "M5.5 19 18.5 5",
    ],
    // Every cheat not on a page: a game controller, its cross and two buttons.
    Cheats: [
        "M8 7h8a5 5 0 0 1 4.9 4l.8 4.4a2.35 2.35 0 0 1-4.1 2L15.4 15H8.6l-2.2 2.4a2.35 2.35 0 0 1-4.1-2L3.1 11A5 5 0 0 1 8 7z",
        "M8.4 9.4v3.2M6.8 11h3.2",
        "M14.4 12.1h.01M16.8 9.9h.01",
    ],
    // A copy of the save at each cloud save (History): a clock whose hand runs back.
    Backups: ["M4 12a8 8 0 1 0 2.35-5.65L4 8.7", "M4 4.5v4.2h4.2", "M12 8v4.2l2.9 1.8"],
    // Work that repeats (the glossary's automation): two arrows chasing each other round a loop.
    Automation: [
        "M16.5 3.5 19.5 6.5l-3 3",
        "M4.5 11.5v-1a4 4 0 0 1 4-4h11",
        "M7.5 20.5l-3-3 3-3",
        "M19.5 12.5v1a4 4 0 0 1-4 4h-11",
    ],
    Stamps: [
        "M9.5 4.5a2.5 2.5 0 1 1 5 0c0 1.2-.8 1.8-1 2.8V10h-3V7.3c-.2-1-1-1.6-1-2.8z",
        "M5 13a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v2H5z",
        "M6 19h12",
    ],
    // Mr Pigibank, the Resource Fund's keeper: a piggy bank with its coin slot.
    "Resource Fund": [
        "M4.5 12.5c0-2.8 2.9-5 6.5-5h2c1.9 0 3.6.7 4.6 1.8l1.9-.8v2.6c.4.4.7.9.8 1.4h1.2v2.5h-1.4c-.5 1-1.4 1.9-2.6 2.4v2.1H15v-1.5h-4v1.5H8.5v-2.1c-2.4-.9-4-2.7-4-4.9z",
        "M10.5 10h3",
        "M4.6 11.6C3.6 11.6 3 11 3 10.2",
        [16.6, 11.6, 0.3],
    ],
    Anvil: [
        "M3 6h13.5c.5 2.3 2.2 3.6 4.5 4H15a2 2 0 0 0-2 2v2h-2v-2a2 2 0 0 0-2-2H5a2 2 0 0 1-2-2z",
        "M8.5 18.5 10 14h4l1.5 4.5",
        "M6.5 18.5h11",
    ],
    Forge: [
        "M12 3.5c.6 2.6 4.5 4.6 4.5 9a4.5 4.5 0 0 1-9 0c0-2 .9-3.4 2-4.4.1 1.5.8 2.6 1.9 2.9-.4-2.6-.2-5.3.6-7.5z",
        "M5 20.5h14",
    ],
    Statues: [[12, 5.25, 2.25], "M9 15v-3.5a3 3 0 0 1 6 0V15", "M7 15h10v5.5H7z"],
    "Star Signs": ["M12 3.5l1.7 5.1 5.3 1.4-5.3 1.4L12 16.5l-1.7-5.1L5 10l5.3-1.4z", "M18.5 16.5v4M16.5 18.5h4"],
    Pets: [
        [6, 10.5, 1.7],
        [9.5, 6.5, 1.7],
        [14.5, 6.5, 1.7],
        [18, 10.5, 1.7],
        "M12 12c-2.8 0-5 3.1-5 5.2 0 1.6 1.3 2.3 2.6 2.3 1 0 1.6-.6 2.4-.6s1.4.6 2.4.6c1.3 0 2.6-.7 2.6-2.3 0-2.1-2.2-5.2-5-5.2z",
    ],
    Bribes: [
        "M5 7c0-1.4 3.1-2.5 7-2.5s7 1.1 7 2.5-3.1 2.5-7 2.5S5 8.4 5 7z",
        "M5 7v5c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V7",
        "M5 12v5c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5v-5",
    ],
    // Ore Munchers: a lump of ore with a bite out of it, two crumbs falling.
    "Ore Munchers": [
        "M18.8 11.2 19.5 15.2 14.8 19.5H8L4.5 14.5 5.8 8.2 10.6 5h3a2.1 2.1 0 0 0 3 2.8 2.1 2.1 0 0 0 2.2 3.4z",
        [20.2, 5, 0.7],
        [21.4, 8.2, 0.5],
    ],
    // World 2.
    Alchemy: [
        "M9.5 3.5h5",
        "M10.5 3.5v5.6a6.5 6.5 0 1 0 3 0V3.5",
        "M5.7 14.5h12.6",
        [10.3, 17.3, 1],
        [13.8, 16.6, 0.6],
    ],
    "Arcade Shop": [
        "M7 20.5V5a1.5 1.5 0 0 1 1.5-1.5h7A1.5 1.5 0 0 1 17 5v15.5",
        "M9.5 6.5h5v4h-5z",
        "M7 13.5h10",
        [12, 17, 1.3],
        "M5 20.5h14",
    ],
    "Post Office": [
        "M5 6h14a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 18H5a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 5 6z",
        "M4 7l8 6 8-6",
    ],
    Killroy: [
        "M12 3.5c-4 0-7 2.9-7 6.8 0 2.2 1 3.9 2.5 5V18a1.5 1.5 0 0 0 1.5 1.5h6a1.5 1.5 0 0 0 1.5-1.5v-2.7c1.5-1.1 2.5-2.8 2.5-5 0-3.9-3-6.8-7-6.8z",
        [9.3, 10.5, 1.6],
        [14.7, 10.5, 1.6],
        "M10.5 19.5V17M13.5 19.5V17",
    ],
    Islands: [
        "M3 19.5c1.5 1 3 1 4.5 0s3-1 4.5 0 3 1 4.5 0 3-1 4.5 0",
        "M6 16.5c1.6-2.1 3.6-3 6-3s4.4.9 6 3",
        "M12.5 13.5c-.2-3 .3-5.6 1.7-7.7",
        "M14.2 5.8C12.5 4.2 9.8 4 8 5.5M14.2 5.8c1.9-1.2 4.3-.9 5.8.6M14.2 5.8c.4 2 0 3.7-1.2 5",
    ],
    "Weekly Bosses": ["M4.5 4.5 15 15M13 17l4-4M16.5 16.5l3 3", "M19.5 4.5 9 15M7 13l4 4M7.5 16.5l-3 3"],
    // Account: a pointer and its click.
    Clickers: ["M9 8.5v11l2.8-2.6 2 4.4 2-.9-2-4.4h3.9z", "M9 3.5v2M4.5 8.5h2M5.8 4.8l1.4 1.4M12.2 4.8l-1.4 1.4"],
    // A character: a head and shoulders.
    Player: [[12, 8, 3.5], "M5 20.5c0-3.9 3.1-7 7-7s7 3.1 7 7"],
    // A map with its two folds.
    Map: ["M4 6.5l5.5-2 5 2 5.5-2v13l-5.5 2-5-2-5.5 2z", "M9.5 4.5v13M14.5 6.5v13"],
    // A safe with its dial, on two feet.
    "Upgrade Vault": [
        "M5 4.5h14a1.5 1.5 0 0 1 1.5 1.5v11.5a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5V6A1.5 1.5 0 0 1 5 4.5z",
        [12, 11.75, 3.25],
        "M12 8.5v1.4",
        "M7 19v1.5M17 19v1.5",
    ],
    // A card in front of another, a gem on its face.
    Cards: [
        "M9 7h8.5a1.5 1.5 0 0 1 1.5 1.5v11a1.5 1.5 0 0 1-1.5 1.5H9a1.5 1.5 0 0 1-1.5-1.5v-11A1.5 1.5 0 0 1 9 7z",
        "M5 17.5V5a1.5 1.5 0 0 1 1.5-1.5h8",
        "M13.25 11.2l2 2.8-2 2.8-2-2.8z",
    ],
    // A gift box tied with its ribbon.
    Bundles: [
        "M4 8.5h16v3.5H4z",
        "M5.5 12v8.5h13V12",
        "M12 8.5v12",
        "M12 8.5c-1.6-3.3-5-3.8-5-1.8s3 1.8 5 1.8zM12 8.5c1.6-3.3 5-3.8 5-1.8s-3 1.8-5 1.8z",
    ],
    // A storage chest, its lid closed over the clasp.
    Storage: [
        "M3.5 11V8.5A3.5 3.5 0 0 1 7 5h10a3.5 3.5 0 0 1 3.5 3.5V11",
        "M3.5 11h17v7.5a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1z",
        "M10.2 11v2.2a1.8 1.8 0 0 0 3.6 0V11",
    ],
    // A board of tasks, two of them ticked.
    "Task Board": [
        "M5.5 4h13a1 1 0 0 1 1 1v14.5a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z",
        "M7.8 9.2l1.4 1.4 2.4-2.6M14 9.5h3",
        "M7.8 15.2l1.4 1.4 2.4-2.6M14 15.5h3",
    ],
    // An event ticket, torn along its dotted line.
    "Event Shop": [
        "M3.5 7h17v3.2a1.8 1.8 0 0 0 0 3.6V17h-17v-3.2a1.8 1.8 0 0 0 0-3.6z",
        "M15 8.5v1M15 11.5v1M15 14.5v1",
    ],
    // A gift box with its lid lifted, a star rising out of it.
    "Daily Gifts": [
        "M4.5 12.5h15v8h-15z",
        "M3.5 9.5h17v3h-17z",
        "M12 9.5v11",
        "M12 2.8l.9 1.8 2 .3-1.45 1.4.35 2-1.8-.95-1.8.95.35-2L9.1 4.9l2-.3z",
    ],
    // The week's vote: a ticked slip going into the ballot box.
    "Ballot & Meritocracy": [
        "M3.5 12h17",
        "M5 12v7a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19v-7",
        "M8 12V5a1.5 1.5 0 0 1 1.5-1.5h5A1.5 1.5 0 0 1 16 5v7",
        "M10.3 7.6l1.3 1.3 2.3-2.5",
    ],
    Construction: ["M4 20.5V10l5-3v13.5", "M9 20.5V4.5l10 4.5v11.5", "M2.5 20.5h19", "M12.5 11h3M12.5 14h3M12.5 17h3"],
    "3D Printer": [
        "M7 8V3.5h10V8",
        "M7 17H5a1.5 1.5 0 0 1-1.5-1.5v-6A1.5 1.5 0 0 1 5 8h14a1.5 1.5 0 0 1 1.5 1.5v6A1.5 1.5 0 0 1 19 17h-2",
        "M7 13.5h10v7H7z",
    ],
    Refinery: [
        "M9.5 3.5h5",
        "M10.5 3.5V9l-5.6 9.4a1.4 1.4 0 0 0 1.2 2.1h11.8a1.4 1.4 0 0 0 1.2-2.1L13.5 9V3.5",
        "M7.5 15h9",
    ],
    "Salt Lick": ["M12 3.5l7.5 4.2v8.6L12 20.5l-7.5-4.2V7.7z", "M4.5 7.7 12 12l7.5-4.3", "M12 12v8.5"],
    "Atom Collider": [
        [12, 12, 1.6],
        ELLIPSE,
        { d: ELLIPSE, t: "rotate(60 12 12)" },
        { d: ELLIPSE, t: "rotate(-60 12 12)" },
    ],
    "Hat Rack": [
        "M7.5 15V6.5A1.5 1.5 0 0 1 9 5h6a1.5 1.5 0 0 1 1.5 1.5V15",
        "M7.5 11.5h9",
        "M3.5 15h17c0 2.2-1.8 4-4 4h-9c-2.2 0-4-1.8-4-4z",
    ],
    "Armor Smithy": ["M12 3.5 19 6v5.5c0 4.6-3 7.9-7 9-4-1.1-7-4.4-7-9V6z", "M12 3.5v17"],
    Worship: ["M8.5 20.5V8.5h7v12", "M6.5 20.5h11", "M8.5 12.5h7M8.5 16.5h7", "M12 3.5l2.5 2.5-2.5 2.5L9.5 6z"],
    Prayers: [
        "M9.5 10.5h5v10h-5z",
        "M12 3.5c1.2 1.6 1.8 2.7 1.8 3.7a1.8 1.8 0 0 1-3.6 0c0-1 .6-2.1 1.8-3.7z",
        "M7 20.5h10",
    ],
    "Death Note": [
        "M6.5 3.5h11A1.5 1.5 0 0 1 19 5v14a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19V5a1.5 1.5 0 0 1 1.5-1.5z",
        "M8.5 3.5v17",
        "M12 8.5h4M12 11.5h4",
    ],
    Library: ["M3 5.5c3-1.2 6.2-.9 9 1 2.8-1.9 6-2.2 9-1v13c-3-1.2-6.2-.9-9 1-2.8-1.9-6-2.2-9-1z", "M12 6.5v13"],
    Equinox: [
        [12, 12, 4],
        "M12 8v8",
        "M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M5.6 18.4l1.6-1.6M16.8 7.2l1.6-1.6",
    ],
    Traps: ["M5.5 20.5V10a6.5 6.5 0 0 1 13 0v10.5", "M3.5 20.5h17", "M9.5 20.5V4.5M14.5 20.5V4.5", "M5.5 14h13"],
    // World 4 (Lumi approved the six as drawn, 2026-11-22).
    Cooking: [
        "M5 11.5h14v5a3.5 3.5 0 0 1-3.5 3.5h-7A3.5 3.5 0 0 1 5 16.5z",
        "M3.5 11.5h17",
        "M10 4c-.9 1 .9 2.2 0 3.5M14 4c-.9 1 .9 2.2 0 3.5",
    ],
    Breeding: [
        "M12 3.5c3.2 0 6 4.8 6 9.2a6 6 0 0 1-12 0c0-4.4 2.8-9.2 6-9.2z",
        "M6.1 12.8l2.3-1.4 2.4 1.8 2.4-1.8 2.4 1.8 2.3-1.4",
    ],
    // The mainframe: three players joined by lines.
    Laboratory: [[12, 6, 2.2], [6, 17.5, 2.2], [18, 17.5, 2.2], "M10.8 7.9 7.2 15.6M13.2 7.9l3.6 7.7M8.2 17.5h7.6"],
    Rift: ["M12 12a1.5 1.5 0 0 1 3 0 3 3 0 0 1-6 0 4.5 4.5 0 0 1 9 0 6 6 0 0 1-12 0"],
    Tome: [
        "M6.5 3.5H18.5v14H6.5A1.5 1.5 0 0 0 5 19V5a1.5 1.5 0 0 1 1.5-1.5z",
        "M5 19a1.5 1.5 0 0 0 1.5 1.5h12v-3",
        "M14.5 3.5v6l-1.5-1.2-1.5 1.2v-6",
    ],
    "Cape Vine": [
        "M6 20.5c0-4.5 3-6.5 6-8.5s5-4.5 5-8.5",
        "M11 12.6c-3 .6-5.6-.6-6.5-3.6 3-.6 5.6.6 6.5 3.6z",
        "M15.2 7.8c.4-3 2.4-4.6 5.3-4.5-.4 3-2.4 4.6-5.3 4.5z",
    ],
    // World 5 (Lumi: "Put all five in", 2026-11-22).
    // A sailboat: mast, mainsail, jib, and the hull on the water line.
    Sailing: ["M12 3.5v12", "M12.5 4.5l5.5 9.5h-5.5", "M10.5 7.5 6.5 14h4", "M3.5 16h17l-2.6 4H6.1z"],
    // A god: a halo over a head and shoulders.
    Divinity: ["M8 4.6a4 1.6 0 1 0 8 0 4 1.6 0 1 0-8 0z", [12, 11, 2.8], "M6 20.5a6 6 0 0 1 12 0"],
    // A game controller.
    Gaming: [
        "M7.2 8.5h9.6a4 4 0 0 1 3.9 4.8l-.9 4.2a2.1 2.1 0 0 1-3.6 1l-2.2-2.5h-4l-2.2 2.5a2.1 2.1 0 0 1-3.6-1l-.9-4.2a4 4 0 0 1 3.9-4.8z",
        "M8 11.3v3.4M6.3 13h3.4",
        [15.6, 12.1, 0.55],
        [17.4, 13.9, 0.55],
    ],
    // The Hole: a cave mouth with a ladder going down.
    Hole: [
        "M3.5 20.5h17",
        "M5.5 20.5V13a6.5 6.5 0 0 1 13 0v7.5",
        "M10.2 20.5v-7M13.8 20.5v-7",
        "M10.2 15.2h3.6M10.2 18h3.6",
    ],
    // The Hole's Fountain: a basin on its foot, a spout with water falling to both sides.
    Fountain: [
        "M4 13.5h16a8 4 0 0 1-16 0z",
        "M10 17.2l-1 3.3h6l-1-3.3",
        "M12 13.5V7",
        "M12 7c-2.6-1.4-5.3-.6-6.5 2.5M12 7c2.6-1.4 5.3-.6 6.5 2.5",
        [12, 4.8, 1.2],
    ],
    // The Slab: a cut stone tablet with its lines, on a base.
    Slab: ["M6 20.5V6l2.5-2.5h7L18 6v14.5", "M4.5 20.5h15", "M9 9h6M9 12.5h6M9 16h4"],
    // World 6 (Lumi: "put all five in", 2026-11-23).
    // A sprout on a tilled plot: two leaves on a stem, the soil's mound under it.
    Farming: [
        "M4.5 20.5c1.6-1.9 4.1-2.8 7.5-2.8s5.9.9 7.5 2.8",
        "M12 17.7V11",
        "M12 13.2c-3.1.3-5.3-1.2-6-4.3 3.1-.3 5.3 1.2 6 4.3z",
        "M12 11c.3-3.2 2.3-5.1 5.5-5.2-.3 3.2-2.3 5.1-5.5 5.2z",
    ],
    // A ninja's hooded head: the opening for the eyes with the eyes in it, the headband's two tails behind.
    Sneaking: [
        [12, 12.5, 7.5],
        "M8 10.5h8a2 2 0 0 1 0 4H8a2 2 0 0 1 0-4z",
        [10, 12.5, 0.7],
        [14, 12.5, 0.7],
        "M19.2 9.2l2.3-1.6M19.5 11l2.6.2",
    ],
    // A slime familiar, called up: the blob with its two eyes, a trail of sparks over it.
    Summoning: [
        "M4.5 18.3c0-4.7 3.3-8.6 7.5-8.6s7.5 3.9 7.5 8.6a2.2 2.2 0 0 1-2.2 2.2H6.7a2.2 2.2 0 0 1-2.2-2.2z",
        [9.6, 15.2, 0.9],
        [14.4, 15.2, 0.9],
        [8.6, 6.4, 0.6],
        [12, 4.6, 0.6],
        [15.4, 6.4, 0.6],
    ],
    // The beanstalk: a stalk winding straight up, a leaf each way, on the ground.
    Beanstalk: [
        "M8 20.5h8",
        "M12 20.5c-2.2-2.4-2.2-4.6 0-7s2.2-4.6 0-7",
        "M11.2 15.5c-2.4.5-4.4-.4-5.4-2.6 2.4-.5 4.4.4 5.4 2.6z",
        "M12.8 9.5c2.4.5 4.4-.4 5.4-2.6-2.4-.5-4.4.4-5.4 2.6z",
    ],
    // The emperor's crown: three soft points over a band.
    Emperor: ["M5 17 3.8 8.2l4.6 3.6L12 5.5l3.6 6.3 4.6-3.6L19 17z", "M5 20.5h14", [12, 13.6, 0.9]],
    // World 7 (drawn with the move to the shared pieces, 2026-11-24; for Lumi's look).
    // Spelunking: a pickaxe, its curved head over the handle.
    Spelunking: ["M5 19 15.2 8.8", "M9.8 5.2Q16.6 4.4 18.8 14.2"],
    // Research: an eye, for the observations.
    Research: ["M3 12c2.5-4.2 5.6-6.3 9-6.3s6.5 2.1 9 6.3c-2.5 4.2-5.6 6.3-9 6.3S5.5 16.2 3 12z", [12, 12, 2.6]],
    // Menagerie: a jellyfish, its bell and three trailing tentacles.
    Menagerie: ["M5.5 12a6.5 6.5 0 0 1 13 0z", "M8.5 12v3q0 2.2-1.2 4", "M12 12v7", "M15.5 12v3q0 2.2 1.2 4"],
    // Jelly Operator: a cell, its nucleus and a speck.
    "Jelly Operator": [
        [12, 12, 8],
        [10.4, 10.6, 2.6],
        [15.2, 15, 0.9],
    ],
    // Gallery: a trophy cup with its handles, on a stem and base.
    Gallery: [
        "M8 4.5h8V9a4 4 0 0 1-8 0z",
        "M8 6.5H5.8a2.6 2.6 0 0 0 2.6 3.6",
        "M16 6.5h2.2a2.6 2.6 0 0 1-2.6 3.6",
        "M12 13v4",
        "M8.5 19.5h7",
    ],
    // Legend Talents: a medal hung from its ribbon.
    "Legend Talents": [[12, 14.5, 4.6], "M9.3 10.6 7.5 4.5h3l1.5 3.5 1.5-3.5h3l-1.8 6.1"],
    // Coral Reef: a branching coral on the sea floor.
    "Coral Reef": [
        "M7.5 20.5h9",
        "M12 20.5V12.5c0-2.6-2.6-3.6-2.6-7",
        "M12 15.5c2.6-.8 4.2-2.8 4.2-6.5",
        "M12 18c-2.4-.4-4.2-2-4.8-4.6",
        "M9.6 9.2 7 7.8",
        "M15.9 11.6 18.4 10.4",
    ],
    // Zenith Market: a price tag with its hole.
    "Zenith Market": ["M4.5 12.4V5.5a1 1 0 0 1 1-1h6.9l7.2 7.2-8 8z", [8.6, 8.6, 1.3]],
    // Clam Work: a clam, its ribs fanning from the hinge.
    "Clam Work": ["M4 15.5a8 8 0 0 1 16 0z", "M12 15.5V8", "M9 15.5 7.6 9.6", "M15 15.5l1.4-5.9", "M10 15.5l2 3 2-3"],
    // Advice Fish: a fish, its tail and eye.
    "Advice Fish": [
        "M5 12c2.4-3.4 5.2-5 8.2-5 3 0 5.2 1.8 6.8 5-1.6 3.2-3.8 5-6.8 5-3 0-5.8-1.6-8.2-5z",
        "M5 12 2.8 8.8M5 12l-2.2 3.2",
        [15.6, 11, 0.9],
    ],
    // Minehead: the flag a minesweeper plants on a mine.
    Minehead: ["M8.5 20V4.5", "M8.5 5h9l-2.6 3.6 2.6 3.6h-9", "M5.5 20h6"],
    // Glimbo: a trade, two arrows passing each other.
    Glimbo: ["M5 9h13", "M15.5 6 18.5 9l-3 3", "M19 15H6", "M8.5 12 5.5 15l3 3"],
    // The Button: a round button, pressed into its base.
    "The Button": [
        "M4.5 16a7.5 3 0 1 0 15 0 7.5 3 0 1 0-15 0z",
        "M8 15.4V11",
        "M16 15.4V11",
        "M8 11a4 1.6 0 1 0 8 0 4 1.6 0 1 0-8 0z",
    ],
    // Sushi Station: a piece of nigiri, the fish over its rice.
    "Sushi Station": [
        "M5 15.5A2.5 2.5 0 0 1 7.5 13h9a2.5 2.5 0 0 1 2.5 2.5v.5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z",
        "M4.5 12.6C6.6 9.4 17.4 9.4 19.5 12.6",
        "M12 10.2V18",
    ],
    // Classes (Lumi: put all four in, 2026-11-23).
    // The Grimoire: a closed book held shut by a clasp, a small skull on its cover.
    Grimoire: [
        "M6.5 3.5h11A1.5 1.5 0 0 1 19 5v14a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19V5a1.5 1.5 0 0 1 1.5-1.5z",
        "M19 10.5h-2v3h2",
        "M9 11.2a3 3 0 0 1 6 0c0 1.1-.5 1.8-1.2 2.2v1.3h-3.6v-1.3C9.5 13 9 12.3 9 11.2z",
        "M11 14.7v1M13 14.7v1",
    ],
    // The Compass: a ring with its needle across it.
    Compass: [[12, 12, 8.5], "M16 8 13.4 13.4 8 16l2.6-5.4z"],
    // The Tesseract: a cube in a cube, the corners joined.
    Tesseract: ["M4.5 4.5h15v15h-15z", "M9 9h6v6H9z", "M4.5 4.5 9 9M19.5 4.5 15 9M4.5 19.5 9 15M19.5 19.5 15 15"],
    // Outposts: a small fort with its gate.
    Outposts: ["M5 20.5V7h3.5v2.5h2V7h3v2.5h2V7H19v13.5z", "M10 20.5v-4a2 2 0 0 1 4 0v4"],
    // Talents: a ticked talent slot, with the menu's plus at its corner.
    Talents: [
        "M13 5H7.5A2.5 2.5 0 0 0 5 7.5v9A2.5 2.5 0 0 0 7.5 19h9a2.5 2.5 0 0 0 2.5-2.5V11",
        "M18.5 3v5M16 5.5h5",
        "M8.8 12.3l2.3 2.3 4-4.4",
    ],
    // The Royal Armory: a knight's helm with its visor and crest.
    "Royal Armory": ["M6 20.5v-7.5a6 6 0 0 1 12 0v7.5z", "M6 13.5h12", "M9.5 16.5h5", "M12 7V3.5"],
    // Automation's own pages (3.0).
    // Overview: every automation's switch in one list, one on and one off.
    Overview: [
        "M7.5 4.5h9a3 3 0 0 1 0 6h-9a3 3 0 0 1 0-6z",
        [16.5, 7.5, 1.5],
        "M7.5 13.5h9a3 3 0 0 1 0 6h-9a3 3 0 0 1 0-6z",
        [7.5, 16.5, 1.5],
    ],
    // Masterclasses: a graduation cap and its tassel.
    Masterclasses: ["M12 5 21 9.5 12 14 3 9.5z", "M7 11.8V16c0 1.4 2.2 2.6 5 2.6s5-1.2 5-2.6v-4.2", "M21 9.5V14"],
    // Shops: a shopping bag with its handle.
    Shops: ["M5.5 8.5h13l-.9 10.6a1.5 1.5 0 0 1-1.5 1.4H7.9a1.5 1.5 0 0 1-1.5-1.4z", "M9 8.5V7a3 3 0 0 1 6 0v1.5"],
    // Gem shop: a cut gem, its table, girdle and facets.
    "Gem shop": ["M7 5h10l3.5 4.5L12 19.5 3.5 9.5z", "M3.5 9.5h17", "M9.5 5 8 9.5l4 10 4-10L14.5 5"],
    // The injector's own places (3.0).
    // Account Options: the account's slots as a table, a number in each.
    "Account Options": [
        "M6 4.5h12A1.5 1.5 0 0 1 19.5 6v12a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 18V6A1.5 1.5 0 0 1 6 4.5z",
        "M4.5 9.5h15M4.5 14.5h15",
        "M10 4.5v15",
    ],
    // Value search: a lens over an equals sign, a value found.
    "Value Search": [[10.5, 10.5, 6.5], "M15.3 15.3 20 20", "M8 9.3h5M8 11.7h5"],
    // DevTools: code brackets around a slash, their corners soft.
    DevTools: ["M8 7.5 4.6 10.9Q3.5 12 4.6 13.1L8 16.5", "M16 7.5l3.4 3.4q1.1 1.1 0 2.2L16 16.5", "M13.5 5.5l-3 13"],
    // Support: a speech bubble with two lines of words, its tail at the lower left.
    Support: [
        "M6.5 4.5h11A2.5 2.5 0 0 1 20 7v7.5a2.5 2.5 0 0 1-2.5 2.5h-4.9l-4.1 3.1V17h-2A2.5 2.5 0 0 1 4 14.5V7a2.5 2.5 0 0 1 2.5-2.5z",
        "M8.5 9.3h7M8.5 12.7h4.2",
    ],
    // History's Changes: a timeline, each change a dot with its line.
    Game: [
        [6.5, 6.5, 1.8],
        [6.5, 12, 1.8],
        [6.5, 17.5, 1.8],
        "M6.5 8.3v1.9M6.5 13.8v1.9",
        "M11 6.5h8.5M11 12h8.5M11 17.5h5.5",
    ],
};
// Automation › Critter Traps shows its system's drawing.
SYSTEM_ICONS["Critter Traps"] = SYSTEM_ICONS.Traps;
// The sidebar's entry for Stamps, Bribes and Resource Fund has the stamp.
SYSTEM_ICONS["Stamps & Bribes"] = SYSTEM_ICONS.Stamps;

/**
 * Automation › Talents: which talents each character puts its free talent points in, the lowest one first, each up to its
 * max. Pick a character to see levels and caps, or All characters for each talent's ticks across the roster. A mixed
 * tick fills in the missing characters. A full one clears that talent. Press its picture for individual switches.
 * Only the character in play spends points, so only its boards show the remaining points.
 *
 * Reads readComputed("automation", "talents") (who is in play, every character's talent pages, and what each talent is
 * called) and saves cheatConfig.automation.talents: { id: its name, talents: [its ticked ones] } per character.
 */

import van from "../../../vendor/van-1.6.0.js";
import { Icons } from "../../../assets/icons.js";
import { announce } from "../../../components/inPlace.js";
import { saveFailureReason } from "../../../components/views/account/autoSave.js";
import { PressSwitch } from "../../../components/views/account/components/PressPage.js";
import { definePage } from "../../../menu/menuModel.js";
import { isSearching, shownBySearch } from "../../../menu/pageSearch.js";
import { NO_ANSWER, readComputed } from "../../../services/api.js";
import { setIfChanged } from "../../../utils/index.js";
import { EmptyState } from "../../../components/EmptyState.js";
import { withTooltip } from "../../../components/Tooltip.js";
import { FIGURE, createCharacterSelector } from "../../../components/views/account/components/CharacterSelector.js";
import {
    NO_CHARACTER,
    bonusText,
    getOrCreateState,
    normalCase,
    useWriteStatus,
} from "../../../components/views/account/accountShared.js";
import {
    AutomationStats,
    createAutomationPicks,
    useAutomationTab,
    usePicksBulk,
} from "../../../components/views/account/automation.js";
import {
    AutomationPress,
    GroupPart,
    factThing,
    levelNote,
    pickThings,
    useAutomationPress,
} from "../../../components/views/account/automationPress.js";
import { trayLabel } from "../../../components/views/account/BulkActionBar.js";
import { GamePicture, loadPictures } from "../../../components/views/account/components/GamePicture.js";
import { PictureRow } from "../../../components/views/account/components/PictureRow.js";

const { div, span, input } = van.tags;

const CHEAT = "automation talents";
const ALL = "all";
const EVERYONE = "*"; // no character is called that
// The game's places for a talent page: up to five classes on a character's path, then Special.
const SPECIAL = 5;
const PLACES = [0, 1, 2, 3, 4, SPECIAL];
const SPECIAL_SLOTS = 13;
const talentWord = (n) => `talent${n === 1 ? "" : "s"}`;
const LABELS = {
    on: "Tick all",
    off: "Tick none",
    confirm: (n) => (n === 1 ? "Untick it" : "Untick them"),
};

// The saved lists as the picks have them ("character:talent"), and back.
const fromConfig = (held) =>
    (held ?? []).flatMap(({ id, talents }) => (talents ?? []).map((talent) => ({ id: `${id}:${talent}`, on: true })));
const forConfig = (list) => {
    const lists = new Map();
    for (const { id } of list) {
        const [name, talent] = id.split(":");
        lists.set(name, [...(lists.get(name) ?? []), Number(talent)]);
    }
    return [...lists].map(([id, talents]) => ({ id, talents: talents.sort((a, b) => a - b) }));
};

// All Special pages share their points and ticks. The game reserves the bottom corners for its page arrows.
// Keep gaps in TalentOrder, including a partly filled last page, and omit pages without any talents.
const specialPages = (things) => {
    const pages = new Map();
    for (const { slot, node } of things) {
        const index = Math.floor(slot / SPECIAL_SLOTS);
        if (!pages.has(index)) pages.set(index, Array(SPECIAL_SLOTS).fill(null));
        pages.get(index)[slot % SPECIAL_SLOTS] = node;
    }
    const corner = () => span({ hidden: isSearching, "aria-hidden": "true" });
    return [...pages].map(([index, slots]) => {
        const cells = slots.map(
            (node) => node ?? span({ class: "talent-empty", "aria-hidden": "true", hidden: isSearching })
        );
        return div(
            { class: "account-section talent-page" },
            span({ class: "talent-page__label" }, `Page ${index + 1}`),
            div({ class: "talent-page__grid" }, ...cells.slice(0, 10), corner(), ...cells.slice(10), corner())
        );
    });
};

const TalentsAutomationTab = () => {
    const family = van.state(ALL);
    const filter = van.state("");
    const families = van.state([]);
    const rosterThings = van.state([]);
    const rosterBoards = div({ class: "talent-boards talent-roster" });
    const who = van.state(null); // whose talents the page shows: a name, or EVERYONE
    const inPlay = van.state(null); // the name of the character in play
    const everyone = van.state([]); // { name, label (its class), picture, ids ("character:talent") } per character
    let latest = new Map(); // name -> its talent pages as last read
    const pages = van.state([]); // its talent pages, without their points: { place, name, picture }
    const picked = van.state(ALL);
    const pictured = van.state(false);
    const points = PLACES.map(() => van.state(null)); // null for a character that isn't in play: nobody knows them
    const talents = new Map(); // "character:talent" -> state of { name, level, max }
    // "Untick 73 talents?" is about this character's talent page: another one ends it.
    const forEveryone = () => who.val === EVERYONE;
    const page = useAutomationPress({
        whose: () => (forEveryone() ? `*|${family.val}|${filter.val}` : `${who.val}|${picked.val}`),
    });
    const grids = PLACES.map((at) => page.group(`page-${at}`, { five: true, box: [56, 56] }));

    // The search looks on every page.
    const open = () => (isSearching() ? ALL : picked.val);
    const isShown = (at) => open() === ALL || open() === String(at);
    const shownThings = () => {
        if (forEveryone()) return rosterThings.val;
        return grids.flatMap((grid, at) => (isShown(at) ? grid.things() : []));
    };
    /** The talents Tick all and Tick none are about: those on the page, or every character's. */
    const tickable = () => {
        if (forEveryone())
            return [...new Set(rosterThings.val.filter(({ node }) => shownBySearch(node)).flatMap(({ ids }) => ids))];
        return shownThings()
            .map(({ id }) => id)
            .filter((id) => shownBySearch(picks.get(id).row));
    };

    const isTicked = (id) => picks.get(id).on.val;
    const tickedOf = (ids) => ids.filter(isTicked).length;
    const isFull = ({ level, max }) => max !== null && level >= max;
    /** A page's points and what they go into; how many are ticked where nobody knows the points. */
    const pointsLine = (at) => {
        const left = points[at].val;
        if (left === null) return `${tickedOf(grids[at].ids.val) || "None"} ticked`;
        if (left <= 0) return "No points left";
        const ticked = grids[at].ids.val.filter(isTicked).map((id) => talents.get(id).val);
        const next = ticked.filter((talent) => talent.max !== null && !isFull(talent));
        const many = `${left.toLocaleString("en-US")} ${left === 1 ? "point" : "points"} left`;
        if (!ticked.length) return `${many}, nothing ticked`;
        if (!next.length) return `${many}, ${ticked.some(isFull) ? "every ticked talent is full" : "still locked"}`;
        if (next.length > 2) return `${many} for ${next.length} ticked talents`;
        return `${many} for ${next.map(({ name }) => name).join(" and ")}`;
    };

    const pictureOf = (picture) => {
        const [kind, name] = picture.split(":");
        return GamePicture({ kind, name, shown: pictured, box: 30, size: 28 });
    };
    const parts = PLACES.map((at) => {
        const own = () => pages.val.find((one) => one.place === at);
        const part = GroupPart(
            {
                title: span(
                    () => (own() ? pictureOf(own().picture) : span({ hidden: true })),
                    () => own()?.name ?? ""
                ),
                note: () => pointsLine(at),
                hidden: () => !grids[at].ids.val.length || !isShown(at),
            },
            grids[at].node
        );
        if (at === SPECIAL) part.classList.add("talent-special");
        const note = part.querySelector(".auto-doing");
        withTooltip(
            note,
            () => pointsLine(at),
            "top",
            () => note.scrollWidth > note.clientWidth
        );
        return part;
    });
    const body = div(
        div(
            { hidden: () => !forEveryone() },
            rosterBoards,
            div({ class: "auto-why", hidden: () => rosterThings.val.length > 0 }, "No talents match this search.")
        ),
        div({ class: "talent-boards" }, ...parts),
        () =>
            who.val === null
                ? EmptyState({ title: NO_CHARACTER, subtitle: "Your characters show here once the game has them." })
                : span({ hidden: true })
    );

    /** A character's talent pages as the page shows them. */
    const rowsOf = ({ name: character, pages: read }, about) =>
        read.map(({ place, classId, name, points: left, talents: own }) => ({
            place,
            classId,
            left,
            name: normalCase(name),
            own: own.map(([talent, level, max, slot]) => ({
                id: `${character}:${talent}`,
                talent,
                slot,
                name: normalCase(about[talent].name),
                about: about[talent].about,
                picture: `talent:${talent}`,
                level,
                max,
            })),
            // The game's Special page has no picture of its own: its first talent stands for it, as on the Library.
            picture: classId ? `class:${classId}` : `talent:${own[0][0]}`,
        }));
    const picturesOf = (name) => (latest.get(name) ?? []).flatMap(({ own }) => own.map(({ picture }) => picture));
    /** The last class on a character's path is its own; one the game hasn't saved yet has none. */
    const classOf = (name) => latest.get(name).filter(({ classId }) => classId).pop(); // prettier-ignore
    const faceOf = (name) => classOf(name)?.picture ?? `class:${FIGURE}`;
    const wantedPictures = (name) => {
        if (name !== EVERYONE) return picturesOf(name);
        return [...new Set([...latest.keys()].flatMap(picturesOf))];
    };

    /** Puts a character's talents on the page, or everyone's counts. */
    const show = (name) => {
        const rows = latest.get(name) ?? [];
        // The things read these states as they are made, so they hold the game's talents first.
        for (const { own } of name === EVERYONE ? [...latest.values()].flat() : rows)
            for (const { id, name: called, level, max } of own)
                setIfChanged(getOrCreateState(talents, id, {}), { name: called, level, max });
        for (const at of PLACES) {
            const row = rows.find((one) => one.place === at);
            points[at].val = row?.left ?? null;
            const grid = grids[at];
            const before = grid.ids.rawVal;
            grid.show((row?.own ?? []).map(talentThing));
            // Only regroup when show made new tiles. A level change keeps the same buttons and keyboard focus.
            if (at === SPECIAL && before !== grid.ids.rawVal) grid.node.replaceChildren(...specialPages(grid.things()));
        }
        showRoster(name === EVERYONE);
        setIfChanged(
            pages,
            rows.map(({ place, name: called, picture }) => ({ place, name: called, picture }))
        );
        if (name !== EVERYONE && picked.val !== ALL && !rows.some(({ place }) => String(place) === picked.val))
            picked.val = ALL;
        who.val = name;
    };
    const pickCharacter = (name) => {
        page.press.close();
        // A single click could now tick several characters. Start the wider selection in inspect mode.
        if (name === EVERYONE) page.press.doneChoosing();
        show(name);
        void page.ready(wantedPictures(name));
    };
    const selector = createCharacterSelector({
        id: "talents-character",
        className: "talent-people",
        selected: { get val() { return who.val ?? ""; } }, // prettier-ignore
        getValue: (name, i) => (i ? name : EVERYONE),
        disabled: () => false,
        onChange: ({ target }) => pickCharacter(target.value),
        info: () => {
            if (forEveryone()) return "Ticks apply to shown talents. Click an icon to pick characters.";
            if (who.val === null || who.val === inPlay.val) return "";
            const unknown = everyone.val
                .find(({ name }) => name === who.val)
                ?.ids.some((id) => talents.get(id)?.val.level === null);
            return `Not in play. Its points are spent when you play it.${unknown ? " Its levels show then too." : ""}`;
        },
    });

    const tab = useAutomationTab({
        label: "Talents automation",
        cheats: [CHEAT],
        shownIn: [body],
        // The line under the switch counts what the page shows: one character's ticks, or everyone's.
        picked: () => tickedOf(tickable()),
        // Who is in play changes in the game, with the automation off too.
        always: true,
        read: async (automation) => {
            const data = await readComputed("automation", "talents");
            picks.sync(automation.talents);
            inPlay.val = data.character;
            latest = new Map(data.characters.map((one) => [one.name, rowsOf(one, data.talents)]));
            const names = [...latest.keys()];
            const own = who.val === EVERYONE || latest.has(who.val) ? who.val : (data.character ?? names[0] ?? null);
            await Promise.all([
                names.length && selector.setCharacters(["All characters", ...names]),
                page.ready(wantedPictures(own)),
                // Every character's, so another one shows whole at once.
                ...["class", "talent"].map((kind) => {
                    const all = [...latest.values()].flat().map(({ picture }) => picture.split(":"));
                    const wanted = [...new Set(all.filter(([of]) => of === kind).map(([, name]) => name))];
                    return wanted.length && loadPictures(kind, wanted, pictured);
                }),
            ]);
            setIfChanged(
                everyone,
                names.map((name) => ({
                    name,
                    label: classOf(name)?.name ?? "",
                    picture: faceOf(name),
                    ids: latest.get(name).flatMap((row) => row.own.map(({ id }) => id)),
                }))
            );
            // One picked meanwhile stays.
            show(latest.has(who.val) || who.val === EVERYONE ? who.val : own);
        },
    });
    const [automation] = tab.entries;
    // After every save the page reads the game again.
    const picks = createAutomationPicks("talents", {
        entry: automation,
        afterSave: tab.afterSave,
        fromConfig,
        forConfig,
    });
    const things = pickThings({ picks, tab, verb: "Spend points on it", stopAt: null });

    const save = useWriteStatus();
    // The circle, individual switches and Tick all share one queue and the same per-character failures.
    // A later click can supersede only some of the characters in an earlier request.
    const write = async (targets, on) => {
        for (const id of targets) things.troubleOf(id).clear();
        const saving = save.run(() => things.picks.setAll(targets, on, tab.waiting.onLate));
        const asked = targets.map((id) => picks.bulkAsks(id));
        const result = await saving;
        const current = targets.filter((id, i) => picks.bulkAsks(id) === asked[i]);
        if (!current.length) return { cancelled: true };
        const { error } = result;
        if (error) {
            if (error.unknown) error.message = NO_ANSWER;
            for (const id of current) {
                const trouble = things.troubleOf(id);
                trouble.keep(result);
                trouble.flip.val = { reason: saveFailureReason(error), on: isTicked(id) };
            }
        }
        return result;
    };

    const talentThing = ({ id, name, about, picture, slot }) => {
        const now = () => talents.get(id).val;
        const isKnown = () => now().level !== null;
        const isLocked = () => isKnown() && now().max === null;
        const bonus = bonusText(about);
        const thing = things.thing({
            id,
            name,
            picture,
            bonus,
            search: bonus,
            queueFlip: (on) => write([id], on),
            facts: [() => (!isKnown() ? "" : isLocked() ? "Not unlocked yet" : `Level ${now().level} of ${now().max}`)],
            waits: () => (isLocked() ? "Starts once it unlocks." : isFull(now()) ? "At its max." : ""),
        });
        return {
            ...thing,
            onTile: (node) => {
                thing.onTile(node);
                withTooltip(node, name, "top", () => !node.classList.contains("is-open"));
            },
            slot,
            // Its level also while it isn't ticked: that is what the player picks by.
            note: (width) =>
                !isKnown() ? span() : isLocked() ? span("Locked") : levelNote(now().level, { max: now().max, width }),
        };
    };

    // All characters presents existing character picks together. A talent can appear in more than one
    // class's starting grid. Within the selected family, every copy acts on exactly the same character/talent pairs.
    const rosterThing = ({ talent, name, about, picture, slot }, owners, scope) => {
        const ids = [...owners.keys()];
        // Create the file-save listeners outside the tile's note. Filtering replaces that DOM binding.
        const troubles = ids.map(things.troubleOf);
        const count = () => tickedOf(ids);
        const full = () => count() === ids.length;
        const mixed = () => count() > 0 && !full();
        const summary = () => `${count()} of ${ids.length} ticked · ${scope}`;
        return factThing({
            id: String(talent),
            ids,
            name,
            picture,
            slot,
            search: bonusText(about),
            bare: () => !full(),
            mixed,
            note: () =>
                span(
                    { class: () => (count() ? "talent-count is-picked" : "talent-count") },
                    `${count()} / ${ids.length}`
                ),
            facts: [bonusText(about), summary],
            trouble: { says: () => troubles.map((trouble) => trouble.says()).find(Boolean) },
            onTile: (node) => {
                for (const id of ids) picks.get(id).row = node;
                van.add(
                    node.querySelector(".press-tile__tick"),
                    span({ class: "talent-partial", hidden: () => !mixed(), "aria-hidden": "true" })
                );
                withTooltip(
                    node,
                    () => `${name} · ${summary()}`,
                    "top",
                    () => !node.classList.contains("is-open")
                );
            },
            flip: async () => {
                // Include pending ticks too. A previous edit may still be refused by the game.
                const { error, cancelled } = await write(ids, !full());
                if (!cancelled) announce(`${name}: ${error ? saveFailureReason(error) : summary()}`);
            },
            lines: () => [
                div(
                    { class: "talent-owners" },
                    ...ids.map((id) => {
                        const { character, label, face } = owners.get(id);
                        return div(
                            { class: "talent-owner" },
                            pictureOf(face),
                            PressSwitch({
                                label: character,
                                thing: name,
                                checked: () => isTicked(id),
                                failed: things.troubleOf(id).flip,
                                queueEach: true,
                                note: () => {
                                    const { level, max } = talents.get(id).val;
                                    const status = level === null ? "" : max === null ? "Locked" : `${level} / ${max}`;
                                    return [label, status].filter(Boolean).join(" · ");
                                },
                                onFlip: (on) => write([id], on),
                            })
                        );
                    })
                ),
            ],
        });
    };
    const rosterGroups = new Map();
    let rosterKey = "";
    const showRoster = (active) => {
        const paths = active ? [...latest.values()] : [];
        const roots = new Map();
        for (const path of paths) {
            const classes = path.filter(({ classId }) => classId);
            if (!classes.length) continue;
            const [root, base] = classes;
            if (!roots.has(root.classId) || base)
                roots.set(root.classId, base && root.name.endsWith(" Basics") ? base.name : root.name);
        }
        const options = [
            { id: ALL, label: "All" },
            { id: "special", label: "Special" },
            ...[...roots].sort(([a], [b]) => a - b).map(([id, label]) => ({ id: String(id), label })),
        ];
        setIfChanged(families, options);
        if (active && !options.some(({ id }) => id === family.val)) family.val = ALL;
        const scope = options.find(({ id }) => id === family.val)?.label ?? "All";
        const term = filter.val.trim().toLowerCase();
        const key = active ? JSON.stringify([family.val, term, everyone.val, options]) : "";
        if (key === rosterKey) return;
        rosterKey = key;
        page.press.close();
        for (const grid of rosterGroups.values()) grid.show([]);
        const boards = new Map();
        const members = new Map();
        if (active)
            for (const { name: character, label, picture: face } of everyone.val) {
                const path = latest.get(character);
                const root = path.find(({ classId }) => classId);
                for (const row of path) {
                    if (family.val !== ALL && (row.classId ? String(root.classId) : "special") !== family.val) continue;
                    const own = row.own.filter(({ name }) => name.toLowerCase().includes(term));
                    if (!own.length) continue;
                    if (!boards.has(row.classId)) boards.set(row.classId, { ...row, own });
                    for (const { id, talent } of own) {
                        if (!members.has(talent)) members.set(talent, new Map());
                        members.get(talent).set(id, { character, label, face });
                    }
                }
            }
        const shown = [];
        const groups = [...boards.values()].sort((a, b) => (a.classId || Infinity) - (b.classId || Infinity));
        const sections = groups.map(({ classId, name, picture, own }) => {
            if (!rosterGroups.has(classId))
                rosterGroups.set(classId, page.group(`roster-${classId}`, { five: true, box: [56, 56] }));
            const grid = rosterGroups.get(classId);
            grid.show(
                own.map((item, index) =>
                    rosterThing(
                        term ? { ...item, slot: index } : item,
                        members.get(item.talent),
                        scope === "All" ? "All characters" : scope
                    )
                )
            );
            const tiles = grid.things();
            shown.push(...tiles);
            const ids = tiles.flatMap((thing) => thing.ids);
            const part = GroupPart(
                {
                    title: span(pictureOf(picture), name),
                    note: () => `${tickedOf(ids)} / ${ids.length} ticked`,
                },
                grid.node
            );
            if (!classId && !term) {
                part.classList.add("talent-special");
                grid.node.replaceChildren(...specialPages(tiles));
            }
            return part;
        });
        rosterBoards.replaceChildren(...sections);
        rosterThings.val = shown;
    };
    const rosterTools = div(
        { class: "talent-filters", hidden: () => !forEveryone() },
        PictureRow({
            name: "Class family",
            className: "talent-row talent-shortcuts",
            options: () => families.val,
            picked: () => family.val,
            onPick: (id) => {
                family.val = id;
                showRoster(true);
            },
        }),
        div(
            { class: "search-wrapper" },
            span({ class: "search-icon" }, Icons.Search()),
            input({
                type: "search",
                "data-name-field": "",
                placeholder: "Find a talent",
                "aria-label": "Find a talent",
                value: () => filter.val,
                oninput: (e) => {
                    filter.val = e.target.value;
                    showRoster(true);
                },
            })
        )
    );

    const bulk = usePicksBulk({
        targets: () => [[things.picks, tickable()]],
        words: ["talent", "talents"],
        labels: {
            ...LABELS,
            question: (n) =>
                forEveryone()
                    ? `Clear ${n.toLocaleString("en-US")} ticks for the talents shown?`
                    : `Untick ${n.toLocaleString("en-US")} ${talentWord(n)}?`,
        },
        waiting: tab.waiting,
        loading: () => tab.loading.val,
        retry: "Press Save again.",
    });

    const row = PictureRow({
        name: "Talent page",
        className: "talent-row talent-shortcuts",
        options: () => [
            {
                id: ALL,
                label: "All talents",
                note: () => (isSearching() ? "" : `${grids.reduce((n, { ids }) => n + ids.val.length, 0)}`),
            },
            ...pages.val.map(({ place, name }) => ({
                id: String(place),
                label: name,
                note: () =>
                    points[place].val === null ? "" : `${Math.max(0, points[place].val).toLocaleString("en-US")} left`,
            })),
        ],
        picked: open,
        onPick: (id) => {
            page.press.close();
            picked.val = id;
        },
    });

    tab.load();

    return AutomationPress({
        page,
        title: "Talents",
        description:
            "Spends each character's free talent points on the talents you tick, the lowest one first, while you play that character.",
        total: AutomationStats(() => (inPlay.val === null ? [] : [[inPlay.val, "in play"]])),
        toolbar: div(
            { class: "picture-rows", hidden: () => who.val === null },
            selector.node,
            div({ hidden: forEveryone }, row),
            rosterTools
        ),
        className: "auto-ticks",
        sheetWord: "Tick all or none",
        what: "the talents",
        name: "Talent",
        views: [
            {
                tab,
                bulk,
                title: () => {
                    if (forEveryone()) {
                        const n = new Set(
                            rosterThings.val.filter(({ node }) => shownBySearch(node)).map(({ id }) => id)
                        ).size;
                        return `${n} ${talentWord(n)} shown`;
                    }
                    const only = pages.val.find(({ place }) => String(place) === open());
                    const word = (n) => (only ? `${only.name} ${talentWord(n)}` : talentWord(n));
                    return who.val === null ? "Talents" : trayLabel(tickable().length, word);
                },
                where: () => {
                    if (who.val === null) return "";
                    const ids = tickable();
                    return `${tickedOf(ids).toLocaleString("en-US")}${forEveryone() ? " / " + ids.length.toLocaleString("en-US") : ""} ticked`;
                },
                things: shownThings,
                resave: picks.resave,
            },
        ],
        body,
        state: { loading: tab.loading, error: tab.error },
        load: tab.load,
        busy: bulk.busy,
        clear: things.clear,
    });
};

export default definePage({
    id: "automation.talents",
    world: "automation",
    system: "Talents",
    description: "Free talent points spent on the talents you tick, for each character on its own.",
    keywords: ["Talent points", "Skill points", "Spend points", "Special talents", "Star talents", "Tick all"],
    component: TalentsAutomationTab,
});

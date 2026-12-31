/**
 * Automation › Talents: which talents each character puts its free talent points in, the lowest one first, each up to its
 * max. The line under the title picks the character (the one in play at first; "All characters" for how many talents each
 * has ticked, and to tick all or none for everyone), the row of pictures its talent page ("All talents" first: every page
 * under each other). The ticks show at rest here, as they are what the page is for. Points are spent for the character in
 * play only, and only its points left are known: they stand over its talent pages.
 *
 * Reads readComputed("automation", "talents") (who is in play, every character's talent pages, and what each talent is
 * called) and saves cheatConfig.automation.talents: { id: its name, talents: [its ticked ones] } per character.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { isSearching, shownBySearch } from "../../../menu/pageSearch.js";
import { readComputed } from "../../../services/api.js";
import { setIfChanged } from "../../../utils/index.js";
import { EmptyState } from "../../../components/EmptyState.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { FIGURE, createCharacterSelector } from "../../../components/views/account/components/CharacterSelector.js";
import {
    NO_CHARACTER,
    bonusText,
    getOrCreateState,
    normalCase,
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
import { PictureRow, ROW_PICTURE } from "../../../components/views/account/components/PictureRow.js";

const { div, span } = van.tags;

const CHEAT = "automation talents";
const ALL = "all";
const EVERYONE = "*"; // no character is called that
// The game's places for a talent page: up to five classes on a character's path, then Special.
const PLACES = [0, 1, 2, 3, 4, 5];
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

const TalentsAutomationTab = () => {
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
    const page = useAutomationPress({ whose: () => `${who.val}|${picked.val}` });
    const characters = page.group("characters");
    const grids = PLACES.map((at) => page.group(`page-${at}`, { five: true }));

    // The search looks on every page.
    const open = () => (isSearching() ? ALL : picked.val);
    const isShown = (at) => open() === ALL || open() === String(at);
    const forEveryone = () => who.val === EVERYONE;
    const shownThings = () =>
        forEveryone() ? characters.things() : grids.flatMap((grid, at) => (isShown(at) ? grid.things() : []));
    /** The talents Tick all and Tick none are about: those on the page, or every character's. */
    const tickable = () =>
        (forEveryone() ? everyone.val.flatMap(({ ids }) => ids) : shownThings().map(({ id }) => id)).filter((id) =>
            shownBySearch(picks.get(id).row)
        );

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

    const body = div(
        characters.node,
        ...PLACES.map((at) =>
            GroupPart(
                {
                    title: span(() => pages.val.find((one) => one.place === at)?.name ?? ""),
                    note: () => pointsLine(at),
                    hidden: () => !grids[at].ids.val.length || !isShown(at),
                },
                grids[at].node
            )
        ),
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

    /** Puts a character's talents on the page, or everyone's counts. */
    const show = (name) => {
        const rows = latest.get(name) ?? [];
        // The things read these states as they are made, so they hold the game's talents first.
        for (const { own } of rows)
            for (const { id, name: called, level, max } of own)
                setIfChanged(getOrCreateState(talents, id, {}), { name: called, level, max });
        for (const at of PLACES) {
            const row = rows.find((one) => one.place === at);
            points[at].val = row?.left ?? null;
            grids[at].show((row?.own ?? []).map(talentThing));
        }
        characters.show(name === EVERYONE ? everyone.val.map(characterThing) : []);
        // The search finds a character's talents by its tile here.
        for (const { id, node } of characters.things())
            for (const talent of everyone.val.find((one) => one.name === id).ids) picks.get(talent).row = node;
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
        // Its tiles are the characters, which Choose can't tick.
        if (name === EVERYONE) page.press.doneChoosing();
        show(name);
        void page.ready(name === EVERYONE ? everyone.val.map(({ picture }) => picture) : picturesOf(name));
    };
    const selector = createCharacterSelector({
        id: "talents-character",
        className: "picture-row--long-info",
        selected: { get val() { return who.val ?? ""; } }, // prettier-ignore
        getValue: (name, i) => (i ? name : EVERYONE),
        disabled: () => false,
        onChange: ({ target }) => pickCharacter(target.value),
        info: () => {
            if (forEveryone()) return "Tick all and Tick none work on every character here.";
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
                page.ready(own === EVERYONE ? names.map(faceOf) : picturesOf(own)),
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

    const talentThing = ({ id, name, about, picture, slot }) => {
        const now = () => talents.get(id).val;
        const isKnown = () => now().level !== null;
        const isLocked = () => isKnown() && now().max === null;
        const bonus = bonusText(about);
        return {
            ...things.thing({
                id,
                name,
                picture,
                bonus,
                search: bonus,
                facts: [
                    () => (!isKnown() ? "" : isLocked() ? "Not unlocked yet" : `Level ${now().level} of ${now().max}`),
                ],
                waits: () => (isLocked() ? "Starts once it unlocks." : isFull(now()) ? "At its max." : ""),
            }),
            slot,
            // Its level also while it isn't ticked: that is what the player picks by.
            note: (width) =>
                !isKnown() ? span() : isLocked() ? span("Locked") : levelNote(now().level, { max: now().max, width }),
        };
    };
    const characterThing = ({ name, label, picture }) => {
        const now = () => everyone.val.find((one) => one.name === name)?.ids ?? [];
        const ticked = () => tickedOf(now());
        return factThing({
            id: name,
            name,
            picture,
            search: label,
            note: () => span(ticked() ? `${ticked()} of ${now().length}` : "None ticked"),
            bare: () => !ticked(),
            facts: [
                label,
                () =>
                    ticked() === now().length
                        ? `All its ${ticked()} talents ticked`
                        : `${ticked() || "None"} of its ${now().length} talents ticked`,
            ],
            lines: () => [ActionButton({ label: `Show ${name}'s talents`, onClick: () => pickCharacter(name) })],
        });
    };

    const bulk = usePicksBulk({
        targets: () => [[things.picks, tickable()]],
        words: ["talent", "talents"],
        labels: {
            ...LABELS,
            question: (n) =>
                `Untick ${n.toLocaleString("en-US")} ${talentWord(n)}${forEveryone() && !isSearching() ? " of every character" : ""}?`,
        },
        waiting: tab.waiting,
        loading: () => tab.loading.val,
        retry: "Press Save again.",
    });

    const pictureOf = (picture) => {
        const [kind, name] = picture.split(":");
        return GamePicture({ kind, name, shown: pictured, ...ROW_PICTURE });
    };
    const row = PictureRow({
        name: "Talent page",
        className: "talent-row",
        options: () => [
            {
                id: ALL,
                label: "All talents",
                note: () => (isSearching() ? "" : `${grids.reduce((n, { ids }) => n + ids.val.length, 0)}`),
                art: span(
                    { class: "picture-row__stack" },
                    ...pages.val
                        .slice(0, 3)
                        .reverse()
                        .map(({ picture }) => pictureOf(picture))
                ),
            },
            ...pages.val.map(({ place, name, picture }) => ({
                id: String(place),
                label: name,
                note: () =>
                    points[place].val === null ? "" : `${Math.max(0, points[place].val).toLocaleString("en-US")} left`,
                art: pictureOf(picture),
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
            div({ hidden: forEveryone }, row)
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
                    const only = pages.val.find(({ place }) => String(place) === open());
                    const word = (n) => (only ? `${only.name} ${talentWord(n)}` : talentWord(n));
                    return who.val === null ? "Talents" : trayLabel(tickable().length, word);
                },
                where: () => (who.val === null ? "" : `${tickedOf(tickable()).toLocaleString("en-US")} ticked`),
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

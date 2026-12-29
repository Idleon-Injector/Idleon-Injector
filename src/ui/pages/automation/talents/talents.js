/**
 * Automation › Talents: which talents the character in play puts its free talent points in, the lowest one first, each up
 * to its max. A row of pictures picks the talent page ("All talents" first: every page under each other); over each page's
 * talents stand its points left and what they go into. The ticks show at rest here, as they are what the page is for.
 *
 * Reads readComputed("automation", "talents") (the character in play and its talent pages; null and none without one) and
 * saves cheatConfig.automation.talents, one { id: "character:talent", on } per ticked talent, so each character keeps its
 * own. The page follows the character in play; at character select the last one's talents stay.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { isSearching } from "../../../menu/pageSearch.js";
import { readComputed } from "../../../services/api.js";
import { setIfChanged } from "../../../utils/index.js";
import { EmptyState } from "../../../components/EmptyState.js";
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
// The game's places for a talent page: up to five classes on a character's path, then Special.
const PLACES = [0, 1, 2, 3, 4, 5];
const talentWord = (n) => `talent${n === 1 ? "" : "s"}`;
const LABELS = {
    on: "Tick all",
    off: "Tick none",
    question: (n) => `Untick ${n} ${talentWord(n)}?`,
    confirm: (n) => (n === 1 ? "Untick it" : "Untick them"),
};

const TalentsAutomationTab = () => {
    const character = van.state(null); // whose talents the page shows
    const inPlay = van.state(false);
    const pages = van.state([]); // the talent pages, without their points: { place, name, picture }
    const picked = van.state(ALL);
    const pictured = van.state(false);
    const points = PLACES.map(() => van.state(0));
    const talents = new Map(); // "character:talent" -> state of { name, level, max }
    const page = useAutomationPress();
    const grids = PLACES.map((at) => page.group(`page-${at}`));

    // The search looks on every page.
    const open = () => (isSearching() ? ALL : picked.val);
    const isShown = (at) => open() === ALL || open() === String(at);
    const shownThings = () => grids.flatMap((grid, at) => (isShown(at) ? grid.things() : []));

    const isTicked = (id) => picks.get(id).on.val;
    const isFull = ({ level, max }) => max !== null && level >= max;
    /** A page's points and what they go into. */
    const pointsLine = (at) => {
        const left = points[at].val;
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
            character.val === null
                ? EmptyState({ title: NO_CHARACTER, subtitle: "Its talents show here once one is in game." })
                : span({ hidden: true })
    );

    const tab = useAutomationTab({
        label: "Talents automation",
        cheats: [CHEAT],
        shownIn: [body],
        // The character in play changes in the game, with the automation off too.
        always: true,
        read: async (automation) => {
            const data = await readComputed("automation", "talents");
            picks.sync(automation.talents);
            inPlay.val = data.character !== null;
            if (data.character === null) return;
            const rows = data.pages.map(({ place, classId, name, points: left, talents: own }) => ({
                place,
                left,
                name: normalCase(name),
                own: own.map((talent) => ({
                    ...talent,
                    id: `${data.character}:${talent.id}`,
                    name: normalCase(talent.name),
                    picture: `talent:${talent.id}`,
                })),
                // The game's Special page has no picture of its own: its first talent stands for it, as on the Library.
                picture: classId ? `class:${classId}` : `talent:${own[0].id}`,
            }));
            await Promise.all([
                page.ready(rows.flatMap(({ own }) => own.map(({ picture }) => picture))),
                ...["class", "talent"].map((kind) => {
                    const wanted = rows.map(({ picture }) => picture.split(":")).filter(([of]) => of === kind);
                    return wanted.length && loadPictures(kind, wanted.map(([, name]) => name), pictured); // prettier-ignore
                }),
            ]);
            // The things read these states as they are made, so they hold the game's talents first.
            for (const { own } of rows)
                for (const { id, name, level, max } of own)
                    setIfChanged(getOrCreateState(talents, id, {}), { name, level, max });
            for (const at of PLACES) {
                const row = rows.find((one) => one.place === at);
                points[at].val = row?.left ?? 0;
                grids[at].show((row?.own ?? []).map(talentThing));
            }
            setIfChanged(
                pages,
                rows.map(({ place, name, picture }) => ({ place, name, picture }))
            );
            if (picked.val !== ALL && !rows.some(({ place }) => String(place) === picked.val)) picked.val = ALL;
            character.val = data.character;
        },
    });
    const [automation] = tab.entries;
    // After every save the page reads the game again.
    const picks = createAutomationPicks("talents", { entry: automation, afterSave: tab.afterSave });
    const things = pickThings({ picks, tab, verb: "Spend points on it", stopAt: null });

    const talentThing = ({ id, name, about, picture }) => {
        const now = () => talents.get(id).val;
        const isLocked = () => now().max === null;
        const bonus = bonusText(about);
        return {
            ...things.thing({
                id,
                name,
                picture,
                bonus,
                search: bonus,
                facts: [() => (isLocked() ? "Not unlocked yet" : `Level ${now().level} of ${now().max}`)],
                waits: () => (isLocked() ? "Starts once it unlocks." : isFull(now()) ? "At its max." : ""),
            }),
            // Its level also while it isn't ticked: that is what the player picks by.
            note: (width) => (isLocked() ? span("Locked") : levelNote(now().level, { max: now().max, width })),
        };
    };

    const bulk = usePicksBulk({
        targets: () => [[things.picks, shownThings().map(({ id }) => id)]],
        words: ["talent", "talents"],
        labels: LABELS,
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
                note: () => `${Math.max(0, points[place].val).toLocaleString("en-US")} left`,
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
            "Puts a character's free talent points in the talents you tick, the lowest one first. Each character has its own ticks.",
        total: AutomationStats(() =>
            character.val === null ? [] : [[character.val, inPlay.val ? "in play" : "was in play last"]]
        ),
        toolbar: div({ hidden: () => character.val === null }, row),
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
                    return character.val === null ? "Talents" : trayLabel(shownThings().length, word);
                },
                where: () =>
                    character.val === null ? "" : `${shownThings().filter(({ id }) => isTicked(id)).length} ticked`,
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

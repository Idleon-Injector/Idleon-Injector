/**
 * Account - Map
 *
 * A world's own map with the game's own dots: yellow where the character can go, grey where not yet. A click on one
 * opens its card, with one switch for the place. The game keeps portals, not places: what a place needs and what
 * changing it does is its side's (src/cheats/helpers/mapPlaces.js), and after every change the page reads it again.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { tabRequest } from "../../../menu/pageRegistry.js";
import { executeCheatAction, fetchMobFrames, mobPictureUrl, readComputed } from "../../../services/api.js";
import { DOT_ROOM, FRAME, HIGH, WIDE, mapMarks, paintMap, worldMap } from "../../../services/mapPictures.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { createStaticRowReconciler, joinClasses, oneAtATime } from "../../../components/views/account/accountShared.js";
import { UNDO_MS, saveFailureReason } from "../../../components/views/account/autoSave.js";
import { PLACE_NAMES } from "../../../components/views/account/placeNames.js";
import { SlidingTabs } from "../../../components/views/account/tabShared.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { createCharacterSelector } from "../../../components/views/account/components/CharacterSelector.js";
import { MonsterPicture } from "../../../components/views/account/components/MonsterPicture.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import { StateSwitch } from "../../../components/views/account/components/StateSwitch.js";
import { Said, disarm, useSaid } from "../../../components/inPlace.js";
import { showTooltip } from "../../../components/Tooltip.js";

const { button, canvas, div, img, span } = van.tags;

const WORLDS = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ id: String(n), label: `World ${n}` }));
// The game's word for every character (map open 57 *).
const EVERYONE = "*";
const ALL = "All characters";
const TOWN = 50; // every 50th map is a world's town
const isTown = (id) => id % TOWN === 0;
const worldOf = (id) => String(Math.floor(id / TOWN) + 1);

// Where the game draws a place's dot and ring on the picture: the map window has the picture at 75, 27, and its frame is
// cut off here.
const LEFT = 75 + FRAME;
const TOP = 27 + FRAME;
const boxOf = (width, height, dx, dy) => ({ width, height, dx, dy });
const DOT = boxOf(23 + DOT_ROOM * 2, 18 + DOT_ROOM * 2, 4 - DOT_ROOM, 5 - DOT_ROOM);
const TOWN_DOT = boxOf(29 + DOT_ROOM * 2, 24 + DOT_ROOM * 2, 1 - DOT_ROOM, 5 - DOT_ROOM);
const RING = boxOf(27, 24, 2, 2);
const TOWN_RING = boxOf(33, 28, -1, 2);
const placed = ({ at }, { width, height, dx, dy }) => ({ x: at.x - LEFT + dx, y: at.y - TOP + dy, width, height });
const middleOf = ({ at }) => ({ x: at.x - LEFT + 15.5, y: at.y - TOP + 13.5 });

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const number = (n) => (n >= 1e6 ? compact.format(n) : n.toLocaleString("en-US"));
const count = (n, one, many = `${one}s`) => `${number(n)} ${n === 1 ? one : many}`;
const sum = (list, value) => list.reduce((total, item) => total + value(item), 0);
const sentence = (text) => `${text.charAt(0).toUpperCase()}${text.slice(1)}${/[.!?]$/.test(text) ? "" : "."}`;

// Kept while the menu runs, so the page comes back as it was left. `who` is empty until a read says who is in play.
const world = van.state(WORLDS[0].id);
const who = van.state("");

const MapTab = () => {
    // Every read and every change takes its turn, so an answer can't come after a newer one.
    const inTurn = oneAtATime();
    const { loading, error, run: runLoad } = useAccountLoad({ label: "Map", busy: inTurn.busy, rereads: true });
    // The shown world as the game has it: its places by map number, each a state its dot and card follow.
    const info = van.state(null);
    const places = new Map();
    const ids = van.state([]);

    const picked = van.state(null);
    const near = van.state(null);
    const asking = van.state(false);
    const lit = van.state([]); // the places "All up to here" would open, while the hand is on it
    const trouble = van.state(null); // why the picked place's last change didn't work
    const { said, say, clear: unsay } = useSaid();
    const undo = van.state(null);

    const names = () => (who.val === EVERYONE ? info.val.characters : [who.val]);
    const everyone = () => who.val === EVERYONE && names().length > 1;
    const mine = (place) => names().map((name) => place.characters[name]);
    const openFor = (place) => mine(place).filter(({ open }) => open).length;
    const isOpen = (place) => openFor(place) === names().length;
    const waysOf = (place) => [...new Set(mine(place).flatMap(({ way }) => way))];

    // ---- Reading and changing ----
    const read = async () => {
        const asked = world.val;
        const answer = await readComputed("map", "places", [Number(asked)]);
        if (asked !== world.val) return; // the next read is this world's
        // The character shown before can be gone, and at first it's the one in play.
        if (who.val !== EVERYONE && !answer.characters.includes(who.val)) who.val = answer.inPlay;
        // What no portal opens isn't on this map.
        const shown = answer.places.filter(({ at, portal }) => at && portal);
        for (const place of shown)
            if (places.has(place.id)) places.get(place.id).val = place;
            else places.set(place.id, van.state(place));
        info.val = answer;
        selector.setCharacters([ALL, ...answer.characters]);
        showPlaces(shown.map(({ id }) => id));
    };
    const load = () => runLoad(() => inTurn(read));

    const dropUndo = () => {
        clearTimeout(undo.val?.timer);
        undo.val = null;
    };
    const offerUndo = (id) => {
        dropUndo();
        undo.val = { id, timer: setTimeout(dropUndo, UNDO_MS) };
    };
    /** Runs a map command, then reads the game again whether it worked or not, so the map shows what the game holds. */
    const change = (command) =>
        inTurn(async () => {
            unsay();
            const before = info.val?.undo?.id;
            let failure = null;
            await executeCheatAction(command).catch((caught) => (failure = caught));
            await read().catch(
                (caught) => (failure ??= new Error(`Couldn't read it back. ${sentence(caught.message)}`))
            );
            const now = info.val?.undo?.id;
            if (now && now !== before) offerUndo(now);
            // No answer in time, but the game did it.
            if (failure && !failure.refused && now !== before) failure = null;
            if (failure) throw failure;
        });
    const changeWorld = (word) =>
        change(`map ${word}all ${world.val} ${who.val}`).catch((caught) => say("failed", reasonOf(caught)));
    const takeBack = async () => {
        const { id } = undo.val ?? {};
        dropUndo();
        if (id) await change(`map undo ${id}`).catch((caught) => say("failed", reasonOf(caught)));
    };
    const reasonOf = (caught) =>
        sentence(saveFailureReason(caught).replace(/^Failed to execute cheat '[^']*':\s*/, ""));
    /** The same for one place, its failure said in its card. */
    const changePlace = async (word, id) => {
        trouble.val = null;
        try {
            await change(`map ${word} ${id} ${who.val}`);
            return { ok: true };
        } catch (caught) {
            if (picked.val === id) trouble.val = reasonOf(caught);
            else say("failed", reasonOf(caught));
            return { ok: false };
        }
    };

    // ---- What a place's card says ----
    // A place that wants more characters than have it open and are shown here: no switch here can open it.
    const short = ({ many, characters }) =>
        many && many.have + names().filter((name) => characters[name].left > 0).length < many.need ? many : null;
    const fixedLine = (place) => {
        if (place.always) return "Always open";
        if (place.follows) return `Opens and locks with ${places.get(place.follows)?.val.name}`;
        const many = !isOpen(place) && short(place);
        return many
            ? `Needs ${many.need} characters, ${many.have || "none"} ${many.have === 1 ? "has" : "have"} it open`
            : "";
    };
    const lineOf = (place) => {
        const all = mine(place);
        const open = openFor(place);
        if (open && open < all.length) return `Open for ${open} of ${all.length}`;
        if (!open) {
            if (everyone()) return `Locked for all ${all.length}`;
            if (isTown(place.id)) return "";
            if (place.skill) return `Opens at ${place.skill} level ${number(all[0].left)}`;
            return `${count(all[0].left, "kill")} left`;
        }
        // What locking takes, before it does.
        const clears = sum(all, (one) => one.clears);
        return [
            clears && `Locking clears ${count(clears, `${place.monsterName} kill`)} in Death Note`,
            all.some(({ returns }) => returns) && "If you lock it, the game opens it again",
        ]
            .filter(Boolean)
            .join(". ");
    };
    /** Where the locked places on the way are: here, or in which worlds. */
    const wayLine = (place) => {
        const way = waysOf(place);
        const worlds = [...new Set(way.map(worldOf))].sort();
        const inWorld = (n) => way.filter((id) => worldOf(id) === n).length;
        if (worlds.join() === world.val)
            return `${count(way.length, "place")} on the way ${way.length === 1 ? "is" : "are"} locked`;
        if (worlds.length > 2)
            return `${count(way.length, "place")} in World ${worlds[0]} to ${worlds[worlds.length - 1]}`;
        return worlds.map((n) => `${count(inWorld(n), "place")} in World ${n}`).join(", ");
    };

    // ---- The map ----
    const scale = van.state(2);
    const px = (n) => `${n * scale.val}px`;
    const styleOf = ({ x, y, width, height }) => `left:${px(x)};top:${px(y)};width:${px(width)};height:${px(height)}`;
    // The world's picture and the game's dots, or false when the game gave none: then the dots are drawn plain.
    const marks = van.state(null);
    const painted = van.state(""); // the world whose picture is on the canvas
    const settled = van.state(""); // the world whose picture came, or didn't
    const paper = canvas({ class: () => joinClasses("map-picture", painted.val === world.val && "is-in") });
    let map = null;
    const paint = () => map && paintMap(paper, map, scale.val * (window.devicePixelRatio || 1));
    const showWorld = async () => {
        const asked = world.val;
        const [picture, glyphs] = await Promise.all([worldMap(Number(asked)), mapMarks().catch(() => null)]);
        if (asked !== world.val) return;
        marks.val = glyphs ?? false;
        map = picture;
        if (picture) {
            paint();
            painted.val = asked;
        }
        settled.val = asked;
    };

    const Dot = (id) => {
        const place = places.get(id);
        const kind = isTown(id) ? "town" : "place";
        const open = () => isOpen(place.val);
        return button(
            {
                type: "button",
                class: () => joinClasses("map-dot", !marks.val && "is-plain", open() && "is-open"),
                "data-place": id,
                "aria-label": () => `${place.val.name}, ${open() ? "open" : "locked"}`,
                "aria-expanded": () => String(picked.val === id),
                style: () => styleOf(placed(place.val, isTown(id) ? TOWN_DOT : DOT)),
                // A click lands on the frame; this is the keyboard's.
                onclick: () => pick(id, true),
            },
            () =>
                marks.val
                    ? img({ src: marks.val[kind][open() ? "open" : "locked"], alt: "", draggable: "false" })
                    : span()
        );
    };
    const dots = div({ class: "map-dots", hidden: () => settled.val !== world.val });
    const placeDots = createStaticRowReconciler(dots);
    const showPlaces = (list) => {
        ids.val = list;
        placeDots(list.join(), () => list.map(Dot));
    };
    const Ring = (id) =>
        marks.val
            ? img({
                  class: "map-ring",
                  src: marks.val[isTown(id) ? "town" : "place"].ring,
                  style: () => styleOf(placed(places.get(id).val, isTown(id) ? TOWN_RING : RING)),
                  alt: "",
                  draggable: "false",
              })
            : span({
                  class: "map-ring is-plain",
                  style: () => styleOf(placed(places.get(id).val, isTown(id) ? TOWN_RING : RING)),
              });
    const rings = () =>
        span(
            ...[...new Set([...lit.val, near.val, picked.val])]
                .filter((id) => id !== null && ids.val.includes(id))
                .map(Ring)
        );
    const label = () => {
        const place = near.val !== null && near.val !== picked.val && places.get(near.val)?.val;
        if (!place) return span({ hidden: true });
        const { x, y } = middleOf(place);
        return span({ class: "map-name", "aria-hidden": "true", style: `left:${px(x)};top:${px(y - 13)}` }, place.name);
    };
    const stage = div(
        { class: "map-stage", style: () => `width:${px(WIDE)};height:${px(HIGH)}` },
        paper,
        dots,
        rings,
        label
    );
    const pan = div({ class: "map-pan" }, stage);

    // Where dots sit close together the nearest one takes the pointer, so each has all the room there is.
    const nearest = (e) => {
        if (dots.hidden) return null;
        const at = stage.getBoundingClientRect();
        const x = (e.clientX - at.left) / scale.val;
        const y = (e.clientY - at.top) / scale.val;
        let best = null;
        let far = Math.max(16, 26 / scale.val);
        for (const id of ids.val) {
            const middle = middleOf(places.get(id).val);
            const distance = Math.hypot(middle.x - x, middle.y - y);
            if (distance < far) [best, far] = [id, distance];
        }
        return best;
    };
    const inCard = (e) => Boolean(e.target.closest?.(".map-card"));
    const frame = div(
        {
            class: () => joinClasses("map-frame", near.val !== null && "is-over-place"),
            hidden: () => Boolean(error.val),
            onpointermove: (e) => {
                if (e.pointerType !== "touch") near.val = inCard(e) ? null : nearest(e);
            },
            onpointerleave: () => (near.val = null),
            onclick: (e) => {
                if (inCard(e) || e.target.closest?.(".map-dot")) return;
                const id = nearest(e);
                if (id === null || id === picked.val) close();
                else pick(id);
            },
            onfocusin: (e) => {
                const dot = e.target.closest?.(".map-dot");
                if (dot?.matches(":focus-visible")) near.val = Number(dot.getAttribute("data-place"));
            },
            onfocusout: () => (near.val = null),
        },
        pan
    );
    const dotOf = (id) => dots.querySelector(`[data-place="${id}"]`);

    // ---- The card ----
    let card = null;
    const stopAsking = (refocus = false) => {
        asking.val = false;
        lit.val = [];
        if (refocus) setTimeout(() => card?.querySelector("input")?.focus({ preventScroll: true }));
    };
    const close = () => {
        stopAsking();
        card?.remove();
        card = null;
        trouble.val = null;
        picked.val = null;
    };

    const Card = (id) => {
        const place = places.get(id);
        const { monster, monsterName, name } = place.val;
        const picture =
            monster &&
            MonsterPicture({
                key: `mob:${monster}`,
                stillUrl: mobPictureUrl(monster),
                fetchFrames: () => fetchMobFrames(monster),
            });
        const fixed = () => fixedLine(place.val);
        const locked = () => !fixed() && !isOpen(place.val);
        // A double click on the switch is no answer to the question that takes its place.
        let askedAt = 0;
        const answer = (word) => () => {
            if (performance.now() - askedAt < 350) return;
            stopAsking(document.activeElement?.matches(":focus-visible"));
            void changePlace(word, id);
        };
        const light = () => (lit.val = waysOf(place.val));
        const dark = () => (lit.val = []);
        const onlyThis = button({ type: "button", class: "btn-quiet", onclick: answer("open") }, "Only this one");
        const upToHere = button(
            {
                type: "button",
                class: "btn-quiet",
                onclick: answer("way"),
                onpointerenter: light,
                onpointerleave: dark,
                onfocus: light,
                onblur: dark,
            },
            "All up to here"
        );
        return div(
            {
                class: () => joinClasses("map-card", !fixed() && !locked() && "can-lock"),
                role: "group",
                "aria-label": name,
                tabindex: "-1",
                onpointerenter: () => picture?.play(),
                onpointerleave: () => picture?.stop(),
            },
            div(
                { class: "map-card__head" },
                picture?.box,
                div(
                    { class: "map-card__title" },
                    span({ class: "map-card__name" }, name),
                    monsterName ? span({ class: "map-card__monster" }, monsterName) : null
                ),
                div(
                    { class: "map-card__do", hidden: () => Boolean(fixed()) },
                    div(
                        { hidden: asking },
                        StateSwitch({
                            checked: () => isOpen(place.val),
                            words: ["Open", "Locked"],
                            name,
                            ownStatus: true,
                            onFlip: (on) => {
                                if (!on || !waysOf(place.val).length) return changePlace(on ? "open" : "lock", id);
                                askedAt = performance.now();
                                asking.val = true;
                                setTimeout(() => onlyThis.focus({ preventScroll: true }));
                                return { ok: false };
                            },
                        })
                    ),
                    div(
                        {
                            class: "map-card__ask",
                            hidden: () => !asking.val,
                            role: "group",
                            "aria-label": `Open ${name}`,
                        },
                        onlyThis,
                        upToHere
                    )
                )
            ),
            span(
                {
                    class: () => joinClasses("map-card__line", trouble.val && "is-trouble"),
                    role: "status",
                },
                () => trouble.val ?? (fixed() || (asking.val ? wayLine(place.val) : lineOf(place.val)))
            )
        );
    };
    const pick = (id, byKey = false) => {
        close();
        picked.val = id;
        near.val = null;
        card = Card(id);
        frame.append(card);
        // Its words are in once VanJS has shown them.
        setTimeout(() => {
            put();
            if (byKey) (card?.querySelector("input:not(:disabled)") ?? card)?.focus({ preventScroll: true });
        });
    };

    // Beside its point, on the side with more room, never over it. On a phone it takes the end of the map its point isn't at.
    const put = () => {
        if (!card) return;
        const s = scale.val;
        const place = places.get(picked.val).val;
        const { x, y } = middleOf(place);
        const wide = frame.clientWidth;
        const slides = frame.hasAttribute("data-slides");
        const high = frame.clientHeight;
        // Under what the line says, when it says something.
        const says = Math.max(
            ...[...line.querySelectorAll(".map-notice, .map-said")].map((el) => el.getBoundingClientRect().bottom)
        );
        const first = says ? says - frame.getBoundingClientRect().top + 8 : slides ? 12 : 48;
        if (slides) {
            const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
            pan.scrollTo({ left: x * s - wide / 2, behavior: calm ? "auto" : "smooth" });
            card.style.left = "";
            card.style.top = `${y * s > high / 2 ? first : high - card.offsetHeight - 12}px`;
            return;
        }
        const at = { x: stage.offsetLeft + x * s, y: stage.offsetTop + y * s };
        const gap = 17 * s;
        const { offsetWidth: width, offsetHeight: height } = card;
        const top = Math.max(first, Math.min(high - height - 24, at.y - height / 2));
        const right = at.x + gap;
        const left = at.x - gap - width;
        // On the right, unless that hides more of the way still to open than the left would.
        const hides = (from) =>
            waysOf(place).filter((id) => {
                if (!ids.val.includes(id)) return false;
                const middle = middleOf(places.get(id).val);
                const dx = stage.offsetLeft + middle.x * s - from;
                const dy = stage.offsetTop + middle.y * s - top;
                return dx > -20 && dx < width + 20 && dy > -20 && dy < height + 20;
            }).length;
        const onRight = right + width < wide - 24 && (left < 24 || hides(right) <= hides(left));
        card.style.left = `${Math.round(onRight ? right : left)}px`;
        card.style.top = `${Math.round(top)}px`;
    };

    // As big as the window lets it, beside the menu and down to its foot; in one too small for that it fills the height
    // and slides. A size that is a whole number of screen pixels to one of the map's is taken where it costs little, or
    // is large already.
    const SEA = 16; // so much of the map's foot is only fading sea and may run off the window
    const fit = () => {
        const view = frame.closest(".viewport");
        if (!view || !body.offsetWidth) return;
        const { left, width } = view.getBoundingClientRect();
        const density = window.devicePixelRatio || 1;
        const under = line.getBoundingClientRect().bottom;
        const high = (top) => window.innerHeight - top;
        // The whole map starts behind the line, over its sky; one that slides starts under it.
        const behind = under - 40;
        const whole = Math.min(width / WIDE, high(behind) / (HIGH - SEA));
        const slides = whole < 0.9;
        const top = slides ? under + 8 : behind;
        let next = slides ? Math.max(1.2, Math.min(2, high(top) / HIGH)) : whole;
        const even = Math.floor(next * density) / density;
        if (even >= next * 0.88 || even >= 2) next = even;
        if (next !== scale.val) scale.val = next;
        frame.toggleAttribute("data-slides", slides);
        frame.style.setProperty("--map-left", `${left}px`);
        frame.style.setProperty("--map-top", `${top}px`);
        frame.style.setProperty("--map-width", `${width}px`);
        const spare = high(top) - HIGH * next;
        stage.style.marginTop = slides ? "" : `${Math.max(0, Math.min(56, spare / 2))}px`;
        paint();
        setTimeout(put);
    };
    /** Where the map slides, a world opens on its town. */
    const showTown = () => {
        const town = places.get((Number(world.val) - 1) * TOWN)?.val;
        if (town) pan.scrollLeft = middleOf(town).x * scale.val - frame.clientWidth / 2;
    };

    // ---- The line over the map ----
    const selector = createCharacterSelector({
        id: "map-character",
        selected: who,
        getValue: (name) => (name === ALL ? EVERYONE : name),
        disabled: () => !info.val,
        onChange: ({ target }) => {
            dropUndo();
            unsay();
            disarm(lockAll);
            who.val = target.value;
            const id = picked.val;
            if (id === null) return;
            pick(id);
        },
    });
    // Reruns and forms are about the character in play.
    const inPlayShown = () => Boolean(info.val) && [EVERYONE, info.val.inPlay].includes(who.val);
    const inRerun = () => inPlayShown() && info.val.rerun;
    const shownPlaces = () =>
        ids.val.map((id) => places.get(id).val).filter((place) => !place.always && !place.follows);
    const clearsAll = () => sum(shownPlaces(), (place) => sum(mine(place), (one) => one.clears));
    const lockAll = ActionButton({
        label: "Lock all",
        variant: "danger",
        className: "map-lock",
        disabled: () => !info.val || inRerun() || !shownPlaces().some((place) => openFor(place)),
        confirm: () => {
            const clears = clearsAll();
            return `lock World ${world.val} for ${everyone() ? "every character" : who.val}${
                clears ? `. ${count(clears, "Death Note kill")} go too` : ""
            }`;
        },
        onClick: () => changeWorld("lock"),
    });
    // What it asks opens under it, over the sky: above it stands the search.
    lockAll.addEventListener("click", () => {
        if (lockAll.hasAttribute("data-again")) showTooltip(lockAll, lockAll.getAttribute("aria-label"), "bottom");
    });
    const undoButton = button(
        {
            type: "button",
            class: () => joinClasses("btn-quiet btn-sm map-undo", !undo.val && "is-away"),
            onclick: takeBack,
        },
        "Undo"
    );
    const notice = () => {
        if (!info.val || !inPlayShown()) return "";
        if (info.val.rerun) return "Void Trial Rerun: portals can't change until it ends";
        return info.val.form ? `${info.val.form} form uses its own portals. These count again when it ends` : "";
    };
    const line = div(
        { class: "map-line" },
        SlidingTabs({ tabs: WORLDS, activeId: world, label: "World" }),
        div(
            { class: "map-tools" },
            selector.node,
            undoButton,
            ActionButton({
                label: "Open all",
                disabled: () => !info.val || inRerun() || shownPlaces().every((place) => isOpen(place)),
                onClick: () => changeWorld("open"),
            }),
            lockAll
        ),
        span({ class: "map-notice" }, () => (said.val ? "" : notice())),
        Said({ said, className: "map-said" })
    );

    const body = div({ class: "map-body" }, frame);
    new ResizeObserver(fit).observe(body);
    window.addEventListener("resize", fit);
    document.addEventListener("keydown", (e) => {
        if (e.key !== "Escape" || picked.val === null || !frame.offsetWidth) return;
        if (asking.val) return stopAsking(true);
        const back = card.contains(document.activeElement) ? dotOf(picked.val) : null;
        close();
        back?.focus();
    });

    // Another world: its places and its picture, nothing of the last one's.
    const openWorld = () => {
        close();
        dropUndo();
        unsay();
        disarm(lockAll);
        near.val = null;
        showPlaces([]);
        load().then(() =>
            setTimeout(() => {
                fit();
                setTimeout(showTown);
            })
        );
        void showWorld();
    };
    van.derive(() => {
        void world.val;
        queueMicrotask(openWorld);
    });
    // A search hit on one of its worlds opens it.
    van.derive(() => {
        const asked = tabRequest.val;
        if (asked?.page === "account.map" && WORLDS.some(({ id }) => id === asked.tab)) world.val = asked.tab;
    });

    return PersistentAccountListPage({
        rootClass: "tab-container map-page",
        title: "Map",
        actions: div(
            { hidden: () => !error.val },
            RefreshButton({ label: "Try again", onRefresh: load, disabled: loading })
        ),
        toolbar: line,
        state: { loading, error },
        loadingText: "Reading the map",
        errorTitle: "Couldn't read the map",
        body,
    });
};

export default definePage({
    id: "account.map",
    world: "account",
    system: "Map",
    description: "Every place of a world, open or locked.",
    keywords: ["Portals", "World map", "Maps", "Unlock maps", "Unlock portals", "Teleport", "Travel", "Kills left"],
    tabs: WORLDS.map((tab) => ({ ...tab, keywords: PLACE_NAMES[tab.id] })),
    component: MapTab,
});

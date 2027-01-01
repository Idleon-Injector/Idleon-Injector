/**
 * What lies over what on a page, wherever it is: a row, a slot's card, a picker, a tray. layout.mjs measures lists; this
 * looks at every control and every line of text, also in what a press opens, with the longest numbers a field takes.
 *
 * `collectBoxes(document)` runs in the page and returns plain boxes; `boxBreaks(boxes)` reads them and says what breaks,
 * in plain words. `fillFields` and `openerKinds` run in the page too: they type the numbers and find what opens.
 */

/**
 * Runs in the browser (shoot.mjs sends its source). Every control and line of text that shows, each with the part of its
 * box that isn't cut off (`left` to `bottom`), what it lies in (`inside`) and its layer: a card or an open list floats
 * over the page on a ground of its own, so what it covers is no fault. Controls that wait for the pointer (opacity 0)
 * count, their room is kept for them.
 */
export function collectBoxes(doc) {
    const view = doc.defaultView;
    const styles = new Map();
    const styleOf = (el) => styles.get(el) ?? styles.set(el, view.getComputedStyle(el)).get(el);
    const ids = new Map();
    const idOf = (el) => ids.get(el) ?? ids.set(el, ids.size).get(el);
    const CONTROL = "button, a[href], select, textarea, input, .number-input-wrapper, .toggle-switch, [role=switch]";
    // A cheat row's Autostart and pin take the end of a long name, which fades out before them (system-cheats.css); so
    // does a picture row before its arrows (picture-row.css), and a cheat's setting before Free and Reset (strength.css).
    const OVER = ".auto-start, .cheat-pin, .picture-row__more, .strength__row .account-btn";
    const solid = (style) => /^rgb\(|, 1\)$/.test(style.backgroundColor);
    const filled = (style) =>
        !/, 0\)$/.test(style.backgroundColor) ||
        (parseFloat(style.borderRightWidth) > 0 && !/, 0\)$/.test(style.borderRightColor));
    const words = (el) =>
        String(el?.textContent ?? "")
            .replace(/\s+/g, " ")
            .trim();
    const nameOf = (el) =>
        (
            (el.matches("input, textarea") ? el.getAttribute("aria-label") || el.value : words(el)) ||
            el.getAttribute("aria-label") ||
            el.classList[0] ||
            el.tagName.toLowerCase()
        ).slice(0, 40);
    // Where it is, in the player's words: the row, card or part it lies in.
    const placeOf = (el) => {
        const holder = el.closest(".account-row, .field-card, .pick-in-place, .tabbed-list__tools, [role=dialog]");
        const name = holder?.querySelector(".account-row__bonus, .account-row__name, .account-row__info");
        return (words(name) || holder?.getAttribute("aria-label") || holder?.classList[0] || "").slice(0, 40);
    };
    // The part of `r` that its scrolling and clipping ancestors leave; what is placed out of the flow escapes the ones
    // between it and what it is placed on.
    const clip = (el, r, own) => {
        const box = { left: r.left, right: r.right, top: r.top, bottom: r.bottom, slides: false };
        let placed = own ? "static" : styleOf(el).position;
        for (let at = own ? el : el.parentElement; at; at = at.parentElement) {
            const style = styleOf(at);
            if (placed === "fixed" && style.transform === "none") continue;
            if (placed === "absolute" && style.position === "static" && style.transform === "none") continue;
            placed = style.position;
            if (style.overflowX === "visible" && style.overflowY === "visible" && style.clipPath === "none") continue;
            const edge = at.getBoundingClientRect();
            box.left = Math.max(box.left, edge.left + at.clientLeft);
            box.right = Math.min(box.right, edge.left + at.clientLeft + at.clientWidth);
            box.top = Math.max(box.top, edge.top + at.clientTop);
            box.bottom = Math.min(box.bottom, edge.top + at.clientTop + at.clientHeight);
            if (style.clipPath !== "none") box.right = box.left;
            // Words past the edge of what scrolls sideways (tabs on a phone) are a swipe away, not cut.
            if (/auto|scroll/.test(style.overflowX) && at.scrollWidth > at.clientWidth + 1) box.slides = true;
        }
        return box;
    };
    const faded = (el) => {
        for (let at = el; at; at = at.parentElement) if (styleOf(at).opacity === "0") return true;
        return false;
    };
    // Where a field's own text can stand: the search's "Ctrl K" lies in the room its padding keeps.
    const typed = (el) => {
        const r = el.getBoundingClientRect();
        const style = styleOf(el);
        return {
            left: r.left + parseFloat(style.paddingLeft),
            right: r.right - parseFloat(style.paddingRight),
            top: r.top,
            bottom: r.bottom,
        };
    };
    const boxes = [];
    const add = (el, kind, r, more = {}) => {
        const box = clip(el, r, kind === "text");
        if (box.right - box.left < 2 || box.bottom - box.top < 2) return;
        const inside = [];
        let layer = 0;
        let ground = null;
        // A button with no fill of its own shows only its words, which are measured themselves.
        const drawn = kind === "text" || filled(styleOf(el));
        for (let at = el; at; at = at.parentElement) {
            inside.push(idOf(at));
            const style = styleOf(at);
            const floats = /absolute|fixed|sticky/.test(style.position) && solid(style);
            if (!layer && (floats || at.matches(OVER))) layer = idOf(at);
            // The nearest box it's drawn in: a button, a field, a card.
            if (!ground && drawn && (kind === "text" || at !== el) && filled(style) && style.display !== "inline")
                ground = at.getBoundingClientRect();
        }
        boxes.push({
            kind,
            name: kind === "text" ? words(el).slice(0, 40) : nameOf(el),
            place: placeOf(el),
            id: idOf(el),
            inside,
            layer,
            ...box,
            ground: ground && { left: ground.left, right: ground.right },
            full: { left: r.left, right: r.right },
            ...more,
        });
    };
    for (const el of doc.body.querySelectorAll("*")) {
        if (!el.getClientRects().length || styleOf(el).visibility !== "visible") continue;
        if (el.matches("svg, svg *, script, style, option")) continue;
        const input = el.matches("input:not([type=checkbox]):not([type=radio]):not([type=range]), textarea");
        if (el.matches(CONTROL) && (input || el.tagName !== "INPUT"))
            add(el, input ? "field" : "control", input ? typed(el) : el.getBoundingClientRect(), {
                empty: input && !el.value && !el.placeholder,
                small: input && parseFloat(styleOf(el).fontSize) < 11,
                cut: input && el !== doc.activeElement && el.scrollWidth > el.clientWidth + 1,
            });
        if (faded(el)) continue;
        const own = [...el.childNodes].filter((node) => node.nodeType === 3 && node.data.trim());
        for (const node of own) {
            const range = doc.createRange();
            range.selectNodeContents(node);
            const style = styleOf(el);
            for (const line of range.getClientRects())
                add(el, "text", line, {
                    // Text that ends in "…" says itself that it's cut.
                    dots: style.textOverflow === "ellipsis" || style.webkitLineClamp !== "none",
                });
        }
    }
    return boxes;
}

const SLACK = 1.5; // px boxes may share: subpixel edges, and the room above and below a line's letters
const LINE = 4; // px of height two things must share: a line's box is taller than its letters

/** What breaks, in plain words: controls and words over each other, words past their box, empty, cut and tiny fields. */
export function boxBreaks(boxes) {
    const breaks = new Set();
    const at = (b) => (b.place && b.place !== b.name ? `"${b.place}": ` : "");
    const say = (b) =>
        b.kind === "text" ? `the words "${b.name}"` : b.kind === "field" ? `the field "${b.name}"` : `"${b.name}"`;
    const sorted = [...boxes].sort((a, b) => a.top - b.top);
    sorted.forEach((a, i) => {
        if (a.empty) breaks.add(`${at(a)}${say(a)} is empty`);
        if (a.small) breaks.add(`${at(a)}${say(a)} is written too small to read (under 11px)`);
        const short = a.kind === "text" && !a.dots && !a.slides;
        if (a.cut || (short && (a.full.right > a.right + SLACK || a.full.left < a.left - SLACK)))
            breaks.add(`${at(a)}${say(a)} ${a.kind === "text" ? "are" : "is"} cut`);
        if (
            a.ground &&
            !a.dots &&
            !a.slides &&
            (a.full.right > a.ground.right + SLACK || a.full.left < a.ground.left - SLACK)
        )
            breaks.add(`${at(a)}${say(a)} ${a.kind === "text" ? "run out of their" : "runs out of its"} box`);
        for (let j = i + 1; j < sorted.length && sorted[j].top < a.bottom - LINE; j++) {
            const b = sorted[j];
            if (a.layer !== b.layer || a.id === b.id || a.inside.includes(b.id) || b.inside.includes(a.id)) continue;
            if (Math.min(a.right, b.right) - Math.max(a.left, b.left) <= SLACK) continue;
            if (Math.min(a.bottom, b.bottom) - b.top <= LINE) continue;
            breaks.add(`${at(a)}${say(a)} and ${say(b)} lie over each other`);
        }
    });
    return [...breaks];
}

/**
 * Runs in the browser: types the longest number each number field takes, as leaving it would show it, and saves nothing
 * (that needs Enter, or the focus to leave). A capped field takes its cap, and how many times as strong a cheat is ("5×
 * faster") ten thousand. `fill(doc, false)` puts back what they showed.
 */
export function fillFields(doc, on = true) {
    const before = (doc.filledFields ??= new Map());
    const type = (input, text) => {
        const send = (name) => input.dispatchEvent(new Event(name, { bubbles: name === "input" }));
        send("focus");
        input.value = text;
        send("input");
        send("blur");
    };
    if (!on) {
        for (const [input, text] of before) if (input.isConnected) type(input, text);
        before.clear();
        return;
    }
    // Every cap is read before the first number goes in: one can go by another field (a bonus by its captain's level).
    const capOf = (field) =>
        field.querySelector(".number-input__cap:not([hidden]) [aria-hidden]")?.textContent.slice(2);
    const longest = [];
    for (const field of doc.querySelectorAll(".number-input-wrapper")) {
        const input = field.querySelector("input");
        if (before.has(input) || !field.getClientRects().length || input.disabled || !input.value) continue;
        longest.push([input, capOf(field)]);
    }
    for (const [input, cap] of longest) {
        // What multiplies has its × beside the number; at rest the field can say Normal or Free instead.
        const times = Boolean(input.closest(".strength__row")) || /×|^(Normal|Free)$/.test(input.value);
        before.set(input, input.value);
        type(input, cap ?? (times ? "10000" : "2147483647"));
    }
}

/**
 * Runs in the browser: the buttons of the open page that open something (a slot's card, a row's own rows, a pick, a tile
 * of a page of pictures, which says it with `aria-pressed`), one of each kind: the first, or with `all` the first and the
 * last. Each is marked `data-opens` with its number; those marked before are left out.
 */
export function markOpeners(doc, all = false) {
    const page = doc.querySelector(".tab-pane.active") ?? doc.body;
    const kinds = new Map();
    for (const el of page.querySelectorAll("button[aria-expanded=false], button.press-tile[aria-pressed=false]")) {
        if (el.disabled || "opens" in el.dataset || !el.getClientRects().length) continue;
        const kind = `${el.className}|${el.closest(".account-row")?.className ?? el.parentElement.className}`;
        kinds.set(kind, [...(kinds.get(kind) ?? []), el]);
        el.dataset.opens = "";
    }
    const picked = [...kinds.values()].flatMap((els) =>
        all && els.length > 1 ? [els[0], els[els.length - 1]] : [els[0]]
    );
    const from = (doc.openersMarked ??= 0);
    picked.forEach((el, i) => (el.dataset.opens = String(from + i)));
    doc.openersMarked += picked.length;
    return picked.map((el, i) => ({
        id: from + i,
        name: (el.getAttribute("aria-label") || el.textContent).replace(/\s+/g, " ").trim().slice(0, 40),
    }));
}

/**
 * Runs in the browser: presses opener `id`, `on` to open it or to close it, unless it stands so already. A button the
 * page drew again since it was marked is found by its name.
 */
export function pressOpener(doc, { id, name }, on) {
    const nameOf = (el) => (el.getAttribute("aria-label") || el.textContent).replace(/\s+/g, " ").trim().slice(0, 40);
    const isOpen = (el) => (el.getAttribute("aria-expanded") ?? el.getAttribute("aria-pressed")) === "true";
    let el = doc.querySelector(`[data-opens="${id}"]`);
    if (!el) {
        const page = doc.querySelector(".tab-pane.active") ?? doc.body;
        el = [...page.querySelectorAll("button[aria-expanded], button.press-tile")].find(
            (b) => !b.dataset.opens && b.getClientRects().length && nameOf(b) === name
        );
        if (el) el.dataset.opens = String(id);
    }
    if (el && isOpen(el) !== on) el.click();
}
/** Runs in the browser: whether opener `id` stands open. */
export const isOpened = (doc, id) =>
    Boolean(doc.querySelector(`[data-opens="${id}"][aria-expanded=true], [data-opens="${id}"][aria-pressed=true]`));

/**
 * Runs in the browser: a row of each kind not in `seen`, to put the mouse on: where it is, and its name. A kind is what a
 * row looks like and holds; its row with the most words is taken, since that one has the least room left.
 */
export function rowsToPoint(doc, seen) {
    const page = doc.querySelector(".tab-pane.active") ?? doc.body;
    const found = new Map();
    for (const row of page.querySelectorAll(".account-row")) {
        const r = row.getBoundingClientRect();
        if (!r.width || r.bottom > doc.defaultView.innerHeight) continue;
        const holds = [".number-input-wrapper", ".toggle-switch", ".step-picker", ".account-btn"].map(
            (part) => row.querySelectorAll(part).length
        );
        const kind = [row.className, row.parentElement.className, ...holds].join("|");
        const at = { x: r.left + 4, y: (r.top + r.bottom) / 2 };
        if (
            seen.includes(kind) ||
            found.get(kind)?.length >= row.textContent.length ||
            doc.elementFromPoint(at.x, at.y)?.closest(".account-row") !== row
        )
            continue;
        const name = row.querySelector(".account-row__bonus, .account-row__name, .account-row__info") ?? row;
        found.set(kind, {
            ...at,
            kind,
            length: row.textContent.length,
            name: name.textContent.replace(/\s+/g, " ").trim().slice(0, 40),
        });
    }
    return [...found.values()];
}

/**
 * Runs in the browser: where every row stands, and every number, switch and table cell in them. The number, not its box:
 * a box may take in its − and + as they come up, as long as the number stays. One with a unit is as wide as its text, which
 * a longest number leaves a moment after it is put back, so there it is the fixed room the two stand in.
 */
export const rowPlaces = (doc) =>
    [
        ...doc.querySelectorAll(
            ".account-row, .account-row .number-input-wrapper > input, .account-row .number-input__said, .account-row .toggle-switch, .account-row .value-cell"
        ),
    ].map((el) => {
        const { left, right, top, bottom } = el.getBoundingClientRect();
        const row = el.closest(".account-row");
        const name = row.querySelector(".account-row__bonus, .account-row__name, .account-row__info") ?? row;
        const what =
            el === row
                ? "row"
                : el.matches(".toggle-switch")
                  ? "switch"
                  : el.matches(".value-cell")
                    ? "column"
                    : "number";
        return {
            left,
            right,
            top,
            bottom,
            what: `the ${what} "${name.textContent.replace(/\s+/g, " ").trim().slice(0, 40)}"`,
        };
    });

/**
 * What stands elsewhere than before, "" for nothing: two of `rowPlaces`' lists. A pixel is rounding, and what only shows
 * under the mouse (a setting's − and +) comes up where nothing was.
 */
export const moved = (before, after) =>
    after.length !== before.length
        ? "the page"
        : (after.find(
              (r, i) =>
                  r.right > r.left &&
                  before[i].right > before[i].left &&
                  ["left", "right", "top", "bottom"].some((side) => Math.abs(r[side] - before[i][side]) > 1)
          )?.what ?? "");

/**
 * Runs in the browser: the switches and buttons that don't stand on one straight line down their list, as behind names
 * of changing length. A list is three or more of the same thing under one another; its rows with as many switches or
 * buttons are compared, first with first, and either their left or their right edges are the same.
 */
export function unevenColumns(doc) {
    const page = doc.querySelector(".tab-pane.active") ?? doc.body;
    const boxes = new Map();
    const boxOf = (el) => boxes.get(el) ?? boxes.set(el, el.getBoundingClientRect()).get(el);
    const rowOf = (el) => {
        // A button can't be its own row. Skipping those that already line up within a grid
        // would compare the remaining buttons with different columns of a shorter grid.
        for (let at = el.parentElement; at && at !== page; at = at.parentElement) {
            const under = [...at.parentElement.children].filter(
                (c) =>
                    c.classList[0] === at.classList[0] &&
                    boxOf(c).height &&
                    Math.abs(boxOf(c).left - boxOf(at).left) <= 1
            );
            if (under.length > 2) return at;
        }
        return null;
    };
    const rows = new Map();
    for (const el of page.querySelectorAll(".toggle-switch, button")) {
        if (
            !boxOf(el).width ||
            el.closest(".number-input-wrapper, .save-state, [role=tablist], [role=listbox], .system-cheats")
        )
            continue;
        const row = rowOf(el);
        if (!row) continue;
        const kind = el.matches("button") ? "buttons" : "switches";
        const of = rows.get(row) ?? rows.set(row, { buttons: [], switches: [] }).get(row);
        of[kind].push(el);
    }
    const lines = new Map();
    for (const [row, of] of rows)
        for (const kind of ["buttons", "switches"])
            of[kind].forEach((el, i) => {
                const list = [
                    row.classList[0],
                    Math.round(boxOf(row).left),
                    kind,
                    of[kind].length,
                    i,
                    el.className,
                ].join("|");
                const line =
                    lines.get(row.parentElement) ?? lines.set(row.parentElement, new Map()).get(row.parentElement);
                line.set(list, [...(line.get(list) ?? []), el]);
            });
    // A button before a number (Max) goes with it: a long number's field is wider, to the left (layout.mjs lines those up).
    const besideField = (el) => {
        const field = [...el.parentElement.children].find((c) => c.matches(".number-input-wrapper"));
        return field && boxOf(field).left > boxOf(el).left ? boxOf(field).left : 0;
    };
    const breaks = [];
    for (const lists of lines.values())
        for (const [list, els] of lists) {
            const spread = (edge) => {
                const at = els.map((el) => boxOf(el)[edge] - besideField(el));
                return Math.max(...at) - Math.min(...at);
            };
            if (els.length < 3 || spread("left") <= 1 || spread("right") <= 1) continue;
            const names = els
                .slice(0, 2)
                .map((el) => (el.textContent.trim() || el.getAttribute("aria-label") || "").slice(0, 30));
            breaks.push(
                `the ${list.split("|")[2]} of "${list.split("|")[0]}" don't stand on one line (${names.map((n) => `"${n}"`).join(", ")}: ${Math.round(spread("left"))}px apart)`
            );
        }
    return [...new Set(breaks)];
}

/** Runs in the browser: a list that what opened in it makes wider than its place, so it scrolls sideways. */
export const sidewaysLists = (doc) =>
    [...doc.querySelectorAll(".tabbed-list__body")]
        .filter((list) => list.clientWidth && list.scrollWidth > list.clientWidth + 1)
        // What only reaches past it, like the ground of a row on the right side, can't be scrolled to.
        .filter((list) => doc.defaultView.getComputedStyle(list).overflowX !== "visible")
        .map((list) => `the list scrolls sideways (${list.scrollWidth - list.clientWidth}px)`);

/**
 * Measures the page as it stands: at rest with the longest numbers, then with each kind of opener pressed, and what
 * opens inside that. `evaluate` runs an expression in the page, `settle` waits until it is quiet; `onOpen(name, breaks)`
 * hears of each one. On a touch screen a row
 * shows everything it has, under a mouse only once pointed at: `screens` says which are measured, `touch(on)` switches.
 * With a mouse, `point(x, y)` puts it on a row of each kind: nothing may move for that.
 */
export async function pageBoxBreaks({ evaluate, settle, touch, point, screens, all = false, onOpen = async () => {} }) {
    const found = new Set();
    const pointed = [];
    const pointBreaks = async () => {
        const breaks = [];
        const rows = await evaluate(`(${rowsToPoint})(document, ${JSON.stringify(pointed)})`);
        const places = () => evaluate(`(${rowPlaces})(document)`);
        let away = rows.length ? await places() : [];
        for (const { x, y, kind, name } of rows) {
            pointed.push(kind);
            await point(x, y);
            let what = moved(away, await places());
            if (what) {
                // What was typed may still have been saving: it counts when it moves again from where it stands now.
                await point(0, 0);
                away = await places();
                await point(x, y);
                what = moved(away, await places());
            }
            if (what) breaks.push(`${what} moves when the mouse is on "${name}"`);
        }
        if (rows.length) await point(0, 0);
        return breaks;
    };
    const measure = async (atRest = false) => {
        await evaluate(`(${fillFields})(document)`);
        const boxes = [];
        for (const screen of screens) {
            if (screens.length > 1) await touch(screen);
            boxes.push(...boxBreaks(await evaluate(`(${collectBoxes})(document)`)));
            if (!screen) boxes.push(...(await pointBreaks()));
        }
        if (screens.length > 1) await touch(screens[0]);
        const breaks = [
            ...boxes,
            // Only at rest: a row that is open shows more buttons than the ones around it.
            ...(atRest ? await evaluate(`(${unevenColumns})(document)`) : []),
            ...(await evaluate(`(${sidewaysLists})(document)`)),
        ];
        return breaks.filter((b) => !found.has(b) && found.add(b));
    };
    const press = async (opener, on) => {
        const pressIt = () => evaluate(`(${pressOpener})(document, ${JSON.stringify(opener)}, ${on})`);
        await pressIt();
        // What opens can come late, and the page may draw the button again just after the press: that one is found anew.
        for (let tries = 0; ; tries++) {
            await settle();
            const opened = await evaluate(`(${isOpened})(document, ${opener.id})`);
            if (opened || !on || tries === 10) return opened;
            if (!(await evaluate(`Boolean(document.querySelector('[data-opens="${opener.id}"]'))`))) await pressIt();
        }
    };
    const open = async (openers, depth) => {
        for (const opener of openers) {
            const { name } = opener;
            if (!(await press(opener, true))) {
                await onOpen("", [`"${name}" opens nothing`]);
                continue;
            }
            await onOpen(name, await measure());
            if (depth < 3) await open(await evaluate(`(${markOpeners})(document, ${all})`), depth + 1);
            // The field it opened may have the focus, and closing it would save the long number.
            await evaluate(`(${fillFields})(document, false)`);
            await press(opener, false);
        }
    };
    await touch(screens[0]);
    await onOpen("", await measure(true));
    await open(await evaluate(`(${markOpeners})(document, ${all})`), 1);
    await evaluate(`(${fillFields})(document, false)`);
    await touch(false);
    return [...found];
}

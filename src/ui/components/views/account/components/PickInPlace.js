import van from "../../../../vendor/van-1.6.0.js";
import { Icons } from "../../../../assets/icons.js";
import { ignoreHeldKey, isSecondPress } from "../../../inPlace.js";
import { joinClasses, resolveValue } from "../accountShared.js";
import { inSide } from "./pickInSide.js";

const { button, div, input, p, span } = van.tags;

/** On a phone the keyboard would come up over the list. */
const canType = () => window.matchMedia?.("(hover: none)").matches !== true;

/**
 * A pick out of a list that opens in place, under what asked for it (a character, a 3D Printer slot's item): no
 * dropdown and no popup. `opener` is the button that shows the pick and opens the list; `panel` is the list, placed by
 * the caller where it should open (under the row, or under the picker's line). With `search`, the list starts with a
 * field that narrows it as the player types. Up and Down move through the list, Enter picks, Escape closes it and goes
 * back to the opener; a pick closes it too.
 *
 * In a page's right side (`panelClass` with "press-items", pickInSide.js) the list is one ground from under its opener to
 * the side's end, over the cheats, or over the whole side where that leaves little; a cross at its top closes it.
 *
 * @param {object} opts
 * @param {*} opts.opener what the opener shows (text, nodes or a function of them)
 * @param {() => {id: string, label: string, note?: string, keywords?: string, art?: Node | (() => Node), group?: string,
 *   disabled?: boolean}[]} opts.options `note`: a quiet second line ("Death Bringer"); `art`: a picture before the words
 *   (a Death Note skull), quiet for assistive technology; as a function it's made only for the options shown; `group`:
 *   a heading the option sits under, once for each run of options with the same group; `disabled`: shown, not picked.
 *   `keywords` adds search words without changing the visible label.
 * @param {() => string} [opts.picked] the id picked now, marked in the list
 * @param {(id: string) => *} opts.onPick
 * @param {string} opts.name what is picked, read out by assistive technology ("Character")
 * @param {boolean} [opts.search]
 * @param {number} [opts.limit] how many options a search shows at most
 * @param {*} [opts.disabled]
 * @param {"field"|"row"} [opts.look] "field": a soft filled shape (a character); "row": a row's own title opens it
 * @param {() => string} [opts.label] the pick in words, read out with `name` (when `opener` is nodes)
 * @param {string} [opts.openerClass]
 * @param {string} [opts.panelClass]
 * @param {boolean} [opts.startOpen] the list shows at once, where picking is the first thing to do
 * @param {boolean} [opts.lazy] make the options when the list first opens, where many of them wait on one page
 * @param {string} [opts.placeholder] the search field's own words
 * @param {() => string} [opts.none] what it says without options (they are still read, or couldn't be)
 * @param {() => void} [opts.onLeave] what its cross and Escape do instead of closing it, where the list is all there is
 * @returns {{ opener: HTMLElement, panel: HTMLElement, list: HTMLElement, isOpen: () => boolean, close: () => void,
 *   show: () => void }}
 */
export const PickInPlace = ({
    opener: openerContent,
    options,
    picked = () => "",
    onPick,
    name,
    search = false,
    limit = 60,
    disabled = false,
    look = "field",
    label = null,
    openerClass = "",
    panelClass = "",
    startOpen = false,
    lazy = false,
    placeholder = "Search",
    none = () => "",
    onLeave = null,
}) => {
    const open = van.state(startOpen);
    const opened = van.state(startOpen || !lazy);
    const query = van.state("");
    const words = () => query.val.trim().toLowerCase();
    // Names that start with the typed words come first, then names with a word that does. Under headings the list's
    // own order stays.
    const rank = ({ label: name }) => {
        const text = name.toLowerCase();
        return text.startsWith(words()) ? 0 : text.includes(` ${words()}`) ? 1 : 2;
    };
    const shown = () => {
        const all = options();
        // Include the quiet line and any extra search words, such as a cheat's description.
        const matching = words()
            ? all.filter((option) =>
                  `${option.label} ${option.note ?? ""} ${option.group ?? ""} ${option.keywords ?? ""}`
                      .toLowerCase()
                      .includes(words())
              )
            : all;
        if (words() && !all.some((option) => option.group)) matching.sort((a, b) => rank(a) - rank(b));
        return matching.slice(0, search ? limit : matching.length);
    };
    let openerNode = null;
    // When a press opened or closed it: one that starts open came with a press, too.
    let changedAt = startOpen ? performance.now() : -Infinity;
    const isSecond = (e) => e?.detail > 0 && isSecondPress(e, changedAt); // of a double press: it does nothing
    const close = (backToOpener = false) => {
        open.val = false;
        query.val = "";
        side?.release();
        if (!backToOpener) return;
        openerNode?.focus?.({ preventScroll: true });
        // One that steps aside for its list takes the keys once it shows again.
        requestAnimationFrame(() => {
            const at = document.activeElement;
            if (at === document.body || panel.contains(at)) openerNode?.focus?.({ preventScroll: true });
        });
    };
    // What onPick returns (a save's promise) comes back from the click, for tests; the browser ignores it.
    const pick = (id, e = null) => {
        // The list can come up under the pointer, and what lies under it comes back under it.
        if (isSecond(e)) return undefined;
        if (e) side?.letGo(e);
        close(true);
        return onPick(id);
    };
    const leave = () => {
        if (!onLeave) return close(true);
        side?.release(); // what it covered can take the focus again
        return onLeave();
    };
    const field = search
        ? input({
              type: "text",
              class: "pick-in-place__search",
              placeholder,
              "aria-label": `Search ${name.toLowerCase()}`,
              value: query,
              oninput: (e) => (query.val = e.target.value),
              // Enter picks the first match; the keys stay in the list, not the row around it.
              onkeydown: (e) => {
                  if (e.key !== "Enter" || e.isComposing || e.keyCode === 229) return; // 229: picking a letter
                  e.preventDefault();
                  e.stopPropagation();
                  // Nor the key that opened it, still down, nor one before anything is typed.
                  if (e.repeat || !words()) return;
                  const first = shown().find((option) => !option.disabled);
                  return first ? pick(first.id) : undefined;
              },
          })
        : null;
    const list = div({ class: "pick-in-place__list", role: "listbox", "aria-label": name }, () => {
        if (!opened.val) return div();
        // Once per draw: `options` can be long (Home's Pin a cheat lists every command).
        const options = shown();
        return div(
            { class: "pick-in-place__options" },
            ...options.flatMap((option, index) => [
                option.group && option.group !== options[index - 1]?.group
                    ? div({ class: "pick-in-place__group", role: "presentation" }, option.group)
                    : null,
                button(
                    {
                        type: "button",
                        role: "option",
                        "data-id": option.id,
                        "data-label": option.label, // its name without its picture's and its note's words, for History
                        class: () => joinClasses("pick-in-place__option", picked() === option.id && "is-picked"),
                        disabled: Boolean(option.disabled),
                        "aria-selected": () => String(picked() === option.id),
                        onclick: (e) => pick(option.id, e),
                    },
                    option.art ?? null,
                    option.note
                        ? span(
                              { class: "pick-in-place__option-text" },
                              span({ class: "pick-in-place__option-label" }, option.label),
                              span({ class: "pick-in-place__option-note" }, option.note)
                          )
                        : option.label
                ),
            ]),
            options.length ? null : p({ class: "pick-in-place__none" }, (!words() && none()) || "Nothing matches.")
        );
    });
    // Up and Down move between the search field and the options; Escape closes and goes back to the opener.
    const onkeydown = (e) => {
        if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            return leave();
        }
        ignoreHeldKey(e);
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return undefined;
        const stops = [field, ...list.querySelectorAll(".pick-in-place__option:not(:disabled)")].filter(Boolean);
        const at = stops.indexOf(document.activeElement);
        const now = field && at === 0 && e.key === "ArrowDown" && !words() && list.querySelector(".is-picked");
        const next = now || stops[Math.max(0, Math.min(stops.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)))];
        if (!next) return undefined;
        e.preventDefault();
        if (side) side.goTo(next);
        else next.focus?.();
        return undefined;
    };
    const panel = div(
        { class: joinClasses("pick-in-place", panelClass), hidden: () => !open.val, onkeydown },
        div(
            { class: "pick-in-place__head" },
            field ?? span({ class: "pick-in-place__name" }, name),
            button(
                {
                    type: "button",
                    class: "pick-in-place__close",
                    "aria-label": "Close the list",
                    onclick: (e) => (isSecond(e) ? undefined : (side?.letGo(e), leave())),
                },
                Icons.Close()
            )
        ),
        list
    );
    const side = /\bpress-items\b/.test(panelClass)
        ? inSide({ opener: () => openerNode, panel, list, open, close, startOpen, query })
        : null;
    openerNode = button(
        {
            type: "button",
            class: joinClasses(look === "row" ? "row-opener" : "pick-in-place__opener", openerClass),
            "aria-expanded": () => String(open.val),
            "aria-label": () => `${name}: ${label ? label() : (resolveValue(openerContent) ?? "")}`,
            disabled,
            onclick: (e) => {
                if (isSecond(e)) return undefined;
                changedAt = e?.timeStamp ?? -Infinity;
                open.val = !open.val;
                if (!open.val) return close();
                opened.val = true;
                // The list takes focus where the player types or picks next.
                requestAnimationFrame(() =>
                    (
                        (canType() ? field : null) ??
                        list.querySelector(".is-picked") ??
                        list.querySelector(".pick-in-place__option") ??
                        field
                    )?.focus?.({
                        preventScroll: true,
                    })
                );
                return undefined;
            },
        },
        look === "row" ? openerContent : span({ class: "pick-in-place__value" }, openerContent)
    );
    /** For a page that brings its list back itself ("Another item"). */
    const show = () => {
        changedAt = performance.now();
        open.val = opened.val = true;
    };
    return { opener: openerNode, panel, list, isOpen: () => open.val, close: () => close(), show };
};

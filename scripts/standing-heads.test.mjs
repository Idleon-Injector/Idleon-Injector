/**
 * What stays at the top of a scrolled list (standingHeads.js): the column names of the table that is under it, and in a
 * box that scrolls a panel with its list the list's tabs over them. Nothing else may move when one starts to stand.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const watched = [];
globalThis.ResizeObserver = class {
    observe(node) {
        if (!watched.includes(node)) watched.push(node);
    }
};
globalThis.getComputedStyle = ({ padding = 0 }) => ({ paddingTop: `${padding}px` });
const { standHeads, restHeads } = await import("../src/ui/components/standingHeads.js");

/** A page's boxes as a browser lays them out: one under the other, and what stands takes no room among them. */
class Box {
    constructor(kind, height, ...children) {
        Object.assign(this, { kind, own: height, children, parentElement: null, attrs: new Set(), vars: {} });
        for (const child of children) child.parentElement = this;
        this.style = {
            getPropertyValue: (name) => this.vars[name] ?? "",
            setProperty: (name, value) => (this.vars[name] = value),
        };
    }
    get stands() {
        return this.attrs.has("data-stands");
    }
    get flow() {
        return this.stands ? 0 : this.offsetHeight;
    }
    get offsetHeight() {
        return this.own + this.children.reduce((sum, child) => sum + child.flow, 0);
    }
    get nextElementSibling() {
        const { children } = this.parentElement;
        return children[children.indexOf(this) + 1] ?? null;
    }
    get root() {
        return this.parentElement?.root ?? this;
    }
    get top() {
        const { root } = this;
        if (root === this) return 100;
        if (this.stands) return parseFloat(this.vars["--stands-top"]);
        const before = this.parentElement.children;
        const start = this.parentElement === root ? 100 + parseFloat(root.vars["--stand"] ?? 0) - root.scrollTop : 0;
        const from = this.parentElement === root ? start : this.parentElement.top;
        return before.slice(0, before.indexOf(this)).reduce((sum, child) => sum + child.flow, from);
    }
    getClientRects() {
        return this.hidden ? [] : [1];
    }
    getBoundingClientRect() {
        const height = this === this.root ? 400 : this.offsetHeight;
        return { top: this.top, bottom: this.top + height, width: 600, height };
    }
    all() {
        return this.children.flatMap((child) => [child, ...child.all()]);
    }
    contains(node) {
        return node === this || this.all().includes(node);
    }
    compareDocumentPosition(node) {
        const all = this.root.all();
        return all.indexOf(node) > all.indexOf(this) ? 4 : 2;
    }
    matches(selector) {
        return selector.split(", ").includes(this.kind);
    }
    closest(selector) {
        return this.matches(selector) ? this : (this.parentElement?.closest(selector) ?? null);
    }
    querySelectorAll(selector) {
        return this.all().filter((box) => box.kind === selector || (selector === "[data-stands]" && box.stands));
    }
    setAttribute(name) {
        this.attrs.add(name);
    }
    removeAttribute(name) {
        this.attrs.delete(name);
    }
    toggleAttribute(name, on) {
        this.attrs[on ? "add" : "delete"](name);
    }
}
const ROWS = ".tabbed-list__body";
const NAMES = ".account-row--head";
const names = () => new Box(NAMES, 36);
const rows = (count) => Array.from({ length: count }, () => new Box("row", 50));
const scroller = (kind, ...children) =>
    Object.assign(new Box(kind, 0, ...children), {
        scrollTop: 0,
        offsetParent: { clientTop: 0, getBoundingClientRect: () => ({ top: 0 }) },
    });
const scrollTo = (box, at) => {
    box.scrollTop = at;
    standHeads(box);
};
const standing = (box) => box.querySelectorAll("[data-stands]");

test("a table's names stand once their own place is past the top, and no row moves", () => {
    const head = names();
    const list = rows(20);
    const setting = new Box("row", 60);
    const box = scroller(ROWS, setting, new Box("section", 0, head, ...list));
    const place = list[5].top;
    for (const at of [0, 30, 59, 60, 61, 200, 59, 600, 0]) {
        scrollTo(box, at);
        assert.deepEqual(standing(box), at >= 60 ? [head] : [], `at ${at}`);
        assert.equal(list[5].top, place - at, `a row's place at ${at}`);
        assert.equal(box.attrs.has("data-scrolled"), at > 0);
    }
    scrollTo(box, 200);
    assert.equal(head.top, 100, "at the box's top edge");
    assert.equal(box.vars["--stand"], "36px", "the rows end under it");
    assert.equal(head.vars["--stands-width"], "600px", "as wide as the rows");
    assert.equal(box.vars["--stand-clear"], "52px", "and the keyboard's row stops under it");
});

test("each table's own names stand over it, from above and from below", () => {
    const [first, second] = [names(), names()];
    const title = new Box("title", 40);
    const box = scroller(
        ROWS,
        new Box("section", 0, first, ...rows(4)),
        new Box("section", 0, title, second, ...rows(8))
    );
    // The first table ends at 236, the second's names lie at 276.
    const expected = [
        [20, [first]],
        [100, [first]],
        [190, [first]],
        [200, []],
        [240, []],
        [276, [second]],
        [400, [second]],
    ];
    for (const [at, nodes] of [...expected, ...expected.toReversed(), expected[6], expected[0]]) {
        scrollTo(box, at);
        assert.deepEqual(standing(box), nodes, `at ${at}`);
        assert.equal(title.top, 100 + 236 - at + (nodes[0] === second ? 36 : 0));
    }
    scrollTo(box, 192);
    assert.equal(first.vars["--stands-shows"], "0.5", "names leave with their table's last row");
    assert.deepEqual(
        [first, second].map((node) => node.vars["--stops-at"]),
        ["-36px", "-36px"]
    );
    scrollTo(box, 220);
    // One on its way up stops at the top by itself; one that went with its rows goes on.
    assert.deepEqual(
        [first, second].map((node) => node.attrs.has("data-gone")),
        [true, false]
    );
    assert.equal(second.vars["--stops-at"], "0px");
});

test("a panel over a list scrolls away; the list's tabs and names stand, one under the other", () => {
    const head = names();
    const tabs = new Box(".tabbed-list__head", 47);
    const list = rows(20);
    const box = scroller(
        "[data-stack]",
        new Box("list", 0, new Box(".tabbed-list__head", 51), new Box(ROWS, 0, ...rows(3))),
        new Box("list", 0, tabs, new Box(ROWS, 0, head, ...list))
    );
    const place = list[9].top;
    scrollTo(box, 500);
    assert.deepEqual(standing(box), [tabs, head]);
    assert.deepEqual([tabs.top, head.top], [100, 147]);
    scrollTo(box, 0);
    assert.deepEqual(
        [tabs, head].map((node) => node.vars["--stops-at"]),
        ["0px", "47px"],
        "names stop under the tabs"
    );
    scrollTo(box, 500);
    assert.equal(list[9].top, place - 500);
    // Another tab opens: its list is measured where it lies.
    restHeads(box);
    assert.deepEqual(standing(box), []);
    assert.equal(tabs.top, 100 + 201 - 500);
});

test("a list over a list: whatever stood before, the same heads stand", () => {
    const [settings, tabs] = [new Box(".tabbed-list__head", 51), new Box(".tabbed-list__head", 47)];
    const head = names();
    const list = new Box(ROWS, 0, head, ...rows(20));
    const box = scroller(
        "[data-stack]",
        new Box("list", 0, settings, new Box(ROWS, 0, ...rows(3))),
        new Box("list", 0, tabs, list)
    );
    Object.assign(list, { scrollTop: 0, offsetParent: box.offsetParent });
    // The second list starts at 201, its names pass its tabs there too.
    for (const at of [100, 190, 201, 206, 221, 236, 260, 400, 236, 221, 206, 201, 190, 100]) {
        scrollTo(box, at);
        const expected = at >= 201 ? [tabs, head] : at === 100 ? [settings] : [];
        assert.deepEqual(standing(box), expected, `at ${at}`);
        // The page is laid out again (a class changed somewhere): each list first, then the box around them.
        standHeads(list);
        assert.deepEqual(standing(box), expected, `the list inside leaves them at ${at}`);
        standHeads(box);
        assert.deepEqual(standing(box), expected, `the same again at ${at}`);
    }
});

test("names on their way up stop at the top, not under the list's own padding", () => {
    const head = names();
    const box = Object.assign(scroller(ROWS, head, ...rows(20)), { padding: 10 });
    standHeads(box);
    assert.equal(head.vars["--stops-at"], "-10px");
});

test("in a narrow window the box around two lists scrolls past, and what stands in a list stays", () => {
    const head = names();
    const list = new Box(ROWS, 0, head, ...rows(9));
    const box = scroller(".account-list", new Box("list", 0, list));
    head.setAttribute("data-stands");
    scrollTo(box, 200);
    assert.deepEqual(standing(box), [head]);
    assert.equal(box.vars["--stand"], "0px");
    assert.equal(box.attrs.has("data-scrolled"), true);
});

test("a pane without a box of its own still has its table's names stand", () => {
    const head = names();
    const pane = new Box("pane", 0, head, ...rows(20));
    pane.getClientRects = () => [];
    pane.getBoundingClientRect = () => ({ top: 0, bottom: 0, width: 0, height: 0 });
    const box = scroller(ROWS, pane);
    box.getBoundingClientRect = () => ({ top: 100, bottom: 500, width: 600, height: 400 });
    scrollTo(box, 100);
    assert.deepEqual(standing(box), [head]);
});

test("names with no row left under them don't stand", () => {
    const list = rows(6);
    const box = scroller(ROWS, new Box("section", 0, names(), ...list), new Box("row", 900));
    for (const row of list) row.hidden = true;
    scrollTo(box, 100);
    assert.deepEqual(standing(box), []);
});

test("the styles place what stands on its list, and don't cut a sheet that opens in one", () => {
    const css = readFileSync(new URL("../src/ui/styles/tabbed-list.css", import.meta.url), "utf8");
    const rule = (selector) => css.slice(css.indexOf(`\n${selector} {`)).split("}")[0];
    // On the page instead, the names stay behind when the page scrolls the list along (a narrow window).
    assert.match(rule(".tabbed-list"), /position: relative/);
    assert.match(rule("[data-stack] .tabbed-list"), /position: static/);
    assert.match(rule("[data-sheet] .tabbed-list__body[data-scrolled]"), /-webkit-mask: none/);
});

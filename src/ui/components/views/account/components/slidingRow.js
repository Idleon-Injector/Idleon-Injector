/**
 * A row that slides where it is wider than its page (a page's tabs, PictureRow): the classes `is-cut-start` and
 * `is-cut-end` say which edge cuts something off (tabbed-list.css and picture-row.css fade it), and the open one is
 * brought into sight: at once when the row first shows or gets another width, and with `reveal(true)` when another opens.
 *
 * @param {HTMLElement} row what scrolls
 * @param {() => HTMLElement | undefined} openOne
 * @param {{ still?: boolean }} [opts] `still`: one that is in sight stays where it is; without it, it comes to the middle
 * @returns {(glide: boolean) => void} reveal
 */
export const slidingRow = (row, openOne, { still = false } = {}) => {
    const markCuts = () => {
        const slides = row.scrollWidth > row.clientWidth + 2;
        row.classList.toggle("is-cut-start", slides && row.scrollLeft > 2);
        row.classList.toggle("is-cut-end", slides && row.scrollLeft + row.clientWidth < row.scrollWidth - 2);
    };
    // In sight is clear of the fades, too.
    const FADE = 44;
    const inSight = (one) =>
        (one.offsetLeft >= row.scrollLeft + FADE || row.scrollLeft <= 2) &&
        one.offsetLeft >= row.scrollLeft &&
        (one.offsetLeft + one.offsetWidth <= row.scrollLeft + row.clientWidth - FADE ||
            row.scrollLeft + row.clientWidth >= row.scrollWidth - 2) &&
        one.offsetLeft + one.offsetWidth <= row.scrollLeft + row.clientWidth;
    const reveal = (glide) => {
        const one = openOne();
        if (!one || !one.offsetWidth) return; // not laid out (a hidden page): its first size brings it in
        if (still && inSight(one)) return;
        const left = one.offsetLeft - (row.clientWidth - one.offsetWidth) / 2;
        const glides = glide && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        row.scrollTo({ left: Math.max(0, left), behavior: glides ? "smooth" : "auto" });
    };
    row.addEventListener("scroll", markCuts, { passive: true });
    // The row and each thing in it: a label can change its width (a count while searching).
    let width = 0;
    const resized = new ResizeObserver(() => {
        markCuts();
        if (!row.offsetWidth || row.offsetWidth === width) return;
        width = row.offsetWidth;
        reveal(false);
    });
    [row, ...row.childNodes].forEach((node) => resized.observe(node));
    return reveal;
};

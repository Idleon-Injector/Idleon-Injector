/**
 * In-game buttons drawn like the game's own: the UI box image stretched to size with its 3px border kept crisp, and a
 * label centred on it. Sushi's buttons (hooks/sushiButton.js) draw the same way at their own size.
 */

import { behavior, events } from "../core/globals.js";

/**
 * A button bitmap showing `label`, `width` × `height` game pixels, in `font` whose capitals are `capHeight` tall:
 * for a draw event's graphics (g.drawImage), so it is drawn over what the event draws.
 */
export function buttonBitmap(label, { width, height, font = 472, capHeight = 12 }) {
    const face = behavior.getFont(font);
    const bitmap = behavior.newImage(width, height);
    const scale = bitmap.width / width;
    const text = face.getTextWidth(label) / scale;
    const background = behavior.getExternalImage("UIboxbg.png");
    for (const [sx, sw, dx, dw] of [
        [0, 3, 0, 3],
        [3, background.width - 6, 3, width - 6],
        [background.width - 3, 3, width - 3, 3],
    ]) {
        for (const [sy, sh, dy, dh] of [
            [0, 3, 0, 3],
            [3, background.height - 6, 3, height - 6],
            [background.height - 3, 3, height - 3, 3],
        ]) {
            // The native image API scales crop coordinates; the source bitmap uses raw pixels.
            const part = behavior.getSubImage(background, sx / scale, sy / scale, sw / scale, sh / scale);
            const resized = behavior.resizeImage(part, (dw * scale) / part.width, (dh * scale) / part.height, false);
            behavior.drawImageOnImage(resized, bitmap, dx, dy, 10);
            resized.dispose();
            part.dispose();
        }
    }
    behavior.drawTextOnImage(bitmap, label, (width - text) / 2, (height - capHeight) / 2, face);
    return bitmap;
}

/**
 * The same button as an image instance, ready for behavior.attachImageToActor.
 */
export function buttonImage(label, size) {
    const bitmap = buttonBitmap(label, size);
    const { width, height } = size;
    const image = events(124)._customBlock_imginstACTOR(bitmap);
    image.set_scaleX((image.get_scaleX() * width) / bitmap.width);
    image.set_scaleY((image.get_scaleY() * height) / bitmap.height);
    return image;
}

/** Whether the mouse is over the box at (x, y), `width` × `height` game pixels. */
export const hovered = (x, y, width, height) =>
    events(189)._customBlock_IsXYmouseWithinBounds(x, x + width, y, y + height) === 1;

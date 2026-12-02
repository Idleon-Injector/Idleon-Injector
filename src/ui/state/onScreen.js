/**
 * Whether the menu is in front of the player, for pages that read the game by themselves while they're open.
 *
 * In the game the menu is a frame the game page only hides when it's closed (visibility, src/cheats/ui/overlay.js), so
 * `document.hidden` stays false and a page left open kept reading the game every few seconds behind it. The menu knows
 * when it's closed there (its own Close asks the game page to slide it away) and gets focus each time it's opened.
 */
let closedInGame = false;

/** The in-game menu was closed (true) or opened again (false). */
export const setClosedInGame = (closed) => (closedInGame = closed);

/** True while the menu's window or tab is shown and, in the game, the menu is down. */
export const onScreen = () => !document.hidden && !closedInGame;

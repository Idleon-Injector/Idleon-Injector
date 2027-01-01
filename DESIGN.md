# Design direction

The look of the WebUI, agreed with Lumi. "The 3.1 look" below is the newest layer (decided 2026-12-22 on a clickable
preview): where an older section says box, edge, pill, tray ground or Fira Sans, it wins. The sections after it say how
each kind of page is built, and still stand.

## What it should feel like

Very simple, but refined, and never cheap. Cheap means glow, gradients, heavy fills and borders, mixed icon styles, and
shouting text. Lumify's buttons are the nearest reference, made quieter.

## The 3.1 look (decided 2026-12-22)

A black page with almost nothing drawn on it: words, numbers and the game's own pictures. What can be pressed shows itself
when the pointer or the keyboard is on its row.

- **No boxes.** A list, a panel, a tray and a table's head have no ground, edge or line of their own; room and type part
  them. Only what floats over the page (a pick's list, the search's results, a dialog, the hover label) is a surface:
  `--c-panel`, solid.
- **Quiet until touched.** At rest a row is its name and its value. Max, Reset, − and + come up on hover or keyboard focus
  in room that is always kept, so nothing moves. The row under the pointer gets a faint fill.
- **On a touch screen** there is no hover: a tap on the number gives its field a − and +, and the other buttons wait
  behind the row's "…" (`RowMore`), on a second line. While the field is open its + stands over the "…". A row of
  a list with no other buttons has no "…".
- **Tabs are words.** The open one is white, the others muted; on a page wider than its tabs they scroll sideways and fade
  out at the end.
- **The game's pictures are the signs.** A world is its own portal, Account the white figure, Classes the blue talent
  books, a page its system's picture (`services/pagePictures.js`: which one, its light, its crop). They stand before the
  name in the sidebar (28 px) and before the page's title (52 px). They come from the running game, are cut and rimmed once
  in idle time and kept for the session; until one is there, or without a game, the system's line drawing stands in the
  same box. No game picture is ever in the repo.
- **What lies behind the top of a page** (`PageLight.js`): on World 1 to 7 the world's own landscape, darkened behind the
  title and brighter to the right, gone where the list starts; elsewhere a weak light in the colour of the page's picture.
  Both only at the top, never behind the list. Small words over a landscape are a shade lighter so they keep 4.5:1.
- **A weak light, never a glow:** no coloured edges, no shadows on what lies in the page.
- **Normal letters.** No capitals, no wide spacing, no code font except for a cheat's command and a setting's key. What a
  cheat does stands under its name; its command stands in its details (Cheat words, below).
- **Colour means something:** lavender for on and where you are, red and amber for real failures and warnings, a name's own
  colour (a tier, a liquid). Waiting, connecting and "not there yet" are grey.

## The console (decided 2026-12-22)

The window the injector starts in, in the same black and greys as the menu (`src/modules/cli/board.js`).

- **All black** `#0b0b0c`, with one grey block `#111113` along the top, edge to edge. No other colour field, no light, no
  dots, no capitals, no times.
- **Three groups in the block:** the injector with its version over Steam (or Browser), Game, Cheats and Menu; "Cheats on"
  with the count and the commands; "Automations" with the count and the names the menu shows, split as Home splits
  them. Both lists follow every change, wherever it was made. What doesn't fit is counted in the last place: "9 more".
- **One word per part.** Waiting is dim, Starting, Connecting, Loading and Opening are muted, and Started, Connected,
  Loaded and the address are white and bold. A menu turned off says Off, in the muted grey.
- **Trouble is said twice:** a short word in its part's row, amber for a warning and red for a failure, and one line under
  the block with the rest. A newer version gets a row of its own under the menu's.
- **Lavender** only for the address and the `›` of the line being typed. The picked suggestion is a `#1e1e21` row with its
  command white and bold.
- **Small windows:** under 100 columns the automations go under the cheats, or away when the window is lower than 30 rows;
  under 20 rows the block loses its empty rows. A name or description ends after a whole word, with "…".
- **The first start** asks its two questions under the block: where the player plays (Steam first where the game is found,
  then Browser; the picked one is a `#1e1e21` row) and whether the menu shows in the game (Y or N).
- **The stop screen** keeps the block without the lists: what happened, what to do, Enter and Esc, and the log file at the
  bottom.

## Page standards

Every page follows these, the same way. `test`: `npm test` renders every page on the shared look on the fake game and
checks it (`scripts/page-standards/`). `shots`: `npm run page-shots` measures it at 1440 and 400 px and in
the Steam game's first window (960 x 572, what most players see), at rest and with
every row's controls showing, and fails the run on a break (`scripts/page-shots/layout.mjs`). `review`: a person checks.
A world joins the checks when its pages move to the shared pieces (`ON_STANDARDS` in `checks.mjs`); a break that needs
more than a small fix goes on `KNOWN_BREAKS` there with its issue, and that list only shrinks.

- **Max:** every line whose value has a cap ("2 / 15") has a Max button, and only those; a line without a cap in the
  same list keeps Max's room empty (`field-columns`), so the fields line up. The shared rows do both. A table's line
  (several values under column names: Statues, Pay 2 Win's cauldrons) has no Max of its own,
  even where a value is capped: the tray's Max all and Set all cover tables. _test, shots_
- **Bulk tools:** Max all and tools that only raise run on one press, and Max all also lowers a value above the max. A
  tool that lowers or takes away asks first, in the tray or in place, never in a popup. _test (takers ask, Max all
  doesn't); each page's tests (lowering)_
- **Set all:** every list with a line without a max has Set all in its tray (`SetAllTool`, the one tool all pages
  use); a list where every line has a max keeps only Max all. The typed number goes to every line. When some line's
  max is lower, the tray asks first, "Stop at max" or "Go past"; when the number would lower a line, it asks first
  too, and one question covers both. Where the game can't go past a max (a vial over 13 breaks its window), "Go past" isn't
  offered. Otherwise it runs on one press and every line shows the number after; an empty
  field is refused, never written as 0, and a number one line can't hold stops it before anything is written. A
  table's column counts as lines too: a column without a max needs Set all, a capped one counts as capped lines. A page of unrelated single numbers (Emperor) isn't a list, so it has
  no Set all. A table's Set all sets its Level column (a pet's DNA), never the quiet progress columns (EXP, Charge,
  Amount). A table whose columns are equal (Cooking's Speed, Fire, Luck; a boat's Loot Value, Speed; a trap's Amount, EXP,
  Rare) has a small pick of them before the field, the same height, and the number goes into the picked column only
  (Lumi, #245). _test_
- **All to:** every list whose lines each have their own pick (a step picker: a pet's Off | Normal | Pets+, a
  bubble's Materials | Particles) has one All to tool in its tray with the same steps (`AllToTool`), acting on the
  lines the top bar's search shows. Picks with an order ask first when a press would lower a line; picks without one
  run on one press. A pick out of a long list (an item, a skin, a player) isn't one. _test_
- **Automation:** every automation page is its own page in the Automation section (`world: "automation"`), never a tab
  and never on a system's own page; the system's page links to it beside its title (`automation` on the header). _test_
- **Tabs:** only for a system's own game screens and groups; a tab never holds tabs, its parts are headed groups.
  _test (tabs in a tab), review (which screens)_
- **Row switches:** a setting that switches per line (Omni Jade, Organic) is a button or switch on that line, never a
  tab or page of its own. _test (a tab that lists another tab's lines again, a switch each)_
- **Names:** the game's names in normal case ("Thicc Skin", never THICC*SKIN), and so are titles, tabs, headings and
  buttons; the name first and big, its bonus smaller under it. \_test (capitals), review (name first)*
- **Title:** a page's title is its sidebar name, with its system's icon. _test_
- **Search:** old page names stay as search words; the tabs a page declares (`tabs` in `definePage`) are its real tabs;
  a limited gem shop buy sits in a quiet "Gem shop" group on its system's page, found by "gem shop", "limited" and
  "fomo". _test (tabs, gem shop words), review (old names)_
- **Fields:** a value is typed into the shared field (`NumberInput`, through the shared rows), never one drawn by
  hand, so its cap, Max, − / + and saving come with it; also in what a row or a cog opens. _test (each opener pressed)_
- **Picks:** a pick out of a list opens in place (`PickInPlace`), never a dropdown; also in what a row or a cog
  opens. _test (each opener pressed)_ The region, character, world or cavern a whole page shows is a row of pictures
  instead (`PictureRow`).
- **Layout:** down a list the fields, switches, a table's columns and opening rows' arrows each line up; − / + sit
  inside their field and a field inside its column; nothing lies over a control or a name; nothing moves when a row's
  controls show; nothing scrolls sideways at 400 px. With the longest number typed and every kind of card, picker and
  "…" opened (`boxes.mjs`): no two controls or words lie over each other, no number or word is cut, no field is empty
  or under 11 px, every opener opens, and the switches and buttons of a list stand on one straight line, never right
  after a name. No page or part throws and no tab goes unmeasured; the pages the fake game has no data for are named in
  `report.mjs` (`NO_DATA`). _shots; a PR fails its summary check on a break on a page it touches, on any page when it
  changes a shared piece, and the summary comment names each one_
- **Saving:** on Enter or on leaving the field, said by the row's `SaveState`; no Set or Save buttons. _test_
- **Feedback:** no toasts and no `confirm()` popup; no "Coming soon"; no hover popup explains a row's button; no
  outline or ring left after a click (`:focus-visible` only). _test, no-toasts test_
- **Words:** plain and short, the way Lumify says it ("Couldn't save. Try again."). _review_

## Buttons

Three kinds, set in Geist 550, corners 11 px, no edge:

| Kind   | At rest                  | On hover                           |
| ------ | ------------------------ | ---------------------------------- |
| Main   | dark words on the accent | a lighter lavender                 |
| Quiet  | light words on `--c-btn` | `--c-btn-hover`                    |
| Danger | the same as quiet        | soft red words on a faint red wash |

Which kind a button is:

- **Main is rare.** An area has at most one main button, its main action: Enable Auto Play, First scan (Next scan once a
  scan has run), the Accept of a dialog. Most pages have none.
- **Quiet is every other action,** row buttons and bulk ones alike: Max, Max all, Register, Refresh, Undo, Undo all.
- **Danger is anything that removes or lowers:** Reset, Zero, Clear, Remove, Disable, Lock, Unequip. A button that
  switches between two actions (Enable / Disable) takes the kind of the action it shows.
- **A list's tools** (Max all, Set all, All to) are plain words over the list, with the quiet fill only when pointed at.
- **The − / + beside a value field** are quiet buttons holding the minus and plus icons, inside the field.
- **Labels are in normal case,** like "Max all omega". Proper names keep theirs (Auto Play, Pets+).
- **A quiet toggle that is on** (Watching, Saved) keeps its hover fill.
- **"Click again"** (a risky press asking to be sure) lies over the button in the same shape, in the colours its kind has
  on hover, and its wash drains away. The second press of a double one is no answer. A list with tabs asks over the
  list instead (Lists with tabs, below).
- Tabs, navigation, on/off switches and tiles aren't action buttons. An on/off state is a switch (see Page layout).
- **Icon-only buttons** stay bare until pointed at. **Disabled** ones fade, `cursor: not-allowed`.
- **Focus:** a 2 px accent outline, 2 px out, on keyboard focus only (`:focus-visible`). **Press:** `scale(0.95)`.

In the code the kinds are `.btn-main`, `.btn-quiet` and `.btn-danger`, with `.btn-sm` and `.btn-icon`, in
`src/ui/styles/_buttons.css`; an `ActionButton`'s `variant` is `main`, `quiet` or `danger`. Icons are in
`src/ui/assets/icons.js`.

## Colour and type

- **Ground:** the page, the sidebar and everything on them `#0b0b0c`; what floats over it `#17171a`. Every other surface
  is white at a few percent over that (a field 7%, a button 7%, a row pointed at 5.5%, where you are 9%), so it works on
  the page, on a light and on a landscape alike.
- **Text:** main `#f2f2f4`, row names `#cbcbd1`, muted `#9a9aa3`, faint `#888891` (indices, a field's cap), the sidebar's
  words `#b4b4bc`. Each meets WCAG AA on every surface it sits on (`scripts/text-contrast.test.mjs`).
- **Accent:** lavender `#b9afff`, for where you are, what is on and the focus ring; a switch that is on is `#8b7ff5`.
- **Trouble:** failed `#ff8a80` (soft text `#ff9d94`), warning `#ffc24d`. Saved is a quiet tick in the muted colour.
- **Type:** Geist (variable, in `src/ui/assets/fonts/geist`, SIL Open Font License) for everything; JetBrains Mono for a
  cheat's command and a setting's key. Sizes and weights are tokens (`--size-title`, `--size-heading`, `--size-value`,
  `--size-body`): a page's title large and tight, a group's name a step over the rows, a row's name 15 px, what stands
  under it 13 px, a value a step larger in same-width digits.
- **Motion:** a row, tile or entry eases into its hover (180ms); a page fades in when opened, with no slide; both stop
  for a player who asks for less motion.
- **No decorative tints** behind tiers, cauldrons or values; the tier keeps only its word's colour.

Write colours as tokens from `src/ui/styles/_variables.css`, in hex or `rgba()`, one set that the WebUI and the game
share. The Steam client runs Chromium 87, which has no `oklch()` or `color-mix()`.

## Icons

The icons are original drawings in one language: lines and dots. They follow five rules:

- round ends and joins, no fills except dots, the undo tip and a favourite's star;
- no frames or enclosing shapes, so no circle around the warning mark and no triangle;
- no sharp arrowheads: a direction ends in a soft, rounded tip, and the one chevron bends softly;
- one idea per icon, as few strokes as it takes;
- three weights: marks you act on are 2.4 (check, undo, close, minus, plus, the search handle); outlines are 2.0 (the
  lens, the slider lines and knobs); the warning mark is 2.8.

The WebUI has fifteen icons: the eight below from the concept board, and seven drawn after it in the same rules
(chevron, star, copy, arrow, pin, autostart, key rows). Everywhere else it uses words, or nothing:

- a button that only had an icon has a word now (Edit, Watch, Keys, Refresh, Remove);
- Keys shows only its key rows now, its list as the hover label (Lumi, 2026-12-11, #411: Support took the word);
- an empty or failed list is text only (`EmptyState`), and a failure leads its title with the warning mark;
- the brand marks (the logo, GitHub, Discord) and the game's own marks on two game pages (Crown on Rat King, CardTier
  on Card Search) keep their drawings. Discord's mark comes from simple-icons, at a fixed version.

Each icon is drawn on a 24 × 24 grid and shown at 16 or 20 px. Every icon goes inside this wrapper:

```html
<svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
>
    <!-- the icon's drawing -->
</svg>
```

The drawings:

| Icon      | What it is                                                                                                 | Drawing                                                                                                                                                                                                                                                                                                                                                              |
| --------- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| check     | a soft tick                                                                                                | `<path d="M5.5 12.6 8.7 15.8Q9.7 16.8 10.6 15.7L18.5 7.4" stroke-width="2.4"/>`                                                                                                                                                                                                                                                                                      |
| undo      | one U-bend ending in a rounded tip                                                                         | `<path d="M10 16.5H14a4.5 4.5 0 0 0 0-9H7.6" stroke-width="2.4"/><path d="M3.9 7.5 7.6 5V10Z" fill="currentColor" stroke-width="1.4"/>`                                                                                                                                                                                                                              |
| settings  | two sliders with round knobs                                                                               | `<path d="M4.5 8h2.3M12 8h7.5M4.5 16h7.9M17.6 16h1.9"/><circle cx="9.4" cy="8" r="2.6"/><circle cx="15" cy="16" r="2.6"/>`                                                                                                                                                                                                                                           |
| warning   | a bare bar and dot                                                                                         | `<path d="M12 5.5v8.6" stroke-width="2.8"/><circle cx="12" cy="18.4" r="1.75" fill="currentColor" stroke="none"/>`                                                                                                                                                                                                                                                   |
| search    | a lens with a short handle                                                                                 | `<circle cx="10.6" cy="10.6" r="5.2"/><path d="M14.6 14.6 17.8 17.8" stroke-width="2.4"/>`                                                                                                                                                                                                                                                                           |
| close     | a small X                                                                                                  | `<path d="M8.5 8.5l7 7M15.5 8.5l-7 7" stroke-width="2.4"/>`                                                                                                                                                                                                                                                                                                          |
| minus     | a short stroke                                                                                             | `<path d="M7.5 12h9" stroke-width="2.4"/>`                                                                                                                                                                                                                                                                                                                           |
| plus      | short strokes                                                                                              | `<path d="M12 7.5v9M7.5 12h9" stroke-width="2.4"/>`                                                                                                                                                                                                                                                                                                                  |
| chevron   | one soft bend, for a group that opens and closes; drawn pointing down and rotated for the other directions | `<path d="M7.5 10 10.6 13.1Q12 14.5 13.4 13.1L16.5 10" stroke-width="2.4"/>`                                                                                                                                                                                                                                                                                         |
| star      | the favourite: five soft, rounded points; an outline, filled (`fill: currentColor`) when it is a favourite | `<path d="M12.79 6.31L13.88 8.72Q14.29 9.63 15.29 9.74L17.91 10.04Q19.8 10.25 18.4 11.53L16.45 13.31Q15.71 13.99 15.91 14.97L16.44 17.56Q16.82 19.42 15.17 18.48L12.87 17.18Q12 16.68 11.13 17.18L8.83 18.48Q7.18 19.42 7.56 17.56L8.09 14.97Q8.29 13.99 7.55 13.31L5.6 11.53Q4.2 10.25 6.09 10.04L8.71 9.74Q9.71 9.63 10.12 8.72L11.21 6.31Q12 4.58 12.79 6.31Z"/>` |
| copy      | a sheet over the corner of another                                                                         | `<rect x="9.5" y="9.5" width="9" height="9" rx="2.2"/><path d="M6 14.5V8a2 2 0 0 1 2-2h6.5"/>`                                                                                                                                                                                                                                                                       |
| arrow     | goes to another place (a system's page to its automation page)                                             | `<path d="M7 12h10M13 8l4 4-4 4" stroke-width="2.2"/>`                                                                                                                                                                                                                                                                                                               |
| pin       | a push pin: a cap, a soft body and the needle; the body fills when the cheat is pinned                     | `<path d="M8.8 4.5h6.4"/><path d="M10.3 4.5h3.4v4.4q0 1.1.8 1.9l1.9 1.9q.9 1-.4 1.1H8q-1.3-.1-.4-1.1l1.9-1.9q.8-.8.8-1.9z"/><path d="M12 13.8v5.7"/>`                                                                                                                                                                                                                |
| autostart | an open ring and the short bar that starts it: the cheat turns on at every start                           | `<path d="M12 4v6.6" stroke-width="2.4"/><path d="M7.2 7a7.2 7.2 0 1 0 9.6 0"/>`                                                                                                                                                                                                                                                                                     |
| key rows  | Keys: four keys over three, staggered, above a short space bar; the warning mark's dot and bar             | `<circle cx="4" cy="6.6" r="1.75"/><circle cx="9.33" cy="6.6" r="1.75"/><circle cx="14.67" cy="6.6" r="1.75"/><circle cx="20" cy="6.6" r="1.75"/><circle cx="6.67" cy="12" r="1.75"/><circle cx="12" cy="12" r="1.75"/><circle cx="17.33" cy="12" r="1.75"/><path d="M7.5 17.6h9" stroke-width="2.8"/>`, the dots `fill="currentColor" stroke="none"`                |

**What a cheat does** (3.1) has eighteen drawings in the systems' thinner line (1.7), one for each meaning, in `icons.js`:
Drop (into a tray), Add (a plus), More (a rising line), Faster (two bends), Sure (a target), No limit (a lying eight), Free
(a price tag), Unlock (an open lock), Again (a loop), Fix (a wrench), Wipe (a bin), Stop (a struck circle), Hide (a struck
eye), and five the menu had: the settings' sliders for a value to set, the controller for minigames, a figure, the skull and the
ticked list. A new cheat takes one of these before it gets a new one.

Rejected, so the design pass doesn't drift back:

- **Stock line icons** (the Lucide style the WebUI has now) were "very loud in what is happening instead of easy to
  digest". For example, a warning triangle with a bar inside, or a toothed gear.
- **An undo with a chevron, or one close to a circle,** reads as refresh or feels sharp. The maintainer turned down all
  four that were drawn that way.
- **The thinner 1.5 weight** was passed over for heavier lines.

- **A sharp star** (thin points meeting in corners) was too rough on the eye; the star is soft and rounded instead.

## Decided after the board

- **Quiet − / +:** chosen (above).
- **Mint saved tick:** not taken. Colours come later, in their own pass.

## The menu

Decided on World 2 (2026-11-22), from two clickable concepts: IdleonToolbox's grouping or the game's. Lumi picked the
game's.

- **Names and grouping follow the game's own menus:** Alchemy with its tabs (Bubbles, Cauldrons, Vials, Sigils), Poppy,
  Orion.
- **Clickers live in one Account entry** with tabs Orion, Poppy and Bubba; their automation is one page in the
  Automation section, with a small inner tab per clicker.
- **Automation is its own section** (#249, Lumi's answers on the issue): a sidebar entry of its own between the game's
  places and the injector's, a separator on each side and no colour of its own, so a player who only wants automation
  never crosses a cheat page. Its sign is a drawn loop (Lumi, #255). Picking it opens its list,
  like a world (Lumi, #255); its Overview comes first, whose line is "Does what you'd do by hand, with your own
  resources." (never "safe"). Then the systems by world (Alchemy, Construction, Cooking, Sneaking, Summoning,
  Sushi Station), then Clickers, Masterclasses and Shops. A system's page whose automation moved there keeps one quiet way
  to it beside its title, "Automation" with an arrow, muted words that get the quiet fill only when pointed at; an automation page never
  links back.
- **A first tab never repeats its entry's name.**
- **Search keeps the old names** (Owl, Kangaroo, Liquid, Pay 2 Win), as extra words on the page that holds them now.
- **Cauldrons is one page of cauldrons** (3.1; it had a tab per cauldron, Lumi, 2026-11-23): the four brewing ones, the
  liquid ones and the draconic count, then Vials and Player, each its picture with its upgrades on the right. With nothing
  pressed: Max all upgrades, and Set all for the liquids' amounts.
- **The search is one list** (Lumi, 2026-12-22, from the clickable concept): it searches everything from any page, and
  its answers hang under the field, as wide as it is, on the menu's one floating surface, the best first with no groups.
  Seven answers, then **Show more**.
- **Every answer reads the same** (Lumi, 2026-12-26: "it feels inconsistent, it should be cleaner"): a picture, its name,
  and under it only where it is, as the sidebar has it, "World 7 › Coral Reef › Coral Kid"; a line of the sidebar itself
  says "Menu". No command, no description, no "matches", no kind of thing. A cheat's setting ends with its cheat, "World 7
  › Menagerie › Menagerie boosts", an Account Options slot with its number. What tells a cheat apart is what it ends with,
  its own switch, field or Run; every other answer has the arrow, a place to go to. A cheat's name leads to its page. No
  two answers read the same. _test (menu-search-order)_
- **The order is how it was found:** its exact name, a name that starts with the words, the words in any order in a name,
  another word for it, its place. Another full name for a thing ("Owl" for Orion) counts like the start of its name. A
  page isn't listed for its other words when what stands on it is. The third line of one name ("Drop Rate %") and the
  fourth item of one command come after the others. What only mentions the words stands last under the small heading
  **In descriptions**, and only with fewer than seven real answers.
- **A typo finds what the right word finds,** under everything found as typed; so do half words, any order, a plural, and
  a missing space or hyphen (`menu/menuSearch.js`; the players' own words are in `menu/playerWords.js`).
  Before a word is typed it lists what the player used last (**Last used**: five at most, the newest first, kept in this
  browser only, without the page that is open), then what players look for most (**Popular**, three at least; alone while
  nothing was used). The foot has the ways to ask: Ask on Discord and Open
  Support. The page behind steps back to a fifth of its light. The picked line (pointer or arrow keys) takes a faint fill
  and its arrow; focus stays in the field, so no ring. Enter goes there, or uses the cheat.
- **The search finds single lines too** (a stamp, a vial, a vault upgrade) by name and by what they give: "Shipinabottle"
  with "World 2 › Alchemy › Vials" under it, or "Drop Rate %" with "World 2 › Alchemy › Vials › Shipinabottle". A page gives its own lines (`lines` in `definePage`), read from the game once
  after the start; the answer opens the page on the line's tab and shows the line.
- **World 1's Stamps, Bribes and Resource Fund** stand under one entry, "Stamps & Bribes" (the Sword Stamp), as a system's
  pages do (`groups` in `menuModel.js`); Resource Fund has the pig. Search and page titles know each by its own name.
- **Where you are in the sidebar** is a faint fill and white words.
- **Home is what runs, big, and what the player keeps close, small** (Lumi, 2026-12-23), top to bottom, in the pages'
  frame; its parts scroll together. No sentence that sums it up, no world buttons: the sidebar has them.
    - **One grid** for all of it: columns of at least 280 px, five on a wide window, one on a phone. Every switch and
      Run button ends on its column's right edge and stands at the same height in each entry, so they make one straight
      line from the first automation to the last pinned cheat. A long name wraps or fades before the switch, never moves
      it.
    - **A save problem** is one quiet line with Fix, which opens Support; without one there is no line. It says what is
      broken ("3 outposts are broken", one alone in Support's words), never what caused it, and looks again each time
      the menu opens. It comes and goes only while the pointer isn't on Home's lists.
    - **No cloud save** for 10 minutes of play is the same line under it, without a button: "No cloud save for 12 min."
      and the reason in grey. It comes and goes only as Home opens.
    - **Automations** that are on, its count beside the title with "start with the game" (their switch is their
      Autostart; "16 on, 15 start with the game" with one that can't, or that
      Pinned's Autostart took out), in the menu's order, which nothing changes: a 75 px
      picture, the name, the switch, and under the name what it last did and when ("Bought Oil Barrel, 20 min ago"). One
      that did nothing yet says what it does, in grey; one that waits says so in the same grey; only one that fails now
      is red ("Problem: …"). The lines follow the game while Home is open, each on its own: the list isn't drawn again.
      The name or the picture opens its page. One switched off keeps its place, greyed, until the player leaves Home.
    - **Cheats** that are on, then **Pinned**, on or off: a 42 px picture, the name, what it does in one line, the
      switch or Run. Each cheat shows once, A to Z by command. Pinned ends with **Pin a cheat**, a search of every cheat
      that opens over the page. The arrow after a name opens its settings, over the page too, so no row moves. A pinned
      row's pin and Autostart show while the row is pointed at, before the switch; on a touch screen its "…" stands
      there. What a press said takes the line under the name. A cheat that is off has its picture greyed, never its
      name. A row that loses its reason to be where it is stays while the pointer is on Home's lists or focus is in its
      own.
    - **Empty** lists say so in one line: "Nothing pinned yet. Pin the cheats you use often.", "No cheat is on." with
      Open Cheats, "No automation is on yet." with Open Automation; without the game, "Not connected to the game." once.
- **A picture is the thing itself, or it isn't there** (Lumi, 2026-12-26, picked from a now and a new picture: "I think
  it's just confusing when I search something and I see a peanut"). A cheat has the game's picture only where that is
  what it is about (Orion for Orion boosts, a jar for jars, a page's own system); the question to ask is whether a player
  who searches the picture's own name would mean this cheat. Every other cheat has a quiet grey line icon that says what
  it does (Icons, below the table). No stamp, quest item or food stands in for a cheat, and several cheats may share a
  picture or an icon: the name tells them apart, in the game's top bar on hover. "Drop Copper Ore" shows the ore. The same
  on Home, in search and in the bar (`menu/cheatPictures.js`). An automation has its page's picture, or its own
  (`menu/automations.js`). Until the game gives a picture, a line icon holds its room. _test (cheat-pictures)_
- **Every cheat row has Autostart and a pin beside its switch** (Lumi, 2026-12-29; a page's cheats panel, the Cheats area,
  Home; its Cheats have no pin): two quiet signs on the name's line, each with its hover label ("Autostart: on at every
  start", "Pin to Home and the game bar"). Their rooms are always kept and they show while the row is pointed at or has
  keyboard focus, so nothing moves; one that is on stays in sight, in lavender. A name too long for the ones in sight
  fades out before them. On a touch screen both wait behind the row's "…", with their words. The pin takes presses in at
  least 36 px each way, up to Autostart's room and the switch's, though its picture is 17. _test (home-lists, autostart)_
    - **Autostart:** the cheat turns on each time the injector starts. It is the config file's startup list. On a touch
      screen a cheat that starts by itself but is off now keeps its Autostart in sight. A cheat with a value starts with
      the one in its field. Dangerous cheats and Update aren't offered it, but old entries can be taken out. The menu
      already checks for updates at startup. The Update pin opens its Run button on Home for a manual check. Beside a page
      both stand on one straight line down the list: a switch, Run and a field under the words all leave them the same
      room. A save that fails says "Couldn't save. Try again." on the row.
    - **The pin** stays, lavender and filled, once pinned (`injectorConfig.pinnedCheats` in the config file, so the in-game
      menu and a browser show the same ones). One that can't be saved goes back and says so on its row. In Home's Pinned,
      where every row has one, it shows only when asked for, before Autostart, which stays right beside the switch.
    - **What a press said** stands after the command on its own line, so the row keeps its height; beside a page, on a
      phone and at a cheat with words it goes under them. On Home it takes the command's place, and the two signs stand on
      the name's line meanwhile.
- **The icon rail** (the folded sidebar and a phone) is the same column of pictures without the words, each name its hover
  label. Nothing is grouped by lines there but Automation. In a low window it has room for few of them: the current
  place stands in their middle, and the one on top is always whole.
- **A small window folds the sidebar by itself** (Lumi, 2026-12-27, for the Steam game's first window, 960 px; it is up to
  1023 px). The fold button opens it again, and what it was pressed to is kept apart from a big window's. Folded, the page's
  title opens the list of its world: the title and the small arrow beside it are one button, "World 3 pages" on hover. The
  list has the world's picture and name on top, every page's picture and name, two columns of them where one is too long,
  and the open page marked. Enter or Arrow down opens it on that page, the arrows move, Escape goes back to the arrow.
  _test (small-window)_
- **The sidebar's foot** (Lumi, 2026-12-22): Discord and GitHub by name, like entries, and the fold button (a sidebar
  drawing) at the end of GitHub's line. Support is an entry of the list, under History. The version stands under the
  name at the top. A line over the foot says what is wrong ("Not connected to the game", "Hook failed"), in the
  rail as a dot, and is not there when nothing is. A broken save is never said there, but on Home and Support (Lumi,
  2026-12-22). The keys are on the Support page.
- **Support** (#411) is a page in the normal frame: "Something broke? lumbot can look at it." and three numbered steps
  (Copy report, the page's one main button; Open Discord to #ask-lumbot; paste in your lumbot thread). The report is
  folded away under one small "See what's in it" line, closed by default, because shown in full it scares a new player.
  Copy report builds a fresh report on each press; it greys while it builds, reads "✓ Copied" in place, and a failed
  copy says "Couldn't copy. Try again." beside it. The menu's keys stand beside the steps from 1280 px, under them in a
  smaller window.
- **Hover labels** only where there are no words: the icon rail's pictures, an icon-only button, and a question or refusal said at the control ("Click again to …"). A small rounded surface one step up, in
  normal case, no edge. A label the pointer gets also shows on keyboard focus.
- **In the game** the menu opens from a small dark tab hanging from the top of the game, "Cheats" with a chevron down. Close is not on
  the game: it is a quiet button at the end of the search's row (only the cross on a narrow window, its word as the
  hover label), so it never covers the menu.

### The desktop frame (Lumi picked B, 2026-12-21)

From 900 px up the page stands still and its list holds the window (`PageFrame.js`, `styles/frame.css`). It works on the
open page by itself, so no page has code for it. Under 900 px nothing of it applies.

- **One bar over every view:** the system's picture, the title, its total and its Automation link, the page's
  buttons, then the search, on one line. The search ends at the page's right edge, over the cheats beside it, and stands
  in the same place on every page: it never moves or changes size while it is used. The description is one quiet line
  under the bar. A total too long for the bar goes down to that line; a title and buttons still too long stand smaller.
- **The list runs to the window's foot** and is the one thing that scrolls. The wheel moves it from anywhere on the page;
  Page Up, Page Down, Home and End do too, outside a field.
- **A panel over the list** (a Gem shop) is one box with it and scrolls away with it; the
  list's tabs, tools and column names stop at the top, so the list gets the whole height.
- **The cheats start on the bar's line** beside the page. Where the window can't hold both, they fold to one line under
  the description.
- **On a wide window** (from about 1840 px) a list's rows run in two columns, read across. A row that opens leaves the one beside it at its own height. A table keeps one.

## Page layout

Every page has the same parts in the same places (#26). The maintainer chose them from a live concept with four A/B
switches, picking the first option each time.

- **The top:** the title and its description on the left, the page's buttons on the right of the same row. When the
  buttons don't fit beside 26rem of description (12rem on a phone), they move to the line under it, still on the right, so the description
  never becomes a thin column. Search and filters go on the line under the title (`toolbar` on the page wrapper);
  inner tabs stay above the title. The page's buttons sit on the title's middle.
- **Values show once.** A number lives in its field, and so does its cap: the field reads `2 / 15`, with `/ 15` muted
  and a step smaller after the value. The cap is never part of the typed text; Enter or leaving the field saves only
  the number, and a typed value over the cap is refused beside the field (`max 15`). A row with a cap but no field shows
  the same `2 / 15` as text, without the box. Nothing repeats the field. A value above its cap (a level the game holds
  past its max, Library's `200 / 150`) shows in the warning colour, "over max" on hover, in a field or as text; it is
  a mark only and changes nothing (`NumberInput`, so every capped value has it).
- **A slash means a real cap.** `/ N` only ever stands for a real limit, the value Max or Max all fills up to (a
  prayer's max level, Library's book cap). A number that isn't a limit never gets a slash: a stamp's own max level
  rises as it is levelled, so Stamps shows the level alone, with no note.
- **A state is a plain word before the field:** Equipped, Locked, Complete, Owned, in normal case, muted, with no box
  and no colour of its own. It steps aside while the row is saving and while Undo shows there.
- **Undo never ends in a dead button.** An amount that runs on by itself (Meat Slices, feathers: `RUNS_ON` and `RUNS_ON_LISTS` in undo.js name each) has moved on by the time
  Undo is pressed: the button then asks "Put 1.2M back?" where it stands, and the next press does it. In History the
  line says what it is now and asks for a second press. A bulk action asks once for all
  of them ("3 went on. Put the old ones back?"); what was only saved along (a level's EXP) never asks. Anything else that changed since is still refused, with why.
- **A choice that waits while its cheat is off is not shown as on** (Ballot, Attire Rack): it says that none is given, with
  "Turn on" on the same line, and an outfit switched on joins the ones chosen before.
- **Sections** are a plain heading a step larger than the rows, with the rows straight under it. The heading's row can carry the section's own controls (Set all) on the right.
- **On/off is one switch** (`StateSwitch`) with the game's own word for the state beside it: Owned / Not owned,
  Unlocked / Locked, On / Off. It saves on flip; the row shows saving and the ✓ like any save, with no Undo (flipping
  again undoes it), and the switch goes back if the game refuses. The words keep one width, so the switches in a list
  line up. A switch is reachable and flips from the keyboard; it has no glow.
- **On a touch screen and up to 600 px** a value row shows its name, its number and "…", which opens the row's buttons on
  a second line (`has-more`, `RowMore`); the number's own tap gives it its − and +. What is on stands on that line all the
  time.
- **A search with no results** shows the shared empty state (`EmptyState`), and a save's error shows next to its field.

Not switches, on purpose: picks with a limit or an order (the 2× doublers, Organic labels, palette stars, the cape
vine, prayer slots) keep their buttons. Bundles are switches now, like the rest (Lumi, 2026-11-27),
each pack a card: its picture, then its name and switch under it on one line.

## Lists with tabs

Decided one point at a time on the Stamps page of concept finish-2 (2026-11-21); Stamps itself shows pictures since
3.1 (What you press shows on the right). A system's parts are tabs on one list, built with `TabbedList` in
`src/ui/components/views/account/tabShared.js`. This is the baseline: a page uses `TabbedList` and gives it its tabs,
its rows and its tools, instead of writing its own tabs, tools or CSS.

- **Parts are tabs on the page,** not entries in the sidebar and not one long page of stacked sections. The sidebar
  lists only the page.
- **The open tab** is its word in white; the others are muted (The 3.1 look).
- **Switching** lets the new list fade in, not when the
  player asks for less motion. A page comes back on the tab it was left on; a newly opened tab starts at its top. Left,
  Right, Home and End move between the tabs, and Tab goes from the open tab into its list.
- **Only the list scrolls,** inside its panel, with a slim bar inside the panel's edge. The title, the tabs and the
  tools stay where they are. Under 900 px a window too short for the panel scrolls the page instead, so nothing is
  cut off.
- **Rows melt away at the top** (Lumi's 3D Printer, everywhere since 2026-12-22): once a list scrolls, its rows fade out
  over 16px under the tabs' line, or under the column names. What stands there has no ground, so the landscape stays
  whole behind it, and it is there whole or not at all, never cut (`standingHeads.js`).
- **Tools for the open tab** (Set all, Exalt all) stand over the list, after a small line saying what they act on: "All 30
  combat stamps". (The code calls this the tray.) While the top bar searches the page, the tools act only on the rows it
  shows, and the line says so: "3 matching combat stamps" (a page keeps each entry's row and asks `shownBySearch(row)`;
  `isSearching()` picks the words). A field's label is its placeholder ("Level").
- **Asking before a risky change** (lowering, taking away) happens in the tray, never with "Click again" or a popup. The
  tray's first line becomes the question ("Lower 30 combat stamps to level 47?") and the tools give way to the answer:
  the change in the soft red ("Lower them", "Unexalt it") and Cancel. Nothing times out. Cancel, Escape or another tab
  drop the question. A change that only raises runs on one click. Focus moves to the answer only when the tool was
  pressed from the keyboard. Tools ask with the `ask` that `TabbedList` hands them.
- **A tool that stops on an error says why** on the tray's first line, where a question goes, in the soft red ("Character
  changed. Refresh."), and screen readers hear it with the tool's name. It stays until that tool's next try (Lumi,
  #241).
- **Undo shows where the old value is gone:** a row offers Undo only after a typed number, Max, a bulk action (Set
  all, Max all, Reset all, All to, the tray's tools) or a one-click wipe (Reset, Clear, Relock, × remove). Not after a
  switch or a row toggle (Omni Jade, 2×), the − / + beside a field, a step pick or a dropdown pick: using it again
  undoes it. A row with a switch and fields (Research's observations) follows the control that saved it. History >
  Game keeps every change with its own Undo (Lumi, #81).
- **Undo and the ✓ never cover a row's name.** In a row with a small line under the name they stand level with that line,
  at its right end.
- **Undo all** comes up at the free right end of the tray's line, never over a control (`data-undo-at-end`). When the
  tools wrap (a phone) and that line is full, it goes to the end of the tray's first line, then of another line of
  tools; only with no room anywhere does it take its old place. After a save nobody could confirm it stays until it is
  used, and after an Undo that may work on the next press the button stays beside the reason.
- **A change that breaks something in the save says so beside its Undo** (Lumi, 2026-12-28): "This broke 3 outposts.",
  then Undo and nothing else; Support has the details. Only what was whole right before the change counts. The words come
  after Undo is there, so Undo never moves: they stand before it, or under it where they would cover a control. The line
  stays until Undo or until the damage is put right, never over another button: off a tray it moves right under its own,
  or over it, and with no room at all it goes after its time. A check that can't tell says nothing.
- **What belongs to a change travels with it:** the steps after its values (the character's numbers, the food that goes
  with the gear, a total the game keeps ready) go along with the write (`after` of `writeManyVerified`; the totals by
  themselves), and the server runs them, after an Undo too. A page sends no request of its own for them, so a lost
  connection never leaves a change half done.
- **"It may have saved." is said once** and goes when that save is undone.
- **Rows** have no ground of their own. The one under the pointer gets a faint fill and its buttons. No hover popup explains
  a button; one that lowers or removes turns red only under the pointer.
- **A switch shows its word only when on** where the off word would repeat down the list: "Exalted", never "Not
  exalted". The switch keeps its name for screen readers.
- **Value fields** hold seven digits (9,999,999) at full size; a longer value scrolls inside its field. One width for
  every row keeps the values in one column. On a phone a field shares its line with the switch and grows into what's
  left.
- **A list's number is only the number** (Lumi, 2026-12-23: "numbers ontop with line and how the numbers are there just
  looks off"): white, medium weight, same-width digits, with no line under it and no ground. The field with − and +
  comes up around it when the row is pointed at, focused or tapped, and nothing moves.
- **White can be changed, muted can't.** A number the page only shows (a cap, what the game counts, what a character
  reads) is muted and never gets a field. It's the one sign a phone has at rest, so a number you can change is never
  muted; one that only supports the row's main number is a step smaller in the body colour.
- **A strength's words, a setting's value, and a number inside a tile** (Lab's chips, a pressed picture's field) aren't
  a column of a list: they stand in the middle of their field.
- **A cheat's strength reads as words** ("5× faster", "Free"), in the middle of a field that always shows: see Settings.

### Tables (decided on Statues, 2026-11-21)

Statues itself shows pictures since 3.1; Meals, Captains, Caves and the automation lists stay tables.

- **A thing with several values is one line,** like a table: its name, then each value in its own column (Statues:
  Level, Deposited, Tier, Flair). The column names are said once, in a head that stays at the top of the list while
  it scrolls; the fields keep their names for screen readers. Where the name and the columns don't fit side by side (a
  phone, and up to 1023px with the sidebar; up to 1279px for four or more columns, `value-table--wide`; Captains also
  beside the cheats, up to 1679px) a line folds: its name, then all its values on one line under it, each under its
  column's name; under 900px and on a phone two to a line. A name never breaks inside a word.
- **A page without parts** uses `ListPanel`: the same panel, tray, question and scrolling list as `TabbedList`, with no
  tab row.
- **A pick out of a few** (a tier: Stone, Gold, Onyx, Zenith) is a `StepPicker`: one joined shape, one press, no
  dropdown. The picked step lights; a tier lights in its own colour, because it names a thing.
- **A switch about one column** sits in that column's head (Statues' Flair unlock).
- **A table page takes the wider measure** (60rem); a list page stays compact (48rem).
- **Rows are quiet until touched** (every list and table): at rest a table's value has no − / +, and a step picker shows
  only its pick (a tier as its coloured word). The row under the pointer, or with focus in it, shows the controls in
  place; nothing moves. On a touch screen a tap on the number does it. A step picker too wide for a narrow row
  (Sigils' six tiers) folds into lines of three, like the tray's tier tool, and always shows, with a mouse too.
- **A column's digits end on one straight line, and its name ends over them** (Lumi, 2026-12-23; before, they stood in
  the middle). A max beside a number ("5 / 6") has room of its own after that line, as wide as the longest max on the
  open tab (`--cap-room`, counted by `NumberInput`; on a phone at most a little more than "/ 1000"'s), so neither "/ 6" nor "/ 1,000,000" pushes the digits off it. Over
  its max a number has the warning colour. A long number in a table (more than eight signs, more than four in a table of
  four or more columns) is written smaller, down to 11px, without its −, and runs out to the left, never over the line.
  A table folded two to a line has one line for each of the two. A read-only number ends on the same line. A
  name column (Statue, Kitchen), a pick (Tier) and a switch column (Save for it, On) keep their name and words at the
  left, 12px in. Flair stays left too, because its head also holds the unlock switch. Each column says its kind in the
  code (`columnKind`: a `ValueTableHead` column as a string is a field, `{ label, column: "number" | "steps" | "switch"
}` otherwise, or a ValueTableRow field with `steps`), so the head and the cells agree. _test (page-shots/layout)_
- **A table's head** is one quiet line of names; it takes the page's ground only while rows run under it.
- **One main number a row:** a value that only supports another (Deposited, progress toward the next level) is a step
  smaller.
- **− and +** stand on either side of the number, the − close before it, whatever the field's width.
- **Names the game writes in capitals** (THICC_SKIN) show in normal case: "Thicc Skin". EXP stays in capitals.
- **A row starts with its own picture** where the game draws one for it (Lumi: "every row gets its own picture, the list
  stays, like on Stamps"; `rowPictures`). Which picture belongs to which row comes from the game's code, never a guess;
  a row without one keeps the names in line. A game that gives no pictures leaves no room for them, and the pictures
  are in before the rows show, so nothing jumps. _test (game-picture-rows)_
- **The name first and big, its bonus smaller under it** (Lumi, 2026-12-23, for every page; Cards and the Attire Rack do
  it, pages from before still show the bonus first until their turn). Only the game's words show, never a number the
  page works out: the game's own numbers come from many multipliers. A card's bonus has its number, because the game
  gives both halves of it (the card's level, and what a level adds), and an upgrade's line has the numbers the game
  itself fills in (`readComputed`). A percent bonus ends in "%".
- **A warning banner holds only a warning.** A useful fact that isn't one becomes a short line under the title.

### What you press shows on the right (Lumi picked it from pictures, 2026-12-23)

For a page of things the game shows as pictures (Cards, the Attire Rack's characters, the Upgrade Vault, the Task
Board, Orion's and Poppy's upgrades, the Event Shop, Daily Gifts, a character's Levels, the Wardrobe's
goals, all of World 1 and World 2, World 3's buildings, printer slots, salts, atoms, hats, armor sets, prayers, Death Note mobs,
talents, traps and dream upgrades). The pieces are `components/PressPage.js`, `components/PressParts.js` (the whole page around it, one level, one
number of several, everything at once), `components/PressLevels.js` (a whole page of things with one level each) and
`styles/press-page.css`.

- **The things are pictures in a grid** (`PressTile` in `PressGrid`): the picture, its name, one quiet line. The game's
  own number to a line, fewer only where a picture would touch the next. A long name takes a second line, never a cut.
  Groups stand under each other with their name and count; a page's pick of a group jumps to it. The line holds what
  to act on: a level under its max is bright ("**12** / 100"), one at its max steps back, and one not started has its
  picture dimmed. A done achievement is its clear picture alone.
- **The pressed one shows on the right** (`PressSide`): its picture big, its name, its bonus under it, its choices as
  pictures (`PressChoices`, the picked one bright and its name in lavender), its number across the whole width, and one
  line kept for ✓, Undo and why a save failed. The page's Cheats stand under it. In the grid it has the lavender ring,
  the one thing outlined on the page. What belongs to the number is on the number's own line: its Max after the field.
  A thing that is only done or not (an achievement) has one quiet button there instead ("Mark as done", then "Mark as
  not done"), with ✓ and Undo under it like a number.
- **Owned or not is a switch on the right** (the Event Shop): "Owned" at the left, the switch over the cheats' switches.
  In the grid an owned one is clear and the others dim, with a word only for a screen reader or without pictures. What it does, its price and a note are on the right.
- **The circle in a picture's corner turns it on or off from the grid** (2026-12-27; Lumi looked for "Choose" there: "i
  thought it was there when hovering over it"; her pick: "Hover and Choose", "on all pages that make sense"). It is
  Choose's own tick: filled when on, an empty ring when off, on the tile under the pointer or the keys and nowhere else.
  Only a press on the circle flips, with 36 px of room; anywhere else on the tile the thing opens as before. Nothing moves.
    - It is the switch on the right, pressed from the picture (`tileSwitch` takes what `PressSwitch` takes): the same save,
      the same words when it fails, and both show what the other asked for.
    - A thing has it when it is only on or off and a second press takes the first one back: what an automation page with
      Enable all can buy or do, the Event Shop, the Ballot, outfit bonuses, the Resource Fund, bribes, islands, boss skins,
      armor sets, and what `UpgradesPage` has with an `on` and no level (medallions, jewels, the Slab, wins).
    - Never a thing with a level, a tier or an amount, nor one whose switch leaves something else behind: packs give their
      items, bags move theirs, hats and capes leave the Slab, a star sign forgets who did it, a bribe opens the next set, an
      island at sea loses how far it was, a trophy its podium (`takesMore`). Those are switched on the right, where that is
      said. Nor on an automation page without Enable all (Gem shop, Outposts, Pets, Daily Gifts).
    - It stays away while the switch can't work, and while the cheat that gives the outfits or the Ballot is off: then
      "Turn on", on the right, comes first.
    - Keys: Tab goes from the picture to its circle, Enter or Space flips it, the arrows go on to the next one's. A tap
      shows no circle: on a phone "Choose" or the thing's own switch does it. _test (tile-circle)_
- **A code is a name** (Daily Gifts): the code first and big, what it gives small under it, its picture made of the
  things it gives. A used one is dim and says "Redeemed" there. One that gives nothing is a letter, "Just a message".
- **With nothing pressed the same places change everything shown at once** (`ToolsTray` with All to, Set all): no tools
  over the grid. A question stands where the name was. Set all always shows beside the number, quiet
  until one is typed (Lumi missed it when it only came with the number). A page whose things each have their own end
  has one button there instead (Max all, Complete all). A change to the settings there has its Undo too (`offerUndo`).
- **A max is the game's own list's**, never one a normal player can't reach (nine stages for Achievement Hunter). A save
  above it is done ("9 / 9"), with no warning, and no button lowers it.
- **A few big things stand four to a line in one box each** (the Task Board's tasks and merits: 96 px, 72 in a sheet,
  three to a line on a phone). A task's picture is the badge of its stage. A thing the game has only a sentence for gets
  a short name of ours, found by its picture ("Boss Keys"), and says the sentence on the right. Every tab of a page has
  the right side, its field and its one button on the same line, so tabs, worlds and Cheats stay where they are.
- **A page of upgrades says only what there is** (`UpgradesPage`, World 7's pages): its groups, and each thing's name,
  picture, words, fields and switches. The page around them is the same everywhere, so they read as one family. What it
  has besides the list (a currency, tries left) are small tiles over it, which no tool for all touches unless they are
  given a pick of their own, the last one ("Bones"); what several tabs share (the Compass's dust) stands over whichever
  is open. Reset all stands at the end of the line
  under the number, and Undo all takes the line under that. Where several
  groups can be changed at once, the right side first has a pick of which. A thing the
  game has a sentence for shows a short name of ours, and on the right the sentence with the number at this level where
  the page can work it out as the game does; one it can't keeps the words alone. A second button for all takes away
  ("Reset all", "Lock all") and asks first; a pick out of a few steps (a star, a kind) is a row of buttons, and "All to"
  for everyone. Things the game has no pictures of are tiles of their names alone (the
  Arena's bonuses, Coral Kid's and Clam Work's upgrades, Killroy's shops), with the page's own picture on the right.
  _test (upgrades-page, world-4-pages)_
- **Things that open one after another have switches too** (`openedBy`: territories, what the Rift unlocks, the arena's
  bonuses). The game keeps one number for them; a switch moves it, and the line under its word says what goes with it
  ("The ones before it come with it."). The number itself is a small tile over them. _test (upgrades-page)_
- **Which page to take:** `UpgradesPage` is for an account page that is plain data. `usePressLevels` is for a page with
  characters, its own right side, or a change for all that is planned from what the game holds by then.
- **A tab with several groups can start its pick with "All"** (Summoning's colours, the crop seeds), picked at rest; a
  group shows its own sign there (a colour's essence stone). Picks the game has no true picture of (a kitchen's Speed,
  Fire and Luck; Insight Lv and Unlocks) are small tabs of words, never one of their things in its place (3.1). A tab that is no list of things (Farming's field) keeps its
  own page (Farming's field): what changes all of it still stands on the right, the cheats under it, so no tab moves
  them. A long name takes a line more, never a cut. _test (upgrades-page)_
- **A page in groups has "All" as the first entry of its row** ("All regions"): the right side then says "All 290
  cards" and changes every one. Scrolling follows the group on screen, but never leaves All by itself.
- **Nothing moves.** Pressing another one switches, the same one, the cross or Escape closes, and grid, bar and Cheats
  stay where they are: what a thing doesn't have leaves its room empty. The right side stands still while the grid
  scrolls.
- **In a small window (900 to 1023 px, the Steam game's first one) it stands beside the pictures too** (Lumi,
  2026-12-27): it starts under the description, draws smaller, and scrolls to its cheats as one. The tiles are narrow
  there, so a name takes the lines it needs, never a cut, and a board fits the window's height.
- **Under 900 px, or where the page has under 760 px, it is a sheet** (a phone, or a small window whose sidebar the player
  opened) over the page's foot, beside the sidebar: the
  cross, a swipe down or going back closes it, and the pressed one scrolls into sight over it. The page scrolls as one
  there, title and rows too, so the grid gets the window. "Change all 16 cards" (or "Give
  everyone") on the page opens it for everything. The press that opened it presses nothing in it: a key still held down
  and the second press of a double one don't count (`PressSide`).
- **Keys:** Tab reaches the grid once, arrows move in it, Enter opens and goes on in what it opened, Escape goes back to
  the picture.
- **Pictures are asked for and painted near the screen only** (`usePress`'s `want`), so hundreds open at once. Without
  pictures from the game the same page shows names and numbers, with no room kept.
- **A save that failed is said in both places:** the reason under its field, "Not saved" under its picture, so it isn't
  lost once another one is pressed. When nobody knows whether it saved, neither place says "Not saved": the picture says
  "May have saved".
- **A thing that is mostly a number is a small tile** (`PressTile`'s `small`; Lumi, 2026-12-23): its picture, and beside
  it its name with the number under it. No field and no line at rest: it is pressed and changed on the right like any
  other. Two to a line on a phone. Every one has a picture from the game (Money: the gold coin); without the game's
  pictures the words stand alone, with no room kept.
- **What the thing has is not one of its upgrades** (Orion's feathers, Poppy's fish and reset points; a character's main
  level and money): small tiles on a line of their own over the grid. Set all never touches them.
- **What is risky to change says so twice:** a small amber "!" after its name at rest (`warning`), and pressed the words
  in amber under its big name. Main level is the only one.
- **A page says whose things it shows** (`usePress`'s `whose`: the picked character, or `ACCOUNT`), and once they are
  another's, what belongs to the last one goes by itself: a half-typed number, an open question, a number typed for Set
  all, why a save failed. The pressed thing stays open with the new character's number.
- **A field taken off the page saves nothing** (`autoSave.js`): only Enter, leaving it or its buttons do.
- **A page of a few groups shows them all under each other,** each with its name and the game's own number to a line;
  with nothing pressed the right side picks which group Set all changes (`ClickerPage.js`). A thing the game draws and
  doesn't name says what it gives when pressed, never "Counter 3"; its old name still finds it.
- **The page's own cheats come first** in its Cheats, then the rest of its system's. The clickers are three games of
  their own: each page shows only its own (Poppy boosts on Poppy's page).
  _test (page-cheats)_
- **A list of sentences becomes pictures with short names** (Ballot & Meritocracy; Lumi, 2026-12-23): the game's picture,
  a name of one to three words and what it gives; the whole sentence shows once pressed. The names stand in one list in
  the page, each with words of its sentence: another sentence in its place shows in full, never under a wrong name.
- **A picture with words in it stands big enough to read them** (Bundles; Lumi, 2026-12-24): pressed, a banner has its
  name over it and takes the whole right side, up to the game's own size. The side gets that room from the grid
  (`usePress({ sideWidth })`): two banners to a line where both fit, one where they don't.
- **What is only in a picture is said in words too:** what a pack gives stands under it, a muted word on the left (Always
  on, Also, Not given) with its lines beside it, and the search finds it by them. What isn't sure isn't said.
- **Several numbers or switches of one thing stand under each other** (`press-lines`): its picture and name, then a line
  for each: a number with its word before it and its save's line under it (`press-values press-field`), a switch at the
  line's end (`PressSwitch`) with what it means under its word. Why a flip failed stands over that line, which keeps its
  room, and a switch that can't be used says why there. On a narrow side a long number takes the room of its − and +.
- **A page of few things fills its place** (`PressLevels.js`): it names the numbers of columns it looks good in (the
  game's own first), and gets the most that leave each tile 108 px, or what its longest word needs. The picture's box
  follows. On the smallest phone it is two. _test (press-levels)_
- **A row of characters or class pages over the grid shows one part at a time** (Traps, Library): another one closes what
  was pressed, the tools say and change what is shown, and the search opens the part a match is in.
- **A line says what the thing gives at the level it has** ("+177% Class EXP"), and follows a save, wherever the game's own
  sum is known. A thing the game only gives a sentence for keeps the sentence.
- **What can be done to a pressed thing once more than a number** (finish a trap, fill the dream bar) is a line like a
  switch's (`PressRun`): its word, what it stands at under it, the button at the line's end. Why it failed stands over
  that line. _test (press-levels)_
- **The page's cheats keep one place,** whatever is pressed: the right side measures the page's things ahead and keeps the
  room of the tallest: a little over half the window, or, where they need more, all the cheats leave free. A taller one
  scrolls in that room. _test (press-side)_
- **A cheat's row beside a page** has its name and its switch on one line and what it does under both, as wide as the
  column; the ground of the one pointed at reaches 14 px past them on both sides. Autostart and the pin stand before the
  switch, on the name's line; nothing stands under the words, so the rows lie 60 px apart.
- **A cheat opened there keeps those lines** (2026-12-26): the arrow back, the names, the fields and the switch, which
  stays in its column. It stands in the cheats' place while all of it fits under what is over them, else it takes the
  whole side from the top, and what stood there is back once it closes. Pressing another thing on the page shows that
  one from its top, and closes the cheat where it lies over it.
- **A level under a name is "Lv 15", or "15 / 100" where it has a max,** in one tone; an amount is only its number.
- **In a small window the button for everything says "Change all"** on every page; how many is in the sheet's title.
- **Two buttons for everything stand beside each other** (`press-pair`: All on and All off, Own all and Remove all), where
  another page has its one button.
- **A thing without a picture of its own shows the game's nearest one,** and never the same one everywhere: a bribe is the
  letter its sender uses, open once paid, and the letters stand in the game's sets.
- **A step picker on the right is its pictures** (`PressPick`): a statue's Stone, Gold, Onyx and Zenith are the
  statue in that metal, the one it has lit. A pet's Off | Normal | Pets+ keeps its words: they are no pictures.
- **A picture never touches the next one:** `BoxGrid` puts eight to a line (`per` for fewer, bigger ones: five cauldrons,
  three islands) and fewer where their boxes don't fit; a picture whose pixels are two of the screen's each is drawn at half
  in a narrow window (vials, cauldrons). A `small` tile keeps room beside it for its words. In a narrow window a name
  never breaks inside a word: a grid with a long one writes all its names a step smaller (`longWords`), never one of them.
  Notes stay on one line; where they can't, each has room for two from the start (`wraps`), so a save moves nothing.
- **Who did it is a row of faces** (a star sign's characters): the character's class picture and name, pressed on and off,
  never a list that opens under a row.
- **What is made after a read or a press goes through `buildNodes`** (`PressTile` and `PressSide` do it themselves), and
  the right side keeps the last 12 things pressed: otherwise every one ever shown stays in memory.

### Picks with states (decided on Pets, 2026-11-21)

Pets itself shows pictures since 3.1, with the same picks on the right; a list of picks still follows these.

- **A thing with a few states is one step picker,** not a card click plus small letter buttons: a pet's tier is Off |
  Normal | Pets+. Off picked is quiet; the strongest pick (Pets+) is "what is on", in lavender. A separate saved
  state (a pet token) is its own switch in its own column.
- **Say once how long a state lasts, in the column head:** "Tier · while the injector runs", "Token 1/2 · saved in your
  game". That replaces instructions, legends and banners that said the same.
- **A plain state word sits in its own column before the picker,** muted: "Owned", "Owned · Pets+".
- **Bulk tiers are one "All to" tool** (Off | Normal | Pets+) for the open tab; lowering asks in the tray, and bulk
  never touches a saved state (tokens).
- **Every list of picks has All to** (Lumi, 2026-11-23): a list where each line has its own pick gets the same "All
  to" in its tray, so switching every line is one press, never one row at a time: Alchemy Automation's "All to
  Materials | Particles", the palette's "All to None | ★ | ★★". Statues' and Sigils' "Tier for all" are this tool.
- **This page only,** a small checkbox in the field's end while the search is used, on a page with shared rows
  (`.account-row`), with no code on the page (`src/ui/menu/pageSearch.js`): the box says "Search <page>", and typing
  hides the rows whose name or bonus doesn't match, with nothing over them. The cross, Escape or another page starts
  fresh. A section left with no match hides with its heading; each tab shows how many of its rows match, as a
  small muted number after its name; a list with none says "Nothing here matches". A page adds no search box of its
  own. A column head row carries `account-row--head` so it stays.
- **A page's filters** sit on the line under the title. A filter that hides odd rows starts off, and says what it shows:
  "Show unavailable".
- **A tab with nothing to show says why** where its rows would be.
- **A warning shows only while its trouble is real,** as one short amber line under the name (`RowTitles`' `warning`):
  the problem, then what to do. "Pets+ turns this bonus off. Keep it Normal." shows on Spirit Reindeer at Pets+ and is
  gone at Normal or Off. A warning the game has since fixed is dropped, not softened.

### Every page the same (decided on World 1, 2026-11-21)

Lumi: "i dont see why any of them should be any different than the others." Every World 1 page now uses the same
pieces, and new pages start from them.

- **The game's groups are tabs** (Pets' sets, Star Signs' worlds, Bribes' sets, Stamps' pages). **A game screen that
  only splits one list in pages is not a group** (Forge's Page 1 and Page 2): one list in the game's order. **Nothing
  is set apart by how much to care**: Owl is one list in the game's order, with no "permanent" group, no highlighted
  rows and no banner telling players which values to keep.
- **A page with a few rows in two kinds** (Anvil: Points, Spent on) keeps one `ListPanel` with an `AccountSection` per
  kind: its name over its rows, room between two groups, never a box.
- **Tools act on the open tab** (Unlock all on World 1's star signs only), and a tool that takes away asks in the tray.
  A whole-account side effect that only fits "everything" goes: Star Signs' Reset clears the tab and recounts the
  star points, and no longer re-locks the unlocked star signs (Lumi's pick).
- **A row that holds a list** opens in place under the row: the row's name is its opener (a button with
  `aria-expanded`), one row is open at a time. What opens spans the whole row; on a phone the row folds.
- **Taking one thing out of a row's list saves at once** (× on a player), with Undo in the row's save state. No
  "Click again" and no popup.
- **A switch's word names the state that matters:** "Owned" when on, "Locked" while it can't be had yet, nothing
  when simply off. A row that can't change says so in its place, quietly ("Can't be bought").
- **A page's title is its sidebar name** (Orion, its tab under Clickers), so it gets its system's icon; the description
  names the thing ("Orion the owl's feathers and upgrades."). Titles, loading and failure lines are normal case ("Reading the
  forge", "Couldn't read the forge").
- **Numbers in a list end on one line**, capped or not. An amount left beside the title turns red with a real minus when overspent ("−18 points left").

### World 3 on the same pieces (draft, 2026-11-22)

World 3 uses the World 1 and World 2 pieces; a few of them grew, and are now shared:

- **What a thing holds for each character stands on the right** under its own number, one line a character (Death Note's
  kills): the name, and a field that is quiet until touched. Twelve fit.
- **A table line can carry a state word** before its values (`ValueTableRow`'s `badge`): Weekly Bosses' "Active".
- **Something a page either has or hasn't** (a hat on the rack) is a grid of all of them, the missing ones dim, each
  with its switch on the right, instead of an add pick and Remove buttons. Adding all runs on one press.
- **A pick out of a list opens in place** (`PickInPlace`): no dropdown and no popup. Its opener is a soft filled shape
  (or a row's own title), the list opens under it on the page's ground, the picked one in lavender, with a search when
  the list is long. Up, Down, Enter and Escape work in it. A pick saves at once.
- **On the right side a list is one opened thing** (`panelClass: "press-items"`, `pickInSide.js`; 2026-12-26, Lumi found
  the Fenceyard's genes "super hard to read"): one raised ground from under its button down to the side's end, over the
  cheats, which are back when it closes; with little room under the button, and in the sheet, it takes the whole side.
  Nothing else moves. Its first line is the search (or what is picked) and a cross. Each row is 56 px: the game's
  picture at 44, the name, one quiet line under it. Headings are bigger than the rows, stand on the pictures' line and
  stay at the top while their rows go by. The picked row has a lavender ground, its name in lavender and a tick, and the
  list opens where it is. No row stands cut in half: the one that doesn't fit whole waits for the next scroll. A press
  that comes twice opens, picks or closes once. The Fenceyard's genes and mobs, a chip, a cog's kind, gem and reach, a
  printer slot's item, a Storage slot's item, and in columns without a search a Death Note mob's skull.
  _test (pick-in-place)_
- **A long bonus in a list is said short**, its numbers as the game has them: where it works is the group's heading
  ("In combat"), so the line starts with what it does. One the page doesn't know shows in the game's own words.
  _test (fenceyard-page)_
- **The game's own grid of slots keeps its look** (the 3D Printer: every character on a line): a slot is pressed like a
  picture. With nothing pressed the right side first asks which slots (Samples, Printing), then gives them one amount or
  empties them.
- **What a whole page shows is picked from a row of pictures** (`PictureRow`; Lumi's pick, 2026-12-23): always there
  under the title, one press each, nothing that opens. Each is the game's own picture, its name in the ink of a row's
  name and one quiet line (a class, how many cards). The picked one has the ring of a pressed picture, and its name is
  lavender: the name alone was hardly seen (Lumi, 2026-12-23). Pictures, names and quiet lines
  each stand on one line, whatever the names' length; few stand at the left and don't stretch, 15 fit a 1920 px window.
  With less room the row slides, by touch, wheel, arrow buttons and keys, the picked one in sight and the cut end faded.
- **A press on it while a save runs waits for the save's end**, so a number lands on the one it was typed for. A save
  that failed keeps the page where it is.
- **One character row** (`createCharacterSelector`, built on it) wherever a page shows one character's things: Levels,
  Storage, Prayers, Traps, the Map. The class's picture, the name, the class. Never tabs per character. Up to twelve are
  all in sight from the Steam game's first window (960 x 572) on: where one line can't hold them they stand on two, the
  picture a little smaller, without the class, whose picture says it, the names in the one size that keeps them whole.
  Only where two lines can't hold them either (a phone) the row slides. _test (picture-row)_
- **The cog board is the game's own** (Lumi, 2026-12-26; before, line icons with the editor under them): its wood
  squares and each cog by its own piece, 12 by 8 with 12 tiny spots down each side, a Yin cog's four parts as one, a
  character by the class's picture. A pressed cog stands on the page's right side as any pressed thing: big, its name, its
  spot and state in plain words ("Unlocking 2K / 33K · Flag placed"), then its picks and stats, and Unlock or Lock only
  where the spot can take it. What its boosts reach is washed lavender on the board. An open pick's list stands in the
  other rows' place, each option with the cog it would make, so nothing around it moves.
- **Bonus first everywhere the game has one**: hats (their Hat Rack stat), armor sets (their set bonus), talents
  (their first line), buildings (a town building's current bonus, a tower's or shrine's first line).

### Automation pages (decided 2026-11-22, #205; the look of 2026-12-24)

Every automation page is `AutomationPress` in `automationPress.js`: a press page like Account's (its rules are above), with
the automation's own switch in the same place on all of them. What an automation does stays as decided in #205 and later.

- **On the left what it can buy or do, as pictures:** in colour while switched on, dim while off. Under the name stands
  where it is and where it ends, in words that fit the tile (`levelNote`): "587, stops at 800" or "587 to 800", "870 / 870",
  "Lv 230" without an end, "Off" when it is off.
- **"Choose" makes every tile a switch** (2026-12-27; Lumi: "I enable it and then individually click every single thing,
  it's a lot"). It stands beside Enable all and Disable all, on one line at every size, and reads "Done" while it is on, as
  wide as before. Then a press anywhere on a tile turns it on or off at once, and a tick in the picture's upper right corner
  says which: filled when on, an empty ring when off. At rest a tile shows no switch of its own: a row of small switches
  under the tiles was tried and dropped, as it made the page busier.
    - Quick clicks are saved one after another, in order; one that fails goes back and says "Not saved" on its tile.
    - Done and Escape end it, and so does leaving the page. From tab to tab it stays on, except on one with nothing to choose
      (Construction's Cogs).
    - Nothing opens meanwhile, and what was open is let go. What has nothing to turn on (a currency) only stands there.
    - Nothing moves: what comes and goes with a switch (the Royal Armory's resources) waits until it ends,
      or, after a press on a circle, until the pointer leaves the pictures (`page.held`, `press.still`).
    - Where the right side is a sheet, "Choose" closes it, and "Done" stands over the tiles in the lower right, at the thumb.
    - One or two things need no "Choose": the circle in the picture's corner does it (What you press shows on the right).
    - Not on the Overview, whose rows have their switch, nor where there is no Enable all (Gem shop, Outposts, Pets, Daily
      Gifts); there the pictures have no circle either. _test (automation-turn-on, tile-circle)_
- **Talents shows its ticks at rest** (Lumi, 2026-12-29: ticks and "40 / 125" under each talent), on every tile, for a
  finger too: they are what its page is for. Its buttons say Tick all and Tick none (`usePicksBulk`'s `labels`), its row
  starts with "All talents", and over each talent page stand its points left and what they go into ("430 points left for
  6 ticked talents"). A tick belongs to one
  character, and every character can be ticked without playing it: the picker opens on the one in play and stays where
  the player puts it. Points show only for the one in play, as nobody knows the others'; those say "3 ticked". "All
  characters" shows each talent's ticked and eligible counts. A dash fills in the missing characters, a full tick clears
  that talent, and its picture opens individual switches. The family and name filters also narrow Tick all and Tick none.
  Special keeps its pages of thirteen, with three centred in the bottom row. _test (automation-talents-page, automation-talents-roster)_
- **Only an automation's own switch starts it** (Lumi, 2026-12-27: items clicked on to try them had Shops buying; before,
  picking one turned it on, #412): on its page, "Turn on", the Overview, Home, a pin in the game's bar. Picking never does,
  in no way of picking, and never puts it in the startup cheats. While it is off its line says so: "Off. 5 picked, turn it
  on to start.", the same words everywhere, and nothing else says it. _test (automation-turn-on)_
- **Turning an automation on with nothing in it on switches all of it on,** every tab's too, in one save: "On, with all 30
  switched on". Only the player's own press does it (its switch, "Turn on", the Overview, Home and its Pinned, a pin in the
  game's bar), never a game start, and never with one thing on already. Not Gem shop (it spends gems), Outposts (three upgrades share points that don't come
  back) and Pets (one pull a day, from one of two boxes): the player says what those may use. `automationThings.js` lists
  them all. _test (automation-turn-on)_
- **An automation's switch does the same wherever it is pressed** (Lumi, 2026-12-27): on starts it now and with the game,
  off takes both back. A pin in the game's bar has the menu do that part, closed or not (`switchedOutside`), and says at
  the pin why it failed, also when no menu could start. _test (menu-ready-ping, strip-press, autostart)_
- **What it pays with is a line of small pictures over them** ("Femur 16.5T"). Pressed, one says what is saved for with it.
- **On the right with nothing pressed:** three of the things that are on, "All 90 vault upgrades", "90 on"; then the
  automation's switch, its settings, Enable all | Disable all, and what it did last. The switch stands as high as a pressed
  thing's own. As a sheet it stands over the list instead, with Settings beside it that opens the rest.
- **The line under the switch says what it does now,** short and the same way on every page: "Saving for Feather Restart,
  7.23E46 feathers", "Buying cheapest first", "Off". Counters and history don't stand there, but for what is picked while
  it is off.
- **A pressed thing** has its bonus, its level, what the next one costs or what still locks it, then its switch, "Stop at
  level" and "Save for it". With the automation off it says so, with "Turn on" on the same line, as the Ballot does, and
  never that it runs or waits (on Pets, whose own switch stands right over it, that one says it).
- **One "Save for it" switch per upgrade** replaces High / Low / Balanced. Saved-for upgrades are saved for, cheapest
  first; the rest buy cheapest first with what's left. The saving % is how much others may cost meanwhile, of the goal's
  price.
- **A page with parts** (Cooking's Kitchens, Meals; Shops' worlds) has them as tabs over the pictures. Where each tab is an
  automation of its own (Clickers' Orion, Poppy, Bubba; the Masterclasses) the switch belongs to the open tab: the tabs
  come first, then the switch.
- **A page of one thing** (Pets) has no tile to press: it is open from the start, its picture big where the tiles would be,
  the automation's switch over its settings, on every window but a phone. Its own switch shows only once it was off, since
  on it says the same. _test (small-window)_
- **Enable all | Disable all** act on what the line over them names (the open tab only, Lumi's pick for Shops too).
  Disable all asks where the button was, so nothing above it moves; Enable all runs on one press.
- **An open page follows a running automation** every few seconds, without Refresh (#214).
- **An automation that can also run once** (Construction's Cogs) has its rates as pictures: pressed, a rate says what it
  pays now and has Arrange once; the rate it keeps is its setting, "Arrange for". How the last one went stands there with
  its Undo. While the switch is on, the game does it: the buttons and Undo step aside.
- **Overview** is one grid of all automations, in the sidebar's order as on Home (`inMenuOrder`): the picture, the name, its
  switch and the same line.

### World 5 on the same pieces (draft, 2026-11-22)

World 5 uses the same pieces; two shared pages moved onto them:

- **Its pages are pictures** (2026-12-24, `UpgradesPage`): Sailing, Divinity, Gaming, Villagers, Caverns and the Slab. A
  thing is named by what it gives ("Mining Efficiency", not "Bonus 1"); its number in the game's list stands under it on
  the right, and search finds both. What the game only counts (layers, bonuses) is its name and number, with its
  cavern's picture on the right. A number that comes alone has no "all" on the right.
- **The Slab and the Greenstack** are every item in the game's order, dark while it is missing, searched from the top
  bar. "Missing only" (off at the start) stands over the grid; Register all then adds just those shown. An item switched
  on stays in its place until the next read, so nothing moves under the pointer. A grid of hundreds is made a few tiles at a time, and
  asks for the pictures near the window only. _test (world-5-pages, game-picture-rows)_
- **The menu follows the game's screens:** Sailing and Gaming are one page each, the game's screens as tabs (Sailing:
  Boats, Captains, Islands, Artifacts, Loot Pile; Gaming: Garden, Imports, Rat King, Superbits, Palette), not entries in
  the sidebar (Lumi: "gaming needs subtabs instead of the submenus"). A tab keeps what its page had, its tools show on
  it only, and search finds each tab by its old name and words (`tabs` in `definePage`) and opens the page on it. A
  tab's own parts (Superbits' boards) are groups in its list. The Hole is two pages, like the game's village on top and caverns below:
  Villagers (tabs Villagers, Opals, Engineer, Conjuror, Measurer, Librarian) and Caverns (one row of pictures, its 18
  caverns in the game's order; Lumi, #28). A cavern with parts of its own (Fountain) shows them as groups in its list, never tabs in a tab.
- **The Slab holds the Greenstacks** as its second tab (the game shows them on the Slab); each tab keeps its list, its
  "Missing only" filter and its tools. A pressed captain can be removed, asking in place first; it does what the
  game's discard does and, like the game, refuses a captain on a boat or the last one.
- **A row that opens has its arrow in one place:** the end of its name's column, centred on the name's lines, the
  same in every opening row (Star Signs, Death Note, the 3D Printer, Captains, the Rat King's plants), so it never
  moves with the name's length (Lumi: the arrow after the text looked misplaced). World 5's five systems have their
  drawings (Lumi: "Put all five in").
- **A pick in a table gets its own column** (`ValueTableRow`'s `steps` field): Palette is a table, a colour's Level and
  Black Stars under their heads, so nothing in a line moves with its neighbour's width (Lumi: "it looks off, not
  aligned"). A number beside a control (the Rat King's "3 / 10") keeps one width for the same reason.
- **Many tabs wrap** (`TabbedList`'s `wrap`, Death Note's eight on a phone): the rows of tabs fill the panel's width. The
  open tab is never a bubble (Lumi, 2026-11-25).
- **Far more parts than tabs hold** (Caverns' 18) are a row of pictures instead (`TabbedList`'s `pick`, each part
  with its `art`). While the top bar searches the page, each cavern says how many of its rows match ("12 matching").
- **A limited gem shop buy sits on its system's page** in a quiet "Gem shop" group: Davey Jones Training on Boats,
  Rupie Slugs on The Jars, both found by "gem shop", "limited" and "fomo".

### World 6 on the same pieces (draft, 2026-11-23)

World 6 uses the World 5 pieces and the Page standards; a few grew, and are now shared:

- **The menu follows the game's screens:** Farming (Plots, Crop Depot, Market, Exotic Market, Land Rank, Stickers),
  Sneaking (Ninja Knowledge, Jade Emporium, Charms) and Summoning (Upgrades, Essence, Battles) are one page each with
  tabs, and Sneaking and Summoning keep Automation as their own sidebar entry (Lumi: "i obviously wanted automation to
  be its own menu point like w4 and before"). Beanstalk and Emperor are one list each.
- **Its lists are pages of upgrades** (`UpgradesPage`): the day and night markets, the crops' seeds and the colours are
  groups in one tab each. The field stays Lumi's pick, a page of its own in its tab.
- **What a line switched is a switch of the pressed one:** Organic on Exotic Market, Omni Jade with its levels on Ninja
  Knowledge, only where the upgrade can have it. Its picture says it too ("Lv 64 · Organic", "Lv 465 +20").
- **An opponent goes by its own name** ("Pablo"), and says the whole one on the right ("Pablo and his Plump Piggies").
- **The Emperor's rewards are the page** and what they come from stands beside them: showdowns won, entries and the gem
  shop's tries, seen with nothing pressed. The game has no pictures for the rewards, so each wears the sign of the place
  it belongs to. A pressed one says what it adds up to and which showdowns give the next ones.
- **A save that the game caches** clears the cache after it (and Undo does too; the list is in
  `src/ui/services/cachedTotals.js`): Endless wins and the opponents won clear `DNSM.h.SummWinBonus`, so the win bonuses
  follow at once.
- **The game's placeholders stay out** (NAME_MAGNI, UNDER_CONSTRUCTION, Nonexistent_Sticker, "something World 7ish").
- **Names keep the game's short words:** a tier's Roman numeral (Sproutluck III), GMO and OG.
- **World 6's five systems have their drawings** (Lumi: "put all five in"): a sprout for Farming, a ninja's hooded
  head for Sneaking, a slime familiar for Summoning, the beanstalk, and the Emperor's crown.

### Classes on the same pieces (draft, 2026-11-23)

The masterclasses use the World 6 pieces and the Page standards; one page builder is new, for their four pages
(`masterclassParts.js`):

- **Each masterclass is one sidebar entry, its screens as tabs** (`UpgradesPage`): Grimoire (one page, the bones as small
  tiles over its upgrades), Compass (a tab per path: Elemental, Fighter, Survival, Nomadic, Abominations, the dust over
  each; then Medallions), Tesseract (Upgrades with the tachyons over them, Map Bonuses, a map shown by its monster) and
  Royal Armory (Upgrades, Resources, each world's as small tiles over the nodes that give them, Royal Statues, Outposts,
  Lil' Orblet Shop). Their automation is one entry
  in the Automation section, Masterclasses, with a tab per masterclass (Lumi, 2026-11-24); each masterclass page links
  to its own tab beside its title.
- **An upgrade list is the game's list in its order,** the bonus first, without the game's placeholders. An upgrade
  without a real max (999,999 in the game) shows its level alone and has no Max; Max all fills only the ones with a max.
- **An outpost is a map, shown by its monster** (2026-12-24, `royalOutposts.js`), under its world, with everything about
  it on the right: Glorified, its levels, its type, its slots, then its units and rank EXP under a heading each, two to a
  line (`under`). Its six slots stand there at once, the kinds for the picked one under them; one the Barracks hasn't
  opened says the level that opens it ("Barracks 3"). Units are a count per kind, as units of a kind on a map are alike.
- **What only one page changes at once stands on the right with nothing pressed** (`tools`), its numbers over its buttons:
  Populate's units per outpost, and Reset to the game's.
- **A number can have words for one value** (`says`): a node's −1 shows as "Empty". Left as it stands, it saves nothing.
- **A long cap takes the room of the − and +** on a narrow right side ("250 / 25000", `has-long-cap`), and the
  room at the picture's sides gives way to a long word: a name never breaks inside a word.
- **The four masterclasses have their drawings** (Lumi: put all four in): a clasped book with a small skull for the
  Grimoire, a ring and its needle for the Compass, a cube in a cube for the Tesseract, and a knight's helm for the
  Royal Armory.

### The Cheats page (decided 2026-11-25)

Every cheat that isn't on a system's page, in the same pieces (`views/Cheats.js`).

- **Nine groups, nine tabs in one row** at the table measure (60rem), Dangerous last. On a wide window the rows run in two
  columns, and in three where a list has 94rem (1920 px), so a tab is seen whole.
- **A row is the cheats panel's row** (`CheatRow`): the short name, what it does (or its command) small under it, then its
  field and its switch or Run, which end as far from the list's right edge as the names start from its left. Every row is
  56 px high, a little more with words. A field stands on the row's own line where it fits, under the name on a phone.
- **A row's arrow is right beside its switch or Run,** as in the cheats panel.
- **The switch alone says on or off:** no "On" beside it. Screen readers get the switch's state.
- **A field's hint starts with a capital** ("Amount"), here and in the cheats panels. A field for a number refuses anything
  else before it is sent ("Needs a number", "Not a number.", "0 or more.").
- **What a press did is said beside the command** (under it on a phone, and under a cheat's words), a switch's failure too, so
  nothing in the row moves.
- **Dangerous starts with its warning as one plain amber line.** Its commands ask "Click again", and another tab
  drops the question.
- **No Quick access:** no favorites, no recents, no stars (Lumi). Cheats that are on, pinned or set to start are on Home.

### World 7 on the same pieces (decided 2026-11-26)

World 7 uses the World 6 pieces and the Page standards (Lumi: yes to the direction and all fourteen drawings). The menu
stays as it was (Lumi: keep the structure until she decides on on-page tabs): Spelunking, Research, Gallery and Coral
Reef keep their parts as sidebar entries; Jelly Operator and Menagerie keep theirs as tabs, now `TabbedList` tabs found
by search, and Sushi Station is one page like the game's (below). Menagerie's first tab is "Overview" (Lumi's pick).

- **Its lists are pages of pictures** (2026-12-24, `UpgradesPage`; Sushi Station stays "like the game", Lumi's
  pick, with its upgrades as the same pictures):
  the Zenith Market, Clam Work, Coral Reef, Glimbo, Legend Talents, Minehead, Jelly Operator, Menagerie, Advice Fish,
  Gallery, Research, Spelunking and The Button. Research's grid is the game's board: its own squares, each drawn at its level,
  with the shape on it (without the game's pictures the level as a number, filled as far as it goes); an observation has
  its Insight Lv's colour, as the game draws it. _test (world-7-saves, world-7a-pages, game-picture-rows)_
- **The Fenceyard is the game's yard** (Lumi, 2026-12-22): the mobs standing on the page's black, nine to a line, their
  gene under their name; an empty slot is a faint +, one the game has closed a padlock. A slot opens on the right side
  (2026-12-26): its mob big, its gene and what that does, its power, Change mob and Move to storage; with nothing pressed
  the gene and the power of all. Every change writes a slot's four values as one, and a move writes both its places in
  one go or neither. _test (fenceyard-page)_
- **Has or hasn't is a clear or a dim picture**: Gallery's trophies ("In gallery"), Menagerie's unlocks and Caves'
  destroyed objects ("Discovered", grouped by cave), its switch on the right, and Add all or Unlock all with none pressed.
- **A doubler is a switch under the level** ("Doubled", with "1 of 3 used"), and a doubled one says ×2 after its level.
  "2 of 3 doubled" sits on the upgrades' heading. The Sushi Station's too.
- **A placeholder max is no max:** where the game writes 9,999 or 99,999 for "none" (Minehead, the Sushi and Spelunking
  shops, the Jelly Operator), the level shows alone, without a slash or Max (`realMax`), and the list has Set all.
- **A sushi's state is a step picker** (Not made | Made | Perfect) where it is pressed, and All to them stands
  there with nothing pressed.
- **A tool's number stands beside its button**: how many sushi the Knowledge XP is for, beside Add XP; the
  line under them says that it went in, or why it couldn't.
- **An empty list says so and shows no tools** (`ListPanel`'s `empty`: "No chapters found"), never "All 0".
- **Progress toward a goal is a line on the right** ("Now at 99" under a Menagerie mission's words, which have its
  goal); the slash stays for a cap.
- **In a folded table line a switch comes before its word,** so the switches line up whether the word shows or not.
- **A read-only number the game works out** (Menagerie's Lumi per hour) sits beside the title.
- **World 7's fourteen systems have drawings** (Lumi: keep them all): a pickaxe, an eye, a jellyfish, a cell, a trophy, a
  medal, a coral, a price tag, a clam, a fish, a minesweeper's flag, two passing arrows, a button and a nigiri.

### Account on the same pieces (draft, 2026-11-27)

The Account pages use the World 7 pieces and the Page standards. The menu stays as it was: Player's Levels, Attire Rack
and Wardrobe and the three Clickers stay sidebar entries.

- **A second way a page is split sits under the title, like a character:** the Task Board's worlds in a row of
  pictures (`PictureRow`), each its own task keeper at the game's size, feet on one line. The game's screens stay the
  tabs (Tasks, Achievements, Merit Shop).
- **A quiet fact sits under a row's name** (`RowTitles`' `note`): muted, the name's size, wrapping rather than cut off.
  The Event Shop's "Reenter town to see the 12 new storage slots".
- **A number the list's Set all must not touch** (a character's main level and money) stands on its own line above the
  skills.
- **Cards are the game's card screen** (What you press shows on the right): eight to a line, all regions one under the
  other, each under its name. The row of regions, with the game's own picture for each, jumps to one and follows the
  scroll. A tier is
  picked as the card itself in the game's six frames, each with the amount it needs; it sets the amount to that.
- **Outfits are pictures too, clear while their bonuses are given** (What you press shows on the right), the first bonus
  under each. A pressed one says its bonuses, then its stats, with one switch; stats of the same amount are one ("+10
  STR, AGI, WIS, LUK"). With none pressed the same place has All on and All off beside each other.
- **Characters are pictures of what they wear** (What you press shows on the right), as big as all of them fit. An outfit
  is picked as its picture; with no one pressed the same place is Give everyone, which asks before it replaces.
- **The Wardrobe is a grid of goals** (What you press shows on the right): each ready-made set is a picture of what it is
  for (a skill's sign or tool, the monster, what stands for money or damage), with how much it raises the one stat it is for ("+180%"). The pictures stand at once and the numbers fill in after
  them, in places kept for them. Under the goals come "What <character> wears now" (Make it perfect, Save as a set) and
  Your sets.
- **What a goal costs shows beside what it brings:** Also better in green, Gets worse in the soft red, the four biggest of
  each. It is the one place where a lower number is coloured, since the choice is about it. A set of the player's own has
  no main stat above it, so there it says Gets better.
- **A page with one button per thing keeps it in one place** on the right, full width, with one line under it: the
  question, what it did with Undo at the line's end, or why it couldn't. The answers stand where the button stood.
- **Parts of one press are pictures side by side, each on by itself** (`PressChoices` with `on`): the press leaves one
  out, its picture steps back and its word is "Left out". A set that only has some parts shows the others stepped back
  and locked ("The rest stays on").
- **More than the right side holds takes the grid's place** ("See every slot", then "Back to all goals"), under the same
  headings and in the same tiles; in a sheet it opens in the sheet. The numbers before and after and an hour of AFK stand
  there.
- **A name for something new is the one text field** (`data-name-field`, which the Fields check lets through), on one
  line with its Save.
- **A level is typed up to its real max** on the Upgrade Vault (#28: the max was only a note before). Its upgrades stand
  in the game's order, parted where the game parts them: after each Vault Mastery. An upgrade's text is the game's two
  lines as one; a part of it about something the game counts live is left out whole, never cut in the middle.
- **Bubba is one page as his screen in the game** (Lumi, 2026-12-24): what he has on a line of its own (meat, happiness
  with his mood's face, pats, coins), then Upgrades, Charisma beside Gifts, Dice and Smoked Meat as the game's pictures.
  An upgrade with free levels reads "Lv 99 + 215" and has a field for each; Levelling and Emulsified are the attribute's
  own switches. Set all picks its group on the right; an upgrade that gets no free levels isn't one of that group's.
- **Packs are the game's own banners and cards** (What you press shows on the right), dim while not owned; what is with
  one ("Buying", "Not bought", "Not out yet") stands at the end of its name's line, so nothing moves. A pressed one has
  its switch (Lumi, 2026-11-27: "it should be a switch like the rest"): on buys it, off marks it not received. The line
  under it says what that means now, before the flip: the free slots it needs, that its items were given before, or why
  it can't be switched (paid for, not out yet). Under it the items it gives, only those the game's code hands over; the
  rest is "the bonuses on the banner". Buy all asks first, since a full inventory loses what a pack gives. A pack without
  a picture is its name alone.
- **Storage is one page with four tabs** (Chest, Inventory, Bags, Storage chests; Lumi picked it from the concept,
  2026-12-24): what is carried and what gives the slots, on one press page. A bag or a storage chest is a tile in colour
  while it is used, and its switch stands on the right with why it can't go off ("Bought in the gem shop. The game adds
  it back."). Switching one reads the slots again, as its items moved. Use all reaches past the tiles (every bag on every
  character), so the quiet words beside it say so; it waits while the search hides some.
- **What a character holds is shown as the game's own slots** (`ItemSlot.js`, `item-slots.css`; Lumi picked it for
  Storage, 2026-12-21): square tiles in the game's order, the item's picture with its amount over the corner, its name in
  the tile where there's no picture. A slot is pressed like any picture of a press page: the right side has the amount,
  Change item and Remove, or the item list on an empty one. A padlock on the corner is the player's own lock in the game,
  a faint one alone a slot that isn't theirs yet.
- **What a slot held before stays one press away**: "Was Copper Bar" or "Copper Bar removed" with Undo, for that slot
  only, whatever was changed after it. Taken meanwhile, the item goes in the first free slot and the page follows it there.
  Every change here also stands in History ("Chest slot 5", "Empty → 250 Copper Ore"), a switch with its slots and Use all as
  one line each; undone there, the slot offers it no more.
- **A number belongs to the thing it was typed for.** An amount is saved only while the slot still holds that item, for
  that character; typed and not saved, it goes away with Change item or Remove instead of saving on what comes next.
- **The 3D Printer shows every character at once, as the game's printer does** (Lumi picked the layout "All
  characters"): a line each, five samples, the two prints, five samples. The same slots without their tiles: the pictures
  stand on the page with the amount under each, the prints larger and brighter, the samples a
  little darker with a faint line on both sides of the prints (her pick, 2026-12-22), an empty place is a dot. A press opens
  that slot's row under its character (item, amount, Print, and Stop or Clear); Print fills the first empty print, as in
  the game. On a phone a character's line folds to five, two and five.
- **The farm is its field** (Farming's Plots; Lumi picked "the field with Land Rank on one page", 2026-12-22): the
  plants stand on their soil as in the game, nine to a line with plot 1 at the bottom left, the overgrowth over a plant
  and its rank under it, and Land Rank's gold icons beside them, a line each. Nothing has a box; the open one gets the
  pictures' own outline. What an icon means is said on pointing, on focus and in its card. A press opens one small card
  beside the plant, never over it: the crop, the six pictures of its growth as a `StepPicker` (`art`), then its rows. The
  list's tray sets every rank or every level; Grow all is beside it. On a phone four fit a line, Land Rank follows
  under them, and the card stands at the top of the page with the plant in sight below it.
- **The Sushi Station is the game's own screen** (Lumi picked the layout "like the game", 2026-12-22): the slots on the
  left on their plates and over their fires, each sushi with its tier under it, an empty slot a dot; on the right the
  game's tabs with their button pictures, then Bucks, the shakers and Fuel, each saying in two words what it is for.
  Station (what lies on the slots now) and Collection (every sushi ever made) are two things, and each tab's line under
  the title says which it is. What is pressed shows under them on the shared right side (`PressSide`), over the page's
  cheats; in a lower or narrower window the game's part is one line over the slots. Fires and plates can't be changed: a
  pressed slot says what they do. Where fifteen columns would be narrower than a finger, the station is turned, a column to a line.
  _test (sushi-page)_
- **Chips shows the lab as the game's lab screen does** (Lumi picked "like the game", 2026-12-22): a column for each
  character, however many the game has, their seven slots from top to bottom, and the chips the account owns under them in
  pictures of their own. The slots stand on the page like the printer's. A pressed slot has its chip on the right side
  (2026-12-26), with Change chip (one the character may only have once says so) and Take out, and a pressed chip how many
  of it there are; with nothing pressed one amount for all. A slot of a higher lab level has a padlock and can still be
  filled. Names break between their words, never cut. A lower window gets smaller slots; a narrower one a line per
  character. _test (chip-saves)_
- **Each of the Tome's records wears what it counts** (2026-12-26): a gold nugget for the best nugget, the printed item
  for a sample, Killroy's skull, or the sign that thing's page has in the menu; never something that means another
  thing. The game has no pictures for them, so the page's own list says which (`PICTURES`), and every record has one, so
  the columns stay even. Beside it its name, never cut, with its value under it, four to a line. The ones that can be
  changed come first and open on the right with their picture big; the ones the game only counts follow under their own
  heading, quieter, and aren't pressed. _test (world-4-pages)_
- **The Map is its page** (Lumi picked it, 2026-12-22, #593): the world's own map from the running game fills the window
  beside the menu, as dark as the page needs and melting into it, so nothing has a box. Over its sky lie the worlds,
  each portal beside its name with Undo, Open all and Lock all, and under them the row of characters. The worlds are the
  picture row lying flat, no taller than words: as tall as the characters' it took a tenth of the map. The game's dots are the places, yellow open and grey locked. The
  hand gets a ring and a name; a press opens the only card, beside its dot, with the place's one switch. Where the way
  there is locked too, the switch's room asks "Only this one" or "All up to here", and the dots it means get the ring.
  Locking says first what it clears in the Death Note. A window too small for the map slides it under the line.
- **Account's systems have drawings:** a head and shoulders for Player, a folded map for the Map, a safe with its
  dial for the Upgrade Vault, a card in front of another for Cards, a gift box for Bundles, a chest with its clasp for
  Storage, a board with two ticks for the Task Board and a torn ticket for the Event Shop.

### Cheat words (Lumi, 2026-12-29: the line always in sight, picked over a hover label)

- **A cheat says what it does in one short line under its name,** the same in a page's panel, the Cheats area and on Home.
  `menu/cheatWords.js` is the only place the words stand. A cheat without a description shows its command there.
- **The line is what the code does,** checked in the hook and in the game, never taken from an old description. Plain
  words, one line beside a page at 960 px where it can be, no number that comes from a setting.
- **A second line only when something stays** after the cheat is off ("This stays in your save."), a tone brighter, and only
  where the cheat writes it or the game can save the changed value while the cheat is on.
- **The name opens the rest:** the words in full, how the game does it without the cheat, how strong it is where that
  can be set, and the command last. Beside a page it takes the list's place, as a cheat's strength does.
- **The searches find a cheat by its command and by its words.** The menu's search doesn't show the words, and lists what
  it found by them alone under In descriptions.
- **Every system panel and Cheats row has a description.** This includes Account, Worlds 1 through 7, Classes and
  all nine groups in Cheats. Home's pin picker also searches these descriptions.
  _test (cheat-words, cheats-tab, home-lists)_

### Settings, and how strong a cheat is (decided 2026-12-22)

- **Settings is one page** (`views/Config.js`), only for the injector itself: The game, Phone, then what is seldom touched
  under More, and the way to Raw settings. A group's name stands left, its rows right, with hairlines and no boxes; from
  1700 px The game is the left half, the rest the right one, each name over its rows.
- **How strong a cheat is, is set at the cheat** (`Strength.js`), from the arrow on its name: beside a page it takes the
  cheats list's place, with Back and the cheat's switch on top; on a phone it takes the page's place; in the Cheats
  area and on Home it opens over the page, at its row, where a press
  elsewhere saves what was typed and closes it; a value that isn't saved keeps it open and says why. A row with no arrow
  has nothing to set and no words yet.
- **Its values are plain words** ("5× faster", "Free", "Normal"), all in `config/strengthWords.js`: a name of up to four
  words, and one line only where the name can't say it. A test fails for a setting without words, or a reason to have
  none. Each stands in the menu's own field with its − and + (2026-12-26: as bare words nobody saw they can be changed),
  all as wide, on one line with the switches. Free and Reset come up left of the field when the row is pointed at or has
  focus, over the name's end, which fades out; on a phone once the value is tapped. A value that isn't the injector's own is lavender.
- **The unit is never in the text** (Lumi, 2026-12-29: one could delete the "×" or type over it). The field holds only the
  number; "At least", "×", "%" or "× cheaper" stand fixed around it in the same box (`NumberInput`'s `unit`), and the two
  read as one value in the middle. A press anywhere in the box selects the number. "Normal" and "Free" stand at rest;
  while the field is open it is their number (1, 0) with its unit. A number typed with its unit ("8x faster", "150%") still
  saves. The unit is the field's description for a screen reader. _test (strength)_
- **A floor is a number too** (2026-12-29, a player had to edit code to change one): "At least 200%" in the same field,
  with Normal and Reset beside it. The line under the name says what it is of ("More damage."), never the number.
- **A value that is code** says Boosted (in a calm list its switch alone says it), or Custom once somebody wrote it, with a
  switch. The word opens the code in
  Advanced › **Raw settings**, the searchable list of every setting as the file has it; code is shown nowhere else.
- **A list of ten values or more is a calm one** (Lumi, 2026-12-29: the long lists were cramped and hard to read; shorter
  ones stay as they are). Its groups stand under a full heading for what the values do for the player (Fighting, Lab,
  Alchemy), with more air, and its fields have no − and + (the arrow keys step) but still their ground. Where the names
  are the game's own (Mainframe, Chips), what a value does is the name and the game's name stands small under it.
- **Where most of a list's values are a floor,** one line over it says so ("If your own value is higher, it stays.") and
  its fields say only the number: "100%", "1.2×" (never "1.2× yours"; Lumi, 2026-12-29). Any other list has no such line.
- **Boost all and All normal** stand over a calm list; the one that holds now is lavender. All normal gives every value back
  to the game. Boost all changes only what is at normal: to the player's own value from before All normal, else to the
  injector's boost. A value the injector leaves alone (Room for chests) stays; where it leaves the whole list alone (Meals)
  each gets 2×. Both save once, offer Undo beside them, and say there why a save failed.
- **A calm list has no pictures,** unless every single row has a real one of its own in the game. None has yet.
- **A value nobody gave words** still shows, last and under no heading, and a test fails until it has them.
  _test (strength, strength-words)_
- **Each setting saves on its own,** on Enter or on leaving its field, a switch or a pick at once, to config.custom.js
  and then the running game (`saveConfigPart`), and shows what reads back. A value that can't be saved is refused at its
  row; Escape puts the saved one back.
- **"Restart to use this"** stands, in amber, only at a setting that isn't what the injector started with.
- **An automation's settings are on its page** in the Automation section, in that page's rows.
- **Settings' drawing** is two sliders, Raw settings' a pair of braces.

### Account Options (decided 2026-12-24)

- **A line per slot, all as high:** its number in the game, its name over what it does (cut to one line), its value at
  the right edge. The picked slot stands beside the list from 1280 px with its whole note, its warning and its field
  (`detailSide.js`, the field of a pressed picture); in a smaller window it opens under its line. Nothing in the list
  is edited in place, so nothing moves and no field is hit by accident.
- **A value that wasn't saved** says so on its line once another slot is picked, and aloud: "Not saved", "Not undone", or
  "May have saved" and "May be undone" where nobody knows.
- **A slot the menu's search opens** is picked; a guess it opened stays in the list until Hide AI guesses is flipped.
- **The side keeps what is being typed** when the window crosses 1280 px, focus and all, and nothing is saved by it. In a
  field Escape takes the draft back first; without one it goes back to the slot's line.

### History (decided 2026-12-24)

- **Three lists, one shape:** Game (what the pages saved), Backups (earlier saves) and Settings (the menu's own). Each
  stands under its days. History opens Game right away. From 1280 px the picked line's detail stands
  beside the list, where Raw settings has its picked setting (`detailSide.js`), and stays in view while the page
  scrolls. Nothing in the list moves. In a smaller window it opens under its line.
- **The newest change shows there** until another is picked; what the player touches there stays when a newer one comes.
  Backups says to pick one: a compare reads the whole save.
- **A change is a picture and words:** what it is, then what it was and is ("4*Fiona · Chip slot 2", "Empty → Poker
  Chip"), as the page itself says it: a pick by the option's name without its hint ("Lava → Eclipse"), a number as its
  field shows it (kills, not the game's countdown). A press on many names them ("Power, Speed and 30 more → 120").
  A press page's things go by their picture's name on their own; a page says the rest with its write (`says`, `thing`),
  and marks what only goes along (`beside`), which isn't listed but undone with it. A slot that holds a code is read in
  `changeWords.js`. A value nobody has words for says "Changed". Never a path, a code or -1.
  \_test (change-words)*
- **What nobody did isn't listed** (the golden food the Wardrobe notes by itself), and Undo all sends only what its line
  shows.
- **Backups is for when something broke:** the picked one has Go back to this on top, then what is different now, what
  can be put back first. Going back replaces the whole save, so it asks in the note's place (`ToolsTray`), and nothing
  under it moves. _test (save-copies-page)_ "Your settings before 3.0" asks the same way, on its line.
  _test (config-history-page)_
- **A line's values are drawn once it is picked,** so a full log (300 actions, thousands of values) opens at once.
- **Undo and Undo all are as wide,** so they stand in one column. What a refused Undo says stands beside the list,
  at its top; the line says "Not undone". A question it asks is gone once another line is picked.
- **A key's press on a line goes on into its detail,** and Escape back to the line: its buttons stand after the whole
  list. A copy pressed again is compared again.
- **A line is said in the page's words** ("Wardrobe: Fiona's golden food"), never the file's key.

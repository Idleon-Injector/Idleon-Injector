# Design decisions

Record a decision, its reason, and its trade-off here. Include alternatives when they are known.
Do not infer historical intent from the implementation or maintain a second description of its behavior.

## Keep documentation thin

Decision: use docs for navigation, domain language, design rationale, and user workflows or safety guidance.
Keep implementation contracts beside their source when an explanation is necessary.

Why: descriptions of algorithms, field lists, startup order, and copied code can drift independently of the code.
Names and structure should make the implementation understandable.

Alternative: maintain a separate implementation reference or tutorial for each module.

Trade-off: contributors must read source for exact behavior. A small [architecture map](architecture.md)
provides entry points without duplicating it.

Update the map when a top-level area or runtime boundary changes. Define new terms once in the
[glossary](glossary.md). Update an existing decision when its trade-off changes.

## Preserve original method side effects

Decision: method hooks follow the base-first convention.

Why: the original game method may update state as well as return a value.
Replacing its result must not silently skip those side effects.

Alternative: return a cheat value before invoking the original method.

Trade-off: the original work still runs even when its result will be overridden.

Source: [hook core](../src/cheats/core/hooks.js).

## One way to hook the game

Decision: a game hook is a `defineHook` declaration in a file under `src/cheats/hooks/`, on a game method or on a
property of game data. The core does the patching, installs each hook on its own, reports a missing target, never
patches an object twice, re-applies every hook after character select and installs early hooks before setup. The build
finds the files by scanning the folder. Hooks on the same method wrap in the order they are declared, so they share a
file.

Why: the code hooked the game seven different ways, guarded against patching twice three ways, and needed an edit to
`proxies/setup.js` for every new hook. A contributor now adds one file and gets the core's guarantees.

Alternative: keep per-file setup functions listed in `proxies/setup.js`, or a generated import list kept in sync by a
check. Both make every new hook edit a shared file.

Trade-off: the folder scan happens in the build (a rollup step), so the test harness imports the same file list
itself. A hook that must change state or arguments while the game's method runs, or skip it, declares `around`, which
steps outside base-first; each says why in a comment, and they should stay rare. A hook on game data either puts an
accessor on the property (a getter, or get and set handlers) or replaces the object it holds with a Proxy, for data
read by any index; the old `createProxy` helper and its `_isPatched` guards are gone. Some around hooks still swap a
value for the length of one game call (the chest during a storagecap deposit, a player's growTo while it inits); that
swap is part of the handler, not a hook of its own.

Source: [hook core](../src/cheats/core/hooks.js), [example hook](../src/cheats/hooks/_example.js).

## Let the game go on after a one-off timer failure, never with a broken save

Decision: catch an error in a game timer, tell it like any uncaught one, and let the game go on. Let the error stop the
game as it always did while a character loads, while the local or the cloud save is written, and when one timer has
failed for 5 seconds' worth of its turns in a row (at least 3). The crash rescue then loads the game again.

Why: the game catches errors in its events but not in its timers, so one failing timer, the game's own or one of our
hooks', froze it for good. But its regular cloud save is the last thing a one-second timer does, and a cloud save that
breaks off keeps later ones from working: going on there would look fine and lose hours.

Alternative: guard every timer all the time, or only our own hooks.

Trade-off: a freeze is still possible, and with the crash rescue switched off it stays one.

Source: [Freeze guard](../src/cheats/core/freezeGuard.js).

## One row per cheat, and a generated config.js

Decision: a cheat is a `defineCheat` row in a file under `src/cheats/cheats/`, found by the build the way hooks are.
The row carries the command, its message, its parameters, whether it is dangerous and its settings with their
defaults and descriptions. `config.js` and the WebUI's setting descriptions are generated from the rows plus the
injector's own settings (`npm run config:generate`); the check fails when either is out of date.

Why: adding a cheat meant editing up to five files, picking one of five registration styles, and keeping `config.js`
and a separate descriptions list in step by hand, which had drifted (settings without descriptions, descriptions of
settings that no longer exist).

Alternative: keep `config.js` hand-written and only check it against the rows. Contributors would still edit two
places, and the core settings would have no single source.

Trade-off: `config.js` stays in the download for players and the updater, but nobody edits it, and its
in-file comments are now the setting descriptions. The descriptions also ride along in the cheats bundle.

Source: [registration](../src/cheats/core/registration.js), [example cheat](../src/cheats/cheats/_example.js),
[generator](../scripts/config-file.mjs), [core settings](../src/modules/config/coreSettings.js).

## Preserve editable row identity

Decision: keep editable Account rows stable when their values change.
Choose simpler rebuilding only where losing transient input or feedback state is acceptable.

Why: rebuilding an active row can lose focus, draft text, or write feedback.

Alternative: rebuild the whole section whenever any row changes.

Trade-off: stable rows require explicit value updates and collection reconciliation.

Source: [Account components](../src/ui/components/views/account/components/),
[Account shared helpers](../src/ui/components/views/account/accountShared.js).

## Share the lifecycle of simple Account lists

Decision: use one page module for single-section numeric lists, while each Account page owns its game reads
and entry definitions.

Why: repeated load, reconciliation, and value-state coordination should have one owner.

Alternative: repeat that coordination in each page or generalize every Account editor into one module.

Trade-off: simple lists share a fixed layout and row lifecycle; custom layouts retain their own composition.

Source: [Number lists](../src/ui/components/views/account/components/NumberList.js).

## Share staged editing state across layouts

Decision: let one field editing module own drafts and write outcomes for scalar and multi-field editors.

Why: focus preservation, cancellation, and verified commits need the same rules across layouts.

Alternative: maintain the editing lifecycle separately in each layout.

Trade-off: layouts retain formatting and controls, while custom writers must return every field's verified value
or cancellation. Failed writes retain committed UI values until a refresh, including when a game batch partly
succeeds. Completion callbacks run after the verified commit; their failure retains those values and reports an error.

Source: [Field editing](../src/ui/components/views/account/useFieldEditor.js),
[Numeric editing](../src/ui/components/views/account/useNumericEditor.js).

## Give frontend Monitor subscriptions one owner

Decision: let the frontend Monitor module own subscription bookkeeping, path identity, and runtime lookup.

Why: Search actions and rendering should not coordinate transport identifiers or maintain a second subscription ledger.

Alternative: repeat that coordination in Search, its render modules, and the store.

Trade-off: Search retains saved snapshots and activation timing, while WebSocket connection replay stays with the transport.

Source: [Frontend Monitors](../src/ui/state/liveMonitor.js).

## Keep Search scan sessions outside rendering

Decision: let a scan session module own scan transitions, request construction, scope, and comparison baselines.

Why: consecutive scans should be testable without rendering the Search view. Editing displayed values must
not change the baseline used by the next comparison.

Alternative: keep scan coordination in the view alongside editing, filters, and saved results.

Trade-off: the view supplies reactive output state and presents feedback. Pagination, saved results,
and input controls remain view concerns.

Source: [Search scan sessions](../src/ui/components/views/search/scanSession.js).

## Give server Monitor lifecycle one owner

Decision: let a server Monitor module own subscriptions, shared game hooks, retries, history, and cleanup.
Keep socket messages and serialization in the WebSocket module.

Why: lifecycle races should be testable without constructing sockets or emulating CDP expressions.

Alternative: keep Monitor coordination inside the WebSocket module.

Trade-off: the Monitor module accepts GameBridge, state delivery, and a clock. The existing lifecycle
tests use controlled adapters without exercising socket transport.

Source: [Server Monitors](../src/modules/server/monitor.js).

## Bring a crashed game back, never a slow one

Decision: the injector loads the game page again when its process died, when its picture loop has ended, or when its
pictures are gone (the loop: two checks, 10 seconds apart; the pictures: two looks, 2 seconds apart). After two reloads less than 10 minutes apart it stops
and says so.

Why: none of these heals by itself. In the first two nothing saves, so a reload loses nothing more; in the third the
game still runs, so it saves first, and only a save that got through lets it be loaded again. Until then (offline, in a
dungeon) it plays on unseen and the save is tried again. With no save possible from that page at all (the cloudz cheat, a
second account) there is nothing to wait for. Nothing is judged by time or by how the screen looks: the loop is
asked, and lost pictures are told by a canvas of our own and a sample of the game's, painted before and empty now. So a
slow, loading or saving game is never taken for a dead one.

Alternative: heal the pictures in place. The cut frames could be cut again, but text, map layers and pictures the game
painted itself exist nowhere else.

Trade-off: a player who stays offline keeps the black screen until they load the game again themselves; the page says so.
`injectorConfig.crashRescue` turns it off.

The page tells the player from the first look on, in plain text, since a player in front of a black window closes it, and
that is what loses progress. After a crash with nothing left to write on, it says so once the game is back.

Source: [Crash rescue](../src/modules/game/crashRescue.js), [its words](../src/cheats/core/rescueWords.js),
[frame watch](../src/cheats/core/frameWatch.js),
[picture watch](../src/cheats/core/pictureWatch.js).

## Share Royal Guard behavior outside views

Decision: keep Royal Guard unit rules and reset operations in a shared domain module.

Why: Armory and Outposts need the same behavior without importing each other's view implementation.

Alternative: keep shared behavior exported from the Outposts view.

Trade-off: the domain module still uses the existing account helpers and game API.

Source: [Royal Guard domain](../src/ui/components/views/account/royalGuardDomain.js).

## Make an actor's parts when they are asked for

Decision: an actor's pictures and hit boxes are made by the game's own code, but only when the game reads them, and
monsters of one color share a recolored frame. Both sit in the cheats' core: they change nothing a player sees and need
nothing from a cheat.

Why: the game makes 253 of each for every monster and recolors every frame of every monster again. That is a freeze on
each map change and most of the memory an actor takes.

Alternative: keep removed actors and use them again, which also has to reset everything the game left on them.

Trade-off: both rely on how the game's engine reads those parts. They check that first and step aside when it changed.

Source: [actor parts](../src/cheats/core/actorParts.js) and [shared tints](../src/cheats/core/sharedTints.js).

## Limit the drawing, not the game's rounds

Decision: the 60 fps limit runs every round of the game's loop and leaves out only the last part, placing and drawing
the pictures. It sits in the cheats' core: it belongs to the game's loop, not to a game system.

Why: some of the game's counters go by its rounds, not by time. Fewer rounds would slow those down.

Alternative: the game's own frame time (`framePeriod`), which skips whole rounds.

Trade-off: less is saved than with whole rounds left out, because the steps and overlays still run each time.

While the limit is on, the Steam game's title bar holds its endless fade still. That fade redraws the whole window at the
screen's own rate, so the window kept redrawing about 85 times a second while the game drew 60.

A minimized game draws once a second in the same way, not never: the game lets go of removed pictures only while it
draws. A window that is only covered isn't told so on Steam, so it draws as usual.

Source: [60 fps limit](../src/cheats/core/fpsLimit.js).

## Hand the game its quests in order, not a finished list

Decision: the quest list is still sorted by the game. The injector only hands it the quests in the order that lets its
sort finish at once. It sits in the cheats' core: it changes nothing a player sees and needs nothing from a cheat.

Why: the sort freezes the game on every map change, but the list has to stay the game's own, also after an update that
ranks quests differently. A wrong order from us only makes the game's sort slow again.

Alternative: write the finished list ourselves, which is a little faster and wrong once the game's ranking changes.

Trade-off: the ranking is written down a second time, only for speed.

Source: [quest list](../src/cheats/core/questList.js).

## Decode game catalogs in focused helpers

Decision: share jar-gem catalog decoding between command execution, list output, and autocomplete.

Why: these callers need the same game-data layout and stable definition indices.

Alternative: repeat the parsing in each caller or combine unrelated catalogs into one module.

Trade-off: callers still own presentation and command-specific mutations.

Source: [Jar-gem catalog](../src/cheats/helpers/jarGems.js).

## Batch bulk-write verification reads

Decision: verify bulk writes with one separate batch read, using the existing typed comparison in the UI.

Why: verification requests should not grow with the number of successful writes.

Alternative: verify within the write evaluation or issue a separate read for every value.

Trade-off: verification still observes state after the write request. Batches remain non-atomic and report individual failures.

Source: [UI game API](../src/ui/services/api.js), [state accessors](../src/cheats/api/stateAccessors.js).

## Keep game-path policies explicit

Decision: keep Account value operations, Monitor property checks, and raw Search traversal in the shared path module.

Why: path interpretation and validation should have one owner while callers keep their distinct requirements.

Alternative: merge every traversal into one behavior or leave checks spread across callers.

Trade-off: raw Search paths remain explicit, value operations can address missing properties, and monitoring requires a watchable property. CLI inspection and cheat-state traversal retain their separate conventions.

Source: [Game paths](../src/cheats/utils/pathResolver.js).

## Keep configuration persistence with configuration loading

Decision: let the configuration module save UI overrides and update its loaded state after a successful write.

Why: default filtering, serialization, and disk persistence need one owner alongside configuration loading.

Alternative: keep save logic in the HTTP route.

Trade-off: the save operation requires loaded configuration. Routes retain request validation and HTTP responses.

Source: [Configuration manager](../src/modules/config/configManager.js).

## Keep Session update rules outside HTTP handlers

Decision: let the configuration module own Session update parsing, live-object merging, and game synchronization.
Keep request validation and HTTP responses in the route.

Why: game synchronization can fail after server state changes, so one module should own that partial success.

Alternative: keep mutation and game synchronization coordinated by the HTTP route.

Trade-off: live configuration references stay shared, and server changes survive failed game synchronization.
A save writes the file first; the game failing to take it doesn't undo the write.

Source: [Configuration manager](../src/modules/config/configManager.js).

## The injector's configuration is the one the game gets

Decision: after a cheat runs, and whenever the WebUI reads the configuration, copy the settings the game changed
itself into the injector's configuration. A save merges what it is sent into that configuration and sends it to the
game, and every game load is injected from it. A broken `config.custom.js` is reported and kept as a copy when the next save replaces it.

Why: the game changes its own settings (`nomore` lists, `<cheat> <value>`), saves from different views sent
different parts, and a reload got the startup settings, so the injector, the file and the game drifted apart.

Alternative: send every change through the WebUI. Commands typed in the game or the CLI would still be lost.

Trade-off: values without a JSON form stay in the game: functions, the `multiplestacks` Map and `fix_save`'s copy.
A `nomore` pattern travels as `"/source/flags"`; only list items in that form are read back as patterns.

Source: [Configuration manager](../src/modules/config/configManager.js).

## Pages save only their part of the configuration, file first, one at a time

Decision: a page that keeps settings sends only the settings it changed, built from a read taken in its turn. It
goes in one save, which writes `config.custom.js` first and then takes it into the session and the game, and the
page shows the read after it. The
menu's configuration reads and saves, Settings' included, run one at a time in the order asked.

Why: pages that saved the whole configuration put back what another page changed in between, and a page that
updated the session first had to take a failed file save back by hand, which erased a list another tab had saved.
The file goes first because the server takes a save into the session only once the file is written.

Alternative: keep the session first and take the change back when the file save fails.

Trade-off: a list is saved whole, so another browser tab's save between a page's read and its save is still lost.
A file save that worked while the game didn't take the change leaves the change saved, with the reason said.

Source: [API service](../src/ui/services/api.js).

## Share the game-helper transport

Decision: route server, CLI, and WebSocket helper calls through GameBridge.

Why: argument encoding, context binding, and protocol result decoding should have one owner.

Alternative: construct evaluation strings and decode CDP responses in every caller.

Trade-off: callers still choose helper operations and own user-facing errors. The bridge accepts a runtime dependency so isolated fixtures can replace the live connection.

Source: [GameBridge](../src/modules/game/gameBridge.js).

## Move command suggestions incrementally

Decision: allow command definitions to own suggestion providers, migrating command families incrementally.

Why: the command and its suggested parameters should use the same domain knowledge.

Alternative: keep every command's suggestion logic in the shared autocomplete builder or migrate all commands at once.

Trade-off: the shared builder retains ordering for migrated groups alongside legacy groups. Provider presence does not imply that the bare command should be hidden.

Source: [Command registration](../src/cheats/core/registration.js), [world commands](../src/cheats/cheats/worlds.js).

## Register HTTP routes by responsibility

Decision: let focused registration modules own game, cheat, search, configuration, and update routes. Keep one router and one game bridge per API setup.

Why: handlers should sit beside related validation and lifecycle state without sharing every dependency in one closure.

Alternative: keep one large registration function or add mounted sub-routers.

Trade-off: registration spans multiple modules. They retain the existing request contracts, shared configuration references, and update response timing; splitting routes does not reduce game round trips.

Source: [API setup](../src/modules/server/apiRoutes.js), [route modules](../src/modules/server/routes/).

## Keep update orchestration outside callers

Decision: let the updater module own cached checks and preparation coordination, using the existing
release checker and archive preparation modules.

Why: HTTP and CLI callers should not coordinate release checks with archive preparation themselves.

Alternative: keep cached checks and preparation coordination in the update route.

Trade-off: each updater owns its check cache. Startup and CLI checks use fresh instances; the HTTP
route retains its instance and controls the response-before-exit handoff.

Source: [Updater](../src/modules/updateService.js).

## Verify an update completely before replacing anything

Decision: every release publishes a `SHA256SUMS` asset in `sha256sum` format. The updater refuses an
update when that file, the archive's line in it, or a match is missing, and copies files by their exact
path in the archive. It checks everything before the install changes, and the replace script restores
every file if one copy fails.

Why: a download that is damaged, cut short, or holds the wrong file must not leave a half-updated install.
The checksums come from the same release as the archives, so they catch damage, not tampering: whoever can
replace a release's archive can replace its `SHA256SUMS` too.

Alternative: trust the download and copy whatever files are found.

Trade-off: a release published without `SHA256SUMS` cannot be installed by the updater, only by hand.

Source: [Release archive preparation](../src/modules/autoUpdater.js).

## Ship an allowlist, not the repository

Decision: each release archive holds only the files on an allowlist (the binary, `cheats.js` and `config.js`),
and the release refuses to publish unless all four platforms' archives and their `SHA256SUMS` exist.

Why: the archive used to ship the whole checkout, `.git` included. A player gets only what runs, and every
platform gets the same release, so the updater never finds a release without its download.

Alternative: copy the checkout and exclude what shouldn't ship.

Trade-off: a new file that must sit beside the binary needs an allowlist entry, or it never reaches players.
If GitHub has no runner for one platform, the release waits until that job is re-run.

Source: [Release packaging](../scripts/release.mjs).

## Build the menu from page declarations

Decision: each menu page declares itself with `definePage` in its own file under `src/ui/pages/<world>/<system>/`.
The web server lists that folder and the menu imports every listed module.

Why: a new page is a new file, without editing shared tab lists, so page pull requests stay small and safe to merge.

Alternative: keep hand-maintained tab lists per world, or generate an index at build time (the UI has no build step).

Trade-off: the server reads the folder on each menu load, and every page module loads at start, as the Account tabs
already did. The worlds and their system names stay a core list, so a page can only join a known system.

Source: [menu model](../src/ui/menu/menuModel.js), [page route](../src/modules/server/routes/pages.js).

## Answer every cheat with one result shape

Decision: the cheat dispatcher answers `{ ok, message }` for every command, and `/api/toggle` passes it on.
A command that throws comes back `ok: false` with the error's message; the stack stays in the game's console.
A request may carry `on: true|false` to set a toggle cheat instead of flipping it, and a cheat that arrives before
setup has the game's data waits for setup.

Why: callers told failures from successes by parsing `"Error: …"` strings, so most showed a thrown cheat as a success,
and a flip-only API let a double click or a second tab turn a cheat back off.

Alternative: classify each command's own messages, which waits for the command model.

Trade-off: a command that returns a failure as plain text (for example "No item found") still answers `ok: true`.
Commands with their own function ignore `on`.

Source: [command registration](../src/cheats/core/registration.js), [cheat routes](../src/modules/server/routes/cheats.js).

## Keep save copies on the player's PC, restored value by value

Decision: a hook on the game's cloud save keeps a copy of the save in the page; the server takes it over CDP every
30 seconds and stores one gzipped file per copy, named by time and character. It keeps every copy from the last 24
hours and the newest of each day for 30 days. A restore is a fork, not an undo: the server copies the save as it is
("Before restore"), writes the selected values through the same game helper as the write-many route (each read back
and checked), then copies the save again ("Restored from ..."). Going back is restoring "Before restore", like any
copy; a restore's own copies stay their 30 days. Gems and bundles received from the server, the time-away stamps and
the cloud save counter are never restored, and neither are the gems owned or bought once gems came from the server
after the copy (a gem that comes in between the plan and the write refuses the restore).

A list or map whose length changed goes back whole when the copy is from the same game version (the game ran with it),
and from any version when it is one the player's play makes longer (`GROWS`: the hat rack, the Slab, jars). The other
lists are tables the game reads by place and an update makes longer: from another version, the places both have go back
and the ones the update added stay. A restore says "Restored everything." only when the game read every value back as
written; else it names what is still different. A character is never added or taken away.

Why: game-side code makes no network calls, and the server already talks to the game through `Runtime.evaluate`, so
a pull needs no new channel. Writing into the game's own maps and arrays keeps the injector's proxies and the game's
classes, and the values the game reconciles with its server on load would otherwise be granted twice (or, for gems
bought since the copy, lost). An undo of a restore would be refused whenever the game moved a value since; a copy
from before it always goes back.

Alternative: a CDP binding that tells the server at once (a second way to talk to the game for one feature), or the
Monitor's WebSocket (a listed exception for its own feature). A one-click restore of the whole save waits until a test
shows the game picks it up on reload.

Trade-off: a copy waits up to 30 seconds in the page, so closing the game right after a save can lose that copy.
A copy is only compared or restored while the character it was taken on is in play. A restore ends with a cloud save
(`window.saveNow`), or says to keep the game open. The game's cloud save leaves out most of a character not in play, so
what was written there is added to it by the game's own entries ([other characters](../src/cheats/core/otherCharacters.js)).

Source: [save copies](../src/modules/saveCopies.js), [routes](../src/modules/server/routes/saveCopies.js),
[game side](../src/cheats/core/saveCopy.js).

## Keep config copies beside config.custom.js; each change is undone through the settings save

Decision: each write of config.custom.js leaves a copy of the file as written in `config-copies/`, one .js file per
copy named by time. A save less than 5 minutes after the newest copy replaces it, so a burst of changes is one copy; a
save that changes nothing adds none. The file as it was before a save that no copy has (the first save, or a file
edited by hand) is kept first, so every change has a before. Copies are kept like save copies (24 hours, then the
newest of each day for 30 days, and the copy an undo followed while the undo is kept). History › Settings shows each change: what differs between a copy and the copy
before it, read as a start reads config.custom.js and compared by written text, each startup cheat on its own. Undo
puts the values from before back through `saveConfiguration` (its copy is the undo's own change, so an undo can be
undone), refuses when a value changed since, and turns a startup cheat it turned back on or off in the running game.
The file an older injector wrote, kept once as config.custom.backup.js, is "Your settings before 3.0", put back the
same way, and is never pruned.

Why: settings save on every change, so the file alone keeps no earlier version, and a player lost theirs. A list of
copies to compare read as "go back to this time", which players took for "undo this change" (Config copies, #463):
changes with Undo, like History › Game, say what happened and what Undo does. The file holds functions and
patterns, so only its written text compares them truly. Going through the settings save keeps one way to change
settings: the running game gets them, and the menu shows them.

Trade-off: a setting a page added (no value before) can't be taken away (a save merges and never removes one), the
steps inside a burst are not kept, and pruned days' changes merge into one.

Source: [config copies](../src/modules/configCopies.js), [routes](../src/modules/server/routes/configHistory.js).

## Work out Attire Rack bonuses with the game's own stat code

Decision: `wide attire` adds the chosen outfits' stats by running the game's stat method again with the attire slot
holding a made-up outfit (the worn one's stats plus the chosen ones'), and adds their bonuses to the game's bonus map.

Why: the game's calculation keeps its class rules, equipment modifiers and rounding, so the injector keeps no second
stat formula.

Trade-off: the TotalStats hook runs around the game's method and refills its stat cache, so it is the one hook on that
method that must stay innermost.

Source: [Attire Rack bonus](../src/cheats/helpers/attire/rack.js).

## Apply Wardrobe loadouts as page saves

Decision: the game side only plans a loadout (`readComputed("wardrobe", "preview")` returns its path writes); the
Wardrobe page saves them through `writeManyVerified`, then runs `wide wardrobestats`, reads the food stacks from
`readComputed("wardrobe", "food")` and saves them the same way. Perfect Equipped from the page goes the same way;
`wide perfectequipped` still does it at once.

Why: a page save is in the change log, so a loadout can be undone from History or Undo all, and a write the game
refuses is said where the player applied it.

Trade-off: #2 rolled the whole loadout back when one value didn't land; a page save keeps what landed and Undo puts it
back. #2 also put the vanilla prayers back when `w3 prayer` turned off, by redefining that cheat's state; the 3.0
rules forbid that, so applying the loadout again with the cheat off (or Undo) does it.

Source: [Wardrobe planner](../src/cheats/helpers/wardrobe/planner.js).

## Let each Wardrobe part be kept as worn

Decision: on the Wardrobe page each part (gear, tools, food, prayers, lab chips, cards, obols) can be left out, saved in
`cheatConfig.wide.wardrobe.parts`. A part left out is not in the plan: no writes for it, and its preview
section says it is kept. Food kept as worn keeps its stacks too.

Why: a player switching between a skilling and a fighting loadout often wants only some parts to change, such as cards
and prayers, while keeping the gear and obols they wear.

Trade-off: the parts are account-wide, not per loadout, so a loadout picked later also leaves them out.

A predefined loadout may also name its own `parts`: the masterclass sets (Arcane Cultist, Wind Walker) list only
`gear` and keep every slot but the weapon and rings, since nothing else the character equips moves masterclass damage
or drops. A part is changed only when the page and the loadout both allow it, and the page shows the parts the
loadout leaves alone as left out and locked.

A loadout never takes more than the account has or lowers what is worn: a lab chip goes on while the account owns more
copies than all its characters wear (and once per character where the game says so), a masterclass item is rebuilt only
when no stat of the worn one is higher, and an item the game hasn't released is refused.

Source: [Wardrobe planner](../src/cheats/helpers/wardrobe/planner.js).

## Compare a Wardrobe loadout with what is worn

Decision: once a loadout is pressed, the page reads `wardrobe.compare`: the game's stats for skilling, fighting and the
character's masterclass, as worn and with the plan put on for the reading only (the same put-on-and-back as the food
capacity), and an hour of the character's AFK activity by the game's own AFKgains math (resources or kills, and EXP).
The page shows the four stats that gain the most and the four that lose the most, and every one that moves with the
slots.

Each predefined loadout names the one stat it is for (`main` in the presets). The grid shows that stat's gain for every
loadout at once, from `wardrobe.gain`: the same comparison for one stat, one loadout per call, with a pause between two
calls, so the game never stands still for the whole list.

Why: a loadout's name says what it is for, not how much it helps this character, nor what it costs elsewhere.

Trade-off: the hour leaves out food time and the fishing toolkit's split, so it is a rate, not a forecast; a character
not on an AFK target gets the stats only.

Source: [Wardrobe compare](../src/cheats/helpers/wardrobe/compare.js).

## Leave the game's own tables out of its save on the PC

Decision: the game's save in the browser no longer holds its two fixed tables (`CustomLists`, `CustomMaps`), and when a
write fails, the save before it is put back. This only happens in a run where the game was seen filling both tables
itself; otherwise its save stays as it is, and the help report says so.

Why: the game writes that save every 30 seconds. With the tables it is 5.1 million characters: a freeze of about 0.13
seconds each time, and so close to a browser's limit (5.24 million) that a growing account stops fitting, which left no
save at all. The tables are the same for everyone, and the game fills them before it reads its save. So it reads the
smaller save without the injector too.

Alternative: write the save less often, or pack it (then the game can't read it without the injector).

Trade-off: a game update that keeps something of the player's in those tables would lose it; nothing in today's game
does. The cloud save never held them, and the save copies and the save check read the running game, not this save.
`cheatConfig.smallSave` turns it off.

Source: [Small save](../src/cheats/core/smallSave.js).

## Show game pictures only from the running game

Decision: a pet's picture is read from the game's own sprite in the page (`getPetPicture`) and handed to the menu by
the server: frame 0 as a PNG for the card, its idle frames as one strip for the hover. Nothing is written to disk, and
no game picture goes into the repo, CI, the page shots or a PR. Without a picture (no game, the fake game, the game's
monsters not loaded yet at character select, an unreadable canvas) a pet shows its name as before. A gem shop pack's
picture, its shop banner, comes the same way from the images the game loads at start (`getBundlePicture`); a pack the
game's files have no picture for isn't sold yet, which the Bundles page reads instead of a list kept by hand. Small
pictures (cards and their tier frames, items' own icons, talents, the Royal Armory's resources, the Death Note's skulls
and the world map's dots from the letters of the game's fonts) come several to a strip (`getGamePictures`): the menu names a known kind and plain
names (for an item, an id the game's item list has), the game draws only files and letters it has, never a path the menu
gives. The menu pages' own pictures (3.1) are fixed lists of names there: single files, things standing in a town (the
first frame of a sprite's sheet, found by the animation's name, so the town needn't be loaded), and the worlds'
backgrounds and maps, which come one at a time as the game's own file. The game hands them over uncut; cutting, edges and
darkening are the menu's work. Any monster's picture comes the way a pet's does, by its key (`getMonsterPicture`: the Death Note's mobs).

Why: the art belongs to the game. Taking it from the game on the player's PC means the injector ships none of it.

Alternative: a picture set kept in the repo or downloaded from a wiki, which would ship the game's art.

Trade-off: no pictures without a running game, and none at character select, since loading the monster sprite there
stalls the game for about a second. The server asks the game for one picture a frame, so a long list fills in over a
second or two instead of stalling the game (all 177 at once does, for about 0.2 s). Small pictures go 40 to a strip
(about 7 ms in the game; 40 one by one take 40 ms), so all 290 cards are in within a second. A background drawn into a
PNG would hold the game up for 30 to 60 ms, so it's the one picture that isn't drawn.

Source: [game side](../src/cheats/helpers/petPictures.js), [packs](../src/cheats/helpers/bundles.js),
[small pictures](../src/cheats/helpers/gamePictures.js),
[routes](../src/modules/server/routes/game.js).

## Load songs and animation frames when they're used

Decision: as the game loads its first file, three of its loading steps change. Songs load when they're first
played, a picture reaches the browser as text instead of a file of its own, and an animation's frame is cut out of its
sheet when its picture is first used. Everything they rely on is checked first; when one part is missing or different,
none of them is made and the help report says so.

Why: the game unpacks every song and cuts all 15,224 frames at its start. That is most of its loading time and about
2 GB of memory, while a town and a fight together used about 130 frames and one or two songs.

Alternative: change the game's files (the Steam copy and the web page would each need it, and again at every update), or
load the short sounds late too (a first hit would sound late).

Trade-off: a song starts up to half a second late the first time it plays, and a new monster's frames are cut while it
walks. `cheatConfig.quickStart` turns it off from the next start.

Source: [Quick start](../src/cheats/core/quickStart.js).

## Give automation its own menu section

Decision: every automation page lives in one sidebar section, Automation (`world: "automation"`), never as a tab or
page inside a system's cheat pages. A system page links one way to its automation page. Old page ids are mapped to the
new ones (`MOVED_PAGES`), so a remembered place and History entries still find their page.

Why: players who only want automation (what they'd do by hand, with their own resources) share the menu with players
who cheat. A section of its own lets them find it without crossing a cheat page (#249).

Alternative: keep each automation as a tab or sidebar entry under its system, or merge it into the system's list
(two concepts for Bubbles, both rejected by the maintainer).

Trade-off: a system's automation sits away from its cheat page, so the cheat page carries a link to it.

Source: [menu model](../src/ui/menu/menuModel.js), [pages](../src/ui/pages/automation/).

## Put a system's cheats on its page

Decision: a cheat that belongs to one system (W4 Breeding's egg slots, the W3 Atom Collider) leaves the Cheats area
and shows in a cheats panel beside that system's page, or folded under its title where there is no room. A tabbed
system shows the open tab's cheats and those for every tab. The rest of the Cheats area falls into nine groups (Combat,
Multipliers, Items & drops, Costs & limits, Unlocks, Minigames, Display, Tools, and Dangerous last, marked). A panel
switch is on until the injector restarts. The switches that turned on a whole family (w1-w7, wide, godlike, unlock,
upstones) are gone: a startup list that held one gets that family's cheats in its place once, and typing one says where
its cheats are now. A command that takes a value from a list (drop, spawn,
buy, ...) is one row whose field suggests the values by name, with an amount where it takes one; the console keeps one
suggestion per value.

Why: a player on a system's page looks for its cheats there, and the old Cheats tabs (w1-w7, wide, unlock) mixed a
world's systems with each other (#23). Same two-audiences reasoning as the automation section.

Alternative: keep every cheat in the Cheats area and link from the page (one more trip per cheat), or put each cheat
on every page it touches (two places to keep in step).

Trade-off: which page owns a cheat is a hand-kept list (`src/ui/menu/pageCheats.js`); a test checks every command in
it is real and every cheat outside it is in one of the nine groups.

Source: [page cheats](../src/ui/menu/pageCheats.js), [panel](../src/ui/components/SystemCheats.js).

## Let browsers keep the menu's files by version

Decision: the server hands out the menu page with a version in every file's address (`/v-<version>/`), and a browser
keeps those files for good. The version is made from the contents of every file under `src/ui`, checked again each
time the page opens; the page itself is never kept. An address of another version answers 404. A menu asks for its own
address at every connection and when it's looked at again, and loads again when that is gone, so no menu stays old or
runs files of two versions. Text goes out compressed to other devices, not to this computer.

Why: the menu is about 300 modules and styles without a bundler, and a phone asked for all of them at every open.

Alternative: ask with an ETag each time (still 300 round trips, and a restored tab skips the asking, so it could mix old
files with new ones), or bundle the menu (a build step for every source run).

Trade-off: a file named without the version is another module with its own state, so UI code imports by relative path
only (a test checks it), and a script that reaches into the open page imports from the page's own address
(`MENU_FILES` in [shoot.mjs](../scripts/page-shots/shoot.mjs)).

Source: [web server](../src/modules/server/webServer.js), [menu pages](../src/ui/menu/pageRegistry.js).

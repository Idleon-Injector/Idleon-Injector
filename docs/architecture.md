# Architecture map

Use this map to choose where to start reading. Source owns implementation details and contracts.
See the [glossary](glossary.md) for terminology and [decisions](decisions.md) for design rationale.

## Runtime boundaries

| Area               | Responsibility                                            | Start here                                            |
| ------------------ | --------------------------------------------------------- | ----------------------------------------------------- |
| Node process       | Orchestration, platform attachment, local server, and CLI | [main.js](../src/main.js), [modules](../src/modules/) |
| Injected game code | Commands and hooks operating in the game runtime          | [cheats/main.js](../src/cheats/main.js)               |
| Web UI             | User interaction with the injector                        | [App.js](../src/ui/components/App.js)                 |

The Node process connects to the game through CDP. The Web UI communicates with the Node server.
Injected code runs in the game context; Node and UI code have separate environments.

The Node server, CLI, and WebSocket handlers use [GameBridge](../src/modules/game/gameBridge.js)
for calls into the injected helpers. Attachment and injection retain their setup-specific CDP operations.

Save copies cross all three: the injected code keeps the newest cloud save's copy in memory, the Node server pulls it
over CDP and stores it in `save-copies/` next to the injector's other runtime files, and the Web UI compares and
restores through the server.

The change log spans the Web UI and the server: each page save takes its old values along to the server, which
puts them in the log before the game writes (so a save whose answer gets lost is in it too) and keeps them in memory for
the game session (a Web UI reload keeps them, a restart doesn't), and Undo writes the old values back.
The steps that belong to a change (stats worked out again, cached totals cleared) go to the server with the write, which
runs them itself, after an Undo too, so they don't depend on the Web UI's connection. How is in the files under Change log and Undo below.

## Find the relevant area

| Task area                         | Source                                                                                                                                                                                                                             |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Platform attachment and injection | [game modules](../src/modules/game/)                                                                                                                                                                                               |
| Crash rescue                      | [crashRescue.js](../src/modules/game/crashRescue.js), [core/frameWatch.js](../src/cheats/core/frameWatch.js), [core/pictureWatch.js](../src/cheats/core/pictureWatch.js), [core/rescueWords.js](../src/cheats/core/rescueWords.js) |
| Configuration loading             | [configManager.js](../src/modules/config/configManager.js)                                                                                                                                                                         |
| HTTP and WebSocket contracts      | [apiRoutes.js](../src/modules/server/apiRoutes.js), [wsServer.js](../src/modules/server/wsServer.js)                                                                                                                               |
| Server Monitor lifecycle          | [monitor.js](../src/modules/server/monitor.js)                                                                                                                                                                                     |
| Quick start                       | [core/quickStart.js](../src/cheats/core/quickStart.js)                                                                                                                                                                             |
| Save copies                       | [saveCopies.js](../src/modules/saveCopies.js), [core/saveCopy.js](../src/cheats/core/saveCopy.js)                                                                                                                                  |
| Small save                        | [core/smallSave.js](../src/cheats/core/smallSave.js)                                                                                                                                                                               |
| Config history                    | [configCopies.js](../src/modules/configCopies.js), [routes](../src/modules/server/routes/configHistory.js)                                                                                                                         |
| Change log and Undo               | [changeLog.js](../src/ui/services/changeLog.js), [undo.js](../src/ui/components/views/account/undo.js), [routes](../src/modules/server/routes/changes.js)                                                                          |
| Console interaction               | [cliInterface.js](../src/modules/cli/cliInterface.js), [board.js](../src/modules/cli/board.js) (the status board at the top of the window)                                                                                         |
| Command registration and state    | [cheats/core](../src/cheats/core/)                                                                                                                                                                                                 |
| Commands and game hooks           | [cheats/cheats](../src/cheats/cheats/), [hooks](../src/cheats/hooks/)                                                                                                                                                              |
| UI views and shared components    | [views](../src/ui/components/views/), [components](../src/ui/components/)                                                                                                                                                          |
| UI state and communication        | [state](../src/ui/state/), [services](../src/ui/services/)                                                                                                                                                                         |
| Styles                            | [style.css](../src/ui/entry/style.css), [styles](../src/ui/styles/)                                                                                                                                                                |
| Bundling and packaging            | [rollup.config.mjs](../rollup.config.mjs), [package.json](../package.json)                                                                                                                                                         |

See the [cheats guide](cheats.md) for that area.

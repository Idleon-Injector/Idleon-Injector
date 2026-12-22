# Configuration

Keep personal overrides in `config.custom.js`. The defaults in [config.js](../config.js) are generated: a cheat's
settings come from its `defineCheat` row, the injector's own from
[coreSettings.js](../src/modules/config/coreSettings.js). Change them there and run `npm run config:generate`, which
also writes the setting descriptions the menu's search reads. How a cheat's setting reads in the menu ("5× faster") is in
[strengthWords.js](../src/ui/config/strengthWords.js); a test fails for a setting without words there. The first-run setup wizard creates the override file.

## Saving

How strong a cheat is, is set at the cheat, from the arrow on its name; the injector's own settings are on the Settings
page, and Advanced › Raw settings lists every setting as the file has it, code included. Each saves on its own, on Enter or on leaving its field (a switch or a pick at once). A save writes
`config.custom.js`, so later runs get it, and then tries to send the cheat settings to the running game. If the game
refuses them or can't be reached, the file stays saved, and the game gets the settings when the injector attaches to
it again. There is no way to save a setting for later runs without the current game being sent it too.
Restart after changing injector settings; the menu says so at the ones it was started without. Settings a cheat changes in the game, like a `nomore` list, show up in
Raw settings and are saved with the next save.

If `config.custom.js` has an error, the injector says where, runs with the defaults, and keeps the broken file as
`config.custom.broken-<date and time>.js` when you next save from the WebUI.

Turn on Autostart at a cheat to run it on startup (`startupCheats` in the file). Check command descriptions before making
an action automatic.

## Safety

The Web UI permits command execution and game-state editing. Keep access local unless you deliberately need
remote access on a trusted network. Remote access has no login: turn on `webUiOnNetwork` only on a network you
trust, then restart. Anyone on that network can then control the injector and your PC. Settings then shows the address to open on the phone.

Account values and cheat settings can affect save data. Read field warnings before editing.
Keep the dangerous `chng` command disabled unless you understand the consequences.

## Source entry points

- [Defaults](../config.js) and [configuration loading](../src/modules/config/configManager.js).
- [Settings](../src/ui/components/views/Config.js), [a cheat's strength](../src/ui/components/Strength.js) and
  [Raw settings](../src/ui/components/views/RawSettings.js).
- [Account option labels and warnings](../src/ui/config/optionsAccountSchema.json).

See [platform setup](platforms.md) for target selection and the [glossary](glossary.md) for configuration terms.

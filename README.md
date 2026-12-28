# Idleon Injector

A cheat menu for Legends of Idleon. It runs next to the game, on Steam or in a browser, and opens its menu in your
browser and inside the game.

<img src="docs/menu.png" alt="The menu's Cheats page: a list of cheats with a switch each" width="49%"> <img src="docs/settings.png" alt="The menu's Settings page" width="49%">

In the menu, most pages show the game's own pictures. They come from your own game and aren't part of this project, so
the two pages here have none.

On a phone, or without installing anything? The [Idleon Editor](https://idleon-editor.com) changes your save in the
browser ([its code](https://github.com/Idleon-Injector/idleon-editor)).

## What it can do

- Change almost anything on your account: stamps, cards, bubbles, cooking, farming and much more, with a page for each part of the game and the game's own pictures.
- Turn on cheats such as faster minigames, better drops or free upgrades, and set how strong they are.
- Let automations do the daily work: buy upgrades, collect, farm, arrange your cog board and play your summoning battles.
- Add, change and remove items in your chest and inventories, and equip a full gear set for a goal like damage or mining.
- Open or lock any place on the world maps.
- Pin your favorite cheats to the bar at the top of the game, one click each.
- Undo a change on the page or in History, or go back to an earlier save when something broke.
- The game starts faster, uses less memory and comes back by itself after a crash.

## Download

Get the newest version from the [latest release](https://github.com/Idleon-Injector/Idleon-Injector/releases/latest).
Pick the file for your computer and unzip it into its own folder.

| Computer        | File                                |
| --------------- | ----------------------------------- |
| Windows         | `InjectCheatsUI-Windows.zip`        |
| Linux           | `InjectCheatsUI-Linux.tar.gz`       |
| Mac, Apple chip | `InjectCheatsUI-macOS-arm64.tar.gz` |
| Mac, Intel chip | `InjectCheatsUI-macOS-x64.tar.gz`   |

## Updating from 2.5.3

2.5.3 and older won't offer new versions. They still look for updates on the old GitHub page, so update by hand this
once:

1. Download the latest release and unzip it into a new folder.
2. Copy `config.custom.js` from your old injector folder into the new one. Your settings and startup cheats come with
   it. Cheats you starred in 2.5.3 come back as pins when you open the menu the same way as before (same browser, or
   in the game).

After that, the injector offers new versions itself.

## How to use it

1. Start the injector: `InjectCheatsUI.exe` on Windows, `InjectCheatsUI-linux` on Linux, `InjectCheatsUI-macos-arm64`
   or `InjectCheatsUI-macos-x64` on a Mac.
2. The first time, it asks two things in its window: where you play (Steam or browser), and whether you want the menu inside the game.
   Your answers are saved in `config.custom.js`. If you copied that file from an older version, it skips the questions
   and uses your settings.
3. It starts the game for you, through Steam or in a browser such as Chrome, Edge or Brave.
4. Open the menu at [http://localhost:8080](http://localhost:8080) (or the port you set as `webPort`), or with the
   Cheats button inside the game.

Ctrl+K searches pages, cheats and settings. Values save when you press Enter, and Undo is on the page and in
History.

Steam works on Windows, and on Linux through Proton. On a Mac, use web. More in [Platforms](docs/platforms.md).

## Questions and problems

Something broke? Open **Support** in the menu. It checks your save and fixes many broken values with one click. Still
broken? Press **Copy report** there and paste it on [Discord](https://discord.gg/ySH2Rfk7SN), or [open an issue](https://github.com/Idleon-Injector/Idleon-Injector/issues/new/choose).

Questions go on Discord too.

## Helping out

Start with the [Contributing Guide](CONTRIBUTING.md). New cheats and new game hooks need an approved issue first.
To build and run it from source, see [Build and release](docs/build.md).

- [Architecture](docs/architecture.md): where things live.
- [Domain language](docs/glossary.md): the project's words.
- [Design decisions](docs/decisions.md): choices and why.
- [Build and release](docs/build.md): building for every platform.
- [Cheats](docs/cheats.md): using cheats safely, and adding one.
- [Console](docs/cli.md): commands in the injector's window.
- [Configuration](docs/config.md): settings and `config.custom.js`.
- [Platforms](docs/platforms.md): Steam, web, and each system.

## License

MIT (see [LICENSE](LICENSE)).

Joiny, VoidKitten, crip and Lumi agreed to MIT for their code in [#1](https://github.com/Idleon-Injector/Idleon-Injector/issues/1). Code from a few other contributors, and anything left from the earlier injector this project grew from (by iBelg, Creater0822, valleymon and sciomachist), stays in with credit, but without a license until its author agrees. If you wrote some of it and want it changed or removed, say so in [#1](https://github.com/Idleon-Injector/Idleon-Injector/issues/1) and it will be.

## Credits

- **iBelg**
- **Creater0822**
- **valleymon**
- **sciomachist**
- **and everyone that contributed to this project**

[![Contributors](https://contrib.rocks/image?repo=Idleon-Injector/Idleon-Injector)](https://github.com/Idleon-Injector/Idleon-Injector/graphs/contributors)

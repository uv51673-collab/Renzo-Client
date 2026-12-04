# Renzo Client: handoff notes (read this first in a new chat)

Made by Anmol Patel. A lightweight Minecraft Java Edition launcher for Ubuntu 20.04 (target PC: Intel i3-550, ~4 GB RAM) and Windows.
Stack: Electron 28, plain JavaScript (no UI framework), no build step. Run `npm start`; tests: `npm test` (see tests/README.md).

## What works (confirmed on the user's Ubuntu PC)
Install a Minecraft version (checksums), Java detection + memory setting, local (offline) profiles, skin import with 3D preview,
launch the game, Fabric loader install + launch, Modrinth browse/install/manage for mods, resource packs, shader packs.

## Not built yet (ideas, in suggested order)
0. Accounts shows local profiles; Microsoft sign-in is not built (needs an app registered with Microsoft; never collect passwords). Servers page is built (list + on-request status); "join this server" from the list is not.
1. Run the packaging: `npm run dist:linux` (config exists in package.json; NOT run yet). Windows installer: build on Windows / CI.
2. Named instances (several setups for the SAME version + loader, e.g. 'PvP' and 'Survival'). Today an instance = one version + loader folder. Instances list/backup/restore/delete are DONE.
3. Modpacks (Modrinth .mrpack), mod update checks, warning when removing a mod others need.
4. Skins visible inside the game (needs a skin mod such as CustomSkinLoader), capes tab.
5. Forge/NeoForge/Quilt, Microsoft sign-in (never collect passwords; use the official flow).
Known limits: offline profile only (cannot join servers that check accounts); very old Minecraft versions (before ~1.7) may lack sound
because "virtual assets" are not built; Fabric checksums come from Fabric's own Maven server; shaders are never enabled automatically.

## File map
- main.js: window, IPC wiring, data folder, log file. preload.js: the only bridge to the page (contextBridge).
- install.js: safe downloader (host allowlist, redirects only to allowed hosts, SHA-1/SHA-512, atomic files), Minecraft installer, ZIP reader.
- fabric.js: Fabric profile merge. launch.js: builds the Java command (no shell) and runs the game (starting / running / exited / crashed).
- java.js, settings.js: Java scan (patient, never caches an incomplete scan), memory limits (default ~40% RAM, max 75%).
- backup.js: streaming .zip backup + verified restore (swap-in, old files kept). instances-ipc.js: instance list/size/open/backup/restore/delete with native confirmations.
- performance.js + performance-ipc.js: Performance page logic (options.txt profiles that only lower costs, undo, speed-up mod status with pinned Modrinth ids). Mods are installed through the normal modrinth.js plan (several roots at once).
- serverping.js + servers-ipc.js: server status ping and the saved server list (servers.json).
- crash.js: Crash Analyzer rules + safe log reading + secret hiding (reads text only).
- profiles.js: local profiles + skins storage and validation (64x64 / 64x32 PNG).
- modrinth.js: Modrinth API (cache, 429 retry), dependency plan, verified install with rollback, enable/disable/remove.
- modrinth-ipc.js: validates window requests, picks the instance folder, asks before deleting.
- renderer/: index.html (strict CSP), perf.js (Performance page), app.js (pages), mods.js (Modrinth UI), instances.js (Instances page), player3d.js (CSS 3D character), styles.css.

## Data (never in the source folder)
Linux ~/.local/share/FrostClient, Windows %LOCALAPPDATA%\FrostClient:
profiles.json, settings.json, skins/, minecraft/ (versions, libraries, assets), instances/<vanilla|fabric>-<version>/ (mods, resourcepacks, saves...),
backups/<instance>/*.zip, logs/frost.log and logs/game-*.log, java/ (put an unpacked Java runtime here, then Rescan in Settings).

## Rules to keep (the user's spec)
No fake data or fake success messages. Verify hashes. Allowlisted https hosts only. No shell for commands. Confirm before deleting.
Never overwrite unrelated files. Keep the UI light for a 4 GB PC. Do not claim something works until it was actually run.
Chat habit that worked: small steps, a test run after each, then a zip; user replies in Hinglish.

## Known quirks
- Lots of "gbm_wrapper / Vulkan / EGL" lines in the terminal are harmless graphics warnings on the old PC (try `npx electron . --disable-gpu` if slow).
- Ubuntu 20.04 has no Java 21 package: use an Eclipse Temurin tar.gz unpacked into FrostClient/java/ (or the system openjdk-21 if present).

## Skins inside the game: notes for whoever builds it (checked against CustomSkinLoader's own docs)
- Plan: install the mod "CustomSkinLoader" (Modrinth slug `customskinloader`, Fabric) through the EXISTING modrinth.js plan/install flow
  (ask the user first, real file name, SHA-512 check, tracked in frost-installed.json). Never download it silently at every launch.
- Local skins go in `<instance>/CustomSkinLoader/LocalSkin/skins/<USERNAME>.png` (capes: `.../capes/<USERNAME>.png`), where USERNAME is the
  profile name Renzo Client passes as --username. With the default config nothing else is needed: do NOT overwrite the mod's config file.
  (The mod's own config file is `CustomSkinLoader/CustomSkinLoader.json`, loadlist entry like {"name":"LocalSkin","type":"Legacy","root":"LocalSkin/"}.)
- Test in game with `/csl reload`. Verify on a real Fabric game before saying it works; the exact folder (instance root vs config/) must be confirmed by running it.
- A third-party "frost-client-skin-and-deb-update" zip was reviewed and NOT used: it assumes a function and fields this project does not have,
  guesses the jar name, writes an invented config format, and its build snippet would replace the working electron-builder config.

## Status at the end of the first long chat (read this to continue)
- Built and tested here against fake servers (NOT yet confirmed on the user's PC unless noted): Performance page, Server Manager, Crash Analyzer,
  Accounts page, Home top mods, Instances + backup/restore, Modrinth (mods, resource packs, shaders), Fabric, launching, Java settings, skins + 3D preview.
- Confirmed working on the user's Ubuntu PC: version install, Java detection, launch, Fabric, Modrinth mods, `npm test` (all test files passed once the electron mock fix was in).
- UPDATE: the user disliked the first 'graphite premium' theme (spacing, fonts, launch button and colours felt wrong) and asked for something completely new. It was replaced by the 'Aurora' theme: the LAST block of renderer/styles.css (deep indigo, vivid cyan/violet, 15 px type, roomy spacing, pill launch button) plus brighter scene colours in app.js scene(). Not yet seen on the user's screen: ask for screenshots before changing more. If it is disliked too, `git checkout .` returns to the previous commit. The older sketch options below are now optional:
  A "Glass frost" (today's layout, richer and calmer), B "Compact pro" (sidebar with labels, lists and tables),
  C "Game cover" (one big scene, floating bottom dock). Ask which one, or a mix, then redo styles.css and the page layouts step by step.
  The user also said the Mods and Versions pages, Home scene and icons/colours/animations feel basic. Ask for screenshots first.
- Other open items: run `npm run dist:linux` for the .deb (needs a real email in package.json "author"), named instances for the same version,
  modpacks, mod update checks, skins inside the game (see the CustomSkinLoader notes above), Microsoft sign-in, Windows installer.
- How the user works: Hinglish, small steps, asks for a preview/zip after each step, runs `unzip -o ... -d ~/FrostClient` then `npm test` and `npm start`.
  Always run `npm test` (it must pass even when the real electron package is installed) and give a fresh zip after each step.

## Bug-fix pass (end of the first long chat)
Found and fixed by reading the code and writing tests: (1) package.json build.files listed only some source files, so a built .deb would have failed on start
(now `*.js`, checked by tests/packaging_test.js); (2) file streams had no error handling: a full disk could crash the app or hang a download/backup (now streams.js,
tested against /dev/full); (3) no single-instance lock; (4) closing the window during a job or while the game runs had no warning; (5) unexpected errors were silent
(now logged to logs/frost.log, with a calm message); (6) a failed IPC call left the page waiting (preload now returns {ok:false,error}).
Not possible without running the app on the user's PC: visual glitches. Ask for screenshots and `tail -n 30 ~/.local/share/FrostClient/logs/frost.log`.

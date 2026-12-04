# Frost Client

Start with HANDOFF.md (what exists, what is next, rules). Tests: `npm test`.


Made by Anmol Patel.

## Run
    npm install
    npm start
If Electron fails with a sandbox error on Ubuntu: `npm run start:nosandbox`

## What works now
- Frost theme, custom title bar, 10-item navigation
- Versions page: real version list from Mojang (search, filters, select, refresh)
- Local profiles: create, rename, delete (asks first), select; saved between launches
- Skins: import a 64x64 or 64x32 PNG, 3D preview you can drag to rotate, Classic/Slim arms
- Home: three character cards (selected profile in the centre), launch area
- Settings: finds installed Java runtimes, asks Mojang which Java the selected version needs, shows ready / too old / 32-bit warnings, lets you pick a Java or use Automatic
- Memory slider (safe limits for your RAM, about 40% recommended, 75% maximum)
- Install Minecraft: downloads the game, libraries and sounds/textures from Mojang, checks every file's SHA-1, shows real progress, can be cancelled; installed files live in FrostClient/minecraft/
- Launch Minecraft (offline profile): picks a matching Java, builds the launch command safely (no shell), shows starting / running / closed / crashed with the last log lines, Stop button
- Discord Rich Presence: shows launcher readiness or the actual Minecraft version after the game process is confirmed running, with elapsed playtime; returns to the launcher when it exits. Discord is optional and reconnects when available. Name the Discord application "Frost Client" and upload a Rich Presence image with the key `frost_logo`.
- Fabric loader: choose Vanilla or Fabric per Minecraft version (Fabric only shown if it supports that version); installs Fabric's libraries with checksum verification; Fabric games run in their own folder (instances/fabric-<version>)
- Modrinth (official API, no account): Mods, Resource Packs and Shader Packs tabs with search, category filter, four real rankings (Most Downloaded, Most Followed, Recently Updated, Newest), Load more, details with compatible releases, dependency plan before install, checksum-verified install into the right instance folder, Installed list with Enable/Disable (mods) and Remove
- Modpacks: browse/search Modrinth, filter Minecraft versions and Fabric/Forge/NeoForge/Quilt, inspect releases, install verified `.mrpack` files and overrides into isolated per-release folders, view/remove installed packs, and launch Vanilla/Fabric packs. Forge, NeoForge and Quilt runtimes are not yet supported for installation or launch.
- Instances: one card per Minecraft version + loader (worlds, mods, packs counts, last played, size), Use, Open folder, Back up (choose worlds / mods / packs / shaders / settings), Backups list with Restore and Delete, Delete instance (offers a backup first)
- Backups are normal .zip files in FrostClient/backups/<instance>/; a restore is checked first and the files it replaces are kept in a hidden .frost-before-restore-... folder inside the instance
- Crash Analyzer: lists crash reports and game logs, explains known problems (Java too old, out of memory, missing mods, Mixin errors, graphics start failure) with the evidence line, a confirmed/possible label and a confidence level; copy summary / export report (secrets and your home folder are hidden; nothing is uploaded)
- Home shows real Top mods from Modrinth (Fabric, for the selected version); Accounts page manages local profiles and says honestly that Microsoft sign-in is not available yet
- Server Manager: save servers (name + address, favorites), check status on request only (online or not, players, latency, version, MOTD as plain text; SRV records followed; short timeouts, size cap). Offline profiles still cannot join servers that check accounts.
- Performance page: Low-End / Balanced / Performance Focus profiles lower costly options.txt settings (render and simulation distance, graphics, particles, entity distance, biome blend, mipmaps; VSync only in Performance Focus). Shown first, only ever cheaper, old file kept and undoable. Plus Sodium, Lithium, FerriteCore, Entity Culling, ImmediatelyFast, ModernFix, Dynamic FPS checked live on Modrinth for your version (project ids pinned); you tick what to install and review the plan. No FPS numbers are promised.
- Aurora theme: deep indigo surfaces, vivid cyan + violet accents, larger type (15 px base), roomier spacing, pill-shaped Launch button (all in renderer/styles.css, the last block). Static gradients only, no blur or heavy animation.
- Bug-fix pass: the .deb file list now includes every source file (it listed only some, so a built .deb would have crashed on start); disk-full / no-permission while downloading, backing up or restoring is reported instead of crashing or hanging; only one Frost Client can run at once; closing during a download/backup or while Minecraft runs asks first; unexpected errors are written to the log and shown calmly; failed calls from the window no longer leave the page waiting.
- A sample skin to try: assets/samples/frost_test_skin.png (original artwork)

## Where data is stored
- Linux: ~/.local/share/FrostClient  (profiles.json, settings.json, skins/, java/)
  Tip: unpack a Java runtime (no admin rights) into FrostClient/java/ and press Rescan in Settings.
- Windows: %LOCALAPPDATA%\FrostClient

## Not built yet
Downloading Java for you, Forge/NeoForge/Quilt runtime installation and launch, mod update checks, showing skins inside the game, capes,
crash analyzer, packaging. Those pages say so honestly.
Skins show only inside Frost Client. Showing them in the game needs a skin mod (planned).

## Tests that were run while building
- Profile and skin storage logic: 25 checks passed against a mocked Electron.
- Java detection, Mojang URL safety and memory settings: 36 checks passed (real `java` on the build machine plus fake runtimes).
- Installer: 43 checks passed against a local fake Mojang server (rules, safe paths, hash checks, tampered files, cancel, blocked hosts, ZIP safety). NOT yet tried against the real Mojang servers.
- Launcher: 38 checks passed (argument building, Java choice, process states, shell characters are not executed). NOT yet run against a real Minecraft.
- Fabric installer: 27 checks passed against a local fake Fabric server (checksums, bad profiles, unsafe names, blocked hosts, repair). NOT yet tried against the real Fabric servers or a real Fabric game.
- Modrinth: 68 checks against a local fake Modrinth server + 19 for the window glue; modpacks add 12 checks (loader/version facets, release details, verified archive/file installs, overrides, duplicate prevention, rollback, unsafe-path rejection). NOT yet tried against the real api.modrinth.com or inside the real window.
- Backup/restore: 47 checks (cross-checked with Python's zip reader, tampered and hostile archives, cancel, round trips) + 39 for the instance actions. NOT yet tried in the real window.
- Crash Analyzer: 30 checks (realistic log samples, secret hiding, huge logs, unsafe ids). NOT yet tried on a real crash on your PC.
- Servers: 34 checks for the status ping (against a fake Minecraft server: normal, no pong, junk, huge, hang-up, silent, SRV, bad addresses) + 25 for the saved list. NOT yet tried against a real server.
- Performance: 35 checks (settings only get cheaper, backups, undo, pruning, mod identity and availability) + 17 for the window glue + 5 more for multi-mod plans. NOT yet measured on a real game, and no FPS gain is claimed.
- Bug-fix pass: 7 checks for safe disk writes (full disk, no permission, missing folder), 10 packaging checks (every required file is packaged, icon, names), 25 'used but never declared' name checks over all code.
- 3D player builder: 9 checks passed. UI render smoke test: 5 scenarios passed.
- NOT yet run: the real Electron window on your PC. Please run it and report problems.

## Build an installable app
Before building, open package.json and put your real email in "author" (the .deb needs one).

    npm install
    npm run dist:linux     # makes dist/FrostClient.deb
    sudo apt install ./dist/FrostClient.deb

The Windows installer is built on a Windows PC (or a CI service) with `npm run dist:win`
and appears as dist/FrostClient-Setup.exe. User data is kept outside the app, so uninstalling
does not delete profiles, skins or Minecraft files (deleteAppDataOnUninstall is off).
These packaging steps have NOT been run yet.

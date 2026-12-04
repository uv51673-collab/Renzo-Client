# Frost Menu (Fabric, Minecraft 1.21.11): Right Shift menu + FPS HUD + nametag logo

Client-side mod: shows the Frost fox logo before every player's nametag. Made for Frost Client.

## Build (needs Java 21 and internet, on your PC)
    gradle wrapper --gradle-version 8.12     # once
    ./gradlew build                          # Windows: gradlew.bat build
The jar is build/libs/frost-nametag-0.1.0.jar. Put it in the instance's mods folder
(~/.local/share/FrostClient/instances/fabric-1.21.11/mods/). It now also needs Fabric API (Sodium needs it too).

## Status
NOT compiled and NOT run in a real game yet. The class/method names (Yarn 1.21.11+build.8) come from memory.
If the build says "renderLabelIfPresent not found", send the error: it is a one-line name fix.

## Limits
- Everyone who has the mod sees the logo on ALL players' nametags (it cannot tell who uses Frost Client without a server).
- Your own nametag is only visible in third-person (F5).
- Other Minecraft versions need their own build (rendering code changes between versions).

## Right Shift menu
Press Right Shift in a world: switches for FPS counter, Coordinates, Nametag logo. Saved in config/frost-menu.json.
Needs Fabric API in the mods folder (Mods page in Frost Client, search "Fabric API").

## v0.3.0
HUD: FPS, Ping, CPS, Coordinates, Armor durability, Keystrokes. Waypoints: press B (adds one where you stand) or
/wp add <name>, /wp remove <name>, /wp list, /wp clear. Markers are drawn as 2D screen markers (cheap: no world rendering).
Everything is switched on/off in the Right Shift menu. Not included yet: Toggle Sprint, Zoom, drag-to-move HUD editor.

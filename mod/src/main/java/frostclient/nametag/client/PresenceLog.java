package frostclient.nametag.client;

import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.network.ServerInfo;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

/**
 * Tells the launcher where you are playing: writes renzo/presence.json ({"mode":"menu|single|server","address":"..."}) in the game folder
 * whenever it changes (checked every 2 seconds). The launcher shows it in Discord. Only the server address is written, never chat or anything else.
 * Never throws into the game.
 */
final class PresenceLog {
    private static int ticks;
    private static String last = "";
    private static Path file;
    private static boolean broken;

    private PresenceLog() { }

    static void tick(MinecraftClient mc) {
        if (broken) return;
        try {
            if (++ticks < 40) return;
            ticks = 0;
            String mode, addr = "";
            if (mc.world == null || mc.player == null) mode = "menu";
            else {
                ServerInfo si = mc.getCurrentServerEntry();
                if (si != null) { mode = "server"; addr = clean(si.address); }
                else if (mc.isInSingleplayer()) mode = "single";
                else mode = "server";                              // Realms / LAN: no address to show
            }
            String json = "{\"mode\":\"" + mode + "\",\"address\":\"" + addr + "\"}";
            if (json.equals(last)) return;
            if (file == null) {
                Path dir = FabricLoader.getInstance().getGameDir().resolve("renzo");
                Files.createDirectories(dir);
                file = dir.resolve("presence.json");
            }
            Files.writeString(file, json, StandardCharsets.UTF_8);
            last = json;
        } catch (Throwable t) { broken = true; }
    }

    /** Keeps only characters a host name or IP can have, so the file is always safe to read back. */
    private static String clean(String a) {
        if (a == null) return "";
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < a.length() && b.length() < 100; i++) {
            char c = a.charAt(i);
            if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '.' || c == '-' || c == '_' || c == ':') b.append(c);
        }
        return b.toString();
    }
}

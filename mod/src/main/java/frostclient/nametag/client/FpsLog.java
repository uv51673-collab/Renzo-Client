package frostclient.nametag.client;

import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.client.MinecraftClient;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.List;

/**
 * Writes one line "epochSeconds,averageFps,lowestFps" to renzo/fps.csv in the game folder every 10 seconds of real play
 * (in a world, no menu open, not in the first 20 seconds after joining while chunks load). The launcher draws its FPS graph from this file.
 * Cost: one int read per second, one tiny file append per 10 seconds; never throws into the game.
 */
final class FpsLog {
    private static final int WARMUP = 20, WINDOW = 10, KEEP = 3000;
    private static Object world;
    private static int ticks, warm, n, sum, low = Integer.MAX_VALUE;
    private static Path file;
    private static boolean broken;

    private FpsLog() { }

    static void tick(MinecraftClient mc) {
        if (broken) return;
        try {
            if (mc.world == null || mc.player == null) { world = null; n = 0; sum = 0; low = Integer.MAX_VALUE; return; }
            if (world != mc.world) { world = mc.world; warm = 0; n = 0; sum = 0; low = Integer.MAX_VALUE; ticks = 0; }
            if (++ticks < 20) return;
            ticks = 0;
            if (warm < WARMUP) { warm++; return; }
            if (mc.currentScreen != null) return;                      // a menu is open: the frame rate says nothing about the game
            int f = mc.getCurrentFps();
            if (f <= 0) return;
            sum += f; n++; if (f < low) low = f;
            if (n < WINDOW) return;
            write(System.currentTimeMillis() / 1000L, Math.round(sum / (float) n), low);
            n = 0; sum = 0; low = Integer.MAX_VALUE;
        } catch (Throwable t) { broken = true; }
    }

    private static void write(long ts, int avg, int min) throws IOException {
        if (file == null) {
            Path dir = FabricLoader.getInstance().getGameDir().resolve("renzo");
            Files.createDirectories(dir);
            file = dir.resolve("fps.csv");
            if (Files.exists(file)) {                                   // keep the file small: only the newest lines survive a restart
                List<String> all = Files.readAllLines(file, StandardCharsets.UTF_8);
                if (all.size() > KEEP) Files.write(file, all.subList(all.size() - KEEP, all.size()), StandardCharsets.UTF_8);
            }
        }
        Files.writeString(file, ts + "," + avg + "," + min + "\n", StandardCharsets.UTF_8, StandardOpenOption.CREATE, StandardOpenOption.APPEND);
    }
}

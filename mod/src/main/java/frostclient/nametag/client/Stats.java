package frostclient.nametag.client;

import frostclient.nametag.FrostConfig;
import frostclient.nametag.Modules;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.network.PlayerListEntry;
import net.minecraft.client.network.ServerInfo;
import net.minecraft.entity.Entity;
import net.minecraft.entity.LivingEntity;
import net.minecraft.entity.effect.StatusEffectInstance;
import net.minecraft.item.ItemStack;
import net.minecraft.util.math.Vec3d;

import java.lang.management.ManagementFactory;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Locale;

/**
 * All HUD text and counters. Text is rebuilt every 5 ticks (a few things every tick, a few per frame), and only for modules
 * that are on and not hidden on the current server, so a frame never does this work. Nothing here runs on another thread.
 */
public final class Stats {
    /** The lines of one text module. Updated in place, so the HUD keeps a direct reference and never looks anything up per frame. */
    public static final class Src {
        public String[] l = new String[1]; public int n;
        void one(String s) { l[0] = s; n = s == null || s.isEmpty() ? 0 : 1; }
        void ensure(int k) { if (l.length < k) l = Arrays.copyOf(l, k); }
    }
    private static final HashMap<String, Src> SRC = new HashMap<>();
    public static Src src(String id) { Src s = SRC.get(id); if (s == null) { s = new Src(); SRC.put(id, s); } return s; }

    public static String dim = "", serverKey = "";
    public static int hits, combo, jumps;
    public static double distance;
    public static final long START = System.currentTimeMillis();
    public static final int[] graph = new int[60];       // frame time in tenths of a millisecond
    public static int graphPos;

    private static final String[] DIRS = { "S", "SW", "W", "NW", "N", "NE", "E", "SE" };
    private static final String[] MOVE = { "Idle", "Forward", "Back", "Idle", "Left", "Forward-Left", "Back-Left", "Left", "Right", "Forward-Right", "Back-Right", "Right", "Idle", "Forward", "Back", "Idle" };
    private static final DateTimeFormatter F24 = DateTimeFormatter.ofPattern("HH:mm"), F24S = DateTimeFormatter.ofPattern("HH:mm:ss"),
        F12 = DateTimeFormatter.ofPattern("hh:mm a"), F12S = DateTimeFormatter.ofPattern("hh:mm:ss a");

    // active set: which modules are on and visible on this server
    private static final HashSet<String> active = new HashSet<>();
    private static FrostConfig cfgSeen; private static int revSeen = -1, srvSeen = -1, serverRev;
    private static ServerInfo lastEntry; private static boolean lastSingle;
    private static boolean listDirty = true;
    public static boolean is(String id) { return active.contains(id); }

    // per-frame
    private static long lastNs; private static float ftS; private static int ftN, lastFps = -1;

    // per-tick
    private static double lx, lz, bps; private static boolean havePos, jumpWas; private static int hurtWas, ticks, cpuTick;
    private static double cpu = -1;

    // stopwatch / timer
    private static boolean swRun; private static long swAcc, swStart, timerEnd;

    // notifications
    private static final ArrayDeque<String> msgs = new ArrayDeque<>();
    private static final ArrayDeque<Long> until = new ArrayDeque<>();

    private Stats() { }

    // ---------------------------------------------------------------- public actions
    public static void notify(String m) {
        msgs.addLast(m); until.addLast(System.currentTimeMillis() + 3000L);
        while (msgs.size() > 4) { msgs.pollFirst(); until.pollFirst(); }
    }
    public static void onAttack() { hits++; combo++; }
    public static void swStart() { if (!swRun) { swRun = true; swStart = System.currentTimeMillis(); } }
    public static void swStop() { if (swRun) { swAcc += System.currentTimeMillis() - swStart; swRun = false; } }
    public static boolean swRunning() { return swRun; }
    public static void swReset() { swRun = false; swAcc = 0; }
    public static void timerSet(int seconds) { timerEnd = System.currentTimeMillis() + seconds * 1000L; }
    public static void timerCancel() { timerEnd = 0; }

    // ---------------------------------------------------------------- per frame
    public static void frame(MinecraftClient mc, boolean fps, boolean ft, boolean gr) {
        long ns = System.nanoTime();
        if (lastNs != 0) {
            float ms = (ns - lastNs) / 1_000_000f;
            if (gr) { graph[graphPos] = Math.round(ms * 10f); graphPos = (graphPos + 1) % graph.length; }
            ftS = ftS * 0.9f + ms * 0.1f;
        }
        lastNs = ns;
        if (fps) { int f = mc.getCurrentFps(); if (f != lastFps) { lastFps = f; src("fps").one(f + " FPS"); } }
        if (ft && ++ftN % 10 == 0) src("frametime").one((Math.round(ftS * 10f) / 10.0) + " ms");
    }

    // ---------------------------------------------------------------- helpers
    private static String pretty(String path) {
        StringBuilder b = new StringBuilder(path.length());
        boolean up = true;
        for (char ch : path.toCharArray()) {
            if (ch == '_') { b.append(' '); up = true; } else { b.append(up ? Character.toUpperCase(ch) : Character.toLowerCase(ch)); up = false; }
        }
        return b.toString();
    }
    private static String clock(long ms) {
        long s = ms / 1000, h = s / 3600, m = (s / 60) % 60, sec = s % 60;
        return (h > 0 ? h + ":" + (m < 10 ? "0" : "") : "") + m + ":" + (sec < 10 ? "0" : "") + sec;
    }

    private static void rebuildActive(FrostConfig c) {
        cfgSeen = c; revSeen = c.rev; srvSeen = serverRev;
        active.clear();
        for (Modules.Mod m : Modules.ALL) if (c.active(m.id)) active.add(m.id);
        listDirty = true;
    }

    private static void updateServerKey(MinecraftClient mc) {
        ServerInfo si = mc.getCurrentServerEntry(); boolean single = mc.isInSingleplayer();
        if (si == lastEntry && single == lastSingle && !serverKey.isEmpty()) return;
        lastEntry = si; lastSingle = single;
        String key = si != null ? si.address.toLowerCase(Locale.ROOT) : (single ? "singleplayer" : "");
        if (!key.equals(serverKey)) { serverKey = key; serverRev++; }
    }

    // ---------------------------------------------------------------- per tick
    public static void tick(MinecraftClient mc) {
        if (mc.player == null || mc.world == null) { havePos = false; bps = 0; return; }
        FrostConfig c = FrostConfig.get();
        updateServerKey(mc);
        if (c != cfgSeen || c.rev != revSeen || serverRev != srvSeen) rebuildActive(c);

        if (is("speed") || is("session")) {
            double x = mc.player.getX(), z = mc.player.getZ();
            if (havePos) {
                double d = Math.sqrt((x - lx) * (x - lx) + (z - lz) * (z - lz));
                bps = bps * 0.7 + d * 20.0 * 0.3;
                if (d < 20) distance += d;        // ignore teleports
            }
            lx = x; lz = z; havePos = true;
        } else { havePos = false; bps = 0; }

        boolean jd = mc.options.jumpKey.isPressed();
        if (jd && !jumpWas && mc.player.isOnGround() && (is("jumps") || is("session"))) jumps++;
        jumpWas = jd;
        int ht = mc.player.hurtTime; if (ht > hurtWas) combo = 0; hurtWas = ht;   // getting hurt breaks a combo

        if (is("sprintstatus")) src("sprintstatus").one(mc.player.isSprinting() ? "Sprint: On" : "Sprint: Off");
        if (is("sneak")) src("sneak").one(mc.player.isSneaking() ? "Sneak: On" : "Sneak: Off");
        if (is("movedir")) {
            var o = mc.options;
            int bits = (o.forwardKey.isPressed() ? 1 : 0) | (o.backKey.isPressed() ? 2 : 0) | (o.leftKey.isPressed() ? 4 : 0) | (o.rightKey.isPressed() ? 8 : 0);
            src("movedir").one("Move: " + MOVE[bits]);
        }

        if (++ticks % 5 != 0) return;
        slow(mc, c);
    }

    private static void slow(MinecraftClient mc, FrostConfig c) {
        long now = System.currentTimeMillis();
        dim = mc.world.getRegistryKey().getValue().toString();

        if (is("coords")) {
            if (c.flag("coords", "decimals")) src("coords").one(String.format("XYZ %.1f %.1f %.1f", mc.player.getX(), mc.player.getY(), mc.player.getZ()));
            else src("coords").one("XYZ " + mc.player.getBlockX() + " " + mc.player.getBlockY() + " " + mc.player.getBlockZ());
        }
        if (is("direction")) {
            float yaw = ((mc.player.getYaw() % 360f) + 360f) % 360f;
            src("direction").one("Facing " + DIRS[((int) ((yaw + 22.5f) / 45f)) % 8] + " (" + (int) yaw + ")");
        }
        if (is("clock")) {
            boolean h24 = c.flag("clock", "h24"), s = c.flag("clock", "seconds");
            src("clock").one(LocalTime.now().format(h24 ? (s ? F24S : F24) : (s ? F12S : F12)));
        }
        if (is("worldtime")) {
            long t = mc.world.getTimeOfDay() % 24000L, hr = (t / 1000L + 6L) % 24L, mn = (t % 1000L) * 60L / 1000L;
            src("worldtime").one("World " + (hr < 10 ? "0" : "") + hr + ":" + (mn < 10 ? "0" : "") + mn);
        }
        if (is("day")) src("day").one("Day " + (mc.world.getTimeOfDay() / 24000L + 1L));
        if (is("weather")) src("weather").one(mc.world.isThundering() ? "Weather: Thunder" : mc.world.isRaining() ? "Weather: Rain" : "Weather: Clear");
        if (is("light")) src("light").one("Light " + mc.world.getLightLevel(mc.player.getBlockPos()));
        if (is("difficulty")) src("difficulty").one("Difficulty: " + pretty(mc.world.getDifficulty().name()));
        if (is("gamemode") && mc.interactionManager != null) src("gamemode").one("Mode: " + pretty(mc.interactionManager.getCurrentGameMode().name()));
        if (is("dimension")) { int k = dim.indexOf(':'); src("dimension").one("Dimension: " + pretty(k >= 0 ? dim.substring(k + 1) : dim)); }
        if (is("server")) {
            ServerInfo si = mc.getCurrentServerEntry();
            src("server").one(si == null ? "Singleplayer" : (c.flag("server", "address") ? si.address : si.name));
        }
        if (is("memory")) {
            Runtime r = Runtime.getRuntime();
            long used = (r.totalMemory() - r.freeMemory()) >> 20, max = r.maxMemory() >> 20;
            src("memory").one(c.flag("memory", "max") ? "RAM " + used + "/" + max + " MB" : "RAM " + used + " MB");
        }
        if (is("cpu") && ++cpuTick % 4 == 1) {        // sampled once per second
            try {
                var os = ManagementFactory.getPlatformMXBean(com.sun.management.OperatingSystemMXBean.class);
                cpu = os.getProcessCpuLoad();
            } catch (Throwable t) { cpu = -1; }
            src("cpu").one(cpu < 0 ? "CPU -" : "CPU " + Math.round(cpu * 100) + "%");
        }
        if (is("entities")) { int n = 0; for (Entity e : mc.world.getEntities()) n++; src("entities").one("Entities " + n); }
        if (is("biome")) {
            try { src("biome").one(pretty(mc.world.getBiome(mc.player.getBlockPos()).getKey().map(k -> k.getValue().getPath()).orElse("unknown"))); }
            catch (Throwable t) { src("biome").one("Unknown"); }
        }
        if (is("packs")) {
            int n = 0;
            for (String id : mc.getResourcePackManager().getEnabledIds()) if (!id.equals("vanilla") && !id.startsWith("fabric") && !id.startsWith("mod_")) n++;
            src("packs").one("Packs: " + n);
        }
        if (is("ping")) {
            int p = -1;
            if (mc.getNetworkHandler() != null) {
                PlayerListEntry e = mc.getNetworkHandler().getPlayerListEntry(mc.player.getUuid());
                if (e != null) p = e.getLatency();
            }
            src("ping").one(p >= 0 ? p + " ms" : "- ms");
        }

        // player
        if (is("health")) src("health").one(String.format("HP %.1f/%d", mc.player.getHealth(), (int) mc.player.getMaxHealth()));
        if (is("hunger")) src("hunger").one("Food " + mc.player.getHungerManager().getFoodLevel() + "/20");
        if (is("saturation")) src("saturation").one(String.format("Saturation %.1f", mc.player.getHungerManager().getSaturationLevel()));
        if (is("xp")) src("xp").one("XP Lv " + mc.player.experienceLevel + " (" + Math.round(mc.player.experienceProgress * 100f) + "%)");
        if (is("effects")) {
            Src s = src("effects"); s.ensure(6); int n = 0;
            for (StatusEffectInstance e : mc.player.getStatusEffects()) {
                if (n >= 6) break;
                String name = e.getEffectType().value().getName().getString();
                s.l[n++] = name + (e.getAmplifier() > 0 ? " " + (e.getAmplifier() + 1) : "") + (e.isInfinite() ? "  inf" : "  " + clock(e.getDuration() * 50L));
            }
            s.n = n;
        }
        if (is("helditem")) {
            ItemStack st = mc.player.getMainHandStack();
            if (st.isEmpty()) src("helditem").one("");
            else {
                StringBuilder b = new StringBuilder(st.getName().getString());
                if (c.flag("helditem", "count") && st.getCount() > 1) b.append(" x").append(st.getCount());
                if (c.flag("helditem", "durability") && st.isDamageable() && st.getMaxDamage() > 0) b.append("  ").append((st.getMaxDamage() - st.getDamage()) * 100 / st.getMaxDamage()).append('%');
                src("helditem").one(b.toString());
            }
        }

        // pvp
        if (is("combo")) src("combo").one("Combo " + combo);
        if (is("hits")) src("hits").one("Hits " + hits);
        if (is("target")) {
            Entity t = mc.targetedEntity; Src s = src("target");
            if (t == null) s.n = 0;
            else {
                s.ensure(2); s.l[0] = t.getName().getString(); s.n = 1;
                if (t instanceof LivingEntity le) { s.l[1] = String.format("HP %.1f/%d", le.getHealth(), (int) le.getMaxHealth()); s.n = 2; }
            }
        }

        // movement
        if (is("speed")) src("speed").one(c.choice("speed", "unit") == 1 ? String.format("%.1f km/h", bps * 3.6) : String.format("%.1f b/s", bps));
        if (is("velocity")) { Vec3d v = mc.player.getVelocity(); src("velocity").one(String.format("Vel %.1f %.1f %.1f", v.x * 20, v.y * 20, v.z * 20)); }
        if (is("falldist")) src("falldist").one(String.format("Fall %.1f", mc.player.fallDistance));
        if (is("jumps")) src("jumps").one("Jumps " + jumps);

        // visual
        if (listDirty && is("modulelist")) {
            Src s = src("modulelist"); s.ensure(12); int n = 0;
            for (Modules.Mod m : Modules.ALL) if (n < 12 && is(m.id) && !m.id.equals("modulelist") && !m.id.equals("notify")) s.l[n++] = m.name;
            s.n = n;
        }
        listDirty = false;
        if (is("notify")) {
            while (!until.isEmpty() && until.peekFirst() < now) { until.pollFirst(); msgs.pollFirst(); }
            Src s = src("notify"); s.ensure(4); int n = 0;
            for (String m : msgs) s.l[n++] = m;
            s.n = n;
        }

        // utility
        if (is("stopwatch")) src("stopwatch").one("Stopwatch " + clock(swRun ? swAcc + now - swStart : swAcc));
        if (timerEnd > 0 && now >= timerEnd) { timerEnd = 0; notify("Timer finished"); }
        if (is("timer")) src("timer").one(timerEnd > 0 ? "Timer " + clock(timerEnd - now + 999) : "Timer off");
        if (is("playtime")) src("playtime").one("Playtime " + clock(now - START));
        if (is("session")) {
            Src s = src("session"); s.ensure(4);
            s.l[0] = "Session " + clock(now - START); s.l[1] = "Distance " + (int) distance + " m"; s.l[2] = "Jumps " + jumps; s.l[3] = "Hits " + hits; s.n = 4;
        }
    }
}

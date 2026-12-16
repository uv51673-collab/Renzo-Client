package frostclient.nametag;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import frostclient.nametag.client.Stats;
import net.fabricmc.loader.api.FabricLoader;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** Settings file: config/frost-menu.json. Missing or broken values fall back to each module's default. */
public final class FrostConfig {
    public Map<String, Boolean> enabled = new HashMap<>();
    public Map<String, Integer> opts = new HashMap<>();
    public List<Waypoint> waypoints = new ArrayList<>();
    public Set<String> blocked = new HashSet<>();                 // "server|module": hidden on that server
    public Set<String> favorites = new HashSet<>();                // module ids starred in the menu
    public int accent = 0;                                         // menu accent colour (index into the menu's list)
    public Map<String, Boolean> customEnabled;                     // saved profile
    public Map<String, Integer> customOpts;
    /** Bumped on every change, so cached HUD layouts only rebuild when something actually changed. */
    public transient int rev;

    public static final class Waypoint {
        public String name = "";
        public int x, y, z;
        public String dim = "";
        public int color = 0xFF38BDF8;
        public transient String label;      // cached HUD text, not saved
        public transient int lastDist = -1;
    }

    private static final Gson GSON = new GsonBuilder().setPrettyPrinting().create();
    private static FrostConfig instance = new FrostConfig();

    public static FrostConfig get() { return instance; }

    public boolean isOn(String id) {
        Boolean b = enabled.get(id);
        if (b != null) return b;
        Modules.Mod m = Modules.byId(id);
        return m != null && m.defOn;
    }
    /** On, and not hidden on the server you are connected to. */
    public boolean active(String id) {
        if (!isOn(id)) return false;
        return blocked.isEmpty() || !blocked.contains(Stats.serverKey + "|" + id);
    }
    public void setOn(String id, boolean on) { enabled.put(id, on); rev++; }

    public boolean isFav(String id) { return favorites.contains(id); }
    public void setFav(String id, boolean fav) { if (fav) favorites.add(id); else favorites.remove(id); }

    public boolean isBlocked(String server, String id) { return !server.isEmpty() && blocked.contains(server + "|" + id); }
    public void setBlocked(String server, String id, boolean b) {
        if (server.isEmpty()) return;
        if (b) blocked.add(server + "|" + id); else blocked.remove(server + "|" + id);
        rev++;
    }

    public int opt(String mod, String key, int def) { Integer v = opts.get(mod + "." + key); return v == null ? def : v; }
    public int opt(Modules.Mod m, Modules.Setting s) {
        int v = opt(m.id, s.key, s.def);
        int max = s.choices == null ? 1 : s.choices.length - 1;
        return v < 0 || v > max ? s.def : v;
    }
    public void setOpt(String mod, String key, int v) { opts.put(mod + "." + key, v); rev++; }
    public boolean flag(String mod, String key) {
        Modules.Mod m = Modules.byId(mod);
        if (m != null) for (Modules.Setting s : m.settings) if (s.key.equals(key)) return opt(m, s) == 1;
        return false;
    }
    public int choice(String mod, String key) {
        Modules.Mod m = Modules.byId(mod);
        if (m != null) for (Modules.Setting s : m.settings) if (s.key.equals(key)) return opt(m, s);
        return 0;
    }

    // ---- HUD layout: position is stored as per-mille of the window (so it survives resolution changes)
    public boolean hasPos(String id) { return opts.containsKey(id + ".x") && opts.containsKey(id + ".y"); }
    public int posX(String id) { return opt(id, "x", 0); }
    public int posY(String id) { return opt(id, "y", 0); }
    public void setPos(String id, int x, int y) { opts.put(id + ".x", x); opts.put(id + ".y", y); rev++; }
    public void clearPos(String id) { opts.remove(id + ".x"); opts.remove(id + ".y"); rev++; }
    public int scale(String id) { return Math.max(50, Math.min(200, opt(id, "scale", 100))); }
    public int opacity(String id) { return Math.max(20, Math.min(100, opt(id, "opacity", 100))); }
    public void setScale(String id, int pct) { opts.put(id + ".scale", Math.max(50, Math.min(200, pct))); rev++; }
    public void setOpacity(String id, int pct) { opts.put(id + ".opacity", Math.max(20, Math.min(100, pct))); rev++; }
    public void resetLayout() {
        opts.keySet().removeIf(k -> k.endsWith(".x") || k.endsWith(".y") || k.endsWith(".scale") || k.endsWith(".opacity"));
        rev++;
    }

    public void resetModules() { enabled.clear(); opts.clear(); blocked.clear(); rev++; }

    // ---- one saved profile (modules, settings and layout)
    public boolean hasProfile() { return customEnabled != null && customOpts != null; }
    public void saveProfile() { customEnabled = new HashMap<>(enabled); customOpts = new HashMap<>(opts); }
    public void loadProfile() {
        if (!hasProfile()) return;
        enabled = new HashMap<>(customEnabled); opts = new HashMap<>(customOpts); rev++;
    }

    private static Path file() { return FabricLoader.getInstance().getConfigDir().resolve("frost-menu.json"); }

    public static void load() {
        try {
            if (Files.exists(file())) {
                FrostConfig c = GSON.fromJson(Files.readString(file()), FrostConfig.class);
                if (c != null) {
                    if (c.enabled == null) c.enabled = new HashMap<>();
                    if (c.opts == null) c.opts = new HashMap<>();
                    if (c.waypoints == null) c.waypoints = new ArrayList<>();
                    if (c.blocked == null) c.blocked = new HashSet<>();
                    if (c.favorites == null) c.favorites = new HashSet<>();
                    instance = c;
                }
            }
        } catch (Exception ignored) { /* keep defaults */ }
    }

    public static void save() {
        try { Files.writeString(file(), GSON.toJson(instance)); } catch (IOException ignored) { /* not critical */ }
    }
}

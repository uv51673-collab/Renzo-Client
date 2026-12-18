package frostclient.nametag;

import java.util.ArrayList;
import java.util.List;

/**
 * Every module the menu shows, with its real settings and its server-rule class.
 * GREEN  = generally allowed (cosmetic / performance / normal statistics).
 * YELLOW = server dependent: some servers restrict it, so the menu warns and lets you hide it per server.
 * Cheat features are deliberately not part of Frost Client, so there is no RED class here.
 * Pure data: no Minecraft code.
 */
public final class Modules {
    public static final String[] CATS = { "All", "Performance", "Information", "Player", "PvP", "Movement", "Visual", "Utility" };
    public static final int PERF = 1, INFO = 2, PLAYER = 3, PVP = 4, MOVE = 5, VISUAL = 6, UTIL = 7;
    public static final String[] ANCHORS = { "Top left", "Top right", "Bottom left", "Bottom right" };
    public static final String[] COLOR_NAMES = { "White", "Ice", "Aurora", "Gold", "Rose", "Violet" };
    public static final int[] COLORS = { 0xFFFFFFFF, 0xFF9BE7FF, 0xFF5EF0D0, 0xFFF0C36A, 0xFFFF8A8A, 0xFFC792EA };
    public static final int GREEN = 0, YELLOW = 1;
    public static final String[] CLASS_NAMES = { "Allowed", "Server dependent" };
    public static final int[] CLASS_COLORS = { 0xFF4ADE80, 0xFFFACC15 };

    /** choices == null means an on/off switch (value 0 or 1). */
    public static final class Setting {
        public final String key, label; public final String[] choices; public final int def;
        Setting(String key, String label, String[] choices, int def) { this.key = key; this.label = label; this.choices = choices; this.def = def; }
    }

    public static final class Mod {
        public final String id, name, desc, icon;
        public final int cat, cls, defAnchor;      // defAnchor: 0-3 corner stacks, 4+ fixed spots (see FrostHud)
        public final boolean defOn, line, layout;  // line = text module with colour/shadow/background; layout = movable HUD element
        public final Setting[] settings;
        Mod(String id, String name, String desc, String icon, int cat, int cls, boolean defOn, boolean line, boolean layout, int defAnchor, Setting[] s) {
            this.id = id; this.name = name; this.desc = desc; this.icon = icon; this.cat = cat; this.cls = cls;
            this.defOn = defOn; this.line = line; this.layout = layout; this.defAnchor = defAnchor; this.settings = s;
        }
    }

    public static final List<Mod> ALL = new ArrayList<>();

    private static Setting sw(String key, String label, boolean def) { return new Setting(key, label, null, def ? 1 : 0); }
    private static Setting ch(String key, String label, String[] c, int def) { return new Setting(key, label, c, def); }

    /** Text module: one or more lines, with corner, colour, shadow and background settings. anchor >= 4 means a fixed spot (no corner setting). */
    private static void text(String id, String name, String desc, String icon, int cat, int cls, boolean defOn, int anchor, boolean bg, Setting... extra) {
        List<Setting> s = new ArrayList<>();
        if (anchor < 4) s.add(ch("anchor", "Corner (auto)", ANCHORS, anchor));
        s.add(ch("color", "Text color", COLOR_NAMES, 0));
        s.add(sw("shadow", "Text shadow", true));
        s.add(sw("bg", "Background", bg));
        for (Setting e : extra) s.add(e);
        ALL.add(new Mod(id, name, desc, icon, cat, cls, defOn, true, true, anchor, s.toArray(new Setting[0])));
    }

    /** Graphic HUD element (keys, armor, bars): movable, scalable, no text colour settings. */
    private static void piece(String id, String name, String desc, String icon, int cat, int cls, boolean defOn, int anchor, Setting... s) {
        ALL.add(new Mod(id, name, desc, icon, cat, cls, defOn, false, true, anchor, s));
    }

    /** Feature that is not a movable HUD element (crosshair, nametag, sprint, world markers). */
    private static void other(String id, String name, String desc, String icon, int cat, int cls, boolean defOn, Setting... s) {
        ALL.add(new Mod(id, name, desc, icon, cat, cls, defOn, false, false, 0, s));
    }

    static {
        // Performance
        text("fps", "FPS Counter", "Frames per second", "redstone", PERF, GREEN, true, 0, false);
        piece("fpsgraph", "FPS Graph", "Frame time bars, last 60 frames", "graph", PERF, GREEN, false, 0);
        text("ping", "Ping", "Latency to the server", "repeater", PERF, GREEN, false, 0, false);
        text("cps", "CPS Counter", "Clicks per second", "sword", PERF, GREEN, false, 0, false, sw("right", "Show right click", true));
        text("memory", "Memory Usage", "Game RAM in use", "chest", PERF, GREEN, false, 1, false, sw("max", "Show maximum", true));
        text("cpu", "CPU Usage", "CPU used by the game", "gauge", PERF, GREEN, false, 1, false);
        text("frametime", "Frame Time", "Milliseconds per frame", "hourglass", PERF, GREEN, false, 0, false);
        text("entities", "Entity Count", "Entities loaded near you", "person", PERF, GREEN, false, 1, false);
        // Information
        text("coords", "Coordinates", "Your X, Y, Z position", "map", INFO, YELLOW, true, 0, false, sw("decimals", "Show decimals", false));
        text("direction", "Direction", "Compass direction you face", "compass", INFO, GREEN, false, 0, false);
        text("biome", "Biome", "The biome you are in", "sapling", INFO, YELLOW, false, 1, false);
        text("worldtime", "World Time", "In-game time of day", "clock", INFO, GREEN, false, 1, false);
        text("clock", "Clock", "Real time on your PC", "clock", INFO, GREEN, false, 1, false, sw("h24", "24-hour time", true), sw("seconds", "Show seconds", false));
        text("day", "Day Counter", "In-game day number", "daylight", INFO, GREEN, false, 1, false);
        text("weather", "Weather", "Clear, rain or thunder", "cloud", INFO, GREEN, false, 1, false);
        text("light", "Light Level", "Light at your position", "bulb", INFO, YELLOW, false, 1, false);
        text("difficulty", "Difficulty", "World difficulty", "chestplate", INFO, GREEN, false, 1, false);
        text("server", "Server Info", "Name of the server", "eye", INFO, GREEN, false, 1, false, sw("address", "Show address", false));
        text("gamemode", "Game Mode", "Your current game mode", "button", INFO, GREEN, false, 1, false);
        text("dimension", "Dimension", "Overworld, Nether or End", "globe", INFO, GREEN, false, 1, false);
        // Player
        piece("armor", "Armor Status", "Armor icons and durability", "chestplate", PLAYER, GREEN, true, 5, sw("percent", "Show durability %", true));
        piece("helditem", "Held Item", "Item in hand, count, durability", "sword", PLAYER, GREEN, false, 6, sw("durability", "Show durability", true), sw("count", "Show count", true));
        text("health", "Health", "Hearts as a number", "heart", PLAYER, GREEN, false, 0, false);
        text("hunger", "Hunger", "Food level", "food", PLAYER, GREEN, false, 0, false);
        text("saturation", "Saturation", "Hidden saturation level", "food", PLAYER, GREEN, false, 0, false);
        text("xp", "Experience", "Level and progress", "star", PLAYER, GREEN, false, 0, false);
        text("effects", "Potion Effects", "Active effects with timers", "flask", PLAYER, GREEN, false, 1, false);
        // PvP
        piece("keystrokes", "Keystrokes", "W A S D, jump and mouse buttons", "button", PVP, GREEN, false, 4);
        text("combo", "Combo Counter", "Hits in a row without being hurt", "sword", PVP, GREEN, false, 0, false);
        text("hits", "Hit Counter", "Attacks on entities this session", "sword", PVP, GREEN, false, 0, false);
        other("crosshair", "Crosshair", "Custom crosshair styles and colors", "cross", PVP, GREEN, false,
            ch("style", "Style", new String[] { "Cross", "Dot", "Plus", "Square" }, 0), ch("size", "Size", new String[] { "Small", "Medium", "Large" }, 1),
            ch("color", "Color", COLOR_NAMES, 0), sw("thick", "Thick lines", false), sw("outline", "Dark outline", true), sw("highlight", "Highlight on target", true));
        text("target", "Target Info", "Name and health of what you aim at", "target", PVP, YELLOW, false, 1, false);
        piece("cooldown", "Attack Cooldown", "Weapon recharge bar", "hourglass", PVP, GREEN, false, 7);
        other("freelook", "Freelook", "Hold a key to look around without turning your character; the camera glides", "eye", PLAYER, GREEN, false,
            ch("smooth", "Smoothness", new String[] { "Off", "Low", "Medium", "High" }, 2), ch("mode", "Key mode", new String[] { "Hold", "Toggle" }, 0),
            sw("third", "Third person while active", true));
        // Movement
        text("speed", "Speed", "How fast you move", "feather", MOVE, GREEN, false, 0, false, ch("unit", "Unit", new String[] { "blocks/s", "km/h" }, 0));
        text("sprintstatus", "Sprint Status", "Are you sprinting", "feather", MOVE, GREEN, false, 0, false);
        text("sneak", "Sneak Status", "Are you sneaking", "downarrow", MOVE, GREEN, false, 0, false);
        text("movedir", "Movement Direction", "Which keys move you", "compass", MOVE, GREEN, false, 0, false);
        text("velocity", "Velocity", "Speed on each axis", "feather", MOVE, YELLOW, false, 0, false);
        text("falldist", "Fall Distance", "How far you have fallen", "downarrow", MOVE, YELLOW, false, 0, false);
        text("jumps", "Jump Counter", "Jumps this session", "uparrow", MOVE, GREEN, false, 0, false);
        other("sprint", "Toggle Sprint", "Keep sprinting while moving forward", "boots", MOVE, YELLOW, false);
        // Visual
        text("modulelist", "Module List", "Your enabled modules", "list", VISUAL, GREEN, false, 1, false);
        text("packs", "Resource Packs", "Active resource packs", "painting", VISUAL, GREEN, false, 1, false);
        text("notify", "Notifications", "Short Renzo messages", "bell", VISUAL, GREEN, true, 8, true);
        other("nametag", "Nametag Logo", "Renzo logo in front of names", "nametag", VISUAL, GREEN, true);
        // Utility
        text("stopwatch", "Stopwatch", "Control with /sw start, stop, reset", "clock", UTIL, GREEN, false, 0, false);
        text("timer", "Timer", "Countdown with /timer <seconds>", "hourglass", UTIL, GREEN, false, 0, false);
        text("session", "Session Stats", "Time, distance, jumps, hits", "person", UTIL, GREEN, false, 0, false);
        text("playtime", "Playtime", "Time since you started the game", "clock", UTIL, GREEN, false, 0, false);
        other("waypoints", "Waypoints", "Markers for saved places (B or /wp)", "lodestone", UTIL, YELLOW, true, sw("distance", "Show distance", true));
    }

    public static Mod byId(String id) { for (Mod m : ALL) if (m.id.equals(id)) return m; return null; }
}

package frostclient.nametag.client;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.mojang.serialization.JsonOps;
import java.util.HashMap;
import java.util.Map;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.ComponentSerialization;

/** The fox logo as a one-character text (custom font), used in the menu header. Null if it cannot be built. */
final class FrostLogo {
    private static Component logo;
    private static boolean tried;
    private static Component discord;
    private static boolean triedDiscord;
    private static final Map<String, Component> UI = new HashMap<>();
    private static final Component[] BG = new Component[12];
    private FrostLogo() { }
    /** Tile 0..11 of the title-screen background (4 columns x 3 rows of 192x144, custom font "frostclient:renzo_bg"). Null if it cannot be built. */
    static Component bgTile(int i) {
        if (i < 0 || i >= BG.length) return null;
        if (BG[i] == null) {
            try {
                JsonObject o = new JsonObject(); o.addProperty("text", String.valueOf((char) (0xE000 + i))); o.addProperty("font", "frostclient:renzo_bg");
                BG[i] = ComponentSerialization.CODEC.parse(JsonOps.INSTANCE, o).result().orElse(null);
            } catch (Throwable t) { BG[i] = null; }
        }
        return BG[i];
    }
    /** A label in the Renzo UI font (Inter SemiBold, frostclient:ui; Minecraft's own font fills any missing glyph). Falls back to plain text. */
    static Component ui(String label) {
        return UI.computeIfAbsent(label, k -> {
            try {
                JsonObject o = new JsonObject(); o.addProperty("text", k); o.addProperty("font", "frostclient:ui");
                Component t = ComponentSerialization.CODEC.parse(JsonOps.INSTANCE, o).result().orElse(null);
                return t != null ? t : Component.literal(k);
            } catch (Throwable e) { return Component.literal(k); }
        });
    }
    /** The Discord logo as a one-character text (custom font "frostclient:discord"). Null if it cannot be built. */
    static Component discord() {
        if (!triedDiscord) {
            triedDiscord = true;
            try { discord = ComponentSerialization.CODEC.parse(JsonOps.INSTANCE, JsonParser.parseString("{\"text\":\"\\uE000\",\"font\":\"frostclient:discord\"}")).result().orElse(null); }
            catch (Throwable t) { discord = null; }
        }
        return discord;
    }
    static Component get() {
        if (!tried) {
            tried = true;
            try { logo = ComponentSerialization.CODEC.parse(JsonOps.INSTANCE, JsonParser.parseString("{\"text\":\"\\uE000\",\"font\":\"frostclient:menu\"}")).result().orElse(null); }
            catch (Throwable t) { logo = null; }
        }
        return logo;
    }
}

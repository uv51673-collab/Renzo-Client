package frostclient.nametag.client;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.mojang.serialization.JsonOps;
import net.minecraft.text.Text;
import net.minecraft.text.TextCodecs;

import java.util.HashMap;
import java.util.Map;

/** The fox logo as a one-character text (custom font), used in the menu header. Null if it cannot be built. */
final class FrostLogo {
    private static Text logo;
    private static boolean tried;
    private static Text discord;
    private static boolean triedDiscord;
    private static final Map<String, Text> UI = new HashMap<>();
    private FrostLogo() { }
    /** A label in the Renzo UI font (Inter SemiBold, frostclient:ui; Minecraft's own font fills any missing glyph). Falls back to plain text. */
    static Text ui(String label) {
        return UI.computeIfAbsent(label, k -> {
            try {
                JsonObject o = new JsonObject(); o.addProperty("text", k); o.addProperty("font", "frostclient:ui");
                Text t = TextCodecs.CODEC.parse(JsonOps.INSTANCE, o).result().orElse(null);
                return t != null ? t : Text.literal(k);
            } catch (Throwable e) { return Text.literal(k); }
        });
    }
    /** The Discord logo as a one-character text (custom font "frostclient:discord"). Null if it cannot be built. */
    static Text discord() {
        if (!triedDiscord) {
            triedDiscord = true;
            try { discord = TextCodecs.CODEC.parse(JsonOps.INSTANCE, JsonParser.parseString("{\"text\":\"\\uE000\",\"font\":\"frostclient:discord\"}")).result().orElse(null); }
            catch (Throwable t) { discord = null; }
        }
        return discord;
    }
    static Text get() {
        if (!tried) {
            tried = true;
            try { logo = TextCodecs.CODEC.parse(JsonOps.INSTANCE, JsonParser.parseString("{\"text\":\"\\uE000\",\"font\":\"frostclient:menu\"}")).result().orElse(null); }
            catch (Throwable t) { logo = null; }
        }
        return logo;
    }
}

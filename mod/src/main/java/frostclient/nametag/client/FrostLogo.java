package frostclient.nametag.client;

import com.google.gson.JsonParser;
import com.mojang.serialization.JsonOps;
import net.minecraft.text.Text;
import net.minecraft.text.TextCodecs;

/** The fox logo as a one-character text (custom font), used in the menu header. Null if it cannot be built. */
final class FrostLogo {
    private static Text logo;
    private static boolean tried;
    private static Text discord;
    private static boolean triedDiscord;
    private FrostLogo() { }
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

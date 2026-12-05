package frostclient.nametag.client;

import com.google.gson.JsonParser;
import com.mojang.serialization.JsonOps;
import frostclient.nametag.FrostConfig;
import net.minecraft.client.network.AbstractClientPlayerEntity;
import net.minecraft.entity.Entity;
import net.minecraft.text.MutableText;
import net.minecraft.text.Text;
import net.minecraft.text.TextCodecs;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/** Shared by the Entity and PlayerEntity hooks: adds the logo once, never breaks the game, says in the log why if it cannot. */
public final class NametagLogo {
    private static final Logger LOG = LoggerFactory.getLogger("renzo-nametag");
    private static final String GLYPH = "\uE000";
    private static final String LOGO_JSON = "{\"text\":\"" + GLYPH + " \",\"font\":\"frostclient:nametag\"}";
    private static Text logo;
    private static boolean failed;
    private NametagLogo() {}

    public static void apply(Entity self, CallbackInfoReturnable<Text> cir) {
        if (failed || !(self instanceof AbstractClientPlayerEntity) || !FrostConfig.get().isOn("nametag")) return;
        try {
            Text current = cir.getReturnValue();
            if (current == null || current.getString().startsWith(GLYPH)) return;   // already has it (both hooks can run)
            if (logo == null) {
                logo = TextCodecs.CODEC.parse(JsonOps.INSTANCE, JsonParser.parseString(LOGO_JSON)).result().orElse(null);
                if (logo == null) { failed = true; LOG.warn("Nametag logo disabled: the logo text could not be built."); return; }
                LOG.info("Nametag logo ready.");
            }
            // The logo has its own font; the name must NOT inherit it (it would render as empty boxes), so both go side by side in a plain parent.
            MutableText out = Text.empty();
            out.append(logo);
            out.append(current);
            cir.setReturnValue(out);
        } catch (Throwable t) {
            failed = true;
            LOG.warn("Nametag logo disabled: {}", t.toString());
        }
    }
}

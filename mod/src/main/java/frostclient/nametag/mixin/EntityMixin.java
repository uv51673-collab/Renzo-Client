package frostclient.nametag.mixin;

import com.google.gson.JsonParser;
import com.mojang.serialization.JsonOps;
import frostclient.nametag.FrostConfig;
import net.minecraft.client.network.AbstractClientPlayerEntity;
import net.minecraft.entity.Entity;
import net.minecraft.text.MutableText;
import net.minecraft.text.Text;
import net.minecraft.text.TextCodecs;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/** Puts the Renzo logo (one custom-font character) in front of a player's name above their head. Client-side only. */
@Mixin(Entity.class)
public abstract class EntityMixin {
    private static final String LOGO_JSON = "{\"text\":\"\\uE000 \",\"font\":\"frostclient:nametag\"}";
    private static Text frostnametag$logo;
    private static boolean frostnametag$failed;

    @Inject(method = "getDisplayName", at = @At("RETURN"), cancellable = true)
    private void frostnametag$addLogo(CallbackInfoReturnable<Text> cir) {
        if (frostnametag$failed || !FrostConfig.get().isOn("nametag")) return;
        if (!((Object) this instanceof AbstractClientPlayerEntity)) return;
        try {
            if (frostnametag$logo == null) {
                frostnametag$logo = TextCodecs.CODEC.parse(JsonOps.INSTANCE, JsonParser.parseString(LOGO_JSON)).result().orElse(null);
            }
            if (frostnametag$logo == null) { frostnametag$failed = true; return; }
            MutableText out = frostnametag$logo.copy();
            cir.setReturnValue(out.append(cir.getReturnValue()));
        } catch (Throwable t) {
            frostnametag$failed = true;   // never break the game because of a logo
        }
    }
}

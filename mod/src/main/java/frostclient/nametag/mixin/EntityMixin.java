package frostclient.nametag.mixin;

import frostclient.nametag.client.NametagLogo;
import net.minecraft.entity.Entity;
import net.minecraft.text.Text;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/** Puts the Renzo logo (one custom-font character) in front of a player's name above their head. Client-side only. */
@Mixin(Entity.class)
public abstract class EntityMixin {
    @Inject(method = "getDisplayName", at = @At("RETURN"), cancellable = true, require = 0)
    private void frostnametag$addLogo(CallbackInfoReturnable<Text> cir) {
        NametagLogo.apply((Entity) (Object) this, cir);
    }
}

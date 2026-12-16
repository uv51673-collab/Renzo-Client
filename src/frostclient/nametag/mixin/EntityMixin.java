package frostclient.nametag.mixin;

import frostclient.nametag.client.NametagLogo;
import net.minecraft.network.chat.Component;
import net.minecraft.world.entity.Entity;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/** Puts the Renzo logo (one custom-font character) in front of a player's name above their head. Client-side only. */
@Mixin(Entity.class)
public abstract class EntityMixin {
    @Inject(method = "getDisplayName", at = @At("RETURN"), cancellable = true, require = 0)
    private void frostnametag$addLogo(CallbackInfoReturnable<Component> cir) {
        NametagLogo.apply((Entity) (Object) this, cir);
    }
}

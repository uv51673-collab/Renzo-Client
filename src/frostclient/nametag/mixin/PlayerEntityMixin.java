package frostclient.nametag.mixin;

import frostclient.nametag.client.NametagLogo;
import net.minecraft.network.chat.Component;
import net.minecraft.world.entity.player.Player;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/**
 * Same hook as EntityMixin, but on the player class: if PlayerEntity has its own getDisplayName (it does not call the
 * Entity one), the Entity hook never runs for players. require = 0 means "skip quietly if this method is not declared here".
 */
@Mixin(Player.class)
public abstract class PlayerEntityMixin {
    @Inject(method = "getDisplayName", at = @At("RETURN"), cancellable = true, require = 0)
    private void frostnametag$addLogo(CallbackInfoReturnable<Component> cir) {
        NametagLogo.apply((net.minecraft.world.entity.Entity) (Object) this, cir);
    }
}

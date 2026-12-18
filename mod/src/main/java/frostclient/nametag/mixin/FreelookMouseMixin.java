package frostclient.nametag.mixin;

import frostclient.nametag.client.Freelook;
import net.minecraft.client.MinecraftClient;
import net.minecraft.entity.Entity;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/** While freelook is on, mouse movement turns the camera and not your character. require = 0: if this version differs, only freelook is lost. */
@Mixin(Entity.class)
public abstract class FreelookMouseMixin {
    @Inject(method = "changeLookDirection", at = @At("HEAD"), cancellable = true, require = 0)
    private void frostnametag$freelook(double dx, double dy, CallbackInfo ci) {
        if (Freelook.isDetached() && (Object) this == MinecraftClient.getInstance().player) {
            Freelook.mouseTurn(dx, dy);
            ci.cancel();
        }
    }
}

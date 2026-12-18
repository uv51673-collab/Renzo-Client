package frostclient.nametag.mixin;

import frostclient.nametag.client.Freelook;
import net.minecraft.client.render.Camera;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.ModifyVariable;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * Once per frame the camera is updated: we work out the freelook angles at the start of Camera.update, and Camera.setRotation
 * (called by update with the player's view angles) receives them instead. Your character is never turned.
 * require = 0 everywhere: if another version names or shapes these methods differently, only freelook is lost, the game still starts.
 */
@Mixin(Camera.class)
public abstract class FreelookCameraMixin {
    @Inject(method = "update", at = @At("HEAD"), require = 0)
    private void frostnametag$frame(CallbackInfo ci) {
        Freelook.frame();
    }

    @ModifyVariable(method = "setRotation", at = @At("HEAD"), argsOnly = true, ordinal = 0, require = 0)
    private float frostnametag$yaw(float yaw) {
        float[] f = Freelook.cur();
        return f == null ? yaw : f[0];
    }

    @ModifyVariable(method = "setRotation", at = @At("HEAD"), argsOnly = true, ordinal = 1, require = 0)
    private float frostnametag$pitch(float pitch) {
        float[] f = Freelook.cur();
        return f == null ? pitch : f[1];
    }
}

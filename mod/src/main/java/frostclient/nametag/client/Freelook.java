package frostclient.nametag.client;

import frostclient.nametag.FrostConfig;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.option.KeyBinding;
import net.minecraft.client.option.Perspective;
import net.minecraft.client.network.ClientPlayerEntity;

/**
 * Freelook: while the key is held (or toggled) the mouse turns the camera only, not your character.
 * The camera glides to where you point (Smoothness setting) and glides back to your real view when you let go.
 * The mixins only ask three questions: mouseTurn(), isDetached() and the camera angles from frame(). Never throws into the game.
 */
public final class Freelook {
    private static KeyBinding key;
    private static boolean detached, returning, saved, wasDown;
    private static boolean toggled;
    private static Perspective oldView;
    private static float tYaw, tPitch, dYaw, dPitch;
    private static long lastNs;
    private static final float[] OUT = new float[2];
    private static float[] cur;

    private Freelook() { }

    static void bind(KeyBinding k) { key = k; }

    private static float speed(int smooth) {      // how quickly the camera catches up, per second; 0 = Off = instant
        switch (smooth) { case 1: return 28f; case 2: return 16f; case 3: return 9f; default: return 0f; }
    }

    private static float wrap(float a) {
        a %= 360f; if (a > 180f) a -= 360f; if (a <= -180f) a += 360f; return a;
    }

    /** Called every client tick: decides whether the camera is free or coming back. */
    static void tick(MinecraftClient mc) {
        try {
            ClientPlayerEntity p = mc.player;
            if (p == null || mc.world == null) { reset(mc, false); return; }
            FrostConfig c = FrostConfig.get();
            boolean enabled = Stats.is("freelook") && mc.currentScreen == null && key != null;
            boolean down = false;
            if (enabled) {
                if (c.choice("freelook", "mode") == 1) {          // Toggle
                    while (key.wasPressed()) toggled = !toggled;
                    down = toggled;
                } else { toggled = false; down = key.isPressed(); }
            } else toggled = false;
            if (down && !detached) {
                detached = true; returning = false;
                tYaw = dYaw = p.getYaw(); tPitch = dPitch = p.getPitch(); lastNs = 0;
                if (c.flag("freelook", "third") && !saved) {
                    oldView = mc.options.getPerspective(); saved = true;
                    mc.options.setPerspective(Perspective.THIRD_PERSON_BACK);
                }
            } else if (!down && detached && !returning) {
                returning = true;
            } else if (down && returning) {
                returning = false;                                // pressed again while gliding back: take over where the camera is
            }
            wasDown = down;
        } catch (Throwable t) { reset(mc, true); }
    }

    private static void reset(MinecraftClient mc, boolean quiet) {
        detached = false; returning = false; toggled = false;
        if (saved) { try { mc.options.setPerspective(oldView); } catch (Throwable ignored) { } saved = false; }
    }

    /** True while the mouse must move only the camera. */
    public static boolean isDetached() { return detached && !returning; }

    public static void mouseTurn(double dx, double dy) {
        tYaw += (float) dx * 0.15f;
        tPitch = Math.max(-90f, Math.min(90f, tPitch + (float) dy * 0.15f));
    }

    /** The angles worked out for this frame by frame(), or null when the camera is normal. */
    public static float[] cur() { return cur; }

    /** Works out this frame's camera angles (yaw, pitch) once; null when the camera is normal. Called at the start of Camera.update. */
    public static float[] frame() {
        cur = compute();
        return cur;
    }

    private static float[] compute() {
        try {
            if (!detached) return null;
            MinecraftClient mc = MinecraftClient.getInstance();
            ClientPlayerEntity p = mc.player;
            if (p == null) return null;
            long now = System.nanoTime();
            float dt = lastNs == 0 ? 0.016f : Math.min(0.1f, (now - lastNs) / 1e9f);
            lastNs = now;
            if (returning) { tYaw = dYaw + wrap(p.getYaw() - dYaw); tPitch = p.getPitch(); }
            float sp = speed(FrostConfig.get().choice("freelook", "smooth"));
            float a = sp <= 0f || returning && sp <= 0f ? 1f : (float) (1.0 - Math.exp(-dt * sp));
            dYaw += (tYaw - dYaw) * a;
            dPitch += (tPitch - dPitch) * a;
            if (returning && Math.abs(tYaw - dYaw) < 0.35f && Math.abs(tPitch - dPitch) < 0.35f) {
                detached = false; returning = false; reset(mc, true);
                return null;
            }
            OUT[0] = dYaw; OUT[1] = dPitch;
            return OUT;
        } catch (Throwable t) { detached = false; returning = false; return null; }
    }
}

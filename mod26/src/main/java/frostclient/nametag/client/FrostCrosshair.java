package frostclient.nametag.client;

import frostclient.nametag.FrostConfig;
import frostclient.nametag.Modules;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphicsExtractor;

/** Custom crosshair drawn with fills. Settings are cached and only re-read when the config changes. */
final class FrostCrosshair {
    private static FrostConfig seen; private static int seenRev = -1;
    private static boolean on, thick, outline, highlight;
    private static int style, arm, color;
    private static final int[] ARM = { 3, 5, 8 };

    private FrostCrosshair() { }

    private static void load(FrostConfig c) {
        seen = c; seenRev = c.rev;
        on = c.active("crosshair");
        style = c.choice("crosshair", "style"); arm = ARM[c.choice("crosshair", "size")]; color = Modules.COLORS[c.choice("crosshair", "color")];
        thick = c.flag("crosshair", "thick"); outline = c.flag("crosshair", "outline"); highlight = c.flag("crosshair", "highlight");
    }

    private static void bar(GuiGraphicsExtractor ctx, int x0, int y0, int x1, int y1, int col) {
        if (outline) ctx.fill(x0 - 1, y0 - 1, x1 + 1, y1 + 1, 0xFF000000);
        ctx.fill(x0, y0, x1, y1, col);
    }

    /** Returns true when it handled the crosshair (so the vanilla one must not be drawn). */
    static boolean draw(GuiGraphicsExtractor ctx, Minecraft mc) {
        FrostConfig c = FrostConfig.get();
        if (c != seen || c.rev != seenRev) load(c);
        if (!on) return false;
        if (!mc.options.getCameraType().isFirstPerson()) return true;
        int cx = mc.getWindow().getGuiScaledWidth() / 2, cy = mc.getWindow().getGuiScaledHeight() / 2;
        int col = highlight && mc.crosshairPickEntity != null ? 0xFFFF8A8A : color;
        int t = thick ? 2 : 1, h = thick ? 1 : 0;
        switch (style) {
            case 1: bar(ctx, cx - 1 - h, cy - 1 - h, cx + 2 + h, cy + 2 + h, col); break;                      // dot
            case 2:                                                                                              // plus, no gap
                bar(ctx, cx - arm, cy - h, cx + arm + 1, cy - h + t, col);
                bar(ctx, cx - h, cy - arm, cx - h + t, cy + arm + 1, col);
                break;
            case 3: FrostHud.border(ctx, cx - arm, cy - arm, arm * 2 + 1, arm * 2 + 1, col); break;           // square
            default: {                                                                                           // cross with a gap
                int gap = 2;
                bar(ctx, cx - gap - arm, cy - h, cx - gap, cy - h + t, col);
                bar(ctx, cx + gap + 1, cy - h, cx + gap + 1 + arm, cy - h + t, col);
                bar(ctx, cx - h, cy - gap - arm, cx - h + t, cy - gap, col);
                bar(ctx, cx - h, cy + gap + 1, cx - h + t, cy + gap + 1 + arm, col);
            }
        }
        return true;
    }
}

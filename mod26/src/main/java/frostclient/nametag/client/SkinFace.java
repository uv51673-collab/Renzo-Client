package frostclient.nametag.client;

import javax.imageio.ImageIO;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import java.awt.image.BufferedImage;
import java.io.File;
import java.util.HashMap;
import java.util.Map;

/**
 * The 8x8 face of the player's skin, drawn with plain fills (no textures, so it works on every Minecraft version).
 * The skin comes from the file the Renzo launcher already puts in the game folder for the selected profile
 * (CustomSkinLoader/LocalSkin/skins/NAME.png). Without that file a default face is drawn.
 */
final class SkinFace {
    private static final Map<String, int[]> CACHE = new HashMap<>();
    // default face (Steve-like): H hair, S skin, W eye white, B eye, M mouth/beard, N nose
    private static final String[] DEFAULT = { "HHHHHHHH", "HHHHHHHH", "HSSSSSSH", "SSSSSSSS", "WBSSSSBW", "SSSNNSSS", "SSMMMMSS", "SMMMMMMS" };
    private static final int[] DEFAULT_PX = new int[64];
    static {
        for (int i = 0; i < 64; i++) {
            switch (DEFAULT[i / 8].charAt(i % 8)) {
                case 'H' -> DEFAULT_PX[i] = 0xFF4A3220; case 'S' -> DEFAULT_PX[i] = 0xFFB98A68; case 'W' -> DEFAULT_PX[i] = 0xFFF2F2F2;
                case 'B' -> DEFAULT_PX[i] = 0xFF3B4FA8; case 'N' -> DEFAULT_PX[i] = 0xFF8F6548; default -> DEFAULT_PX[i] = 0xFF6E4A33;
            }
        }
    }
    private SkinFace() { }

    private static int[] load(String name) {
        if (name == null || !name.matches("[A-Za-z0-9_]{1,16}")) return DEFAULT_PX;
        File f = new File(Minecraft.getInstance().gameDirectory, "CustomSkinLoader/LocalSkin/skins/" + name + ".png");
        try {
            if (!f.isFile() || f.length() > 2_000_000L) return DEFAULT_PX;
            BufferedImage img = ImageIO.read(f);
            if (img == null || img.getWidth() < 64 || img.getHeight() < 32) return DEFAULT_PX;
            int[] px = new int[64];
            for (int y = 0; y < 8; y++) for (int x = 0; x < 8; x++) {
                int base = img.getRGB(8 + x, 8 + y), hat = img.getRGB(40 + x, 8 + y);
                px[y * 8 + x] = (hat >>> 24) > 127 ? (hat | 0xFF000000) : (base | 0xFF000000);   // the hat layer on top when it is there
            }
            return px;
        } catch (Throwable t) { return DEFAULT_PX; }
    }

    /** Draws the face with its top-left at x,y; each skin pixel is `scale` screen pixels (alpha multiplies the colours). */
    static void draw(GuiGraphicsExtractor ctx, String name, int x, int y, int scale, int alphaPct) {
        int[] px = CACHE.computeIfAbsent(name == null ? "" : name, SkinFace::load);
        for (int i = 0; i < 64; i++) {
            int cx = x + (i % 8) * scale, cy = y + (i / 8) * scale;
            ctx.fill(cx, cy, cx + scale, cy + scale, Gfx.a(px[i], alphaPct));
        }
    }
}

package frostclient.nametag.client;

import net.minecraft.client.gui.DrawContext;

/** Tiny drawing helpers for Minecraft 1.21.5 and older (3D matrix stack). All matrix use is kept in this one file. */
final class Gfx {
    private Gfx() { }

    /** Multiplies the alpha of an ARGB colour by pct (0-100). */
    static int a(int argb, int pct) {
        if (pct >= 100) return argb;
        int al = ((argb >>> 24) * pct) / 100;
        if (al < 16) al = 16;
        return (al << 24) | (argb & 0xFFFFFF);
    }

    /** Everything drawn until pop() is moved to x,y and scaled by s. */
    static void push(DrawContext c, float x, float y, float s) {
        var m = c.getMatrices();
        m.push();
        m.translate(x, y, 0f);
        m.scale(s, s, 1f);
    }

    static void pop(DrawContext c) { c.getMatrices().pop(); }
}

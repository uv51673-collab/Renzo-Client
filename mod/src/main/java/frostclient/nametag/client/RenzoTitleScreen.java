package frostclient.nametag.client;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.font.TextRenderer;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.Element;
import net.minecraft.client.gui.LogoDrawer;
import net.minecraft.client.gui.screen.TitleScreen;
import net.minecraft.client.gui.widget.ClickableWidget;
import net.minecraft.text.Text;
import net.minecraft.text.TranslatableTextContent;

/**
 * The Renzo main menu. It replaces Minecraft's title screen but extends it, so the real vanilla buttons do all the work:
 * Singleplayer, Multiplayer, Realms, Options and Quit Game are the vanilla widgets, made invisible and parked exactly over the
 * buttons drawn here. A click, the keyboard (Tab, Enter) and the realms/quit logic therefore stay vanilla on every Minecraft version.
 * Nothing that is not on screen as a vanilla button is drawn as a button (no fake buttons): if a version has no Realms button, none is shown.
 * The background is the bundled snowy aurora picture, drawn as 12 font tiles (a font glyph must fit Minecraft's 256 px glyph atlas).
 */
public final class RenzoTitleScreen extends TitleScreen {
    private static final int VIOLET = 0xFF8B5CF6, VIOLET_LIGHT = 0xFFC4B5FD, VIOLET_DEEP = 0xFF4C2A9E, TEXT = 0xFFF5F3FF, MUTED = 0xFFC4C0E8;
    private static final String[] KEYS = { "menu.singleplayer", "menu.multiplayer", "menu.online", "menu.options", "menu.quit" };
    private static final int SLOTS = 6, MODS = 5;
    private static final String[] LABELS = { "Singleplayer", "Multiplayer", "Realms", "Options...", "Quit Game", "Mods" };
    private static final String[] ICONS = { "play", "people", "tiles", "gear", "exit", "tiles" };

    private final ClickableWidget[] vanilla = new ClickableWidget[6];
    private final int[] bx = new int[6], by = new int[6], bw = new int[6], bh = new int[6];
    private final float[] glow = new float[6];
    private final long openedAt = System.nanoTime();
    private long lastNs = System.nanoTime();
    private int logoY, titleY;
    private boolean showTitle = true;

    public RenzoTitleScreen() { super(); }

    private static String key(Text t) { return t != null && t.getContent() instanceof TranslatableTextContent c ? c.getKey() : null; }
    private static Text lab(String s) { return Text.literal(s); }
    private static int shade(int argb, float f) { int a = argb >>> 24, r = (int) (((argb >> 16) & 255) * f), g = (int) (((argb >> 8) & 255) * f), b = (int) ((argb & 255) * f); return (a << 24) | (Math.min(255, r) << 16) | (Math.min(255, g) << 8) | Math.min(255, b); }
    private int fa(int argb, float k) { return Gfx.a(argb, Math.round(k * 100)); }

    @Override
    protected void init() { super.init(); sync(); }

    @Override
    public void tick() { super.tick(); sync(); }

    /**
     * Finds the real buttons and parks them exactly under the buttons drawn here. This runs on every tick and every frame, not only once:
     * other mods (Mod Menu and others) add or move buttons after init, and a stray widget left under a drawn button would catch the click
     * (that was the "Multiplayer opens Realms or Mods" bug). Every widget that is not one of ours is hidden and moved away; the Mod Menu
     * "Mods" button, if it exists, gets a button of its own.
     */
    private void sync() {
        for (int i = 0; i < SLOTS; i++) vanilla[i] = null;
        for (Element e : children()) {
            if (!(e instanceof ClickableWidget w)) continue;
            String k = key(w.getMessage()); int idx = -1;
            for (int i = 0; i < 5; i++) if (KEYS[i].equals(k)) idx = i;
            if (idx < 0 && (("modmenu.title".equals(k)) || w.getClass().getName().contains("ModMenu"))) idx = MODS;
            if (idx >= 0 && (vanilla[idx] == null || vanilla[idx] == w)) vanilla[idx] = w;
            else { w.visible = false; w.active = false; w.setX(-4000); w.setY(-4000); }
        }
        // layout, as fractions of the screen so it scales with every resolution and GUI scale
        boolean mods = vanilla[MODS] != null;
        int colW = Math.min(width - 20, Math.max(180, Math.round(width * 0.45f)));
        int h = Math.max(14, Math.round(height * 0.082f)), gap = Math.max(3, Math.round(height * 0.015f));
        int cx = (width - colW) / 2;
        int rows = mods ? 5 : 4;
        int total = rows * h + (rows - 1) * gap;
        int y = Math.min(Math.max(Math.round(height * 0.43f), 112), height - 18 - total);   // never run off the bottom on a small window
        showTitle = y >= 30 + 52 + 18;
        for (int i = 0; i < 3; i++) { bx[i] = cx; by[i] = y; bw[i] = colW; bh[i] = h; y += h + gap; }
        if (mods) { bx[MODS] = cx; by[MODS] = y; bw[MODS] = colW; bh[MODS] = h; y += h + gap; }
        y += gap;
        int half = (colW - gap) / 2;
        bx[3] = cx; by[3] = y; bw[3] = half; bh[3] = h;
        bx[4] = cx + colW - half; by[4] = y; bw[4] = half; bh[4] = h;
        logoY = 30; titleY = 30 + 52;
        for (int i = 0; i < SLOTS; i++) {
            ClickableWidget w = vanilla[i];
            if (w == null) continue;
            w.visible = true;
            w.setX(bx[i]); w.setY(by[i]); w.setWidth(bw[i]); w.setHeight(bh[i]);
            w.setAlpha(0f);
        }
    }

    private boolean in(int i, int mx, int my) { return mx >= bx[i] && mx < bx[i] + bw[i] && my >= by[i] && my < by[i] + bh[i]; }

    private void frame(DrawContext ctx, int x, int y, int w, int h, int edge) {
        ctx.fill(x, y, x + w, y + 1, edge); ctx.fill(x, y + h - 1, x + w, y + h, edge);
        ctx.fill(x, y + 1, x + 1, y + h - 1, edge); ctx.fill(x + w - 1, y + 1, x + w, y + h - 1, edge);
    }

    /** The aurora picture, scaled to cover the screen, drawn as 6x4 tiles with a hair of overlap so no seams show. */
    private void background(DrawContext ctx) {
        ctx.fill(0, 0, width, height, 0xFF071329);
        float s = Math.max(width / 768f, height / 432f), ox = (width - 768 * s) / 2f, oy = (height - 432 * s) / 2f, ts = s * 1.012f;
        TextRenderer tr = textRenderer;
        for (int r = 0; r < 3; r++) for (int c = 0; c < 4; c++) {
            Text t = FrostLogo.bgTile(r * 4 + c);
            if (t == null) return;   // font missing: keep the plain navy
            Gfx.push(ctx, ox + c * 192 * s, oy + r * 144 * s, ts);
            ctx.drawText(tr, t, 0, 0, 0xFFFFFFFF, false);
            Gfx.pop(ctx);
        }
    }

    @Override
    public void render(DrawContext ctx, int mx, int my, float delta) {
        long now = System.nanoTime(); float dt = Math.min(0.1f, (now - lastNs) / 1e9f); lastNs = now;
        float k = Math.min(1f, (now - openedAt) / 220_000_000f);
        sync();
        TextRenderer tr = textRenderer;
        background(ctx);
        ctx.fill(0, 0, width, height, 0x40000A1E);                                                   // light dark veil, the aurora stays clear
        ctx.fillGradient(0, height * 11 / 20, width, height, 0x00000000, 0x90050A1C);                // deeper at the bottom for the buttons

        // logo: Minecraft's own title logo, "Renzo Client" under it, a short tagline beside
        new LogoDrawer(false).draw(ctx, width, k);
        Text rz = lab("Renzo "), cl = lab("Client");
        if (showTitle) {
        float ts = 2f; int tw = Math.round((tr.getWidth(rz) + tr.getWidth(cl)) * ts);
        Gfx.push(ctx, (width - tw) / 2f, titleY, ts);
        ctx.drawText(tr, rz, 0, 0, fa(TEXT, k), true);
        ctx.drawText(tr, cl, tr.getWidth(rz), 0, fa(0xFFB07CFF, k), true);
        Gfx.pop(ctx);
        Text tag = lab("Play Better. With Renzo.");
        int tgx = width / 2 + Math.round(tw / 2f) + 6;
        if (tgx + tr.getWidth(tag) < width - 4) ctx.drawText(tr, tag, tgx, titleY + 4, fa(VIOLET_LIGHT, k), true);
        }

        // buttons
        boolean anyFocus = false;
        for (int i = 0; i < SLOTS; i++) {
            ClickableWidget w = vanilla[i];
            if (w == null) continue;
            boolean active = w.active, hot = active && (in(i, mx, my) || w.isFocused());
            glow[i] += ((hot ? 1f : 0f) - glow[i]) * Math.min(1f, dt * 14f);                             // smooth hover
            float g = glow[i];
            int x = bx[i], y = by[i], bwid = bw[i], bhei = bh[i];
            int top = active ? lerp(0xC8241A4E, 0xE05B34C8, g) : 0xA0202030, bot = active ? lerp(0xC8120C2C, 0xE0341C84, g) : 0xA0121220;
            ctx.fill(x + 1, y + bhei, x + bwid - 1, y + bhei + 1, fa(0x55000000, k));                       // soft shadow
            ctx.fillGradient(x, y, x + bwid, y + bhei, fa(top, k), fa(bot, k));
            frame(ctx, x, y, bwid, bhei, fa(active ? lerp(VIOLET_DEEP | 0xFF000000, VIOLET_LIGHT, g) : 0xFF3A3A4C, k));
            ctx.fill(x + 1, y + 1, x + bwid - 1, y + 2, fa(0x30FFFFFF, k));                                  // light edge on top
            int col = active ? TEXT : 0xFF7A7A90;
            Text lt = lab(LABELS[i]); int tw2 = tr.getWidth(lt), iw = 9, gp = 7;
            int sx = x + (bwid - (iw + gp + tw2)) / 2, cy = y + (bhei - 9) / 2;
            Icons.draw(ctx, ICONS[i], sx, cy, 1, fa(col, k));
            ctx.drawText(tr, lt, sx + iw + gp, cy + 1, fa(col, k), true);
            if (i == 2 && active) Icons.draw(ctx, "diamond", x + bwid - 16, cy, 1, fa(VIOLET_LIGHT, k));   // Realms marker, as in the reference
        }
        Text left = lab("Renzo Client"), right = lab("Minecraft " + MinecraftClient.getInstance().getGameVersion());
        Icons.draw(ctx, "diamond", 6, height - 12, 1, fa(VIOLET, k));
        ctx.drawText(tr, left, 18, height - 12, fa(TEXT, k), true);
        ctx.drawText(tr, right, width - tr.getWidth(right) - 6, height - 12, fa(TEXT, k), true);
    }

    private static int lerp(int a, int b, float t) {
        int aa = (int) ((a >>> 24) + ((b >>> 24) - (a >>> 24)) * t), r = (int) (((a >> 16) & 255) + (((b >> 16) & 255) - ((a >> 16) & 255)) * t),
            g = (int) (((a >> 8) & 255) + (((b >> 8) & 255) - ((a >> 8) & 255)) * t), bl = (int) ((a & 255) + ((b & 255) - (a & 255)) * t);
        return (aa << 24) | (r << 16) | (g << 8) | bl;
    }
}

package frostclient.nametag.client;

import java.util.Locale;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.AbstractWidget;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.components.events.GuiEventListener;
import net.minecraft.client.gui.screens.TitleScreen;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.contents.TranslatableContents;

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
    private static final String[] ICONS = { "play", "people", "tiles", "gear", "exit", "folder" };

    private static final String DISCORD = "https://discord.gg/KSjCUWbBGz";   // the invite the launcher already uses
    private final AbstractWidget[] vanilla = new AbstractWidget[6];
    private final int[] bx = new int[6], by = new int[6], bw = new int[6], bh = new int[6];
    private final float[] glow = new float[8];                                  // 0..5 menu buttons, 6 Discord card, 7 Renzo menu button
    private final long openedAt = System.nanoTime();
    private long lastNs = System.nanoTime();
    private int logoY, titleY;
    private int headerMode = 2;                                                    // 2 = logo + name + tagline, 1 = logo + name, 0 = small logo only
    private Button discordBtn, menuBtn;                                    // our own invisible hit areas (real widgets: click, Tab and Enter work)
    private int dx, dy, dw, dh, mx0, my0, mw0;                                   // Discord card, Renzo menu button

    public RenzoTitleScreen() { super(); }

    private static String key(Component t) { return t != null && t.getContents() instanceof TranslatableContents c ? c.getKey() : null; }
    private static Component lab(String s) { return Component.literal(s); }
    private int fa(int argb, float k) { return Gfx.a(argb, Math.round(k * 100)); }

    @Override
    protected void init() {
        super.init();
        discordBtn = Button.builder(Component.literal("Discord"), b -> launch(DISCORD)).bounds(0, 0, 10, 10).build();
        discordBtn.setAlpha(0f); addRenderableWidget(discordBtn);
        menuBtn = Button.builder(Component.literal("Renzo menu"), b -> { if (minecraft != null) minecraft.setScreen(new FrostMenuScreen()); }).bounds(0, 0, 10, 10).build();
        menuBtn.setAlpha(0f); addRenderableWidget(menuBtn);
        sync();
    }

    @Override
    public void tick() { super.tick(); sync(); }

    /**
     * Finds the real buttons and parks them exactly under the buttons drawn here. This runs on every tick and every frame, not only once:
     * other mods (Mod Menu and others) add or move buttons after init, and a stray widget left under a drawn button would catch the click
     * (that was the "Multiplayer opens Realms or Mods" bug). Every widget that is not one of ours is hidden and moved away; the Mod Menu
     * "Mods" button, if it exists, gets a button of its own. Layout (like the FASTCLIENT reference): Singleplayer, Multiplayer, then
     * Realms | Mods, the Discord card, Options and the Renzo menu as small buttons top-right, Quit Game bottom-centre.
     */
    private void sync() {
        for (int i = 0; i < SLOTS; i++) vanilla[i] = null;
        for (GuiEventListener e : children()) {
            if (!(e instanceof AbstractWidget w)) continue;
            if (w == discordBtn || w == menuBtn) continue;
            String k = key(w.getMessage()); int idx = -1;
            for (int i = 0; i < 5; i++) if (KEYS[i].equals(k)) idx = i;
            if (idx < 0 && (("modmenu.title".equals(k)) || w.getClass().getName().contains("ModMenu"))) idx = MODS;
            if (idx >= 0 && (vanilla[idx] == null || vanilla[idx] == w)) vanilla[idx] = w;
            else { w.visible = false; w.active = false; w.setX(-4000); w.setY(-4000); }
        }
        // layout as fractions of the screen so it scales with every resolution and GUI scale
        boolean mods = vanilla[MODS] != null;
        int colW = Math.min(width - 20, Math.max(180, Math.round(width * 0.42f)));
        int h = Math.max(14, Math.round(height * 0.078f)), gap = Math.max(3, Math.round(height * 0.014f));
        int cx = (width - colW) / 2;
        int qh = Math.max(14, Math.round(h * 0.85f)), qw = Math.min(colW, Math.max(90, Math.round(colW * 0.5f))), qy = height - 24 - qh;
        int cardH = Math.round(h * 1.3f);
        int total = 3 * h + 2 * gap + gap + cardH;
        int y = Math.max(Math.min(Math.round(height * 0.41f), qy - 6 - total), 70);
        headerMode = y >= 108 ? 2 : y >= 76 ? 1 : 0;
        bx[0] = cx; by[0] = y; bw[0] = colW; bh[0] = h; y += h + gap;
        bx[1] = cx; by[1] = y; bw[1] = colW; bh[1] = h; y += h + gap;
        int half = (colW - gap) / 2;
        if (mods) { bx[2] = cx; bw[2] = half; bx[MODS] = cx + colW - half; by[MODS] = y; bw[MODS] = half; bh[MODS] = h; }
        else { bx[2] = cx; bw[2] = colW; }
        by[2] = y; bh[2] = h; y += h + gap + gap;
        dx = cx; dy = y; dw = colW; dh = cardH;
        int sz = Math.max(16, Math.round(h * 0.95f)), ty = Math.max(6, Math.round(height * 0.02f));
        bw[3] = sz; bh[3] = sz; bx[3] = width - 8 - sz; by[3] = ty;                    // Options (vanilla button), top-right
        mw0 = sz; mx0 = bx[3] - 4 - sz; my0 = ty;                                       // Renzo menu, left of it
        bx[4] = (width - qw) / 2; by[4] = qy; bw[4] = qw; bh[4] = qh;                  // Quit Game, bottom-centre
        logoY = 30; titleY = 30 + 50;
        for (int i = 0; i < SLOTS; i++) {
            AbstractWidget w = vanilla[i];
            if (w == null) continue;
            w.visible = true;
            w.setX(bx[i]); w.setY(by[i]); w.setWidth(bw[i]); w.setHeight(bh[i]);
            w.setAlpha(0f);
        }
        if (discordBtn != null) { discordBtn.visible = true; discordBtn.setX(dx); discordBtn.setY(dy); discordBtn.setWidth(dw); discordBtn.setHeight(dh); discordBtn.setAlpha(0f); }
        if (menuBtn != null) { menuBtn.visible = true; menuBtn.setX(mx0); menuBtn.setY(my0); menuBtn.setWidth(mw0); menuBtn.setHeight(mw0); menuBtn.setAlpha(0f); }
    }

    private int colW0() { return bw[0]; }

    private boolean in(int i, int mx, int my) { return mx >= bx[i] && mx < bx[i] + bw[i] && my >= by[i] && my < by[i] + bh[i]; }

    private void frame(GuiGraphicsExtractor ctx, int x, int y, int w, int h, int edge) {
        ctx.fill(x + 1, y, x + w - 1, y + 1, edge); ctx.fill(x + 1, y + h - 1, x + w - 1, y + h, edge);      // corners left out: a 1 px rounded look
        ctx.fill(x, y + 1, x + 1, y + h - 1, edge); ctx.fill(x + w - 1, y + 1, x + w, y + h - 1, edge);
    }

    private void box(GuiGraphicsExtractor ctx, int x, int y, int w, int h, int fill) {
        ctx.fill(x + 1, y, x + w - 1, y + h, fill); ctx.fill(x, y + 1, x + 1, y + h - 1, fill); ctx.fill(x + w - 1, y + 1, x + w, y + h - 1, fill);
    }

    /** One button, FASTCLIENT style: compact, rounded, near-black glass; a purple border and glow only while hovered or keyboard-focused. Inter font, icon left of the label. */
    private void button(GuiGraphicsExtractor ctx, Font tr, int gi, int x, int y, int w, int h, String icon, String label, boolean active, boolean hot, float dt, float k, boolean focus) {
        glow[gi] += ((hot ? 1f : 0f) - glow[gi]) * Math.min(1f, dt * 14f);
        float g = glow[gi];
        if (g > 0.02f) box(ctx, x - 1, y - 1, w + 2, h + 2, fa(lerp(0x008B5CF6, 0x508B5CF6, g), k));
        box(ctx, x, y + 1, w, h, fa(0x55000000, k));                                                    // soft shadow
        box(ctx, x, y, w, h, fa(active ? lerp(0xD00E0E11, 0xE81C1C24, g) : 0x90181826, k));
        frame(ctx, x, y, w, h, fa(active ? lerp(0xFF2B2B34, VIOLET, g) : 0xFF2E2E40, k));
        if (focus) frame(ctx, x + 1, y + 1, w - 2, h - 2, fa(0xFFFFFFFF, k));
        int col = active ? 0xFFFFFFFF : 0xFF7A7A90;
        Component lt = FrostLogo.ui(label); int tw = tr.width(lt), iw = 9, gp = 6, cy = y + (h - 9) / 2;
        if (label.isEmpty() || tw + iw + gp + 8 > w) { Icons.draw(ctx, icon, x + (w - iw) / 2, cy, 1, fa(col, k)); return; }
        int sx = x + (w - (iw + gp + tw)) / 2;
        Icons.draw(ctx, icon, sx, cy, 1, fa(col, k));
        ctx.text(tr, lt, sx + iw + gp, cy + 1, fa(col, k), true);
    }

    /** The aurora picture, covering the screen, drawn as 3x4 tiles with a hair of overlap. It drifts very slowly (a few pixels, one cheap offset). */
    private void background(GuiGraphicsExtractor ctx, float tsec) {
        ctx.fill(0, 0, width, height, 0xFF071329);
        float zoom = 1.08f, s = Math.max(width / 768f, height / 432f) * zoom, ox = (width - 768 * s) / 2f, oy = (height - 432 * s) / 2f, ts = s * 1.012f;
        ox += (float) Math.sin(tsec * 0.10) * 768 * s * 0.035f; oy += (float) Math.sin(tsec * 0.07 + 1.3) * 432 * s * 0.025f;   // stays inside the 8% zoom margin
        Font tr = font;
        for (int r = 0; r < 3; r++) for (int c = 0; c < 4; c++) {
            Component t = FrostLogo.bgTile(r * 4 + c);
            if (t == null) return;   // font missing: keep the plain navy
            Gfx.push(ctx, ox + c * 192 * s, oy + r * 144 * s, ts);
            ctx.text(tr, t, 0, 0, 0xFFFFFFFF, false);
            Gfx.pop(ctx);
        }
    }

    @Override
    public void extractRenderState(GuiGraphicsExtractor ctx, int mx, int my, float delta) {
        long now = System.nanoTime(); float dt = Math.min(0.1f, (now - lastNs) / 1e9f); lastNs = now;
        float k = Math.min(1f, (now - openedAt) / 220_000_000f), tsec = (now - openedAt) / 1e9f;
        sync();
        Font tr = font;
        background(ctx, tsec);                                                                          // the snowy aurora picture
        ctx.fill(0, 0, width, height, 0x38000A1E);                                                      // dark veil for readability
        ctx.fillGradient(0, 0, width, height * 22 / 100, 0x70050A1C, 0x00000000);                       // vignette: darker top and bottom
        ctx.fillGradient(0, height * 11 / 20, width, height, 0x00000000, 0x90050A1C);

        // header like the reference: the Renzo logo on top, the name in Inter under it (no card, no Minecraft logo)
        Component logo = FrostLogo.get(), title = FrostLogo.ui("RENZO CLIENT");
        float ws = headerMode == 2 ? 3.0f : headerMode == 1 ? 2.0f : 1.4f;
        int blockH = Math.round(20 * ws) + 3 + (headerMode == 2 ? 13 + 12 : headerMode == 1 ? 13 : 0);
        int hy = Math.max(6, by[0] - 12 - blockH);                                                        // logo + name hug the buttons, centred over them
        if (logo != null) {
            int lw = Math.round(tr.width(logo) * ws);
            Gfx.push(ctx, (width - lw) / 2f, hy + 6 * ws, ws); ctx.text(tr, logo, 0, 0, fa(0xFFFFFFFF, k), false); Gfx.pop(ctx);   // logo glyph starts 6 px above the text line (ascent 13)
            hy += Math.round(20 * ws) + 3;
        }
        if (headerMode >= 1) {
            float ts = 1.5f; int tw = Math.round(tr.width(title) * ts);
            Gfx.push(ctx, (width - tw) / 2f, hy, ts); ctx.text(tr, title, 0, 0, fa(TEXT, k), true); Gfx.pop(ctx);
            if (headerMode == 2) {
                Component tag = FrostLogo.ui("Play Better. With Renzo.");
                ctx.text(tr, tag, (width - tr.width(tag)) / 2, hy + 16, fa(VIOLET_LIGHT, k), true);
            }
        }

        // vanilla-backed buttons (Singleplayer, Multiplayer, Realms, Mods, Quit) and the small Options button
        for (int i = 0; i < SLOTS; i++) {
            AbstractWidget w = vanilla[i];
            if (w == null) continue;
            boolean active = w.active, over = in(i, mx, my), foc = active && w.isFocused();
            button(ctx, tr, i, bx[i], by[i], bw[i], bh[i], ICONS[i], i == 3 ? "" : LABELS[i], active, active && (over || foc), dt, k, foc);
        }
        // Renzo menu (opens the client's own menu) next to Options
        boolean mo = mx >= mx0 && mx < mx0 + mw0 && my >= my0 && my < my0 + mw0, mf = menuBtn != null && menuBtn.isFocused();
        button(ctx, tr, 7, mx0, my0, mw0, mw0, "star", "", true, mo || mf, dt, k, mf);
        // who is playing (display only, like the name chip in the reference)
        String nm = Minecraft.getInstance().getUser().getName();
        Component nt = FrostLogo.ui(nm); int nw = tr.width(nt) + 22, nx = mx0 - 6 - nw;
        if (nx > width / 2 + colW0() / 2 + 8) {
            box(ctx, nx, my0, nw, mw0, fa(0xD00E0E11, k)); frame(ctx, nx, my0, nw, mw0, fa(0xFF2B2B34, k));
            box(ctx, nx + 6, my0 + (mw0 - 8) / 2, 8, 8, fa(0xFF8B5CF6, k));
            ctx.text(tr, nt, nx + 18, my0 + (mw0 - 9) / 2 + 1, fa(TEXT, k), true);
        }
        // Discord card
        boolean dHot = (mx >= dx && mx < dx + dw && my >= dy && my < dy + dh) || (discordBtn != null && discordBtn.isFocused());
        glow[6] += ((dHot ? 1f : 0f) - glow[6]) * Math.min(1f, dt * 14f);
        float dg = glow[6];
        box(ctx, dx, dy + 1, dw, dh, fa(0x50000000, k));
        box(ctx, dx, dy, dw, dh, fa(lerp(0xC00F1226, 0xE01B2347, dg), k));
        frame(ctx, dx, dy, dw, dh, fa(lerp(0xFF2B3050, 0xFF7983F5, dg), k));
        ctx.fill(dx + 1, dy + 3, dx + 3, dy + dh - 3, fa(0xFF5865F2, k));                              // Discord blue edge
        Component dl = FrostLogo.discord();
        if (dl != null) ctx.text(tr, dl, dx + 10, dy + dh / 2, fa(0xFFFFFFFF, k), false);          // the glyph sits 11 px above the text line (ascent 18, baseline 7), so +dh/2 centres it
        int tx = dx + 10 + 30 + 8, tyy = dy + (dh - 19) / 2;
        ctx.text(tr, FrostLogo.ui("Join the Renzo Discord"), tx, tyy, fa(0xFFFFFFFF, k), true);
        ctx.text(tr, FrostLogo.ui("Updates and help"), tx, tyy + 10, fa(dHot ? TEXT : MUTED, k), false);

        // footer: both texts keep the same 10 px edge padding; the left one is dropped if the window is too narrow for both
        Component left = lab("Renzo Client"), right = lab("Minecraft " + Minecraft.getInstance().getLaunchedVersion());
        int fy = height - 16, pad = 10, rx = width - tr.width(right) - pad;
        if (pad + 12 + tr.width(left) + 12 < rx) {
            Icons.draw(ctx, "diamond", pad, fy, 1, fa(VIOLET, k));
            ctx.text(tr, left, pad + 12, fy, fa(TEXT, k), true);
        }
        ctx.text(tr, right, rx, fy, fa(TEXT, k), true);
    }

    /** Opens the Discord invite with the system's own opener (the same way the old pause menu did). */
    private static void launch(String target) {
        try {
            String os = System.getProperty("os.name", "").toLowerCase(Locale.ROOT);
            ProcessBuilder pb = os.contains("win") ? new ProcessBuilder("explorer.exe", target)
                : os.contains("mac") ? new ProcessBuilder("open", target) : new ProcessBuilder("xdg-open", target);
            pb.start();
        } catch (Exception e) { Stats.notify("Could not open it: " + e.getMessage()); }
    }

    private static int lerp(int a, int b, float t) {
        int aa = (int) ((a >>> 24) + ((b >>> 24) - (a >>> 24)) * t), r = (int) (((a >> 16) & 255) + (((b >> 16) & 255) - ((a >> 16) & 255)) * t),
            g = (int) (((a >> 8) & 255) + (((b >> 8) & 255) - ((a >> 8) & 255)) * t), bl = (int) ((a & 255) + ((b & 255) - (a & 255)) * t);
        return (aa << 24) | (r << 16) | (g << 8) | bl;
    }
}

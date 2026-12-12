package frostclient.nametag.client;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.font.TextRenderer;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.Element;
import net.minecraft.client.gui.screen.GameMenuScreen;
import net.minecraft.client.gui.screen.TitleScreen;
import net.minecraft.client.gui.screen.multiplayer.MultiplayerScreen;
import net.minecraft.client.gui.screen.world.SelectWorldScreen;
import net.minecraft.client.gui.widget.ButtonWidget;
import net.minecraft.client.gui.widget.ClickableWidget;
import net.minecraft.text.Text;
import net.minecraft.text.TranslatableTextContent;

import java.io.File;
import java.util.Locale;

/**
 * The Renzo pause menu (ESC while in a world). It replaces the vanilla pause screen but extends it, so the real vanilla
 * "Save and Quit" button is still the thing that disconnects: it is parked invisibly over whichever of our buttons the mouse is on
 * (Singleplayer, Multiplayer, Disconnect). That keeps saving, realms and server handling exactly as vanilla on every Minecraft version.
 * Everything is drawn by hand with fills and text; buttons are invisible hit areas (same technique as FrostMenuScreen).
 * Things Renzo has no in-game version of (Cosmetics, Store, Instances, Social) are drawn dimmed and do nothing.
 */
public final class RenzoPauseScreen extends GameMenuScreen {
    // Renzo theme: the same navy palette and accent colours as the Renzo mod menu (FrostMenuScreen / launcher)
    private static final int TEXT = 0xFFF2F6FF, MUTED = 0xFFA9B8DD, FAINT = 0xFF5C6B99;
    private static final int DARK = 0xD0101216, EDGE = 0xFF33363D, EDGE_HOVER = 0xFF5A5F6B;
    private static final int[] ACCENT_MAIN = { 0xFF3B7BF5, 0xFF22C55E, 0xFF8B5CF6, 0xFFF59E0B, 0xFFEC4899 };
    private static final int[] ACCENT_LIGHT = { 0xFF6AA2FF, 0xFF86EFAC, 0xFFC4B5FD, 0xFFFCD34D, 0xFFF9A8D4 };
    private int OR_TOP, OR_BOT, OR_HTOP, OR_HBOT, OR_EDGE;   // the accent in its resting and hover shades
    private static int shade(int argb, float f) { int r = (int) (((argb >> 16) & 255) * f), g = (int) (((argb >> 8) & 255) * f), b = (int) ((argb & 255) * f); return 0xFF000000 | Math.min(255, r) << 16 | Math.min(255, g) << 8 | Math.min(255, b); }
    private static final String DISCORD = "https://discord.gg/KSjCUWbBGz";   // the invite the launcher already uses

    /** Which vanilla-disconnect follow-up is waiting: 0 none, 1 open Singleplayer, 2 open Multiplayer, 3 just disconnect. */
    private static int pending;
    private static long pendingAt;

    private static final class Btn {
        final String id, label, icon; final boolean enabled; final Runnable act;
        int x, y, w, h; ButtonWidget hit;
        Btn(String id, String label, String icon, boolean enabled, Runnable act) { this.id = id; this.label = label; this.icon = icon; this.enabled = enabled; this.act = act; }
        boolean in(int mx, int my) { return mx >= x && mx < x + w && my >= y && my < y + h; }
    }

    private final long openedAt = System.nanoTime();
    private final java.util.List<Btn> center = new java.util.ArrayList<>();
    private final java.util.List<Btn> top = new java.util.ArrayList<>();
    private Btn disc, discord;
    private ClickableWidget vanillaDisconnect;
    private String pressed = ""; private long pressedAt;
    private boolean showLogo = true, showDiscord = true;
    private int logoY, versionY, cardX, cardY, cardW, cardH, logoSize;
    private float s, wmScale = 1f;

    private static Text lab(String s) { return Text.literal(s); }

    public RenzoPauseScreen() { super(true); }

    @Override public boolean shouldPause() { return true; }   // vanilla only freezes the game when the world is single-player; servers keep running

    private static MinecraftClient mc() { return MinecraftClient.getInstance(); }

    @Override
    protected void init() {
        super.init();   // vanilla builds its own buttons: keep only the disconnect one, invisible, and move it over ours
        vanillaDisconnect = null;
        for (Element e : children()) {
            if (!(e instanceof ClickableWidget w)) continue;
            String key = key(w.getMessage());
            if (key != null && (key.equals("menu.returnToMenu") || key.equals("menu.disconnect"))) { vanillaDisconnect = w; w.setAlpha(0f); }
            else { w.visible = false; w.active = false; }
        }
        int ai = Math.max(0, Math.min(ACCENT_MAIN.length - 1, frostclient.nametag.FrostConfig.get().accent));
        OR_TOP = shade(ACCENT_MAIN[ai], 1.0f); OR_BOT = shade(ACCENT_MAIN[ai], 0.72f); OR_HTOP = shade(ACCENT_LIGHT[ai], 0.95f); OR_HBOT = shade(ACCENT_MAIN[ai], 0.9f); OR_EDGE = ACCENT_LIGHT[ai];
        center.clear(); top.clear();
        s = Math.min(height / 909f, width / 1731f);
        int bh = Math.max(14, Math.round(44 * s)), gap = Math.max(2, Math.round(6 * s));
        int need0 = textRenderer.getWidth(lab("Disconnect and Return to Menu")) + 10 + 9 + 8 + 14;   // every button is as wide as the longest label needs
        int bw = Math.min(Math.max(112, Math.round(300 * s)), width - 20);
        int ts = Math.max(18, Math.round(56 * s)), tg = Math.max(3, Math.round(12 * s)), margin = Math.max(6, Math.round(38 * s));

        // top-right bar: profile, instances, social, screenshots, settings, cosmetics, files, return
        String name = mc().getSession() != null ? mc().getSession().getUsername() : "Player";
        int face = Math.max(1, (ts - 6) / 8) * 8;
        int pw = Math.max(ts * 2, textRenderer.getWidth(lab(name)) + 12 + face + 6);
        int ty = Math.max(4, Math.round(25 * s));
        Btn[] bar = {
            new Btn("profile", name, "person", false, null),
            new Btn("instances", "Instances (open the launcher)", "tiles", false, null),
            new Btn("social", "Social (not available yet)", "chat", false, null),
            new Btn("shots", "Screenshots", "camera", true, () -> openFolder(new File(mc().runDirectory, "screenshots"))),
            new Btn("settings", "Renzo settings", "gear", true, () -> mc().setScreen(new FrostMenuScreen())),
            new Btn("cosmetics", "Cosmetics (not available yet)", "diamond", false, null),
            new Btn("files", "Game folder", "folder", true, () -> openFolder(mc().runDirectory)),
            new Btn("return", "Return to game", "play", true, () -> mc().setScreen(null)),
        };
        int total = pw + (bar.length - 1) * (ts + tg) + 0;
        int x = width - margin - total;
        for (int i = 0; i < bar.length; i++) {
            Btn b = bar[i]; b.y = ty; b.h = ts; b.w = i == 0 ? pw : ts; b.x = x; x += b.w + tg; top.add(b);
        }

        // centre column
        int cx = (width - bw) / 2;
        logoSize = Math.max(18, Math.round(70 * s));
        int y0 = Math.round(291 * s);
        int need = 6 * bh + 5 * gap + gap * 4 + bh + 14;          // buttons, the gap, disconnect, version line
        if (y0 + need > height - 4) y0 = Math.max(ts + ty + 6, height - 4 - need);
        float tScale = 1.4f; int titleH = Math.round(9 * tScale), avail = y0 - 10 - (ty + ts + 2);
        wmScale = Math.min(1.5f, (avail - 3 - titleH) / 20f);                    // logo on top, the name under it
        showLogo = avail >= titleH + 2;
        if (wmScale < 0.8f) wmScale = 0f;                                        // too little room: the name alone
        logoY = y0 - 10 - (Math.round(20 * wmScale) + (wmScale > 0 ? 3 : 0) + titleH);
        Btn[] list = {
            new Btn("resume", "Resume Game", "play", true, () -> mc().setScreen(null)),
            new Btn("single", "Singleplayer", "person", vanillaDisconnect != null, () -> { }),
            new Btn("multi", "Multiplayer", "people", vanillaDisconnect != null, () -> { }),
            new Btn("cosm", "Cosmetics", "hanger", false, null),
            new Btn("mods", "Mods", "dots", true, () -> mc().setScreen(new FrostMenuScreen())),
            new Btn("store", "Store", "store", false, null),
        };
        int y = y0;
        for (Btn b : list) { b.x = cx; b.y = y; b.w = bw; b.h = bh; y += bh + gap; center.add(b); }
        int dw = Math.min(width - 20, Math.max(Math.round(bw * 0.97f), need0)), dy = y - gap + gap * 4;
        disc = new Btn("disc", "Disconnect and Return to Menu", "exit", vanillaDisconnect != null, () -> { });
        disc.x = (width - dw) / 2; disc.y = dy; disc.w = dw; disc.h = bh;
        versionY = dy + bh + Math.max(3, gap / 2 + 2);

        // Discord card, bottom right, only if it does not touch the centre column
        int dtw = Math.max(textRenderer.getWidth(lab("Join our Discord")), textRenderer.getWidth(lab("Click here to join")));
        cardW = 10 + 30 + 9 + dtw + 12; cardH = Math.max(34, Math.round(70 * s));
        cardX = width - margin - cardW; cardY = height - Math.max(6, Math.round(48 * s)) - cardH;
        int colRight = Math.max(cx + bw, disc.x + disc.w);
        showDiscord = (cardX > colRight + 8 || cardY > versionY + 12) && cardY > ty + ts + 6;   // beside the menu, or below it
        discord = new Btn("discord", "Discord", "", true, () -> openUrl(DISCORD));
        discord.x = cardX; discord.y = cardY; discord.w = cardW; discord.h = cardH;

        // hit areas (the vanilla disconnect widget was added first, so it wins a click where it is parked over a button)
        java.util.List<Btn> all = new java.util.ArrayList<>(center); all.addAll(top); all.add(disc);
        if (showDiscord) all.add(discord);
        for (Btn b : all) {
            if (!b.enabled || b.act == null) continue;
            final Btn bb = b;
            b.hit = ButtonWidget.builder(Text.empty(), btn -> { pressed = bb.id; pressedAt = System.nanoTime(); bb.act.run(); }).dimensions(b.x, b.y, b.w, b.h).build();
            b.hit.setAlpha(0f);
            addDrawableChild(b.hit);
        }
        park();
    }

    private static String key(Text t) {
        return t != null && t.getContent() instanceof TranslatableTextContent c ? c.getKey() : null;
    }

    private void park() {
        if (vanillaDisconnect == null) return;
        vanillaDisconnect.setX(-4000); vanillaDisconnect.setY(-4000);
    }

    /** Moves the invisible vanilla disconnect button over the button the mouse is on, so the click reaches it. */
    private void aim(int mx, int my) {
        if (vanillaDisconnect == null) return;
        Btn t = null; int code = 0;
        for (Btn b : center) if (b.id.equals("single") && b.in(mx, my)) { t = b; code = 1; }
        for (Btn b : center) if (b.id.equals("multi") && b.in(mx, my)) { t = b; code = 2; }
        if (disc.in(mx, my)) { t = disc; code = 3; }
        if (t == null) { park(); pending = 0; return; }
        vanillaDisconnect.setX(t.x); vanillaDisconnect.setY(t.y); vanillaDisconnect.setWidth(t.w); vanillaDisconnect.setHeight(t.h);
        pending = code; pendingAt = System.nanoTime();
    }

    /** Called every client tick: after vanilla has disconnected, opens the screen the player asked for. */
    static void tickPending(MinecraftClient c) {
        if (pending == 0) return;
        if (System.nanoTime() - pendingAt > 20_000_000_000L) { pending = 0; return; }
        if (c.world != null || c.currentScreen == null) return;
        boolean title = c.currentScreen instanceof TitleScreen, multi = c.currentScreen instanceof MultiplayerScreen;
        if (!title && !multi) return;
        int p = pending; pending = 0;
        if (p == 1) c.setScreen(new SelectWorldScreen(new TitleScreen()));
        else if (p == 2 && title) c.setScreen(new MultiplayerScreen(new TitleScreen()));
    }

    // ---- drawing
    private float fade() { return Math.min(1f, (System.nanoTime() - openedAt) / 140_000_000f); }
    private int fa(int argb, float k) { return Gfx.a(argb, Math.round(k * 100)); }

    private void frame(DrawContext ctx, int x, int y, int w, int h, int edge) {
        ctx.fill(x, y, x + w, y + 1, edge); ctx.fill(x, y + h - 1, x + w, y + h, edge);
        ctx.fill(x, y + 1, x + 1, y + h - 1, edge); ctx.fill(x + w - 1, y + 1, x + w, y + h - 1, edge);
    }

    private boolean isPressed(String id) { return pressed.equals(id) && System.nanoTime() - pressedAt < 90_000_000L; }

    private void drawBtn(DrawContext ctx, TextRenderer tr, Btn b, boolean solid, int mx, int my, float k, boolean compact) {
        boolean hot = b.enabled && b.in(mx, my), press = b.enabled && isPressed(b.id);
        ctx.fill(b.x + 1, b.y + b.h, b.x + b.w - 1, b.y + b.h + 1, fa(0x55000000, k));              // soft shadow under the button
        if (solid || hot) {
            int top = solid ? (hot ? OR_HTOP : OR_TOP) : OR_HTOP, bot = solid ? (hot ? OR_HBOT : OR_BOT) : OR_HBOT;
            if (press) { top = shade(top, 0.7f); bot = shade(bot, 0.7f); }
            ctx.fillGradient(b.x, b.y, b.x + b.w, b.y + b.h, fa(top, k), fa(bot, k));
            frame(ctx, b.x, b.y, b.w, b.h, fa(OR_EDGE, k));
            ctx.fill(b.x + 1, b.y + 1, b.x + b.w - 1, b.y + 2, fa(0x40FFFFFF, k));                   // light edge along the top
        } else {
            ctx.fillGradient(b.x, b.y, b.x + b.w, b.y + b.h, fa(0xD21A1D24, k), fa(0xD20C0E12, k));
            frame(ctx, b.x, b.y, b.w, b.h, fa(EDGE, k));
            ctx.fill(b.x + 1, b.y + 1, b.x + b.w - 1, b.y + 2, fa(0x16FFFFFF, k));
        }
        int col = b.enabled || solid ? TEXT : FAINT;
        int iw = 9, tw = compact ? 0 : tr.getWidth(lab(b.label));
        int gapx = compact ? 0 : 6;
        int cxs = b.x + (b.w - (iw + gapx + tw)) / 2, cy = b.y + (b.h - 9) / 2 + (press ? 1 : 0);   // icon and label centred, as in the reference
        if (compact) cxs = b.x + (b.w - iw) / 2;
        Icons.draw(ctx, b.icon, cxs, cy, 1, fa(col, k));
        if (!compact) ctx.drawText(tr, lab(b.label), cxs + iw + gapx, cy + 1, fa(col, k), true);
    }

    @Override public void renderBackground(DrawContext ctx, int mouseX, int mouseY, float delta) {
        super.renderBackground(ctx, mouseX, mouseY, delta);   // the world, softly blurred and darkened by Minecraft itself
    }

    @Override
    public void render(DrawContext ctx, int mx, int my, float delta) {
        aim(mx, my);
        super.render(ctx, mx, my, delta);   // background + the (hidden) vanilla widgets
        TextRenderer tr = textRenderer; float k = fade();
        ctx.fill(0, 0, width, height, fa(0x8C000000, k));                                       // the world stays visible, blurred by Minecraft
        ctx.fillGradient(0, 0, width, height * 11 / 20, fa(0x5C0F2A6B, k), 0x00000000);          // a deep blue glow from the top
        ctx.fillGradient(0, height * 9 / 20, width, height, 0x00000000, fa(0x90000000, k));       // fading to black at the bottom
        int edge = Math.max(8, width / 6);                                                         // soft dark corners
        for (int ex = 0; ex < edge; ex += 3) { int a = Math.round(0x70 * (1 - ex / (float) edge) * (1 - ex / (float) edge) * k); int col = a << 24; ctx.fill(ex, 0, ex + 3, height, col); ctx.fill(width - ex - 3, 0, width - ex, height, col); }

        // top bar
        for (Btn b : top) {
            boolean solid = b.id.equals("return");
            if (b.id.equals("profile")) {
                ctx.fill(b.x, b.y, b.x + b.w, b.y + b.h, fa(DARK, k)); frame(ctx, b.x, b.y, b.w, b.h, fa(EDGE, k));
                int sc = Math.max(1, (b.h - 6) / 8);
                SkinFace.draw(ctx, b.label, b.x + 6, b.y + (b.h - 8 * sc) / 2, sc, Math.round(k * 100));
                ctx.drawText(tr, lab(b.label), b.x + 6 + 8 * sc + 6, b.y + (b.h - 8) / 2, fa(TEXT, k), true);
            } else drawBtn(ctx, tr, b, solid, mx, my, k, true);
        }
        // logo on top, the name centred under it
        if (showLogo) {
            Text logo = FrostLogo.get(); Text title = FrostLogo.ui("RENZO CLIENT");
            float ts2 = 1.4f; int y = logoY;
            if (logo != null && wmScale > 0) {
                int lw = Math.round(tr.getWidth(logo) * wmScale);
                Gfx.push(ctx, (width - lw) / 2f, y, wmScale); ctx.drawText(tr, logo, 0, 0, fa(0xFFFFFFFF, k), false); Gfx.pop(ctx);
                y += Math.round(20 * wmScale) + 3;
            }
            int tw = Math.round(tr.getWidth(title) * ts2);
            Gfx.push(ctx, (width - tw) / 2f, y, ts2); ctx.drawText(tr, title, 0, 0, fa(TEXT, k), true); Gfx.pop(ctx);
        }
        for (Btn b : center) drawBtn(ctx, tr, b, b.id.equals("store"), mx, my, k, false);
        drawBtn(ctx, tr, disc, true, mx, my, k, false);
        String ver = "Renzo Client " + mc().getGameVersion();
        Text vt = lab(ver); ctx.drawText(tr, vt, (width - tr.getWidth(vt)) / 2, versionY, fa(MUTED, k), false);

        if (showDiscord) {
            boolean hot = discord.in(mx, my);
            ctx.fillGradient(cardX, cardY, cardX + cardW, cardY + cardH, fa(hot ? 0xF01B2347 : 0xF0141A33, k), fa(hot ? 0xF0101632 : 0xF00B0F1F, k));
            frame(ctx, cardX, cardY, cardW, cardH, fa(hot ? 0xFF7983F5 : 0xFF2B3050, k));
            ctx.fill(cardX, cardY, cardX + 3, cardY + cardH, fa(0xFF5865F2, k));                    // Discord blue edge
            ctx.fill(cardX + 4, cardY + 1, cardX + cardW - 1, cardY + 2, fa(0x18FFFFFF, k));
            Text dl = FrostLogo.discord();
            if (dl != null) ctx.drawText(tr, dl, cardX + 10, cardY + (cardH - 22) / 2, fa(0xFFFFFFFF, k), false);
            int tx = cardX + 10 + 30 + 9, ty2 = cardY + cardH / 2 - 10;
            ctx.drawText(tr, lab("Join our "), tx, ty2, fa(TEXT, k), true);
            ctx.drawText(tr, lab("Discord"), tx + tr.getWidth(lab("Join our ")), ty2, fa(0xFF7B86FF, k), true);
            ctx.drawText(tr, lab("Click here to join"), tx, ty2 + 11, fa(hot ? TEXT : MUTED, k), false);
        }
        // names of the small icon buttons
        for (Btn b : top) if (b.in(mx, my) && !b.id.equals("profile")) {
            Text lt = lab(b.label); int w = tr.getWidth(lt) + 8, x = Math.max(2, Math.min(width - w - 2, b.x + b.w - w)), y = b.y + b.h + 3;
            ctx.fill(x, y, x + w, y + 12, 0xF0101010); frame(ctx, x, y, w, 12, EDGE_HOVER);
            ctx.drawText(tr, lt, x + 4, y + 2, b.enabled ? TEXT : MUTED, false);
        }
    }

    private static void openUrl(String url) { launch(url); }
    private static void openFolder(File f) { if (f.isDirectory() || f.mkdirs()) launch(f.getAbsolutePath()); }

    /** Opens a folder or an https link with the system's own opener. Only ever called with the game folders and the Discord invite above. */
    private static void launch(String target) {
        try {
            String os = System.getProperty("os.name", "").toLowerCase(Locale.ROOT);
            ProcessBuilder pb = os.contains("win") ? new ProcessBuilder("explorer.exe", target)
                : os.contains("mac") ? new ProcessBuilder("open", target) : new ProcessBuilder("xdg-open", target);
            pb.start();
        } catch (Exception e) { Stats.notify("Could not open it: " + e.getMessage()); }
    }
}

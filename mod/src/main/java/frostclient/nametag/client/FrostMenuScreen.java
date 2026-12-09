package frostclient.nametag.client;

import frostclient.nametag.FrostConfig;
import frostclient.nametag.Modules;
import net.minecraft.client.font.TextRenderer;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.gui.widget.ButtonWidget;
import net.minecraft.client.gui.widget.TextFieldWidget;
import net.minecraft.text.Text;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.function.Supplier;

/**
 * Renzo mod menu. Left: logo, search, Library (All / Favorites / Enabled) and the categories with counts, each with a coloured icon tile,
 * and "Edit HUD layout" / "Presets" at the bottom. Right: title, sort (Default / A-Z / On first), Enable all / Disable all, and the modules
 * in two panels with row dividers (name, description, switch; a star and the three dots for settings). The mouse wheel scrolls.
 * Drawn by hand with fill and drawText only; widgets are invisible hit areas.
 */
public final class FrostMenuScreen extends Screen {
    private static final int INK = 0xEC060B1C, SIDE = 0xFF0A1330, PANEL = 0xFF0F1A38, PANEL2 = 0xFF14234A, LINE = 0xFF1F3166, LINE2 = 0xFF2C4690;   // INK is a little see-through
    private static final int TEXT = 0xFFF2F6FF, MUTED = 0xFFA9B8DD, WARN = 0xFFFACC15, OFFTILE = 0xFF1B2547;
    // accent colours of the "Appearance" list: main and light variant
    private static final String[] ACCENT_NAMES = { "Blue", "Green", "Purple", "Orange", "Pink" };
    private static final int[] ACCENT_MAIN = { 0xFF3B7BF5, 0xFF22C55E, 0xFF8B5CF6, 0xFFF59E0B, 0xFFEC4899 };
    private static final int[] ACCENT_LIGHT = { 0xFF6AA2FF, 0xFF86EFAC, 0xFFC4B5FD, 0xFFFCD34D, 0xFFF9A8D4 };
    private static int ICE2 = ACCENT_MAIN[0], ICE = ACCENT_LIGHT[0];
    private static final int SB_W = 112, ROW_H = 32, GAP = 8, PAD = 10, ROW_STEP = 20, ROW_SH = 18;
    private static final String[] PRESETS = { "Minimal", "PvP", "Explorer", "Safe", "Save mine", "Load mine", "Reset all" };
    private static final String[] SORTS = { "Default", "A-Z", "On first" };
    private static final String[] LIBRARY = { "All mods", "Favorites", "Enabled" };
    private static final String[] LIB_ICON = { "list", "star", "bulb" };
    private static final int[] LIB_COL = { 0xFF7C5CFF, 0xFFF5C518, 0xFF22C55E };
    // index = Modules category (0 unused): Performance, Information, Player, PvP, Movement, Visual, Utility
    private static final String[] CAT_ICON = { "list", "gauge", "eye", "person", "sword", "boots", "painting", "chest" };
    private static final int[] CAT_COL = { 0xFF7C5CFF, 0xFFF59E0B, 0xFF3B82F6, 0xFF14B8A6, 0xFFEF4444, 0xFF22C55E, 0xFFA855F7, 0xFF94A3B8 };
    private static final String[] STAR = { "..#..", "#####", ".###.", ".#.#.", "#...#" };

    // remembered between openings. sel: 0 All, 1 Favorites, 2 Enabled, 3.. = category (sel - 2) of Modules.CATS
    private static int sel = 0, scroll = 0, sort = 0;
    private static String query = "";

    private static final class Row {
        final String label; final Supplier<String> value; final Supplier<Boolean> on; final Runnable act;
        Row(String label, Supplier<String> value, Supplier<Boolean> on, Runnable act) { this.label = label; this.value = value; this.on = on; this.act = act; }
    }

    private Modules.Mod open;          // settings view when not null
    private final List<Row> rows = new ArrayList<>();
    private boolean presetOpen, accentOpen, focusSearch, resetArmed;
    private int px, py, pw, ph, ty, rowTop, rowCols, rowsPerCol, rowW;
    private int sbStep, sbLibY, sbCatY, editY, presetY, appearY, accX, accY, enableX, disableX, btnW1, btnW2, popX, popY;
    private final int[] sbY = new int[Modules.CATS.length + 2];
    private final int[] sortX = new int[SORTS.length], sortW = new int[SORTS.length];
    private TextFieldWidget search;
    private final List<Modules.Mod> shown = new ArrayList<>();
    private int cols, listTop, listBottom, panelW, rpc, per;
    private final long openedAt = System.nanoTime();

    public FrostMenuScreen() { super(Text.literal("Renzo Menu")); }

    @Override public boolean shouldPause() { return false; }

    @Override public void renderBackground(DrawContext ctx, int mouseX, int mouseY, float delta) { /* no blur, we dim ourselves */ }

    /** True while the search box is being typed in (the Right Shift close key must not fire then). */
    boolean searchFocused() { return search != null && search.isFocused(); }

    private ButtonWidget hit(int x, int y, int w, int h, Runnable r) {
        ButtonWidget b = ButtonWidget.builder(Text.empty(), btn -> r.run()).dimensions(x, y, w, h).build();
        b.setAlpha(0f);
        return addDrawableChild(b);
    }

    private void refresh() { clearAndInit(); }

    private void filter() {
        shown.clear();
        FrostConfig cfg = FrostConfig.get();
        String q = query.trim().toLowerCase(Locale.ROOT);
        for (Modules.Mod m : Modules.ALL) {
            if (sel == 1 && !cfg.isFav(m.id)) continue;
            if (sel == 2 && !cfg.isOn(m.id)) continue;
            if (sel >= 3 && m.cat != sel - 2) continue;
            if (!q.isEmpty() && !m.name.toLowerCase(Locale.ROOT).contains(q) && !m.desc.toLowerCase(Locale.ROOT).contains(q)) continue;
            shown.add(m);
        }
        if (sort == 1) shown.sort((a, b) -> a.name.compareToIgnoreCase(b.name));
        else if (sort == 2) shown.sort((a, b) -> Boolean.compare(cfg.isOn(b.id), cfg.isOn(a.id)));   // stable: keeps the default order inside each group
    }

    private void select(int s) { sel = s; scroll = 0; open = null; presetOpen = accentOpen = false; refresh(); }

    private void setAll(boolean on) {
        FrostConfig c = FrostConfig.get();
        for (Modules.Mod m : shown) c.setOn(m.id, on);
        FrostConfig.save(); presetOpen = accentOpen = false; refresh();
    }

    @Override
    protected void init() {
        int ai = Math.max(0, Math.min(ACCENT_MAIN.length - 1, FrostConfig.get().accent));
        ICE2 = ACCENT_MAIN[ai]; ICE = ACCENT_LIGHT[ai];
        pw = Math.min(660, width - 16); ph = Math.min(390, height - 16);
        px = (width - pw) / 2; py = (height - ph) / 2;
        int cx = px + SB_W + PAD, cw = pw - SB_W - 2 * PAD;

        hit(px + pw - 22, py + 8, 14, 14, this::close);
        initSidebar();
        ty = py + 38;
        if (open != null) { ty = py + 14; initSettings(cx, cw); return; }

        if (presetOpen) {   // dropdown first so it wins clicks over the rows
            for (int i = 0; i < PRESETS.length; i++) {
                final int p = i;
                hit(popX, popY + i * 15, 80, 14, () -> {
                    if (p == 6 && !resetArmed) { resetArmed = true; refresh(); return; }   // first click asks, the popup stays open
                    preset(p); presetOpen = accentOpen = false; refresh();
                });
            }
        }

        if (accentOpen) {
            for (int i = 0; i < ACCENT_NAMES.length; i++) {
                final int ai2 = i;
                hit(accX, accY + i * 15, 80, 14, () -> { FrostConfig.get().accent = ai2; FrostConfig.save(); accentOpen = false; refresh(); });
            }
        }

        filter();

        // sort (segmented) on the left, Enable all / Disable all on the right
        int x = cx + 2;
        for (int i = 0; i < SORTS.length; i++) {
            final int sIdx = i;
            sortX[i] = x; sortW[i] = textRenderer.getWidth(SORTS[i]) + 12;
            hit(x, ty + 1, sortW[i], 14, () -> { sort = sIdx; scroll = 0; presetOpen = accentOpen = false; refresh(); });
            x += sortW[i];
        }
        btnW2 = textRenderer.getWidth("Disable all") + 12; btnW1 = textRenderer.getWidth("Enable all") + 12;
        disableX = cx + cw - 8 - btnW2; enableX = disableX - 4 - btnW1;
        hit(enableX, ty, btnW1, 16, () -> setAll(true));
        hit(disableX, ty, btnW2, 16, () -> setAll(false));

        listTop = ty + 24; listBottom = py + ph - 10;
        cols = cw >= 300 ? 2 : 1;
        panelW = (cw - 8 - (cols - 1) * GAP) / cols;
        rpc = Math.max(1, (listBottom - listTop) / ROW_H);
        per = cols * rpc;
        int maxScroll = Math.max(0, shown.size() - per);
        if (scroll > maxScroll) scroll = maxScroll;
        int from = scroll, to = Math.min(shown.size(), from + per);

        for (int i = from; i < to; i++) {   // star and dots first so they win clicks over the row beneath
            final Modules.Mod m = shown.get(i);
            int k = i - from;
            int rx = cx + (k / rpc) * (panelW + GAP), ry = listTop + (k % rpc) * ROW_H;
            hit(rx + panelW - 66, ry + 3, 14, 12, () -> {
                FrostConfig c = FrostConfig.get(); c.setFav(m.id, !c.isFav(m.id)); FrostConfig.save(); presetOpen = accentOpen = false; refresh();
            });
            if (m.settings.length > 0 || m.layout) {
                hit(rx + panelW - 50, ry + 3, 18, 12, () -> { open = m; presetOpen = accentOpen = false; refresh(); });
            }
            hit(rx, ry, panelW, ROW_H, () -> {
                FrostConfig c = FrostConfig.get(); boolean on = !c.isOn(m.id);
                c.setOn(m.id, on); FrostConfig.save(); presetOpen = accentOpen = false; setFocused(null);
                if (on && m.cls == Modules.YELLOW) Stats.notify(m.name + ": check your server's rules");
            });
        }
    }

    private void initSidebar() {
        boolean compact = ph < 250;   // small windows: no room for a third bottom row, Appearance becomes a small button next to the close button
        appearY = py + ph - 8 - 18; presetY = compact ? appearY : appearY - 21; editY = presetY - 21;
        int n = 3 + Modules.CATS.length - 1;
        int y0 = py + 50;
        sbStep = Math.max(10, Math.min(18, (editY - 6 - y0 - 24) / n));

        search = new TextFieldWidget(textRenderer, px + 8, py + 26, SB_W - 16, 14, Text.literal("Search"));
        search.setText(query);
        search.setPlaceholder(Text.literal("Search"));
        search.setChangedListener(s -> { if (!s.equals(query)) { query = s; scroll = 0; open = null; focusSearch = true; refresh(); } });
        addDrawableChild(search);
        if (focusSearch) { setInitialFocus(search); focusSearch = false; }   // keep typing after the list rebuilds

        int y = y0;
        sbLibY = y; y += 10;
        for (int i = 0; i < 3; i++) {
            final int s = i;
            sbY[i] = y;
            hit(px + 6, y, SB_W - 12, sbStep - 1, () -> select(s));
            y += sbStep;
        }
        y += 2; sbCatY = y; y += 10;
        for (int c = 1; c < Modules.CATS.length; c++) {
            final int s = c + 2;
            sbY[s] = y;
            hit(px + 6, y, SB_W - 12, sbStep - 1, () -> select(s));
            y += sbStep;
        }
        popX = px + SB_W + 2; popY = presetY + 18 - PRESETS.length * 15;
        hit(px + 6, editY, SB_W - 12, 18, () -> { if (client != null) client.setScreen(new FrostHudEditor()); });
        accX = compact ? px + pw - 84 : px + SB_W + 2; accY = compact ? py + 24 : appearY + 18 - ACCENT_NAMES.length * 15;
        if (compact) hit(px + pw - 40, py + 8, 14, 14, () -> { open = null; presetOpen = false; accentOpen = !accentOpen; refresh(); });
        else hit(px + 6, appearY, SB_W - 12, 18, () -> { open = null; presetOpen = false; accentOpen = !accentOpen; refresh(); });
        hit(px + 6, presetY, SB_W - 12, 18, () -> { open = null; accentOpen = false; presetOpen = !presetOpen; resetArmed = false; refresh(); });
    }

    // ---------------------------------------------------------------- settings view
    private void buildRows(Modules.Mod m) {
        rows.clear();
        FrostConfig c = FrostConfig.get();
        rows.add(new Row("Enabled", () -> c.isOn(m.id) ? "On" : "Off", () -> c.isOn(m.id), () -> { c.setOn(m.id, !c.isOn(m.id)); FrostConfig.save(); }));
        for (Modules.Setting s : m.settings) {
            rows.add(new Row(s.label,
                () -> { int v = c.opt(m, s); return s.choices == null ? (v == 1 ? "On" : "Off") : s.choices[v]; },
                () -> s.choices == null && c.opt(m, s) == 1,
                () -> { int n = s.choices == null ? 2 : s.choices.length; c.setOpt(m.id, s.key, (c.opt(m, s) + 1) % n); FrostConfig.save(); }));
        }
        if (m.layout) {
            rows.add(new Row("Scale", () -> c.scale(m.id) + "%", () -> false, () -> { int v = c.scale(m.id) + 10; c.setScale(m.id, v > 200 ? 50 : v); FrostConfig.save(); }));
            rows.add(new Row("Opacity", () -> c.opacity(m.id) + "%", () -> false, () -> { int v = c.opacity(m.id) + 10; c.setOpacity(m.id, v > 100 ? 20 : v); FrostConfig.save(); }));
            rows.add(new Row("Position", () -> c.hasPos(m.id) ? "Custom (click to reset)" : "Auto (move in HUD Editor)", () -> c.hasPos(m.id), () -> { c.clearPos(m.id); FrostConfig.save(); }));
        }
        if (m.cls == Modules.YELLOW) {
            rows.add(new Row("Hide on this server",
                () -> Stats.serverKey.isEmpty() ? "Join a server first" : c.isBlocked(Stats.serverKey, m.id) ? "Hidden" : "Shown",
                () -> c.isBlocked(Stats.serverKey, m.id),
                () -> { c.setBlocked(Stats.serverKey, m.id, !c.isBlocked(Stats.serverKey, m.id)); FrostConfig.save(); }));
        }
    }

    private void initSettings(int cx, int cw) {
        int y = ty;
        hit(cx, y, 48, 16, () -> { open = null; refresh(); });
        buildRows(open);
        rowTop = y + 26 + (open.cls == Modules.YELLOW ? 14 : 0);
        int availH = py + ph - 24 - rowTop;
        rowsPerCol = Math.max(1, availH / ROW_STEP);
        rowCols = Math.max(1, (rows.size() + rowsPerCol - 1) / rowsPerCol);
        rowW = (cw - (rowCols - 1) * GAP) / rowCols;
        for (int i = 0; i < rows.size(); i++) {
            final Row r = rows.get(i);
            hit(cx + (i / rowsPerCol) * (rowW + GAP), rowTop + (i % rowsPerCol) * ROW_STEP, rowW, ROW_SH, r.act);
        }
    }

    private void preset(int p) {
        FrostConfig c = FrostConfig.get();
        if (p == 6) { c.resetModules(); FrostConfig.save(); resetArmed = false; return; }
        if (p == 4) { c.saveProfile(); FrostConfig.save(); Stats.notify("Profile saved"); return; }
        if (p == 5) {
            if (!c.hasProfile()) { Stats.notify("No saved profile yet"); return; }
            c.loadProfile(); FrostConfig.save(); Stats.notify("Profile loaded"); return;
        }
        String[][] sets = {
            { "fps", "nametag", "notify" },
            { "fps", "ping", "cps", "keystrokes", "armor", "combo", "hits", "cooldown", "effects", "nametag", "notify" },
            { "fps", "coords", "direction", "biome", "clock", "worldtime", "weather", "light", "waypoints", "nametag", "notify" },
        };
        for (Modules.Mod m : Modules.ALL) {
            boolean on = false;
            if (p == 3) on = m.cls == Modules.GREEN;            // Safe = every generally-allowed module
            else for (String id : sets[p]) if (id.equals(m.id)) on = true;
            c.setOn(m.id, on);
        }
        FrostConfig.save();
    }

    // ---------------------------------------------------------------- drawing
    private static void border(DrawContext ctx, int x, int y, int w, int h, int col) { FrostHud.border(ctx, x, y, w, h, col); }
    /** Row i (0 = top) of a rounded corner of radius r: how many pixels the shape is pulled in from the left edge. */
    private static int inset(int r, int i) {
        double dy = r - i - 0.5;
        return r - (int) Math.round(Math.sqrt(r * r - dy * dy));
    }

    /** Filled rectangle with rounded corners (radius r), made of 1px rows. */
    private static void rr(DrawContext ctx, int x, int y, int w, int h, int r, int col) {
        if (r <= 0 || w < 2 * r || h < 2 * r) { ctx.fill(x, y, x + w, y + h, col); return; }
        for (int i = 0; i < r; i++) {
            int a = inset(r, i);
            ctx.fill(x + a, y + i, x + w - a, y + i + 1, col);
            ctx.fill(x + a, y + h - 1 - i, x + w - a, y + h - i, col);
        }
        ctx.fill(x, y + r, x + w, y + h - r, col);
    }

    /** 1px outline that follows the rounded corners (drawn on top of an rr of the same size). */
    private static void ring(DrawContext ctx, int x, int y, int w, int h, int r, int col) {
        if (r <= 0 || w < 2 * r + 2 || h < 2 * r + 2) { FrostHud.border(ctx, x, y, w, h, col); return; }
        for (int i = 0; i < r; i++) {
            int a = inset(r, i);
            if (i == 0) {
                ctx.fill(x + a, y, x + w - a, y + 1, col);
                ctx.fill(x + a, y + h - 1, x + w - a, y + h, col);
            } else {
                int b = Math.max(a + 1, inset(r, i - 1));
                ctx.fill(x + a, y + i, x + b, y + i + 1, col); ctx.fill(x + w - b, y + i, x + w - a, y + i + 1, col);
                ctx.fill(x + a, y + h - 1 - i, x + b, y + h - i, col); ctx.fill(x + w - b, y + h - 1 - i, x + w - a, y + h - i, col);
            }
        }
        ctx.fill(x, y + r, x + 1, y + h - r, col);
        ctx.fill(x + w - 1, y + r, x + w, y + h - r, col);
    }

    private static void box(DrawContext ctx, int x, int y, int w, int h, int r, int fill, int line) { rr(ctx, x, y, w, h, r, fill); ring(ctx, x, y, w, h, r, line); }

    private static boolean in(int mx, int my, int x, int y, int w, int h) { return mx >= x && mx < x + w && my >= y && my < y + h; }

    private void pill(DrawContext ctx, TextRenderer tr, int x, int y, int w, int h, String label, boolean hover, boolean strong) {
        box(ctx, x, y, w, h, 3, hover ? PANEL2 : PANEL, strong ? ICE2 : hover ? LINE2 : LINE);
        ctx.drawText(tr, label, x + (w - tr.getWidth(label)) / 2, y + (h - 8) / 2, strong ? ICE : TEXT, false);
    }

    /** Coloured rounded-looking tile with a 9x9 icon in it. */
    private static void tile(DrawContext ctx, int x, int y, int size, int fill, String icon, int iconColor) {
        rr(ctx, x, y, size, size, size >= 20 ? 4 : 3, fill);
        Icons.draw(ctx, icon, x + (size - 9) / 2, y + (size - 9) / 2, 1, iconColor);
    }

    /** On/off switch, 22x10. */
    private static void toggle(DrawContext ctx, int x, int y, boolean on, int onColor) {
        rr(ctx, x, y, 22, 10, 5, on ? onColor : LINE);
        int kx = on ? x + 13 : x + 1;
        rr(ctx, kx, y + 1, 8, 8, 4, on ? 0xFFFFFFFF : MUTED);
    }

    private static void star(DrawContext ctx, int x, int y, int color) {
        for (int r = 0; r < STAR.length; r++)
            for (int c = 0; c < STAR[r].length(); c++)
                if (STAR[r].charAt(c) == '#') ctx.fill(x + c * 2, y + r * 2, x + c * 2 + 2, y + r * 2 + 2, color);
    }

    private int count(FrostConfig cfg, int s) {
        int n = 0;
        for (Modules.Mod m : Modules.ALL) {
            if (s == 0 || (s == 1 && cfg.isFav(m.id)) || (s == 2 && cfg.isOn(m.id)) || (s >= 3 && m.cat == s - 2)) n++;
        }
        return n;
    }

    @Override
    public void render(DrawContext ctx, int mx, int my, float delta) {
        TextRenderer tr = textRenderer;
        FrostConfig cfg = FrostConfig.get();
        float k = Math.min(1f, (System.nanoTime() - openedAt) / 150_000_000f);   // 150 ms fade-in of the dim layer
        ctx.fill(0, 0, width, height, ((int) (0x70 * k) << 24));
        rr(ctx, px, py, pw, ph, 6, INK);   // INK is slightly see-through: the game shows faintly behind the menu

        renderSidebar(ctx, tr, cfg, mx, my);

        // close button (top right)
        boolean xh = in(mx, my, px + pw - 22, py + 8, 14, 14);
        box(ctx, px + pw - 22, py + 8, 14, 14, 4, xh ? PANEL2 : PANEL, xh ? LINE2 : LINE);
        ctx.drawText(tr, "x", px + pw - 17, py + 11, xh ? ICE : MUTED, false);
        if (ph < 250) {   // compact: Appearance is a small accent swatch next to the close button
            boolean ah = in(mx, my, px + pw - 40, py + 8, 14, 14) || accentOpen;
            box(ctx, px + pw - 40, py + 8, 14, 14, 4, ah ? PANEL2 : PANEL, ah ? ICE2 : LINE);
            rr(ctx, px + pw - 36, py + 12, 6, 6, 2, ICE2);
        }

        int cx = px + SB_W + PAD, cw = pw - SB_W - 2 * PAD;
        if (open != null) renderSettings(ctx, tr, mx, my, cx);
        else renderList(ctx, tr, cfg, mx, my, cx, cw);
        super.render(ctx, mx, my, delta);
        if (open == null && presetOpen) renderPresets(ctx, tr, mx, my);   // on top of the rows
        if (open == null && accentOpen) renderAccent(ctx, tr, mx, my);
    }

    private void renderSidebar(DrawContext ctx, TextRenderer tr, FrostConfig cfg, int mx, int my) {
        rr(ctx, px, py, SB_W, ph, 6, SIDE);
        ctx.fill(px + SB_W - 6, py, px + SB_W, py + ph, SIDE);   // square right edge, only the outer corners are round
        ctx.fill(px + SB_W, py + 1, px + SB_W + 1, py + ph - 1, LINE);
        ring(ctx, px, py, pw, ph, 6, LINE2);
        Text logo = FrostLogo.get();
        int tx = px + 10;
        if (logo != null) { ctx.drawText(tr, logo, tx, py + 10, 0xFFFFFFFF, false); tx += 40; }
        ctx.drawText(tr, "RENZO CLIENT", tx, py + 10, TEXT, true);

        ctx.drawText(tr, "LIBRARY", px + 12, sbLibY, MUTED, false);
        ctx.drawText(tr, "CATEGORIES", px + 12, sbCatY, MUTED, false);
        int h = sbStep - 1;
        for (int s = 0; s < sbY.length; s++) {
            int y = sbY[s];
            boolean on = s == sel, hv = in(mx, my, px + 6, y, SB_W - 12, h);
            String label = s < 3 ? LIBRARY[s] : Modules.CATS[s - 2];
            String ic = s < 3 ? LIB_ICON[s] : CAT_ICON[s - 2];
            int col = s < 3 ? LIB_COL[s] : CAT_COL[s - 2];
            if (on) rr(ctx, px + 6, y, SB_W - 12, h, 4, ICE2);
            else if (hv) rr(ctx, px + 6, y, SB_W - 12, h, 4, PANEL2);
            int ts = Math.min(12, h - 2);
            tile(ctx, px + 9, y + (h - ts) / 2, ts, col, ic, 0xFFFFFFFF);
            int ty2 = y + (h - 8) / 2;
            ctx.drawText(tr, label, px + 9 + ts + 5, ty2, on || hv ? TEXT : MUTED, false);
            String n = String.valueOf(count(cfg, s));
            ctx.drawText(tr, n, px + SB_W - 10 - tr.getWidth(n), ty2, on ? TEXT : MUTED, false);
        }
        navRow(ctx, tr, editY, "HUD editor", "map", 0xFF3B82F6, in(mx, my, px + 6, editY, SB_W - 12, 18), false);
        navRow(ctx, tr, presetY, "Presets", "repeater", 0xFFEC4899, in(mx, my, px + 6, presetY, SB_W - 12, 18), presetOpen);
        if (ph >= 250) navRow(ctx, tr, appearY, "Appearance", "painting", ICE2, in(mx, my, px + 6, appearY, SB_W - 12, 18), accentOpen);
    }

    private void navRow(DrawContext ctx, TextRenderer tr, int y, String label, String icon, int col, boolean hv, boolean active) {
        box(ctx, px + 6, y, SB_W - 12, 18, 5, hv || active ? PANEL2 : PANEL, active ? ICE2 : hv ? LINE2 : LINE);
        tile(ctx, px + 9, y + 3, 12, col, icon, 0xFFFFFFFF);
        ctx.drawText(tr, label, px + 26, y + 5, TEXT, false);
        ctx.drawText(tr, ">", px + SB_W - 16, y + 5, MUTED, false);
    }

    private void renderPresets(DrawContext ctx, TextRenderer tr, int mx, int my) {
        for (int i = 0; i < PRESETS.length; i++) {
            int y = popY + i * 15;
            boolean hv = in(mx, my, popX, y, 80, 14);
            box(ctx, popX, y, 80, 14, 3, hv ? PANEL2 : PANEL, hv ? ICE2 : LINE2);
            String label = i == 6 && resetArmed ? "Sure?" : PRESETS[i];
            ctx.drawText(tr, label, popX + (80 - tr.getWidth(label)) / 2, y + 3, hv ? ICE : i == 6 ? WARN : TEXT, false);
        }
    }

    private void renderAccent(DrawContext ctx, TextRenderer tr, int mx, int my) {
        int cur = Math.max(0, Math.min(ACCENT_MAIN.length - 1, FrostConfig.get().accent));
        for (int i = 0; i < ACCENT_NAMES.length; i++) {
            int y = accY + i * 15;
            boolean hv = in(mx, my, accX, y, 80, 14);
            box(ctx, accX, y, 80, 14, 3, hv ? PANEL2 : PANEL, i == cur ? ACCENT_MAIN[i] : hv ? LINE2 : LINE);
            rr(ctx, accX + 5, y + 4, 6, 6, 2, ACCENT_MAIN[i]);
            ctx.drawText(tr, ACCENT_NAMES[i], accX + 16, y + 3, i == cur ? TEXT : hv ? TEXT : MUTED, false);
        }
    }

    private void legend(DrawContext ctx, TextRenderer tr, int right, int y) {
        int w2 = tr.getWidth("Server dependent"), w1 = tr.getWidth("Allowed");
        int x = right - (9 + w2) ;
        ctx.fill(x, y + 1, x + 5, y + 6, Modules.CLASS_COLORS[1]);
        ctx.drawText(tr, "Server dependent", x + 9, y, MUTED, false);
        int x1 = x - 12 - (9 + w1);
        ctx.fill(x1, y + 1, x1 + 5, y + 6, Modules.CLASS_COLORS[0]);
        ctx.drawText(tr, "Allowed", x1 + 9, y, MUTED, false);
    }

    private void renderList(DrawContext ctx, TextRenderer tr, FrostConfig cfg, int mx, int my, int cx, int cw) {
        String title = sel < 3 ? LIBRARY[sel] : Modules.CATS[sel - 2];
        Gfx.push(ctx, cx, py + 8, 1.5f);   // big title
        ctx.drawText(tr, title, 0, 0, TEXT, true);
        Gfx.pop(ctx);
        int onCount = count(cfg, 2);
        ctx.drawText(tr, onCount + " of " + Modules.ALL.size() + " on", cx, py + 24, MUTED, false);
        legend(ctx, tr, px + pw - 30, py + 24);

        // sort: one segmented track
        int trackW = 0; for (int i = 0; i < SORTS.length; i++) trackW += sortW[i];
        box(ctx, cx, ty, trackW + 4, 16, 5, PANEL, LINE);
        for (int i = 0; i < SORTS.length; i++) {
            boolean act = i == sort, hv = in(mx, my, sortX[i], ty + 1, sortW[i], 14);
            if (act) rr(ctx, sortX[i], ty + 2, sortW[i], 12, 4, PANEL2);
            ctx.drawText(tr, SORTS[i], sortX[i] + 6, ty + 4, act ? TEXT : hv ? TEXT : MUTED, false);
        }
        pill(ctx, tr, enableX, ty, btnW1, 16, "Enable all", in(mx, my, enableX, ty, btnW1, 16), false);
        pill(ctx, tr, disableX, ty, btnW2, 16, "Disable all", in(mx, my, disableX, ty, btnW2, 16), false);

        int from = scroll, to = Math.min(shown.size(), from + per);
        boolean menuOver = (presetOpen && in(mx, my, popX, popY, 80, PRESETS.length * 15)) || (accentOpen && in(mx, my, accX, accY, 80, ACCENT_NAMES.length * 15));
        if (shown.isEmpty()) {
            String none = sel == 1 ? "No favorites yet. Click the star on a module." : sel == 2 ? "No module is switched on." : "No module matches your search.";
            ctx.drawText(tr, none, cx, listTop + 6, MUTED, false);
        }
        // panel backgrounds first (one per column, as tall as its rows)
        for (int c = 0; c < cols; c++) {
            int n = Math.max(0, Math.min(rpc, to - from - c * rpc));
            if (n == 0) continue;
            int x = cx + c * (panelW + GAP);
            box(ctx, x, listTop, panelW, n * ROW_H, 5, PANEL, LINE);
        }
        for (int i = from; i < to; i++) {
            Modules.Mod m = shown.get(i);
            int k = i - from;
            int x = cx + (k / rpc) * (panelW + GAP), y = listTop + (k % rpc) * ROW_H;
            boolean on = cfg.isOn(m.id), hidden = on && cfg.isBlocked(Stats.serverKey, m.id), fav = cfg.isFav(m.id);
            boolean hv = in(mx, my, x, y, panelW, ROW_H) && !menuOver;
            if (hv) rr(ctx, x + 1, y + 1, panelW - 2, ROW_H - 2, 4, PANEL2);
            if (k % rpc != rpc - 1 && i != to - 1) ctx.fill(x + 1, y + ROW_H - 1, x + panelW - 1, y + ROW_H, LINE);
            tile(ctx, x + 6, y + 5, 22, on ? CAT_COL[m.cat] : OFFTILE, m.icon, on ? 0xFFFFFFFF : MUTED);
            int tw = panelW - 34 - (hv || fav ? 72 : 36);   // the star (favorites) and dots (hover) take room only when shown
            String nm = tr.trimToWidth(m.name, tw);
            ctx.drawText(tr, nm, x + 34, y + 6, TEXT, false);
            if (!hv && !fav && 34 + tr.getWidth(nm) + 9 <= panelW - 36) ctx.fill(x + 34 + tr.getWidth(nm) + 4, y + 8, x + 34 + tr.getWidth(nm) + 9, y + 13, Modules.CLASS_COLORS[m.cls]);
            String sub = panelW >= 230 ? Modules.CATS[m.cat] + " - " + m.desc : m.desc;
            ctx.drawText(tr, tr.trimToWidth(sub, panelW - 34 - 8), x + 34, y + 18, MUTED, false);
            // star: shown when it is a favorite or while the row is hovered; dots (settings) only while hovered
            boolean shv = in(mx, my, x + panelW - 66, y + 3, 14, 12) && !menuOver;
            if (fav || hv) star(ctx, x + panelW - 64, y + 4, fav ? WARN : shv ? MUTED : LINE2);
            if (hv && (m.settings.length > 0 || m.layout)) {
                int gx = x + panelW - 50, gy = y + 3;
                boolean gh = in(mx, my, gx, gy, 18, 12) && !menuOver;
                box(ctx, gx, gy, 18, 12, 3, gh ? PANEL2 : PANEL, gh ? LINE2 : LINE);
                int gc = gh ? ICE : MUTED, dy = gy + 5;
                ctx.fill(gx + 4, dy, gx + 6, dy + 2, gc); ctx.fill(gx + 8, dy, gx + 10, dy + 2, gc); ctx.fill(gx + 12, dy, gx + 14, dy + 2, gc);
            }
            toggle(ctx, x + panelW - 30, y + 6, on, hidden ? WARN : ICE2);   // on the name line, so the description below gets the full width
        }
        // scrollbar
        if (shown.size() > per) {
            int sx = cx + cw - 4, trackH = listBottom - listTop;
            ctx.fill(sx, listTop, sx + 3, listBottom, LINE);
            int thumb = Math.max(14, trackH * per / shown.size());
            int maxScroll = shown.size() - per;
            int ty0 = listTop + (maxScroll == 0 ? 0 : (trackH - thumb) * scroll / maxScroll);
            ctx.fill(sx, ty0, sx + 3, ty0 + thumb, ICE2);
        }
    }

    private void renderSettings(DrawContext ctx, TextRenderer tr, int mx, int my, int cx) {
        int y = ty;
        pill(ctx, tr, cx, y, 48, 16, "< Back", in(mx, my, cx, y, 48, 16), false);
        tile(ctx, cx + 56, y + 2, 12, CAT_COL[open.cat], open.icon, 0xFFFFFFFF);
        ctx.drawText(tr, open.name, cx + 74, y + 4, TEXT, true);
        int tagX = cx + 74 + tr.getWidth(open.name) + 10;
        ctx.fill(tagX, y + 5, tagX + 5, y + 10, Modules.CLASS_COLORS[open.cls]);
        ctx.drawText(tr, Modules.CLASS_NAMES[open.cls], tagX + 9, y + 4, MUTED, false);
        if (open.cls == Modules.YELLOW) {
            ctx.drawText(tr, tr.trimToWidth("Some servers restrict this. Check the rules or hide it per server below.", pw - SB_W - 2 * PAD - 30), cx, y + 22, WARN, false);
        }
        for (int i = 0; i < rows.size(); i++) {
            Row r = rows.get(i);
            int x = cx + (i / rowsPerCol) * (rowW + GAP), ry = rowTop + (i % rowsPerCol) * ROW_STEP;
            boolean hv = in(mx, my, x, ry, rowW, ROW_SH);
            box(ctx, x, ry, rowW, ROW_SH, 4, hv ? PANEL2 : PANEL, hv ? LINE2 : LINE);
            ctx.drawText(tr, r.label, x + 8, ry + 5, TEXT, false);
            String v = r.value.get();
            ctx.drawText(tr, v, x + rowW - 8 - tr.getWidth(v), ry + 5, r.on.get() ? ICE : MUTED, false);
        }
    }

    @Override
    public boolean mouseScrolled(double mouseX, double mouseY, double horizontal, double vertical) {
        if (open == null && shown.size() > per && vertical != 0) {
            int maxScroll = shown.size() - per;
            scroll = Math.max(0, Math.min(maxScroll, scroll + (vertical < 0 ? 2 : -2)));
            refresh();
            return true;
        }
        return super.mouseScrolled(mouseX, mouseY, horizontal, vertical);
    }
}

package frostclient.nametag.client;

import frostclient.nametag.FrostConfig;
import frostclient.nametag.Modules;
import net.fabricmc.loader.api.FabricLoader;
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
 * Renzo mod menu: a left sidebar (Library: All / Favorites / Enabled, then the categories with counts), and on the right a
 * list of modules, two per row, each with its icon, name, one-line description and an on/off switch. A star marks a favorite,
 * the dots open the module's settings. Sort (Default / A-Z / On first), search, "Disable all", presets and the HUD editor are here too.
 * Drawn by hand in Renzo's palette; widgets are invisible hit areas. Static layout, no blur, no animation loops
 * (only a 150 ms fade-in), so opening it costs almost nothing.
 */
public final class FrostMenuScreen extends Screen {
    private static final int INK = 0xFF060B1C, SIDE = 0xFF0A1330, PANEL = 0xFF0F1A38, PANEL2 = 0xFF14234A, LINE = 0xFF1F3166, LINE2 = 0xFF2C4690;
    private static final int TEXT = 0xFFF2F6FF, MUTED = 0xFFA9B8DD, ICE = 0xFF6AA2FF, ICE2 = 0xFF3B7BF5, ONFILL = 0xFF1D3F94, WARN = 0xFFFACC15;
    private static final int HEAD = 24, SB_W = 112, ROW_H = 30, GAP = 6, PAD = 10, ROW_STEP = 20, ROW_SH = 18;
    private static final String[] PRESETS = { "Minimal", "PvP", "Explorer", "Safe", "Save mine", "Load mine", "Reset all" };
    private static final String[] SORTS = { "Default", "A-Z", "On first" };
    private static final String[] LIBRARY = { "All mods", "Favorites", "Enabled" };
    private static final String[] STAR = { "..#..", "#####", ".###.", ".#.#.", "#...#" };
    private static final String VERSION = FabricLoader.getInstance().getModContainer("frostnametag")
        .map(c -> c.getMetadata().getVersion().getFriendlyString()).orElse("");

    // remembered between openings. sel: 0 All, 1 Favorites, 2 Enabled, 3.. = category (sel - 2) of Modules.CATS
    private static int sel = 0, page = 0, sort = 0;
    private static String query = "";

    private static final class Row {
        final String label; final Supplier<String> value; final Supplier<Boolean> on; final Runnable act;
        Row(String label, Supplier<String> value, Supplier<Boolean> on, Runnable act) { this.label = label; this.value = value; this.on = on; this.act = act; }
    }

    private Modules.Mod open;          // settings view when not null
    private final List<Row> rows = new ArrayList<>();
    private boolean resetArmed, allArmed, presetOpen, focusSearch, anyOn;
    private int px, py, pw, ph, ty, rowTop, rowCols, rowsPerCol, rowW;
    private int sbStep, sbLibY, sbCatY, editY, presetY, sortY, disableX, popX, popY;
    private final int[] sbY = new int[Modules.CATS.length + 2];
    private final int[] sortX = new int[SORTS.length], sortW = new int[SORTS.length];
    private TextFieldWidget search;
    private final List<Modules.Mod> shown = new ArrayList<>();
    private int cols, listTop, listRowW, rowsPerPage, pages;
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
        anyOn = false;
        for (Modules.Mod m : shown) if (cfg.isOn(m.id)) { anyOn = true; break; }
    }

    private void select(int s) { sel = s; page = 0; open = null; presetOpen = false; allArmed = false; refresh(); }

    @Override
    protected void init() {
        pw = Math.min(600, width - 16); ph = Math.min(360, height - 16);
        px = (width - pw) / 2; py = (height - ph) / 2;
        int cx = px + SB_W + PAD, cw = pw - SB_W - 2 * PAD;

        hit(px + pw - 22, py + 4, 16, 16, this::close);
        initSidebar();
        ty = py + HEAD + 8;
        if (open != null) { initSettings(cx, cw); return; }

        if (presetOpen) {   // dropdown first so it wins clicks over the rows
            for (int i = 0; i < PRESETS.length; i++) {
                final int p = i;
                hit(popX, popY + i * 15, 80, 14, () -> {
                    if (p == 6 && !resetArmed) { resetArmed = true; refresh(); return; }   // first click asks, the popup stays open
                    preset(p); presetOpen = false; refresh();
                });
            }
        }

        int searchW = Math.max(60, Math.min(140, cw / 2)), searchX = cx + cw - searchW;
        search = new TextFieldWidget(textRenderer, searchX, ty, searchW, 16, Text.literal("Search"));
        search.setText(query);
        search.setPlaceholder(Text.literal("Search"));
        search.setChangedListener(s -> { if (!s.equals(query)) { query = s; page = 0; focusSearch = true; refresh(); } });
        addDrawableChild(search);
        if (focusSearch) { setInitialFocus(search); focusSearch = false; }   // keep typing after the list rebuilds

        filter();

        sortY = ty + 26;
        int x = cx;
        for (int i = 0; i < SORTS.length; i++) {
            final int s = i;
            sortX[i] = x; sortW[i] = textRenderer.getWidth(SORTS[i]) + 14;
            hit(x, sortY, sortW[i], 16, () -> { sort = s; page = 0; presetOpen = false; refresh(); });
            x += sortW[i] + 3;
        }
        disableX = cx + cw - 70;
        hit(disableX, sortY, 70, 16, () -> {
            presetOpen = false;
            if (!allArmed) { allArmed = true; refresh(); return; }
            FrostConfig c = FrostConfig.get();
            boolean target = !anyOn;
            for (Modules.Mod m : shown) c.setOn(m.id, target);
            FrostConfig.save(); allArmed = false; refresh();
        });

        listTop = sortY + 22;
        int footY = py + ph - 20;
        cols = cw >= 330 ? 2 : 1;
        listRowW = (cw - (cols - 1) * GAP) / cols;
        rowsPerPage = Math.max(1, (footY - listTop - 2) / (ROW_H + GAP));
        int per = cols * rowsPerPage;
        pages = Math.max(1, (shown.size() + per - 1) / per);
        if (page >= pages) page = pages - 1;
        int from = page * per, to = Math.min(shown.size(), from + per);

        for (int i = from; i < to; i++) {   // star and dots first so they win clicks over the row beneath
            final Modules.Mod m = shown.get(i);
            int k = i - from;
            int rx = cx + (k % cols) * (listRowW + GAP), ry = listTop + (k / cols) * (ROW_H + GAP);
            hit(rx + listRowW - 64, ry + 3, 14, 12, () -> {
                FrostConfig c = FrostConfig.get(); c.setFav(m.id, !c.isFav(m.id)); FrostConfig.save(); presetOpen = false; refresh();
            });
            if (m.settings.length > 0 || m.layout) {
                hit(rx + listRowW - 48, ry + 3, 18, 12, () -> { open = m; presetOpen = false; refresh(); });
            }
            hit(rx, ry, listRowW, ROW_H, () -> {
                FrostConfig c = FrostConfig.get(); boolean on = !c.isOn(m.id);
                c.setOn(m.id, on); FrostConfig.save(); presetOpen = false; setFocused(null);
                if (on && m.cls == Modules.YELLOW) Stats.notify(m.name + ": check your server's rules");
            });
        }
        if (pages > 1) {
            hit(px + pw - 54, footY + 2, 16, 14, () -> { page = (page + pages - 1) % pages; refresh(); });
            hit(px + pw - 26, footY + 2, 16, 14, () -> { page = (page + 1) % pages; refresh(); });
        }
    }

    private void initSidebar() {
        int footY = py + ph - 20;
        int n = 3 + Modules.CATS.length - 1;
        sbStep = Math.max(10, Math.min(18, (ph - 126) / n));
        int y = py + HEAD + 8;
        sbLibY = y; y += 12;
        for (int i = 0; i < 3; i++) {
            final int s = i;
            sbY[i] = y;
            hit(px + 4, y, SB_W - 8, sbStep - 2, () -> select(s));
            y += sbStep;
        }
        y += 4; sbCatY = y; y += 12;
        for (int c = 1; c < Modules.CATS.length; c++) {
            final int s = c + 2;
            sbY[s] = y;
            hit(px + 4, y, SB_W - 8, sbStep - 2, () -> select(s));
            y += sbStep;
        }
        editY = footY - 42; presetY = footY - 22;
        popX = px + SB_W + 2; popY = presetY + 16 - PRESETS.length * 15;
        hit(px + 4, editY, SB_W - 8, 16, () -> { if (client != null) client.setScreen(new FrostHudEditor()); });
        hit(px + 4, presetY, SB_W - 8, 16, () -> { open = null; presetOpen = !presetOpen; resetArmed = false; refresh(); });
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
    private static boolean in(int mx, int my, int x, int y, int w, int h) { return mx >= x && mx < x + w && my >= y && my < y + h; }

    private void pill(DrawContext ctx, TextRenderer tr, int x, int y, int w, int h, String label, boolean hover, boolean strong) {
        ctx.fill(x, y, x + w, y + h, hover ? PANEL2 : PANEL);
        border(ctx, x, y, w, h, strong ? ICE2 : hover ? LINE2 : LINE);
        ctx.drawText(tr, label, x + (w - tr.getWidth(label)) / 2, y + (h - 8) / 2, strong ? ICE : TEXT, false);
    }

    /** On/off switch, 22x10. */
    private static void toggle(DrawContext ctx, int x, int y, boolean on, int onColor) {
        ctx.fill(x, y, x + 22, y + 10, on ? onColor : LINE);
        int kx = on ? x + 13 : x + 1;
        ctx.fill(kx, y + 1, kx + 8, y + 9, on ? 0xFFFFFFFF : MUTED);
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
        ctx.fill(0, 0, width, height, ((int) (0x88 * k) << 24));
        ctx.fill(px, py, px + pw, py + ph, INK);
        border(ctx, px, py, pw, ph, LINE2);

        // header
        ctx.fill(px + 1, py + 1, px + pw - 1, py + HEAD, PANEL);
        ctx.fill(px + 1, py + HEAD, px + pw - 1, py + HEAD + 1, LINE);
        Text logo = FrostLogo.get();
        int tx = px + 10;
        if (logo != null) { ctx.drawText(tr, logo, tx, py + 8, 0xFFFFFFFF, false); tx += 40; }
        ctx.drawText(tr, "RENZO CLIENT", tx, py + 8, TEXT, true);
        ctx.drawText(tr, "MOD MENU", tx + tr.getWidth("RENZO CLIENT") + 6, py + 8, ICE, false);
        boolean xh = in(mx, my, px + pw - 22, py + 4, 16, 16);
        ctx.drawText(tr, "x", px + pw - 16, py + 8, xh ? ICE : MUTED, false);

        renderSidebar(ctx, tr, cfg, mx, my);

        int cx = px + SB_W + PAD;
        if (open != null) renderSettings(ctx, tr, mx, my, cx);
        else renderList(ctx, tr, cfg, mx, my, cx, pw - SB_W - 2 * PAD);
        super.render(ctx, mx, my, delta);
        if (open == null && presetOpen) renderPresets(ctx, tr, mx, my);   // on top of the search box and rows
    }

    private void renderSidebar(DrawContext ctx, TextRenderer tr, FrostConfig cfg, int mx, int my) {
        int footY = py + ph - 20;
        ctx.fill(px + 1, py + HEAD + 1, px + SB_W, footY, SIDE);
        ctx.fill(px + SB_W, py + HEAD + 1, px + SB_W + 1, footY, LINE);
        ctx.drawText(tr, "LIBRARY", px + 10, sbLibY, MUTED, false);
        ctx.drawText(tr, "CATEGORIES", px + 10, sbCatY, MUTED, false);
        for (int s = 0; s < sbY.length; s++) {
            int y = sbY[s];
            String label = s < 3 ? LIBRARY[s] : Modules.CATS[s - 2];
            boolean on = s == sel;
            boolean hv = in(mx, my, px + 4, y, SB_W - 8, sbStep - 2);
            int h = sbStep - 2;
            if (on) { ctx.fill(px + 4, y, px + SB_W - 4, y + h, ONFILL); ctx.fill(px + 4, y, px + 6, y + h, ICE); }
            else if (hv) ctx.fill(px + 4, y, px + SB_W - 4, y + h, PANEL2);
            int ty2 = y + (h - 8) / 2;
            ctx.drawText(tr, label, px + 12, ty2, on ? TEXT : hv ? TEXT : MUTED, false);
            String n = String.valueOf(count(cfg, s));
            ctx.drawText(tr, n, px + SB_W - 10 - tr.getWidth(n), ty2, on ? ICE : MUTED, false);
        }
        pill(ctx, tr, px + 4, editY, SB_W - 8, 16, "Edit HUD layout", in(mx, my, px + 4, editY, SB_W - 8, 16), false);
        pill(ctx, tr, px + 4, presetY, SB_W - 8, 16, "Presets", in(mx, my, px + 4, presetY, SB_W - 8, 16), presetOpen);
        ctx.fill(px + 1, footY, px + pw - 1, footY + 1, LINE);
    }

    private void renderPresets(DrawContext ctx, TextRenderer tr, int mx, int my) {
        for (int i = 0; i < PRESETS.length; i++) {
            int y = popY + i * 15;
            boolean hv = in(mx, my, popX, y, 80, 14);
            ctx.fill(popX, y, popX + 80, y + 14, hv ? PANEL2 : PANEL);
            border(ctx, popX, y, 80, 14, hv ? ICE2 : LINE2);
            String label = i == 6 && resetArmed ? "Sure?" : PRESETS[i];
            ctx.drawText(tr, label, popX + (80 - tr.getWidth(label)) / 2, y + 3, hv ? ICE : i == 6 ? WARN : TEXT, false);
        }
    }

    private void legend(DrawContext ctx, TextRenderer tr, int x, int y) {
        ctx.fill(x, y + 1, x + 5, y + 6, Modules.CLASS_COLORS[0]);
        ctx.drawText(tr, "Allowed", x + 9, y, MUTED, false);
        int x2 = x + 9 + tr.getWidth("Allowed") + 10;
        ctx.fill(x2, y + 1, x2 + 5, y + 6, Modules.CLASS_COLORS[1]);
        ctx.drawText(tr, "Server dependent", x2 + 9, y, MUTED, false);
    }

    private void renderList(DrawContext ctx, TextRenderer tr, FrostConfig cfg, int mx, int my, int cx, int cw) {
        String title = sel < 3 ? LIBRARY[sel] : Modules.CATS[sel - 2];
        ctx.drawText(tr, title, cx, ty + 1, TEXT, true);
        ctx.drawText(tr, shown.size() + " of " + Modules.ALL.size() + " shown", cx, ty + 12, MUTED, false);

        for (int i = 0; i < SORTS.length; i++) pill(ctx, tr, sortX[i], sortY, sortW[i], 16, SORTS[i], in(mx, my, sortX[i], sortY, sortW[i], 16), i == sort);
        String dl = allArmed ? "Sure?" : anyOn ? "Disable all" : "Enable all";
        pill(ctx, tr, disableX, sortY, 70, 16, dl, in(mx, my, disableX, sortY, 70, 16), allArmed);

        int per = cols * rowsPerPage, from = page * per, to = Math.min(shown.size(), from + per);
        boolean menuOver = presetOpen && in(mx, my, popX, popY, 80, PRESETS.length * 15);
        if (shown.isEmpty()) {
            String none = sel == 1 ? "No favorites yet. Click the star on a module." : sel == 2 ? "No module is switched on." : "No module matches your search.";
            ctx.drawText(tr, none, cx, listTop + 6, MUTED, false);
        }
        for (int i = from; i < to; i++) {
            Modules.Mod m = shown.get(i);
            int k = i - from;
            int x = cx + (k % cols) * (listRowW + GAP), y = listTop + (k / cols) * (ROW_H + GAP);
            boolean on = cfg.isOn(m.id), hidden = on && cfg.isBlocked(Stats.serverKey, m.id), fav = cfg.isFav(m.id);
            boolean hv = in(mx, my, x, y, listRowW, ROW_H) && !menuOver;
            ctx.fill(x, y, x + listRowW, y + ROW_H, hv ? PANEL2 : PANEL);
            border(ctx, x, y, listRowW, ROW_H, hv ? LINE2 : LINE);
            // icon tile
            ctx.fill(x + 4, y + 5, x + 24, y + 25, INK);
            border(ctx, x + 4, y + 5, 20, 20, on ? ICE2 : LINE);
            Icons.draw(ctx, m.icon, x + 4 + 5, y + 5 + 5, 1, on ? ICE : MUTED);
            // text
            int tw = listRowW - 30 - 66;   // the name line shares the row with the controls, the description line below has the full width
            String nm = tr.trimToWidth(m.name, tw);
            ctx.drawText(tr, nm, x + 30, y + 5, TEXT, false);
            if (30 + tr.getWidth(nm) + 9 <= listRowW - 66) ctx.fill(x + 30 + tr.getWidth(nm) + 4, y + 7, x + 30 + tr.getWidth(nm) + 9, y + 12, Modules.CLASS_COLORS[m.cls]);
            ctx.drawText(tr, tr.trimToWidth(m.desc, listRowW - 34), x + 30, y + 17, MUTED, false);
            // star
            int sx = x + listRowW - 62;
            boolean shv = in(mx, my, x + listRowW - 64, y + 3, 14, 12) && !menuOver;
            star(ctx, sx, y + 4, fav ? WARN : shv ? MUTED : LINE2);
            // dots (settings)
            if (m.settings.length > 0 || m.layout) {
                int gx = x + listRowW - 48, gy = y + 3;
                boolean gh = in(mx, my, gx, gy, 18, 12) && !menuOver;
                ctx.fill(gx, gy, gx + 18, gy + 12, gh ? PANEL2 : INK);
                border(ctx, gx, gy, 18, 12, gh ? LINE2 : LINE);
                int gc = gh ? ICE : MUTED, dy = gy + 5;
                ctx.fill(gx + 4, dy, gx + 6, dy + 2, gc); ctx.fill(gx + 8, dy, gx + 10, dy + 2, gc); ctx.fill(gx + 12, dy, gx + 14, dy + 2, gc);
            }
            // switch
            toggle(ctx, x + listRowW - 28, y + 4, on, hidden ? WARN : ICE2);
        }

        int footY = py + ph - 20;
        legend(ctx, tr, px + SB_W + PAD, footY + 7);
        String ver = "Renzo Client" + (VERSION.isEmpty() ? "" : " v" + VERSION);
        if (pw > 520) ctx.drawText(tr, ver, px + SB_W + (pw - SB_W - tr.getWidth(ver)) / 2, footY + 7, MUTED, false);
        if (pages > 1) {
            String pg = (page + 1) + "/" + pages;
            pill(ctx, tr, px + pw - 54, footY + 3, 16, 14, "<", in(mx, my, px + pw - 54, footY + 2, 16, 14), false);
            pill(ctx, tr, px + pw - 26, footY + 3, 16, 14, ">", in(mx, my, px + pw - 26, footY + 2, 16, 14), false);
            ctx.drawText(tr, pg, px + pw - 62 - tr.getWidth(pg), footY + 7, MUTED, false);
        }
    }

    private void renderSettings(DrawContext ctx, TextRenderer tr, int mx, int my, int cx) {
        int y = ty;
        pill(ctx, tr, cx, y, 48, 16, "< Back", in(mx, my, cx, y, 48, 16), false);
        Icons.draw(ctx, open.icon, cx + 58, y + 4, 1, ICE);
        ctx.drawText(tr, open.name, cx + 72, y + 4, TEXT, true);
        int tagX = cx + 72 + tr.getWidth(open.name) + 10;
        ctx.fill(tagX, y + 5, tagX + 5, y + 10, Modules.CLASS_COLORS[open.cls]);
        ctx.drawText(tr, Modules.CLASS_NAMES[open.cls], tagX + 9, y + 4, MUTED, false);
        if (open.cls == Modules.YELLOW) {
            ctx.drawText(tr, tr.trimToWidth("Some servers restrict this. Check the rules or hide it per server below.", pw - SB_W - 2 * PAD), cx, y + 22, WARN, false);
        }
        for (int i = 0; i < rows.size(); i++) {
            Row r = rows.get(i);
            int x = cx + (i / rowsPerCol) * (rowW + GAP), ry = rowTop + (i % rowsPerCol) * ROW_STEP;
            boolean hv = in(mx, my, x, ry, rowW, ROW_SH);
            ctx.fill(x, ry, x + rowW, ry + ROW_SH, hv ? PANEL2 : PANEL);
            border(ctx, x, ry, rowW, ROW_SH, hv ? LINE2 : LINE);
            ctx.drawText(tr, r.label, x + 8, ry + 5, TEXT, false);
            String v = r.value.get();
            ctx.drawText(tr, v, x + rowW - 8 - tr.getWidth(v), ry + 5, r.on.get() ? ICE : MUTED, false);
        }
        int footY = py + ph - 20;
        legend(ctx, tr, px + SB_W + PAD, footY + 7);
    }

    @Override
    public boolean mouseScrolled(double mouseX, double mouseY, double horizontal, double vertical) {
        if (open == null && pages > 1 && vertical != 0) {
            page = (page + (vertical < 0 ? 1 : pages - 1)) % pages;
            refresh();
            return true;
        }
        return super.mouseScrolled(mouseX, mouseY, horizontal, vertical);
    }
}

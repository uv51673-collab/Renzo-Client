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
 * Frost mod menu: category tabs, a module grid with Enabled/Disabled buttons, a settings view per module, presets,
 * search, and the entry to the HUD editor. Drawn by hand in Frost's palette; widgets are invisible hit areas.
 * Static layout, no blur, no animation loops (only a 150 ms fade-in), so opening it costs almost nothing.
 */
public final class FrostMenuScreen extends Screen {
    private static final int INK = 0xFF060B1C, PANEL = 0xFF0F1A38, PANEL2 = 0xFF14234A, LINE = 0xFF1F3166, LINE2 = 0xFF2C4690;
    private static final int TEXT = 0xFFF2F6FF, MUTED = 0xFFA9B8DD, ICE = 0xFF6AA2FF, ICE2 = 0xFF3B7BF5, ONFILL = 0xFF1D3F94, WARN = 0xFFFACC15;
    private static final int HEAD = 24, CARD_H = 70, GAP = 6, PAD = 10, ROW_H = 18, ROW_STEP = 20;
    private static final String[] PRESETS = { "Minimal", "PvP", "Explorer", "Safe", "Save mine", "Load mine" };
    private static final String VERSION = FabricLoader.getInstance().getModContainer("frostnametag")
        .map(c -> c.getMetadata().getVersion().getFriendlyString()).orElse("");

    // remembered between openings
    private static int cat = 0, page = 0;
    private static String query = "";

    private static final class Row {
        final String label; final Supplier<String> value; final Supplier<Boolean> on; final Runnable act;
        Row(String label, Supplier<String> value, Supplier<Boolean> on, Runnable act) { this.label = label; this.value = value; this.on = on; this.act = act; }
    }

    private Modules.Mod open;          // settings view when not null
    private final List<Row> rows = new ArrayList<>();
    private boolean resetArmed, presetOpen, focusSearch;
    private int px, py, pw, ph, tabY, toolY, resetX, presetX, editX, rowTop, rowCols, rowsPerCol, rowW;
    private final int[] tabX = new int[Modules.CATS.length], tabW = new int[Modules.CATS.length];
    private TextFieldWidget search;
    private final List<Modules.Mod> shown = new ArrayList<>();
    private int cols, gridRows, cardW, gridX, gridY, pages;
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
        String q = query.trim().toLowerCase(Locale.ROOT);
        for (Modules.Mod m : Modules.ALL) {
            if (cat != 0 && m.cat != cat) continue;
            if (!q.isEmpty() && !m.name.toLowerCase(Locale.ROOT).contains(q) && !m.desc.toLowerCase(Locale.ROOT).contains(q)) continue;
            shown.add(m);
        }
    }

    @Override
    protected void init() {
        pw = Math.min(560, width - 16); ph = Math.min(360, height - 16);
        px = (width - pw) / 2; py = (height - ph) / 2;
        int cx = px + PAD, cw = pw - 2 * PAD;

        hit(px + pw - 22, py + 4, 16, 16, this::close);

        // category tabs: padding shrinks on narrow windows so they always fit
        tabY = py + HEAD + 6;
        int pad = 14, total;
        do {
            total = 0;
            for (String s : Modules.CATS) total += textRenderer.getWidth(s) + pad + 3;
            if (total - 3 <= cw) break;
            pad -= 2;
        } while (pad > 4);
        int x = cx;
        for (int i = 0; i < Modules.CATS.length; i++) {
            final int c = i;
            tabX[i] = x; tabW[i] = textRenderer.getWidth(Modules.CATS[i]) + pad;
            hit(x, tabY, tabW[i], 16, () -> { cat = c; page = 0; open = null; presetOpen = false; refresh(); });
            x += tabW[i] + 3;
        }

        toolY = tabY + 20;
        if (open != null) { initSettings(cx, cw); return; }

        resetX = cx; presetX = cx + 48; editX = presetX + 56;
        int searchX = editX + 74, searchW = Math.max(40, cx + cw - searchX);
        if (presetOpen) {   // dropdown first so it wins clicks over the cards
            for (int i = 0; i < PRESETS.length; i++) {
                final int p = i;
                hit(presetX, toolY + 18 + i * 15, 76, 14, () -> { preset(p); presetOpen = false; refresh(); });
            }
        }
        hit(resetX, toolY, 44, 16, () -> {
            presetOpen = false;
            if (resetArmed) { FrostConfig.get().resetModules(); FrostConfig.save(); resetArmed = false; } else resetArmed = true;
            refresh();
        });
        hit(presetX, toolY, 52, 16, () -> { presetOpen = !presetOpen; resetArmed = false; refresh(); });
        hit(editX, toolY, 70, 16, () -> { if (client != null) client.setScreen(new FrostHudEditor()); });
        search = new TextFieldWidget(textRenderer, searchX, toolY, searchW, 16, Text.literal("Search"));
        search.setText(query);
        search.setPlaceholder(Text.literal("Search"));
        search.setChangedListener(s -> { if (!s.equals(query)) { query = s; page = 0; focusSearch = true; refresh(); } });
        addDrawableChild(search);
        if (focusSearch) { setInitialFocus(search); focusSearch = false; }   // keep typing after the grid rebuilds

        filter();
        gridX = cx; gridY = toolY + 24;
        int footY = py + ph - 20;
        cols = Math.max(1, Math.min(5, (cw + GAP) / 100));
        cardW = (cw - (cols - 1) * GAP) / cols;
        gridRows = Math.max(1, (footY - gridY - 2) / (CARD_H + GAP));
        int per = cols * gridRows;
        pages = Math.max(1, (shown.size() + per - 1) / per);
        if (page >= pages) page = pages - 1;
        int from = page * per, to = Math.min(shown.size(), from + per);

        for (int i = from; i < to; i++) {   // gear first so it wins clicks over the card beneath
            final Modules.Mod m = shown.get(i);
            if (m.settings.length == 0 && !m.layout) continue;
            int k = i - from;
            hit(gridX + (k % cols) * (cardW + GAP) + 4, gridY + (k / cols) * (CARD_H + GAP) + CARD_H - 21, 18, 16, () -> { open = m; presetOpen = false; refresh(); });
        }
        for (int i = from; i < to; i++) {
            final Modules.Mod m = shown.get(i);
            int k = i - from;
            hit(gridX + (k % cols) * (cardW + GAP), gridY + (k / cols) * (CARD_H + GAP), cardW, CARD_H, () -> {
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
        int y = tabY + 26;
        hit(cx, y, 48, 16, () -> { open = null; refresh(); });
        buildRows(open);
        rowTop = y + 26 + (open.cls == Modules.YELLOW ? 14 : 0);
        int availH = py + ph - 24 - rowTop;
        rowsPerCol = Math.max(1, availH / ROW_STEP);
        rowCols = Math.max(1, (rows.size() + rowsPerCol - 1) / rowsPerCol);
        rowW = (cw - (rowCols - 1) * GAP) / rowCols;
        for (int i = 0; i < rows.size(); i++) {
            final Row r = rows.get(i);
            hit(cx + (i / rowsPerCol) * (rowW + GAP), rowTop + (i % rowsPerCol) * ROW_STEP, rowW, ROW_H, r.act);
        }
    }

    private void preset(int p) {
        FrostConfig c = FrostConfig.get();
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
        if (logo != null) { ctx.drawText(tr, logo, tx, py + 3, 0xFFFFFFFF, false); tx += 20; }
        ctx.drawText(tr, "RENZO CLIENT", tx, py + 8, TEXT, true);
        ctx.drawText(tr, "MOD MENU", tx + tr.getWidth("RENZO CLIENT") + 6, py + 8, ICE, false);
        boolean xh = in(mx, my, px + pw - 22, py + 4, 16, 16);
        ctx.drawText(tr, "x", px + pw - 16, py + 8, xh ? ICE : MUTED, false);

        // category tabs
        for (int i = 0; i < Modules.CATS.length; i++) {
            boolean sel = i == cat, hv = in(mx, my, tabX[i], tabY, tabW[i], 16);
            ctx.fill(tabX[i], tabY, tabX[i] + tabW[i], tabY + 16, sel ? ONFILL : hv ? PANEL2 : PANEL);
            border(ctx, tabX[i], tabY, tabW[i], 16, sel ? ICE2 : hv ? LINE2 : LINE);
            ctx.drawText(tr, Modules.CATS[i], tabX[i] + (tabW[i] - tr.getWidth(Modules.CATS[i])) / 2, tabY + 4, sel ? ICE : hv ? TEXT : MUTED, false);
        }

        if (open != null) renderSettings(ctx, tr, mx, my, px + PAD);
        else renderGrid(ctx, tr, cfg, mx, my);
        super.render(ctx, mx, my, delta);
    }

    private void legend(DrawContext ctx, TextRenderer tr, int x, int y) {
        ctx.fill(x, y + 1, x + 5, y + 6, Modules.CLASS_COLORS[0]);
        ctx.drawText(tr, "Allowed", x + 9, y, MUTED, false);
        int x2 = x + 9 + tr.getWidth("Allowed") + 10;
        ctx.fill(x2, y + 1, x2 + 5, y + 6, Modules.CLASS_COLORS[1]);
        ctx.drawText(tr, "Server dependent", x2 + 9, y, MUTED, false);
    }

    private void renderGrid(DrawContext ctx, TextRenderer tr, FrostConfig cfg, int mx, int my) {
        pill(ctx, tr, resetX, toolY, 44, 16, resetArmed ? "Sure?" : "Reset", in(mx, my, resetX, toolY, 44, 16), resetArmed);
        pill(ctx, tr, presetX, toolY, 52, 16, "Presets", in(mx, my, presetX, toolY, 52, 16), presetOpen);
        pill(ctx, tr, editX, toolY, 70, 16, "HUD Editor", in(mx, my, editX, toolY, 70, 16), false);

        int per = cols * gridRows, from = page * per, to = Math.min(shown.size(), from + per);
        boolean menuOver = presetOpen && in(mx, my, presetX, toolY + 18, 76, PRESETS.length * 15);
        if (shown.isEmpty()) ctx.drawText(tr, "No module matches your search.", gridX, gridY + 6, MUTED, false);
        for (int i = from; i < to; i++) {
            Modules.Mod m = shown.get(i);
            int k = i - from;
            int x = gridX + (k % cols) * (cardW + GAP), y = gridY + (k / cols) * (CARD_H + GAP);
            boolean on = cfg.isOn(m.id), hidden = on && cfg.isBlocked(Stats.serverKey, m.id);
            boolean hv = in(mx, my, x, y, cardW, CARD_H) && !menuOver;
            ctx.fill(x, y, x + cardW, y + CARD_H, hv ? PANEL2 : PANEL);
            border(ctx, x, y, cardW, CARD_H, on ? ICE2 : hv ? LINE2 : LINE);
            ctx.drawText(tr, tr.trimToWidth(m.name, cardW - 18), x + 6, y + 6, TEXT, false);
            ctx.fill(x + cardW - 10, y + 7, x + cardW - 5, y + 12, Modules.CLASS_COLORS[m.cls]);
            Icons.draw(ctx, m.icon, x + (cardW - 18) / 2, y + 20, 2, on ? ICE : MUTED);
            int by = y + CARD_H - 21;
            int sx = x + 4, sw = cardW - 8;
            if (m.settings.length > 0 || m.layout) {
                boolean gh = in(mx, my, x + 4, by, 18, 16) && !menuOver;
                ctx.fill(x + 4, by, x + 22, by + 16, gh ? PANEL2 : INK);
                border(ctx, x + 4, by, 18, 16, gh ? LINE2 : LINE);
                int gc = gh ? ICE : MUTED, gy = by + 7;
                ctx.fill(x + 8, gy, x + 10, gy + 2, gc); ctx.fill(x + 12, gy, x + 14, gy + 2, gc); ctx.fill(x + 16, gy, x + 18, gy + 2, gc);
                sx = x + 26; sw = cardW - 30;
            }
            ctx.fill(sx, by, sx + sw, by + 16, on ? ONFILL : INK);
            border(ctx, sx, by, sw, 16, hidden ? WARN : on ? ICE2 : LINE);
            String st = hidden ? "Hidden here" : on ? "Enabled" : "Disabled";
            ctx.drawText(tr, tr.trimToWidth(st, sw - 4), sx + (sw - Math.min(sw - 4, tr.getWidth(st))) / 2, by + 4, hidden ? WARN : on ? ICE : MUTED, false);
        }

        int footY = py + ph - 20;
        ctx.fill(px + 1, footY, px + pw - 1, footY + 1, LINE);
        legend(ctx, tr, px + PAD, footY + 7);
        String ver = "Renzo Client" + (VERSION.isEmpty() ? "" : " v" + VERSION);
        if (pw > 440) ctx.drawText(tr, ver, px + (pw - tr.getWidth(ver)) / 2, footY + 7, MUTED, false);
        if (pages > 1) {
            String pg = (page + 1) + "/" + pages;
            pill(ctx, tr, px + pw - 54, footY + 3, 16, 14, "<", in(mx, my, px + pw - 54, footY + 2, 16, 14), false);
            pill(ctx, tr, px + pw - 26, footY + 3, 16, 14, ">", in(mx, my, px + pw - 26, footY + 2, 16, 14), false);
            ctx.drawText(tr, pg, px + pw - 62 - tr.getWidth(pg), footY + 7, MUTED, false);
        }

        if (presetOpen) {
            for (int i = 0; i < PRESETS.length; i++) {
                int y = toolY + 18 + i * 15;
                boolean hv = in(mx, my, presetX, y, 76, 14);
                ctx.fill(presetX, y, presetX + 76, y + 14, hv ? PANEL2 : PANEL);
                border(ctx, presetX, y, 76, 14, hv ? ICE2 : LINE2);
                ctx.drawText(tr, PRESETS[i], presetX + (76 - tr.getWidth(PRESETS[i])) / 2, y + 3, hv ? ICE : TEXT, false);
            }
        }
    }

    private void renderSettings(DrawContext ctx, TextRenderer tr, int mx, int my, int cx) {
        int y = tabY + 26;
        pill(ctx, tr, cx, y, 48, 16, "< Back", in(mx, my, cx, y, 48, 16), false);
        Icons.draw(ctx, open.icon, cx + 58, y + 4, 1, ICE);
        ctx.drawText(tr, open.name, cx + 72, y + 4, TEXT, true);
        int tagX = cx + 72 + tr.getWidth(open.name) + 10;
        ctx.fill(tagX, y + 5, tagX + 5, y + 10, Modules.CLASS_COLORS[open.cls]);
        ctx.drawText(tr, Modules.CLASS_NAMES[open.cls], tagX + 9, y + 4, MUTED, false);
        if (open.cls == Modules.YELLOW) {
            ctx.drawText(tr, "Some servers restrict this feature. Check your server's rules or hide it per server below.", cx, y + 22, WARN, false);
        }
        for (int i = 0; i < rows.size(); i++) {
            Row r = rows.get(i);
            int x = cx + (i / rowsPerCol) * (rowW + GAP), ry = rowTop + (i % rowsPerCol) * ROW_STEP;
            boolean hv = in(mx, my, x, ry, rowW, ROW_H);
            ctx.fill(x, ry, x + rowW, ry + ROW_H, hv ? PANEL2 : PANEL);
            border(ctx, x, ry, rowW, ROW_H, hv ? LINE2 : LINE);
            ctx.drawText(tr, r.label, x + 8, ry + 5, TEXT, false);
            String v = r.value.get();
            ctx.drawText(tr, v, x + rowW - 8 - tr.getWidth(v), ry + 5, r.on.get() ? ICE : MUTED, false);
        }
        int footY = py + ph - 20;
        ctx.fill(px + 1, footY, px + pw - 1, footY + 1, LINE);
        legend(ctx, tr, px + PAD, footY + 7);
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

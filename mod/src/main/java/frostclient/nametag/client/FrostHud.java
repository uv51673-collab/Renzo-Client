package frostclient.nametag.client;

import frostclient.nametag.FrostConfig;
import frostclient.nametag.Modules;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.font.TextRenderer;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.entity.EquipmentSlot;
import net.minecraft.item.ItemStack;
import net.minecraft.util.math.Vec3d;
import org.lwjgl.glfw.GLFW;

import java.util.ArrayDeque;
import java.util.Arrays;

/**
 * The HUD engine. Every movable element ("piece") is cached in arrays when the config changes; each frame only measures,
 * positions and draws the pieces that are on. Text comes pre-built from Stats, widths are cached, a module that is off costs
 * nothing, and there is no world rendering and no per-frame allocation in the normal path.
 */
public final class FrostHud {
    private static final int TEXT = 0, GRAPH = 1, KEYS = 2, ARMOR = 3, HELD = 4, COOL = 5, COMPASS = 6;
    private static final int WHITE = 0xFFFFFFFF, PANEL = 0x99060B1C;
    private static final EquipmentSlot[] ARMOR_SLOTS = { EquipmentSlot.HEAD, EquipmentSlot.CHEST, EquipmentSlot.LEGS, EquipmentSlot.FEET };
    private static final String[] PCT = new String[101];
    private static final ArrayDeque<Long> leftClicks = new ArrayDeque<>(), rightClicks = new ArrayDeque<>();
    private static boolean leftDown, rightDown;

    // ---- cached pieces (index 0..count-1), rebuilt only when the config or server changes
    private static final int MAX = Modules.ALL.size();
    public static int count;
    public static final Modules.Mod[] mod = new Modules.Mod[MAX];
    private static final Stats.Src[] src = new Stats.Src[MAX];
    private static final int[] kind = new int[MAX], anchor = new int[MAX], color = new int[MAX], scalePct = new int[MAX], alphaPct = new int[MAX], cx = new int[MAX], cy = new int[MAX];
    private static final boolean[] shadow = new boolean[MAX], bg = new boolean[MAX], custom = new boolean[MAX];
    private static final String[][] cs = new String[MAX][];
    private static final int[][] cw = new int[MAX][];
    private static FrostConfig seenCfg; private static int seenRev = -1, seenSrv = -1;
    private static boolean fCps, fKeys, fWp, fFps, fFt, fGraph, cpsRight, wpDist, armorPct;

    // ---- geometry of this frame (screen pixels, after scaling): read by the HUD editor
    public static final int[] rx = new int[MAX], ry = new int[MAX], rw = new int[MAX], rh = new int[MAX];
    public static final boolean[] vis = new boolean[MAX];
    private static final int[] ew = new int[MAX], eh = new int[MAX];
    public static boolean editing;                 // the HUD editor shows empty elements as samples
    public static int dragIdx = -1, dragX, dragY;  // element currently being dragged in the editor

    private static int lastL = -1, lastR = -1; private static boolean lastRightShown; private static String cpsText = "";
    private static final int[] cur = new int[4];

    private FrostHud() { }

    private static int kindOf(String id) {
        switch (id) {
            case "fpsgraph": return GRAPH;
            case "keystrokes": return KEYS;
            case "armor": return ARMOR;
            case "helditem": return HELD;
            case "cooldown": return COOL;
            case "direction": return COMPASS;
            default: return TEXT;
        }
    }

    private static void rebuild(FrostConfig c) {
        seenCfg = c; seenRev = c.rev; seenSrv = Stats.serverKey.hashCode();
        count = 0;
        for (Modules.Mod m : Modules.ALL) {
            if (!m.layout || !c.active(m.id)) continue;
            int i = count++;
            mod[i] = m; src[i] = Stats.src(m.id); kind[i] = kindOf(m.id);
            anchor[i] = m.line && m.defAnchor < 4 ? c.choice(m.id, "anchor") : m.defAnchor;
            color[i] = m.line ? Modules.COLORS[c.choice(m.id, "color")] : WHITE;
            shadow[i] = m.line && c.flag(m.id, "shadow"); bg[i] = m.line && c.flag(m.id, "bg");
            scalePct[i] = c.scale(m.id); alphaPct[i] = c.opacity(m.id);
            custom[i] = c.hasPos(m.id); cx[i] = c.posX(m.id); cy[i] = c.posY(m.id);
            cs[i] = new String[12]; cw[i] = new int[12];
        }
        fCps = c.active("cps"); fKeys = c.active("keystrokes"); fWp = c.active("waypoints"); fFps = c.active("fps");
        fFt = c.active("frametime"); fGraph = c.active("fpsgraph");
        cpsRight = c.flag("cps", "right"); wpDist = c.flag("waypoints", "distance"); armorPct = c.flag("armor", "percent");
        if (!fCps) { leftClicks.clear(); rightClicks.clear(); }   // the click queues never grow while CPS is off
    }

    private static int cps(ArrayDeque<Long> q, long now) {
        while (!q.isEmpty() && now - q.peekFirst() > 1000L) q.pollFirst();
        return q.size();
    }

    private static void pollMouse(MinecraftClient mc, long now) {
        if (mc.currentScreen != null) { leftDown = false; rightDown = false; return; }   // clicks inside menus are not game clicks
        long h = mc.getWindow().getHandle();
        boolean l = GLFW.glfwGetMouseButton(h, GLFW.GLFW_MOUSE_BUTTON_LEFT) == GLFW.GLFW_PRESS;
        boolean r = GLFW.glfwGetMouseButton(h, GLFW.GLFW_MOUSE_BUTTON_RIGHT) == GLFW.GLFW_PRESS;
        if (fCps) {
            if (l && !leftDown) leftClicks.addLast(now);
            if (r && !rightDown) rightClicks.addLast(now);
        }
        leftDown = l; rightDown = r;
    }

    private static void updateCps(long now) {
        int l = cps(leftClicks, now), r = cps(rightClicks, now);
        if (l != lastL || r != lastR || cpsRight != lastRightShown) {
            lastL = l; lastR = r; lastRightShown = cpsRight;
            cpsText = cpsRight ? l + " | " + r + " CPS" : l + " CPS";
            Stats.src("cps").one(cpsText);
        }
    }

    private static String line(int i, int j) {
        Stats.Src s = src[i];
        return s.n == 0 ? mod[i].name : s.l[j];
    }
    private static int lineCount(int i) { int n = src[i].n; return n == 0 ? (editing ? 1 : 0) : n; }

    private static int width(TextRenderer tr, int i, int j, String s) {
        if (cs[i][j] != s) { cs[i][j] = s; cw[i][j] = tr.getWidth(s); }
        return cw[i][j];
    }

    // ------------------------------------------------------------------ frame
    public static void render(DrawContext ctx, MinecraftClient mc) {
        if (mc.player == null || mc.world == null || mc.options.hudHidden) return;
        FrostConfig c = FrostConfig.get();
        if (c != seenCfg || c.rev != seenRev || Stats.serverKey.hashCode() != seenSrv) rebuild(c);
        long now = System.currentTimeMillis();
        Stats.frame(mc, fFps, fFt, fGraph);
        if (fCps || fKeys) pollMouse(mc, now);
        if (fCps) updateCps(now);

        TextRenderer tr = mc.textRenderer;
        int w = mc.getWindow().getScaledWidth(), h = mc.getWindow().getScaledHeight();
        if (count > 0) { measure(mc, tr); place(w, h); draw(ctx, mc, tr, h); }
        if (fWp && !c.waypoints.isEmpty() && mc.options.getPerspective().isFirstPerson()) waypoints(ctx, mc, tr, c);
    }

    private static void measure(MinecraftClient mc, TextRenderer tr) {
        for (int i = 0; i < count; i++) {
            int w, h; vis[i] = true;
            switch (kind[i]) {
                case GRAPH: w = 108; h = 26; break;
                case COMPASS: w = 92; h = 16; break;
                case KEYS: w = 58; h = 70; break;
                case ARMOR: w = 44; h = 80; break;
                case COOL: w = 50; h = 6; break;
                case HELD: {
                    if (mc.player.getMainHandStack().isEmpty() && !editing) { vis[i] = false; w = 0; h = 0; break; }
                    String s = src[i].n == 0 ? mod[i].name : src[i].l[0];
                    w = 20 + width(tr, i, 0, s); h = 18; break;
                }
                default: {
                    int n = lineCount(i);
                    if (n == 0) { vis[i] = false; w = 0; h = 0; break; }
                    int mw = 0;
                    for (int j = 0; j < n; j++) mw = Math.max(mw, width(tr, i, j, line(i, j)));
                    w = mw + 4; h = n * 10 + 2;
                }
            }
            ew[i] = w; eh[i] = h;
            float sc = scalePct[i] / 100f;
            rw[i] = Math.round(w * sc); rh[i] = Math.round(h * sc);
        }
    }

    private static void place(int w, int h) {
        cur[0] = 0; cur[1] = 0; cur[2] = 0; cur[3] = 0;
        for (int i = 0; i < count; i++) {
            if (!vis[i]) continue;
            int x, y;
            if (i == dragIdx) { x = dragX; y = dragY; }
            else if (custom[i]) { x = clamp(Math.round(cx[i] * w / 1000f), 0, Math.max(0, w - rw[i])); y = clamp(Math.round(cy[i] * h / 1000f), 0, Math.max(0, h - rh[i])); }
            else switch (anchor[i]) {
                case 0: x = 4; y = 4 + cur[0]; cur[0] += rh[i] + 2; break;
                case 1: x = w - 4 - rw[i]; y = 4 + cur[1]; cur[1] += rh[i] + 2; break;
                case 2: x = 4; y = h - 4 - rh[i] - cur[2]; cur[2] += rh[i] + 2; break;
                case 3: x = w - 4 - rw[i]; y = h - 4 - rh[i] - cur[3]; cur[3] += rh[i] + 2; break;
                case 4: x = 4; y = h / 2 - rh[i] / 2; break;                 // left middle
                case 5: x = w - 4 - rw[i]; y = h / 2 - rh[i] / 2; break;      // right middle
                case 6: x = w - 4 - rw[i]; y = h - 30 - rh[i]; break;         // bottom right, above the hotbar line
                case 7: x = w / 2 - rw[i] / 2; y = h / 2 + 12; break;         // just under the crosshair
                default: x = w / 2 - rw[i] / 2; y = 20; break;                // top centre
            }
            rx[i] = x; ry[i] = y;
        }
    }

    private static int clamp(int v, int lo, int hi) { return v < lo ? lo : v > hi ? hi : v; }

    private static void draw(DrawContext ctx, MinecraftClient mc, TextRenderer tr, int screenH) {
        for (int i = 0; i < count; i++) {
            if (!vis[i] || ry[i] >= screenH) continue;
            Gfx.push(ctx, rx[i], ry[i], scalePct[i] / 100f);
            int a = alphaPct[i];
            switch (kind[i]) {
                case GRAPH: graph(ctx, tr, a); break;
                case COMPASS: compass(ctx, mc, tr, i, a); break;
                case KEYS: keystrokes(ctx, tr, a); break;
                case ARMOR: armor(ctx, mc, tr, a); break;
                case COOL: cooldown(ctx, mc, a); break;
                case HELD: held(ctx, mc, tr, i, a); break;
                default: text(ctx, tr, i, a); break;
            }
            Gfx.pop(ctx);
        }
    }

    // ------------------------------------------------------------------ pieces (local coordinates, 0,0 = top-left)
    private static void text(DrawContext ctx, TextRenderer tr, int i, int a) {
        if (bg[i]) ctx.fill(0, 0, ew[i], eh[i], Gfx.a(PANEL, a));
        int n = lineCount(i), col = Gfx.a(color[i], a);
        for (int j = 0; j < n; j++) ctx.drawText(tr, line(i, j), 2, 2 + j * 10, col, shadow[i]);
    }

    private static final String[] PTS = { "N", "NE", "E", "SE", "S", "SW", "W", "NW" };

    /** Heading strip: 1 px per degree, centre = where you look, a label every 45 degrees and a tick every 15. */
    private static void compass(DrawContext ctx, MinecraftClient mc, TextRenderer tr, int i, int a) {
        ctx.fill(0, 0, 92, 16, Gfx.a(PANEL, a));
        float hdg = ((mc.player.getYaw() + 180f) % 360f + 360f) % 360f;   // 0 = north, 90 = east
        int base = (int) Math.floor(hdg) - 44;
        for (int d = base; d <= base + 88; d++) {
            int deg = ((d % 360) + 360) % 360, x = 2 + (d - base);
            if (deg % 45 == 0) {
                String t = PTS[deg / 45]; int tw = tr.getWidth(t);
                if (x - tw / 2 >= 1 && x + tw / 2 <= 91) ctx.drawText(tr, t, x - tw / 2, 2, Gfx.a(deg % 90 == 0 ? WHITE : 0xFFB8C4E6, a), shadow[i]);
            } else if (deg % 15 == 0) ctx.fill(x, 10, x + 1, 13, Gfx.a(0xFF6E7BA8, a));
        }
        ctx.fill(45, 13, 47, 16, Gfx.a(0xFF6AA2FF, a));   // centre marker
    }

    private static void graph(DrawContext ctx, TextRenderer tr, int a) {
        ctx.fill(0, 0, 108, 26, Gfx.a(PANEL, a));
        long sum = 0; int worst = 1;
        for (int k = 0; k < 60; k++) { int t = Math.max(1, Stats.graph[k]); sum += t; if (t > worst) worst = t; }
        int avg = (int) (60 * 10000L / sum), min = 10000 / worst;   // fps, frame times are tenths of a ms
        ctx.drawText(tr, "avg " + avg, 66, 3, Gfx.a(0xFF5EF0D0, a), false);
        ctx.drawText(tr, "min " + min, 66, 14, Gfx.a(min >= 60 ? 0xFFF0C36A : 0xFFFF8A8A, a), false);
        for (int k = 0; k < 60; k++) {
            int tenths = Stats.graph[(Stats.graphPos + k) % 60];
            int bh = Math.min(22, tenths * 12 / 100);          // 1 ms = about 1.2 px
            if (bh < 1) bh = 1;
            int col = tenths <= 167 ? 0xFF5EF0D0 : tenths <= 333 ? 0xFFF0C36A : 0xFFFF8A8A;
            ctx.fill(2 + k, 24 - bh, 3 + k, 24, Gfx.a(col, a));
        }
    }

    public static void border(DrawContext ctx, int x, int y, int w, int h, int color) {
        ctx.fill(x, y, x + w, y + 1, color);
        ctx.fill(x, y + h - 1, x + w, y + h, color);
        ctx.fill(x, y + 1, x + 1, y + h - 1, color);
        ctx.fill(x + w - 1, y + 1, x + w, y + h - 1, color);
    }

    private static void key(DrawContext ctx, TextRenderer tr, int x, int y, int w, int h, String label, boolean down, int a) {
        ctx.fill(x, y, x + w, y + h, Gfx.a(down ? 0xCC3B7BF5 : PANEL, a));
        border(ctx, x, y, w, h, Gfx.a(down ? 0xFF6AA2FF : 0x662C4690, a));
        if (!label.isEmpty()) ctx.drawText(tr, label, x + (w - tr.getWidth(label)) / 2, y + (h - 8) / 2, Gfx.a(down ? 0xFF060B1C : WHITE, a), false);
    }

    private static void keystrokes(DrawContext ctx, TextRenderer tr, int a) {
        var o = MinecraftClient.getInstance().options;
        key(ctx, tr, 20, 0, 18, 18, "W", o.forwardKey.isPressed(), a);
        key(ctx, tr, 0, 20, 18, 18, "A", o.leftKey.isPressed(), a);
        key(ctx, tr, 20, 20, 18, 18, "S", o.backKey.isPressed(), a);
        key(ctx, tr, 40, 20, 18, 18, "D", o.rightKey.isPressed(), a);
        key(ctx, tr, 0, 40, 29, 18, "LMB", leftDown, a);
        key(ctx, tr, 29, 40, 29, 18, "RMB", rightDown, a);
        key(ctx, tr, 0, 60, 58, 10, "", o.jumpKey.isPressed(), a);
    }

    private static void armor(DrawContext ctx, MinecraftClient mc, TextRenderer tr, int a) {
        int y = 0;
        for (EquipmentSlot slot : ARMOR_SLOTS) {
            ItemStack s = mc.player.getEquippedStack(slot);
            if (!s.isEmpty()) {
                ctx.drawItem(s, 0, y);
                if (armorPct && s.isDamageable() && s.getMaxDamage() > 0) {
                    int pct = clamp((s.getMaxDamage() - s.getDamage()) * 100 / s.getMaxDamage(), 0, 100);
                    String t = PCT[pct]; if (t == null) t = PCT[pct] = pct + "%";
                    ctx.drawText(tr, t, 19, y + 4, Gfx.a(pct > 50 ? 0xFF5EF0D0 : pct > 20 ? 0xFFF0C36A : 0xFFFF8A8A, a), true);
                }
            } else if (editing) border(ctx, 0, y, 16, 16, Gfx.a(0x662C4690, a));
            y += 20;
        }
    }

    private static void held(DrawContext ctx, MinecraftClient mc, TextRenderer tr, int i, int a) {
        ItemStack s = mc.player.getMainHandStack();
        if (!s.isEmpty()) ctx.drawItem(s, 0, 1);
        ctx.drawText(tr, src[i].n == 0 ? mod[i].name : src[i].l[0], 20, 5, Gfx.a(WHITE, a), true);
    }

    private static void cooldown(DrawContext ctx, MinecraftClient mc, int a) {
        float p = Math.max(0f, Math.min(1f, mc.player.getAttackCooldownProgress(0f)));
        ctx.fill(0, 0, 50, 6, Gfx.a(PANEL, a));
        ctx.fill(1, 1, 1 + Math.round(48 * p), 5, Gfx.a(p >= 1f ? 0xFF5EF0D0 : 0xFF3B7BF5, a));
        border(ctx, 0, 0, 50, 6, Gfx.a(0xFF2C4690, a));
    }

    // Waypoints are projected onto the screen with plain maths (no world rendering, so no FPS cost).
    private static void waypoints(DrawContext ctx, MinecraftClient mc, TextRenderer tr, FrostConfig c) {
        String dim = Stats.dim;
        Vec3d eye = mc.player.getEyePos();
        double yaw = Math.toRadians(mc.player.getYaw()), pitch = Math.toRadians(mc.player.getPitch());
        double fx = -Math.sin(yaw) * Math.cos(pitch), fy = -Math.sin(pitch), fz = Math.cos(yaw) * Math.cos(pitch);
        double rxv = -Math.cos(yaw), rzv = -Math.sin(yaw);
        double ux = -rzv * fy, uy = rzv * fx - rxv * fz, uz = rxv * fy;
        int w = mc.getWindow().getScaledWidth(), h = mc.getWindow().getScaledHeight();
        double tanHalf = Math.tan(Math.toRadians(mc.options.getFov().getValue()) / 2.0), aspect = (double) w / h;
        int shown = 0;
        for (FrostConfig.Waypoint p : c.waypoints) {
            if (shown >= 24) break;
            if (!dim.equals(p.dim)) continue;
            double dx = p.x + 0.5 - eye.x, dy = p.y + 1.0 - eye.y, dz = p.z + 0.5 - eye.z;
            double depth = dx * fx + dy * fy + dz * fz;
            if (depth < 0.5) continue;
            double sx = w / 2.0 + ((dx * rxv + dz * rzv) / depth) / (tanHalf * aspect) * (w / 2.0);
            double sy = h / 2.0 - ((dx * ux + dy * uy + dz * uz) / depth) / tanHalf * (h / 2.0);
            if (sx < 8 || sx > w - 8 || sy < 8 || sy > h - 8) continue;
            int ix = (int) sx, iy = (int) sy;
            ctx.fill(ix - 3, iy - 3, ix + 3, iy + 3, p.color);
            border(ctx, ix - 4, iy - 4, 8, 8, WHITE);
            String label = p.name;
            if (wpDist) {
                int d = (int) Math.sqrt(dx * dx + dy * dy + dz * dz);
                if (p.label == null || p.lastDist != d) { p.label = p.name + " " + d + "m"; p.lastDist = d; }   // rebuilt only when the metre value changes
                label = p.label;
            }
            ctx.drawText(tr, label, ix - tr.getWidth(label) / 2, iy - 15, WHITE, true);
            shown++;
        }
    }
}

package frostclient.nametag.client;

import frostclient.nametag.FrostConfig;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.Component;
import org.lwjgl.glfw.GLFW;

/**
 * HUD editor: drag any element, scale it, change its opacity, reset the layout. Dragging is polled in render (no event
 * signatures to depend on); while dragging only an override position is updated, and the config is written once on drop.
 */
public final class FrostHudEditor extends Screen {
    private static final int PANEL = 0xFF0F1A38, PANEL2 = 0xFF14234A, LINE = 0xFF1F3166, LINE2 = 0xFF2C4690;
    private static final int TEXT = 0xFFF2F6FF, MUTED = 0xFFA9B8DD, ICE = 0xFF6AA2FF, ICE2 = 0xFF3B7BF5;
    private String selId = "";
    private boolean dragging, wasDown;
    private int offX, offY;
    private final String[] labels = { "Scale -", "Scale +", "Opacity -", "Opacity +", "Reset layout", "Done" };
    private int bx, by, bw;

    public FrostHudEditor() { super(Component.literal("Renzo HUD Editor")); }

    @Override public boolean isPauseScreen() { return false; }
    @Override public void extractBackground(GuiGraphicsExtractor ctx, int mouseX, int mouseY, float delta) { }

    @Override
    protected void init() {
        FrostHud.editing = true;
        bw = Math.max(48, Math.min(84, (width - 24) / labels.length - 4));
        int total = labels.length * (bw + 4) - 4;
        bx = (width - total) / 2; by = height - 24;
        for (int i = 0; i < labels.length; i++) {
            final int n = i;
            Button b = Button.builder(Component.empty(), btn -> act(n)).bounds(bx + i * (bw + 4), by, bw, 16).build();
            b.setAlpha(0f);
            addRenderableWidget(b);
        }
    }

    @Override
    public void removed() { FrostHud.editing = false; FrostHud.dragIdx = -1; }

    private void act(int n) {
        FrostConfig c = FrostConfig.get();
        switch (n) {
            case 0: if (!selId.isEmpty()) c.setScale(selId, c.scale(selId) - 10); break;
            case 1: if (!selId.isEmpty()) c.setScale(selId, c.scale(selId) + 10); break;
            case 2: if (!selId.isEmpty()) c.setOpacity(selId, c.opacity(selId) - 10); break;
            case 3: if (!selId.isEmpty()) c.setOpacity(selId, c.opacity(selId) + 10); break;
            case 4: c.resetLayout(); selId = ""; break;
            default: FrostConfig.save(); if (minecraft != null) minecraft.setScreen(new FrostMenuScreen()); return;
        }
        FrostConfig.save();
    }

    private int indexOf(String id) {
        for (int i = 0; i < FrostHud.count; i++) if (FrostHud.mod[i].id.equals(id)) return i;
        return -1;
    }

    private boolean overlaps(int i, int x, int y) {
        for (int j = 0; j < FrostHud.count; j++) {
            if (j == i || !FrostHud.vis[j]) continue;
            if (x < FrostHud.rx[j] + FrostHud.rw[j] && x + FrostHud.rw[i] > FrostHud.rx[j] && y < FrostHud.ry[j] + FrostHud.rh[j] && y + FrostHud.rh[i] > FrostHud.ry[j]) return true;
        }
        return false;
    }

    /** After a drop: push the element out of anything it overlaps (down, else up, else to the right). */
    private void resolve(int i) {
        int x = FrostHud.dragX, y = FrostHud.dragY;
        for (int guard = 0; guard < 12 && overlaps(i, x, y); guard++) {
            for (int j = 0; j < FrostHud.count; j++) {
                if (j == i || !FrostHud.vis[j]) continue;
                if (x < FrostHud.rx[j] + FrostHud.rw[j] && x + FrostHud.rw[i] > FrostHud.rx[j] && y < FrostHud.ry[j] + FrostHud.rh[j] && y + FrostHud.rh[i] > FrostHud.ry[j]) {
                    int down = FrostHud.ry[j] + FrostHud.rh[j] + 2, up = FrostHud.ry[j] - FrostHud.rh[i] - 2;
                    if (down + FrostHud.rh[i] <= height - 28) y = down;
                    else if (up >= 0) y = up;
                    else x = Math.min(width - FrostHud.rw[i], FrostHud.rx[j] + FrostHud.rw[j] + 2);
                    break;
                }
            }
        }
        FrostHud.dragX = Math.max(0, Math.min(width - FrostHud.rw[i], x)); FrostHud.dragY = Math.max(0, Math.min(height - FrostHud.rh[i], y));
    }

    @Override
    public void extractRenderState(GuiGraphicsExtractor ctx, int mx, int my, float delta) {
        Font tr = font;
        Minecraft mc = Minecraft.getInstance();
        ctx.fill(0, 0, width, height, 0x55000000);

        boolean down = GLFW.glfwGetMouseButton(mc.getWindow().handle(), GLFW.GLFW_MOUSE_BUTTON_LEFT) == GLFW.GLFW_PRESS;
        if (down && !wasDown && my < by - 4) {
            for (int i = FrostHud.count - 1; i >= 0; i--) {
                if (!FrostHud.vis[i]) continue;
                if (mx >= FrostHud.rx[i] && mx < FrostHud.rx[i] + FrostHud.rw[i] && my >= FrostHud.ry[i] && my < FrostHud.ry[i] + FrostHud.rh[i]) {
                    selId = FrostHud.mod[i].id; dragging = true; offX = mx - FrostHud.rx[i]; offY = my - FrostHud.ry[i];
                    FrostHud.dragIdx = i; FrostHud.dragX = FrostHud.rx[i]; FrostHud.dragY = FrostHud.ry[i];
                    break;
                }
            }
        }
        int di = FrostHud.dragIdx;
        if (dragging && di >= 0 && di < FrostHud.count) {
            if (down) {
                int nx = Math.max(0, Math.min(width - FrostHud.rw[di], mx - offX)), ny = Math.max(0, Math.min(height - FrostHud.rh[di], my - offY));
                if (nx < 6) nx = 0; if (ny < 6) ny = 0;                                                     // snap to edges
                if (Math.abs(nx + FrostHud.rw[di] / 2 - width / 2) < 6) nx = width / 2 - FrostHud.rw[di] / 2;   // snap to centre
                if (nx + FrostHud.rw[di] > width - 6) nx = width - FrostHud.rw[di];
                FrostHud.dragX = nx; FrostHud.dragY = ny;
            } else {
                resolve(di);
                FrostConfig.get().setPos(FrostHud.mod[di].id, FrostHud.dragX * 1000 / width, FrostHud.dragY * 1000 / height);
                FrostConfig.save();
                FrostHud.dragIdx = -1; dragging = false;
            }
        } else if (!down) { dragging = false; FrostHud.dragIdx = -1; }
        wasDown = down;

        for (int i = 0; i < FrostHud.count; i++) {
            if (!FrostHud.vis[i]) continue;
            int x = i == FrostHud.dragIdx ? FrostHud.dragX : FrostHud.rx[i], y = i == FrostHud.dragIdx ? FrostHud.dragY : FrostHud.ry[i];
            boolean sel = FrostHud.mod[i].id.equals(selId);
            FrostHud.border(ctx, x - 1, y - 1, FrostHud.rw[i] + 2, FrostHud.rh[i] + 2, sel ? ICE : LINE2);
            if (y > 10) ctx.text(tr, FrostHud.mod[i].name, x, y - 10, sel ? ICE : MUTED, false);
        }

        String info;
        if (FrostHud.count == 0) info = "Nothing to edit here: join a world and enable HUD modules in the menu.";
        else if (selId.isEmpty()) info = "Drag an element to move it. Click one to select it.";
        else {
            FrostConfig c = FrostConfig.get();
            info = selId + "   scale " + c.scale(selId) + "%   opacity " + c.opacity(selId) + "%";
        }
        ctx.text(tr, info, (width - tr.width(info)) / 2, by - 14, TEXT, true);
        for (int i = 0; i < labels.length; i++) {
            int x = bx + i * (bw + 4);
            boolean hv = mx >= x && mx < x + bw && my >= by && my < by + 16;
            ctx.fill(x, by, x + bw, by + 16, hv ? PANEL2 : PANEL);
            FrostHud.border(ctx, x, by, bw, 16, hv ? ICE2 : LINE);
            ctx.text(tr, labels[i], x + (bw - tr.width(labels[i])) / 2, by + 4, hv ? ICE : TEXT, false);
        }
        super.extractRenderState(ctx, mx, my, delta);
    }
}

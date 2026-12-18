package frostclient.nametag.client;

import com.mojang.brigadier.arguments.IntegerArgumentType;
import com.mojang.brigadier.arguments.StringArgumentType;
import frostclient.nametag.FrostConfig;
import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.command.v2.ClientCommandManager;
import net.fabricmc.fabric.api.client.command.v2.ClientCommandRegistrationCallback;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import net.fabricmc.fabric.api.client.keybinding.v1.KeyBindingHelper;
import net.fabricmc.fabric.api.client.rendering.v1.hud.HudElementRegistry;
import net.fabricmc.fabric.api.client.rendering.v1.hud.VanillaHudElements;
import net.fabricmc.fabric.api.event.player.AttackEntityCallback;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.screen.GameMenuScreen;
import net.minecraft.client.gui.screen.TitleScreen;
import net.minecraft.client.option.KeyBinding;
import net.minecraft.client.util.InputUtil;
import net.minecraft.text.Text;
import net.minecraft.util.ActionResult;
import net.minecraft.util.Identifier;
import org.lwjgl.glfw.GLFW;

public class FrostMenuMod implements ClientModInitializer {
    /** The Renzo ESC pause menu is finished but switched off for now; set to true to bring it back. */
    static final boolean PAUSE_MENU_ON = false;
    /** The Renzo main menu (title screen). */
    static final boolean TITLE_MENU_ON = true;

    private static final int[] COLORS = { 0xFF38BDF8, 0xFF7CFC9A, 0xFFFFD166, 0xFFFF6B6B, 0xFFC792EA, 0xFFFFA45C };
    private static KeyBinding openMenu, addWaypoint, openEditor, stopwatch, freelookKey;
    private static boolean sprintHeld, shiftDown;

    @Override
    public void onInitializeClient() {
        FrostConfig.load();
        openMenu = KeyBindingHelper.registerKeyBinding(KeyCompat.make("key.frost.menu", GLFW.GLFW_KEY_RIGHT_SHIFT));
        addWaypoint = KeyBindingHelper.registerKeyBinding(KeyCompat.make("key.frost.waypoint", GLFW.GLFW_KEY_B));
        openEditor = KeyBindingHelper.registerKeyBinding(KeyCompat.make("key.frost.editor", GLFW.GLFW_KEY_UNKNOWN));
        stopwatch = KeyBindingHelper.registerKeyBinding(KeyCompat.make("key.frost.stopwatch", GLFW.GLFW_KEY_UNKNOWN));
        freelookKey = KeyBindingHelper.registerKeyBinding(KeyCompat.make("key.frost.freelook", GLFW.GLFW_KEY_LEFT_ALT));
        Freelook.bind(freelookKey);

        ClientTickEvents.END_CLIENT_TICK.register(client -> {
            Stats.tick(client);
            FpsLog.tick(client);
            PresenceLog.tick(client);
            Freelook.tick(client);
            // ESC in a world: swap Minecraft's pause screen for the Renzo one (exact class match, so other screens are never touched)
            if (PAUSE_MENU_ON && client.world != null && client.currentScreen != null && client.currentScreen.getClass() == GameMenuScreen.class) client.setScreen(new RenzoPauseScreen());
            if (TITLE_MENU_ON && client.world == null && client.currentScreen != null && client.currentScreen.getClass() == TitleScreen.class) client.setScreen(new RenzoTitleScreen());
            RenzoPauseScreen.tickPending(client);
            sprint(client);
            // Right Shift also closes the menu (rising edge only, and never while typing in the search box)
            boolean shift = client.getWindow() != null && GLFW.glfwGetKey(client.getWindow().getHandle(), GLFW.GLFW_KEY_RIGHT_SHIFT) == GLFW.GLFW_PRESS;
            if (shift && !shiftDown && client.currentScreen instanceof FrostMenuScreen s && !s.searchFocused()) client.setScreen(null);
            shiftDown = shift;

            while (openMenu.wasPressed()) {
                if (client.currentScreen == null) client.setScreen(new FrostMenuScreen());
            }
            while (openEditor.wasPressed()) {
                if (client.currentScreen == null) client.setScreen(new FrostHudEditor());
            }
            while (stopwatch.wasPressed()) {
                if (client.currentScreen == null) { if (Stats.is("stopwatch")) toggleStopwatch(); else Stats.notify("Enable the Stopwatch module first"); }
            }
            while (addWaypoint.wasPressed()) {
                if (client.currentScreen == null && client.player != null && client.world != null) {
                    int n = FrostConfig.get().waypoints.size() + 1;
                    String name = add(client, "WP" + n);
                    client.player.sendMessage(Text.literal("Waypoint added: " + name), true);
                    Stats.notify("Waypoint added: " + name);
                }
            }
        });

        // Combo and hit counters: attacks you make on entities (client side only)
        AttackEntityCallback.EVENT.register((player, world, hand, entity, hitResult) -> {
            if (world.isClient()) Stats.onAttack();
            return ActionResult.PASS;
        });

        HudElementRegistry.addLast(Identifier.of("frostclient", "info"),
            (ctx, tickCounter) -> FrostHud.render(ctx, MinecraftClient.getInstance()));

        // Custom crosshair: replaces the vanilla one only while the Crosshair module is on
        HudElementRegistry.replaceElement(VanillaHudElements.CROSSHAIR, original -> (ctx, tickCounter) -> {
            if (!FrostCrosshair.draw(ctx, MinecraftClient.getInstance())) original.render(ctx, tickCounter);
        });

        ClientCommandRegistrationCallback.EVENT.register((dispatcher, registryAccess) -> {
            dispatcher.register(ClientCommandManager.literal("wp")
                .then(ClientCommandManager.literal("add")
                    .then(ClientCommandManager.argument("name", StringArgumentType.word()).executes(ctx -> {
                        MinecraftClient mc = MinecraftClient.getInstance();
                        if (mc.player == null || mc.world == null) return 0;
                        ctx.getSource().sendFeedback(Text.literal("Waypoint added: " + add(mc, StringArgumentType.getString(ctx, "name"))));
                        return 1;
                    })))
                .then(ClientCommandManager.literal("remove")
                    .then(ClientCommandManager.argument("name", StringArgumentType.word()).executes(ctx -> {
                        String name = StringArgumentType.getString(ctx, "name");
                        boolean gone = FrostConfig.get().waypoints.removeIf(w -> w.name.equalsIgnoreCase(name));
                        if (gone) FrostConfig.save();
                        ctx.getSource().sendFeedback(Text.literal(gone ? "Removed " + name : "No waypoint named " + name));
                        return gone ? 1 : 0;
                    })))
                .then(ClientCommandManager.literal("clear").executes(ctx -> {
                    FrostConfig.get().waypoints.clear(); FrostConfig.save();
                    ctx.getSource().sendFeedback(Text.literal("All waypoints removed"));
                    return 1;
                }))
                .then(ClientCommandManager.literal("list").executes(ctx -> {
                    var list = FrostConfig.get().waypoints;
                    if (list.isEmpty()) ctx.getSource().sendFeedback(Text.literal("No waypoints. Use /wp add <name> or press B."));
                    for (FrostConfig.Waypoint w : list) {
                        ctx.getSource().sendFeedback(Text.literal(w.name + "  " + w.x + " " + w.y + " " + w.z + "  (" + w.dim + ")"));
                    }
                    return list.size();
                })));

            dispatcher.register(ClientCommandManager.literal("sw")
                .then(ClientCommandManager.literal("start").executes(ctx -> { Stats.swStart(); ctx.getSource().sendFeedback(Text.literal("Stopwatch started")); return 1; }))
                .then(ClientCommandManager.literal("stop").executes(ctx -> { Stats.swStop(); ctx.getSource().sendFeedback(Text.literal("Stopwatch stopped")); return 1; }))
                .then(ClientCommandManager.literal("reset").executes(ctx -> { Stats.swReset(); ctx.getSource().sendFeedback(Text.literal("Stopwatch reset")); return 1; })));

            dispatcher.register(ClientCommandManager.literal("timer")
                .then(ClientCommandManager.literal("cancel").executes(ctx -> { Stats.timerCancel(); ctx.getSource().sendFeedback(Text.literal("Timer cancelled")); return 1; }))
                .then(ClientCommandManager.argument("seconds", IntegerArgumentType.integer(1, 86400)).executes(ctx -> {
                    Stats.timerSet(IntegerArgumentType.getInteger(ctx, "seconds"));
                    ctx.getSource().sendFeedback(Text.literal("Timer set for " + IntegerArgumentType.getInteger(ctx, "seconds") + " s (show it with the Timer module)"));
                    return 1;
                })));

            dispatcher.register(ClientCommandManager.literal("calc")
                .then(ClientCommandManager.argument("expression", StringArgumentType.greedyString()).executes(ctx -> {
                    String e = StringArgumentType.getString(ctx, "expression");
                    try {
                        double v = Calc.eval(e);
                        String r = v == Math.rint(v) && Math.abs(v) < 1e15 ? String.valueOf((long) v) : String.valueOf(v);
                        ctx.getSource().sendFeedback(Text.literal(e + " = " + r));
                        Stats.notify(e + " = " + r);
                        return 1;
                    } catch (RuntimeException ex) {
                        ctx.getSource().sendFeedback(Text.literal("Calc error: " + ex.getMessage()));
                        return 0;
                    }
                })));
        });
    }

    private static void toggleStopwatch() {
        // the stopwatch key starts it, or stops it when it is running
        if (Stats.swRunning()) Stats.swStop(); else Stats.swStart();
    }

    // Toggle Sprint: while on, holding forward keeps you sprinting. Released once when switched off.
    private static void sprint(MinecraftClient client) {
        if (client.player == null || client.options == null) return;
        if (Stats.is("sprint")) {
            client.options.sprintKey.setPressed(client.currentScreen == null && client.options.forwardKey.isPressed());
            sprintHeld = true;
        } else if (sprintHeld) {
            client.options.sprintKey.setPressed(false);
            sprintHeld = false;
        }
    }

    private static String add(MinecraftClient mc, String name) {
        FrostConfig c = FrostConfig.get();
        FrostConfig.Waypoint w = new FrostConfig.Waypoint();
        w.name = name;
        w.x = mc.player.getBlockX(); w.y = mc.player.getBlockY(); w.z = mc.player.getBlockZ();
        w.dim = mc.world.getRegistryKey().getValue().toString();
        w.color = COLORS[c.waypoints.size() % COLORS.length];
        c.waypoints.add(w);
        FrostConfig.save();
        return name;
    }
}

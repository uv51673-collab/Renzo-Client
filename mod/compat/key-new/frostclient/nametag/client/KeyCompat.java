package frostclient.nametag.client;

import net.minecraft.client.option.KeyBinding;
import net.minecraft.client.util.InputUtil;
import net.minecraft.util.Identifier;

/** Minecraft 1.21.9 and newer: key bindings belong to a KeyBinding.Category object. */
final class KeyCompat {
    private static KeyBinding.Category category;
    private KeyCompat() { }
    static KeyBinding make(String name, int key) {
        if (category == null) category = KeyBinding.Category.create(Identifier.of("frostclient", "menu"));
        return new KeyBinding(name, InputUtil.Type.KEYSYM, key, category);
    }
}

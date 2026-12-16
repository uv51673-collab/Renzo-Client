package frostclient.nametag.client;

import net.minecraft.client.option.KeyBinding;
import net.minecraft.client.util.InputUtil;

/** Minecraft 1.21.8 and older: the key binding category is a plain translation key (see lang/en_us.json). */
final class KeyCompat {
    private KeyCompat() { }
    static KeyBinding make(String name, int key) {
        return new KeyBinding(name, InputUtil.Type.KEYSYM, key, "key.category.frostclient.menu");
    }
}

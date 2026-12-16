package frostclient.nametag.client;

import com.mojang.blaze3d.platform.InputConstants;
import net.minecraft.client.KeyMapping;
import net.minecraft.resources.Identifier;

/** Key bindings belong to a KeyMapping.Category object. */
final class KeyCompat {
    private static KeyMapping.Category category;
    private KeyCompat() { }
    static KeyMapping make(String name, int key) {
        if (category == null) category = KeyMapping.Category.register(Identifier.fromNamespaceAndPath("frostclient", "menu"));
        return new KeyMapping(name, InputConstants.Type.KEYSYM, key, category);
    }
}

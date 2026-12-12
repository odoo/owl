import { use } from "@odoo/owl";
import { WindowManagerPlugin } from "./window/window_manager_plugin";
import { menuItemRegistry, systrayItemRegistry } from "./registries";

export class Taskbar {
    static template = "hibou.Taskbar";

    wm = use(WindowManagerPlugin);
    menuItems = menuItemRegistry.items;
    systrayItems = systrayItemRegistry.items;
}

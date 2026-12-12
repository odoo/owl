import { provide, useProps, t } from "@odoo/owl";
import { Taskbar } from "./taskbar";
import { WindowManager } from "./window/window_manager";
import { WindowManagerPlugin } from "./window/window_manager_plugin";

export class Hibou {
    static template = "hibou.Hibou";
    static components = { Taskbar, WindowManager };

    props = useProps({
        apps: t.array(),
    });

    setup() {
        provide([WindowManagerPlugin]);
    }
}

import { provide, use } from "@odoo/owl";
import { Taskbar } from "./taskbar";
import { ManagedWindow } from "./managed_window";
import { WindowManagerPlugin } from "./window_manager_plugin";

export class Hibou {
    static template = "hibou.Hibou";
    static components = { Taskbar, ManagedWindow };

    setup() {
        provide([WindowManagerPlugin]);
        this.wm = use(WindowManagerPlugin);
    }
}

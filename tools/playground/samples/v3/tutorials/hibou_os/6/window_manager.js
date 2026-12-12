import { use } from "@odoo/owl";
import { ManagedWindow } from "./managed_window";
import { WindowManagerPlugin } from "./window_manager_plugin";

export class WindowManager {
    static template = "hibou.WindowManager";
    static components = { ManagedWindow };

    wm = use(WindowManagerPlugin);
}

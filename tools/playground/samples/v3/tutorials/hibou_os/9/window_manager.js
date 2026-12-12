import { use } from "@odoo/owl";
import { Window } from "./window";
import { WindowManagerPlugin } from "./window_manager_plugin";

export class WindowManager {
    static template = "hibou.WindowManager";
    static components = { Window };

    wm = use(WindowManagerPlugin);
}

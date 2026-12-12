import { use } from "@odoo/owl";
import { WindowManagerPlugin } from "./window/window_manager_plugin";

export class WorkspaceSwitcher {
    static template = "hibou.WorkspaceSwitcher";

    wm = use(WindowManagerPlugin);
}

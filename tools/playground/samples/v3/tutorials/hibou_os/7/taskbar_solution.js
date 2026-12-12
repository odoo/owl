import { use, useProps, t } from "@odoo/owl";
import { WindowManagerPlugin } from "./window/window_manager_plugin";

export class Taskbar {
    static template = "hibou.Taskbar";

    props = useProps({
        apps: t.array(),
    });

    wm = use(WindowManagerPlugin);

    get systrayItems() {
        return this.props.apps.flatMap((app) => app.systrayItems || []);
    }
}

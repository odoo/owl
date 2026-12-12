import { provide, useProps, t, assertType } from "@odoo/owl";
import { Taskbar } from "./taskbar";
import { WindowManager } from "./window/window_manager";
import { WindowManagerPlugin } from "./window/window_manager_plugin";

const APP_SCHEMA = t.object({
    name: t.string(),
    icon: t.string(),
    window: t.component(),
    systrayItems: t.array(t.component()).optional(),
    plugins: t.array(t.component()).optional(),
});

export class Hibou {
    static template = "hibou.Hibou";
    static components = { Taskbar, WindowManager };

    props = useProps({
        apps: t.array(),
    });

    setup() {
        for (const app of this.props.apps) {
            assertType(app, APP_SCHEMA);
        }
        const appPlugins = this.props.apps.flatMap((app) => app.plugins || []);
        provide([WindowManagerPlugin, ...appPlugins]);
    }
}

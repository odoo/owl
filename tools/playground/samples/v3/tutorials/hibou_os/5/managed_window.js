import { useProps, t, use } from "@odoo/owl";
import { Window } from "./window";
import { WindowManagerPlugin } from "./window_manager_plugin";

export class ManagedWindow {
    static template = "hibou.ManagedWindow";
    static components = { Window };

    props = useProps({
        window: t.object(),
    });

    wm = use(WindowManagerPlugin);
}

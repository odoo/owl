import { useProps, t } from "@odoo/owl";

export class Window {
    static template = "hibou.Window";

    props = useProps({
        title: t.string(),
        onClose: t.function().optional(),
        x: t.number().optional(),
        y: t.number().optional(),
        zIndex: t.signal().optional(),
        component: t.function().optional(),
    });
}

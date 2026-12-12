import { useProps, t } from "@odoo/owl";

export class Window {
    static template = "hibou.Window";

    props = useProps({
        title: t.string(),
        onClose: t.function().optional(),
    });
}

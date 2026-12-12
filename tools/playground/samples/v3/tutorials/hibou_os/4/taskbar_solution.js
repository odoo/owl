import { useProps, t } from "@odoo/owl";
import { Clock } from "./clock";

export class Taskbar {
    static template = "hibou.Taskbar";
    static components = { Clock };

    props = useProps({
        onClockClick: t.function().optional(),
    });
}

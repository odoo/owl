import { useProps, t, effect } from "@odoo/owl";
import { useDragAndDrop } from "../utils/drag_and_drop";

export class Window {
    static template = "hibou.Window";

    props = useProps({
        title: t.string(),
        onClose: t.function().optional(),
        x: t.signal().optional(),
        y: t.signal().optional(),
        zIndex: t.signal().optional(),
        component: t.function().optional(),
        width: t.number().optional(),
        height: t.number().optional(),
    });

    dnd = useDragAndDrop(this.props.x, this.props.y);

    setup() {
        effect(() => {
            const el = this.dnd.root();
            const zIndex = this.props.zIndex;
            if (el && zIndex) {
                el.style.zIndex = zIndex();
            }
        });
        effect(() => {
            const el = this.dnd.root();
            if (el) {
                if (this.props.width) el.style.width = this.props.width + "px";
                if (this.props.height) el.style.height = this.props.height + "px";
            }
        });
    }
}

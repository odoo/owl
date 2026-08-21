import { Component, useProps, t, useEffect, onMounted } from "@odoo/owl";
import { useDragAndDrop } from "../utils/drag_and_drop";

export class Window extends Component {
    static template = "hibou.Window";

    props = useProps({
        title: t.string(),
        onClose: t.function().optional(),
        x: t.signal(t.number(), { settable: true }).optional(),
        y: t.signal(t.number(), { settable: true }).optional(),
        zIndex: t.signal().optional(),
        component: t.function().optional(),
        width: t.number().optional(),
        height: t.number().optional(),
    });

    dnd = useDragAndDrop(this.props.x, this.props.y);

    setup() {
        useEffect(() => {
            const el = this.dnd.root();
            const zIndex = this.props.zIndex;
            if (el && zIndex) {
                el.style.zIndex = zIndex();
            }
        });
        onMounted(() => {
            const el = this.dnd.root();
            if (el) {
                if (this.props.width) el.style.width = this.props.width + "px";
                if (this.props.height) el.style.height = this.props.height + "px";
            }
        });
    }
}

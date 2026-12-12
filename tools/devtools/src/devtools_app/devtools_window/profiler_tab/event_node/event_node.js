import { minimizeKey } from "../../../../utils";
import { StorePlugin } from "../../../store/store";
import { ComponentsPlugin } from "../../../store/components_plugin";
import { ProfilerPlugin } from "../../../store/profiler_plugin";

const { use, useProps, types: t } = owl;

export class EventNode {
  static template = "devtools.EventNode";
  static components = { EventNode };

  props = useProps({ event: t.function() });

  get event() {
    return this.props.event();
  }

  setup() {
    this.store = use(StorePlugin);
    this.components = use(ComponentsPlugin);
    this.profiler = use(ProfilerPlugin);
  }

  get eventPadding() {
    return this.event.depth * 0.8 + 0.3;
  }

  get nodeContextMenuItems() {
    return [
      {
        title: "Expand children",
        show: true,
        action: () => this.profiler.toggleEventAndChildren(this.event, true),
      },
      {
        title: "Fold all children",
        show: true,
        action: () => this.profiler.toggleEventAndChildren(this.event, false),
      },
      {
        title: "Fold direct children",
        show: true,
        action: () => this.store.foldDirectChildren(this.event),
      },
    ];
  }

  get componentContextMenuItems() {
    return [
      {
        title: "Copy component name",
        show: true,
        action: () => this.components.copyToClipboard(this.event.component),
      },
      {
        title: "Inspect source code",
        show: true,
        action: () => this.components.inspectComponent("source", this.event.path),
      },
      {
        title: "Store as global variable",
        show: this.event.path.length !== 1,
        action: () =>
          this.components.logObjectInConsole([
            ...this.event.path,
            { type: "item", value: "component" },
          ]),
      },
      {
        title: "Inspect in Elements tab",
        show: this.event.path.length !== 1,
        action: () => this.components.inspectComponent("DOM", this.event.path),
      },
      {
        title: "Force rerender",
        show: this.event.path.length !== 1,
        action: () => this.components.refreshComponent(this.event.path),
      },
      {
        title: "Store observed states as global variable",
        show: this.event.path.length !== 1,
        action: () =>
          this.components.logObjectInConsole([
            ...this.event.path,
            { type: "item", value: "subscriptions" },
          ]),
      },
      {
        title: "Inspect compiled template",
        show: this.event.path.length !== 1,
        action: () => this.components.inspectComponent("compiled template", this.event.path),
      },
      {
        title: "Log raw template",
        show: this.event.path.length !== 1,
        action: () => this.components.inspectComponent("raw template", this.event.path),
      },
      {
        title: "Store as global variable",
        show: this.event.path.length === 1,
        action: () => this.components.logObjectInConsole([...this.event.path]),
      },
    ];
  }

  openNodeMenu(ev) {
    if (this.event.children.length) {
      ev.preventDefault();
      this.store.openContextMenu(ev, this.nodeContextMenuItems);
    }
  }

  openComponentMenu(ev) {
    if (this.event.type === "destroy") {
      return;
    } else {
      ev.preventDefault();
      this.store.openContextMenu(ev, this.componentContextMenuItems);
    }
  }

  // Expand/fold the event node
  toggleDisplay() {
    this.event.toggled = !this.event.toggled;
  }

  // Formatting for displaying the key of the component
  get minimizedKey() {
    return minimizeKey(this.event.key);
  }

  get renderTime() {
    if (Number.isInteger(this.event.time)) {
      if (this.event.time === 0) {
        return "<1";
      } else {
        return this.event.time;
      }
    } else {
      if (this.event.time < 1.0) {
        return "<1";
      } else {
        return this.event.time.toFixed(1);
      }
    }
  }
}

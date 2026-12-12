import { minimizeKey } from "../../../../utils";
import { StorePlugin } from "../../../store/store";
import { ComponentsPlugin } from "../../../store/components_plugin";

const { use, useProps, types: t } = owl;

export class Event {
  static template = "devtools.Event";

  props = useProps({ event: t.function() });

  get event() {
    return this.props.event();
  }

  setup() {
    this.store = use(StorePlugin);
    this.components = use(ComponentsPlugin);
  }

  // Formatting for displaying the key of the component
  get minimizedKey() {
    return minimizeKey(this.event.key);
  }

  // Same for the origin component
  get originMinimizedKey() {
    return minimizeKey(this.event.origin.key);
  }

  get renderTime() {
    if (Number.isInteger(this.event.time)) {
      if (this.event.time === 0) {
        return "<1";
      } else {
        return this.event.time;
      }
    } else {
      if (this.event.time < 0.1) {
        return "<0.1";
      } else {
        return this.event.time.toFixed(1);
      }
    }
  }

  // Expand/fold the event
  toggleDisplay() {
    if (this.event.origin) {
      this.event.toggled = !this.event.toggled;
    }
  }

  get contextMenuItems() {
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

  openMenu(ev) {
    if (this.event.type === "destroy") {
      return;
    } else {
      ev.preventDefault();
      this.store.openContextMenu(ev, this.contextMenuItems);
    }
  }
}

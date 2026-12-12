import { StorePlugin } from "../../../../store/store";
import { ComponentsPlugin } from "../../../../store/components_plugin";

const { proxy, effect, signal, use, useProps, types: t } = owl;

export class ObjectTreeElement {
  static template = "devtools.ObjectTreeElement";
  static components = { ObjectTreeElement };

  props = useProps({
    object: t.function(),
    class: t.function().optional(),
    index: t.number().optional(),
  });

  get object() {
    return this.props.object();
  }

  setup() {
    this.state = proxy({
      editMode: false,
      menuTop: 0,
      menuLeft: 0,
    });
    this.inputRef = signal(null);
    this.store = use(StorePlugin);
    this.components = use(ComponentsPlugin);
    effect(() => {
      // Focus on the input when it is created
      if (this.state.editMode) {
        this.inputRef()?.select();
      }
    });
  }

  get pathAsString() {
    return JSON.stringify(this.object.path);
  }

  get keyChanges() {
    return this.object.keys?.includes("Symbol(Key changes)");
  }

  classFor(object) {
    // Prototype items will be dyed down to appear less important
    if (object.path.some((item) => item?.type === "prototype") && !object.keepLit) {
      return "attenuate";
    }
    // Same for subscription items which are not present in the keys while the keys will be bold
    if (object.objectType === "subscription" && object.depth > 0) {
      if (this.object.keys?.includes(object.name.toString())) {
        return "fw-bolder";
      }
      return "attenuate";
    }
  }

  get objectPadding() {
    return this.object.depth * 0.8 + 0.3;
  }

  get contextMenuItems() {
    return [
      {
        title: "Store as global variable",
        show: true,
        action: () => this.components.logObjectInConsole(this.object.path),
      },
      {
        title: "Inspect function source code",
        show: this.object.contentType === "function",
        action: () => this.components.inspectFunctionSource(this.object.path),
      },
      {
        title: "Observe variable",
        show: this.object.objectType !== "observed",
        action: () => this.components.observeVariable(this.object.path),
      },
      {
        title: "Unobserve variable",
        show: this.object.objectType === "observed",
        action: () => this.components.clearObservedVariable(this.props.index),
      },
      {
        title: "Inject breakpoint on component",
        show: this.object.contentType === "array" && this.object.objectType === "hook",
        action: () =>
          this.components.injectBreakpoint(
            this.object.name,
            this.components.activeComponent().path
          ),
      },
      {
        title: "Inject conditional breakpoint on component",
        show: this.object.contentType === "array" && this.object.objectType === "hook",
        action: () => {
          const condition = window.prompt("Enter the condition");
          if (condition) {
            this.components.injectBreakpoint(
              this.object.name,
              this.components.activeComponent().path,
              false,
              condition
            );
          }
        },
      },
      {
        title: "Inject breakpoint on instance",
        show:
          this.object.contentType === "array" &&
          this.object.objectType === "hook" &&
          !["mounted", "willStart"].includes(this.object.name),
        action: () =>
          this.components.injectBreakpoint(
            this.object.name,
            this.components.activeComponent().path,
            true
          ),
      },
    ];
  }

  openMenu(ev) {
    this.store.openContextMenu(ev, this.contextMenuItems);
  }

  setupEditMode() {
    if (
      !this.state.editMode &&
      !this.object.hasChildren &&
      !(this.object.objectType === "observed")
    ) {
      this.state.editMode = true;
    }
  }

  editObject(ev) {
    let value = ev.target.value;
    if (ev.keyCode === 13 && value !== "") {
      this.components.editObjectTreeElement(this.object.path, value, this.object.objectType);
      this.state.editMode = false;
    }
  }
}

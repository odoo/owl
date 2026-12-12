import { isElementInCenterViewport, minimizeKey, browserInstance } from "../../../../utils";
import { StorePlugin } from "../../../store/store";
import { ComponentsPlugin } from "../../../store/components_plugin";
import { HighlightText } from "./highlight_text/highlight_text";

const { signal, proxy, computed, effect, use, useProps, types: t } = owl;

export class TreeElement {
  static template = "devtools.TreeElement";
  static components = { TreeElement, HighlightText };

  props = useProps({ component: t.function() });

  get component() {
    return this.props.component();
  }

  setup() {
    this.state = proxy({
      searched: false,
    });
    this.store = use(StorePlugin);
    this.components = use(ComponentsPlugin);
    this.element = signal(null);
    const path = computed(() => JSON.stringify(this.component.path));
    // Scroll to the selected element when it changes
    effect(() => {
      const selected = this.component.selected;
      const el = this.element();
      if (selected && el) {
        if (this.components.activeSelector() || !isElementInCenterViewport(el)) {
          el.scrollIntoView({ block: "center", behavior: "smooth" });
        }
        this.components.selectedElement.set(el);
      }
    });
    // Effect to apply a short highlight effect to the component when it is rendered
    effect(() => {
      if (this.components.renderPaths.has(path())) {
        if (this.blockHighlight) {
          return;
        }
        const treeElement = this.element();
        if (treeElement) {
          this.blockHighlight = true;
          treeElement.classList.add("render-highlight");
          setTimeout(() => {
            treeElement.classList.add("highlight-fade");
            treeElement.classList.remove("render-highlight");
            setTimeout(() => {
              treeElement.classList.remove("highlight-fade");
              this.blockHighlight = false;
            }, 500);
          }, 50);
        }
      }
    });
    // Used to know when the component is in the search bar results
    effect(() => {
      const searchResults = this.components.searchResults();
      if (searchResults.includes(this.component.path)) {
        this.state.searched = true;
      } else {
        this.state.searched = false;
      }
    });
  }

  get componentPadding() {
    return this.component.depth * 0.8;
  }

  get minimizedKey() {
    return minimizeKey(this.component.key);
  }

  get contextMenuItems() {
    return [
      {
        title: "Expand children",
        show: true,
        action: () => this.components.toggleComponentAndChildren(this.component, true),
      },
      {
        title: "Fold all children",
        show: true,
        action: () => this.components.toggleComponentAndChildren(this.component, false),
      },
      {
        title: "Fold direct children",
        show: true,
        action: () => this.store.foldDirectChildren(this.component),
      },
      {
        title: "Copy component name",
        show: true,
        action: () => this.components.copyToClipboard(this.component.name),
      },
      {
        title: "Inspect source code",
        show: true,
        action: () => this.components.inspectComponent("source", this.component.path),
      },
      {
        title: "Store as global variable",
        show: this.component.path.length !== 1,
        action: () =>
          this.components.logObjectInConsole([
            ...this.component.path,
            { type: "item", value: "component" },
          ]),
      },
      {
        title: "Inspect in Elements tab",
        show: this.component.path.length !== 1,
        action: () => this.components.inspectComponent("DOM", this.component.path),
      },
      {
        title: "Force rerender",
        show: this.component.path.length !== 1,
        action: () => this.components.refreshComponent(this.component.path),
      },
      {
        title: "Store observed states as global variable",
        show: this.component.path.length !== 1,
        action: () =>
          this.components.logObjectInConsole([
            ...this.component.path,
            { type: "item", value: "subscriptions" },
          ]),
      },
      {
        title: "Inspect compiled template",
        show: this.component.path.length !== 1,
        action: () => this.components.inspectComponent("compiled template", this.component.path),
      },
      {
        title: "Log raw template",
        show: this.component.path.length !== 1,
        action: () => this.components.inspectComponent("raw template", this.component.path),
      },
      {
        title: "Store as global variable",
        show: this.component.path.length === 1,
        action: () => this.components.logObjectInConsole([...this.component.path]),
      },
      {
        title: "Don't fold component by default",
        show: this.store.componentsToggleBlacklist().has(this.component.name),
        action: () => this.toggleComponentToBlacklist(),
      },
      {
        title: "Fold component by default",
        show: !this.store.componentsToggleBlacklist().has(this.component.name),
        action: () => this.toggleComponentToBlacklist(),
      },
    ];
  }

  openMenu(ev) {
    this.store.openContextMenu(ev, this.contextMenuItems);
  }

  // Expand/fold the component node
  toggleDisplay() {
    this.component.toggled = !this.component.toggled;
  }

  // Used to select the component node
  toggleComponent() {
    if (this.store.toggleOnSelected()) {
      this.toggleDisplay();
    }
    if (!this.component.selected) {
      this.components.selectComponent(this.component.path);
    }
  }

  // Adds the component name to the components toggle blacklist if not already present
  // Else, remove it from the blacklist
  toggleComponentToBlacklist() {
    if (this.store.componentsToggleBlacklist().has(this.component.name)) {
      if (!this.component.toggled) {
        this.component.toggled = !this.component.toggled;
      }
      this.store.componentsToggleBlacklist().delete(this.component.name);
      browserInstance.storage.local.set({
        owlDevtoolsComponentsToggleBlacklist: Array.from(this.store.componentsToggleBlacklist()),
      });
    } else {
      if (this.component.toggled) {
        this.component.toggled = !this.component.toggled;
      }
      this.store.componentsToggleBlacklist().add(this.component.name);
      browserInstance.storage.local.set({
        owlDevtoolsComponentsToggleBlacklist: Array.from(this.store.componentsToggleBlacklist()),
      });
    }
  }
}

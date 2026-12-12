import { StorePlugin } from "../../store/store";

const { use, useProps, types: t } = owl;

export class Tab {
  static template = "devtools.Tab";

  props = useProps({ tabName: t.string });

  setup() {
    this.store = use(StorePlugin);
  }

  get active() {
    return this.props.tabName === this.store.page();
  }

  get name() {
    switch (this.props.tabName) {
      case "ComponentsTab":
        return "Components";
      case "ProfilerTab":
        return "Profiler";
    }
  }

  selectTab(ev) {
    this.store.switchTab(this.props.tabName);
  }
}

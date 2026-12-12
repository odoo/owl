import { StorePlugin } from "../../../store/store";

const { use } = owl;

export class EventSearchBar {
  static template = "devtools.EventSearchBar";

  setup() {
    this.store = use(StorePlugin);
  }

  // On keyup
  updateSearch(event) {
    if (!(event.keyCode === 13)) {
      const search = event.target.value;
      this.store.updateSearch(search);
    }
  }

  clearSearch() {
    this.store.updateSearch("");
  }
}

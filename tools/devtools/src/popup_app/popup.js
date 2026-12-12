import { templates } from "../../assets/templates.js";
import { getOwlStatus } from "../utils";
const { computed, Loading, mount, App } = owl;

class PopUpApp {
  static template = "popup.PopUpApp";
  static components = { Loading };

  status = computed(async () => {
    try {
      return await getOwlStatus();
    } catch {
      return -1;
    }
  });
}

for (const template in templates) {
  App.registerTemplate(template, templates[template]);
}
mount(PopUpApp, document.body, { dev: true });

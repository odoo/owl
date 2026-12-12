import type { Template } from "@odoo/owl-compiler";
import type { Provider } from "@odoo/owl-core";

export interface ComponentConstructor extends Provider {
  template?: string | Template;
  components?: { [componentName: string]: ComponentConstructor };
}

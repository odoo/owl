import type { Provider } from "@odoo/owl-core";

export interface ComponentConstructor extends Provider {
  template?: string;
  components?: { [componentName: string]: ComponentConstructor };
}

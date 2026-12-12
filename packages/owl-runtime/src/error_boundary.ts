import { signal } from "@odoo/owl-core";
import { onError } from "./hooks";
import { useProps } from "./props";
import { xml } from "./template_set";
import { types as t } from "./types";

// Keep template registration separate so bundlers can drop the unused class.
const template = xml`
  <t t-if="this.showFallback()">
    <t t-call-slot="fallback"/>
  </t>
  <t t-else="">
    <t t-call-slot="default"/>
  </t>
`;

export class ErrorBoundary {
  static template = template;
  props = useProps({ error: t.signal().optional(() => signal<any>(null)) });

  // The signal may already hold an error while the default slot is still
  // active. Only failures in the fallback should escape this boundary.
  private inFallback = false;

  showFallback() {
    this.inFallback = this.props.error() != null;
    return this.inFallback;
  }

  setup() {
    onError((error) => {
      if (this.inFallback) throw error;
      if (this.props.error() == null) this.props.error.set(error);
    });
  }
}

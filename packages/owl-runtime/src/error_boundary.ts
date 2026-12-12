import { signal } from "@odoo/owl-core";
import { onError } from "./hooks";
import { useProps } from "./props";
import { toggle } from "./rendering/content";
import { callSlot, defaultSlot } from "./rendering/template_helpers";
import type { ComponentNode } from "./component_node";
import { types as t } from "./types";

export class ErrorBoundary {
  static template(this: ErrorBoundary, ctx: any, node: ComponentNode) {
    return toggle(
      () => (this.showFallback() ? 1 : 0),
      [() => defaultSlot(ctx, node), () => callSlot(ctx, node, "fallback", null, null, null)]
    );
  }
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

import { LoadingRegion } from "./rendering/content";
import { callSlot, defaultSlot } from "./rendering/template_helpers";
import type { ComponentNode } from "./component_node";

/** Show the fallback slot while any binding in the default slot is waiting. */
export class Loading {
  static template(ctx: any, node: ComponentNode) {
    return new LoadingRegion(
      () => defaultSlot(ctx, node),
      () => callSlot(ctx, node, "fallback", null, null, null)
    );
  }
}

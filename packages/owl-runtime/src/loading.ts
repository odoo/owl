import { LoadingRegion } from "./rendering/content";
import { callSlot, defaultSlot } from "./rendering/template_helpers";
import { TemplateSet } from "./template_set";

/** Show the fallback slot while any binding in the default slot is waiting. */
export class Loading {
  static template = "owl.Loading";
}

TemplateSet.registerTemplate(
  Loading.template,
  () => (ctx, node) =>
    new LoadingRegion(
      () => defaultSlot(ctx, node),
      () => callSlot(ctx, node, "fallback", null, null, null)
    )
);

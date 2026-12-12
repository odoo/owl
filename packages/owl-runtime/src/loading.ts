import { LoadingRegion } from "./rendering/content";
import { defaultSlot, helpers } from "./rendering/template_helpers";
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
      () => helpers.callSlot(ctx, node, "fallback", null, null, null)
    )
);

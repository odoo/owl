import { types as coreTypes, type Type } from "@odoo/owl-core";
import type { ComponentConstructor } from "./component";

function componentType(): Type<ComponentConstructor> {
  return coreTypes.customValidator(
    coreTypes.any(),
    (value) => typeof value === "function" && !!value.prototype,
    "expected a component class"
  );
}

// Only the new namespace is mutated. Apps without schemas can drop it entirely.
export const types: typeof coreTypes & { component: typeof componentType } =
  /* @__PURE__ */ Object.assign({}, coreTypes, { component: componentType });

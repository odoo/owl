import { types as coreTypes, type Type } from "@odoo/owl-core";
import type { ComponentConstructor } from "./component";

function componentType(): Type<ComponentConstructor> {
  return coreTypes.customValidator(
    coreTypes.any(),
    (value) => typeof value === "function" && !!value.prototype,
    "expected a component class"
  );
}

export const types: typeof coreTypes & { component: () => Type<ComponentConstructor> } = {
  ...coreTypes,
  component: componentType,
};

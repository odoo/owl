// Private ABI shared by the runtime compiler and generated ES modules.
export * from "./rendering/template_helpers";
export { cloneTemplate, dynamicTemplate, elementFactory } from "./blockdom/template";
export { createElementHandler, createSyntheticHandler } from "./blockdom/events";
export { bind, bindContent, bindGroup, attribute, output } from "./rendering/bindings";
export { bindRef, insert } from "./rendering/content";
export {
  attrsSetter,
  attrsUpdater,
  createAttrUpdater,
  makePropSetter,
  setClass,
  setStyle,
  updateClass,
  updateStyle,
} from "./blockdom/attributes";
export { readAtom } from "@odoo/owl-core";

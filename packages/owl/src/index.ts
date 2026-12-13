import { TemplateSet } from "@odoo/owl-runtime";
import * as helpers from "@odoo/owl-runtime/internal";
import { compile, parseXML, type Template } from "@odoo/owl-compiler";

export * from "@odoo/owl-runtime";

TemplateSet.prototype._compileTemplate = function (
  name: string,
  template: string | Element,
  refs?: Record<string, Template>
) {
  const { dev, translateFn, translatableAttributes, customDirectives } = this;
  const render = compile(template, {
    name,
    dev,
    translateFn,
    translatableAttributes,
    customDirectives,
    hasReferences: !!refs,
  })(helpers, refs);
  return Object.assign(render, { isTemplate: true });
};

(TemplateSet.prototype as any)._parseXML = parseXML;

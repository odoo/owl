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
  const factory = compile(template, {
    name,
    dev,
    translateFn,
    translatableAttributes,
    customDirectives,
    hasReferences: !!refs,
  });
  return Object.assign(factory(helpers, refs), { isTemplate: true, nodeFree: factory.nodeFree });
};

(TemplateSet.prototype as any)._parseXML = parseXML;

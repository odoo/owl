import { OwlError } from "@odoo/owl-core";
import type { CustomDirectives, Template } from "@odoo/owl-compiler";

type RawTemplate = string | Element | Template;
type References = Record<string, Template>;

export interface TemplateSetConfig {
  dev?: boolean;
  translatableAttributes?: string[];
  translateFn?: (s: string, translationCtx: string) => string;
  templates?: string | Document | Record<string, string | Template>;
  getTemplate?: (s: string) => RawTemplate | void;
  customDirectives?: CustomDirectives;
  globalValues?: object;
}

export class TemplateSet {
  static registerTemplate(name: string, fn: Template) {
    globalTemplates[name] = fn;
  }
  dev: boolean;
  rawTemplates: typeof globalTemplates = Object.create(globalTemplates);
  templates: Record<string, Template> = Object.create(null);
  getRawTemplate?: (s: string) => RawTemplate | void;
  translateFn?: (s: string, translationCtx: string) => string;
  translatableAttributes?: string[];
  customDirectives: CustomDirectives;
  globalValues: object;

  constructor(config: TemplateSetConfig = {}) {
    this.dev = config.dev || false;
    this.translateFn = config.translateFn;
    this.translatableAttributes = config.translatableAttributes;
    if (config.templates) {
      if (config.templates instanceof Document || typeof config.templates === "string") {
        this.addTemplates(config.templates);
      } else {
        for (const name in config.templates) {
          this.addTemplate(name, config.templates[name]);
        }
      }
    }
    this.getRawTemplate = config.getTemplate;
    this.customDirectives = config.customDirectives || {};
    this.globalValues = config.globalValues || {};
  }

  addTemplate(name: string, template: RawTemplate) {
    if (name in this.rawTemplates) {
      // this check can be expensive, just silently ignore double definitions outside dev mode
      if (!this.dev) {
        return;
      }
      const rawTemplate = this.rawTemplates[name];
      if (areTemplatesEqual(rawTemplate, template)) {
        return;
      }
      throw new OwlError(`Template ${name} already defined with different content`);
    }
    this.rawTemplates[name] = template;
  }

  addTemplates(xml: string | Document) {
    if (!xml) {
      // empty string
      return;
    }
    xml = xml instanceof Document ? xml : this._parseXML(xml);
    for (const template of xml.querySelectorAll("[t-name]")) {
      const name = template.getAttribute("t-name")!;
      this.addTemplate(name, template);
    }
  }

  getTemplate(name: string | Template, componentName?: string): Template {
    if (typeof name === "function") return name;
    if (this.templates[name]) return this.templates[name];
    const raw = this.getRawTemplate?.(name) || this.rawTemplates[name];
    if (raw === undefined) {
      const extraInfo = componentName ? ` (for component "${componentName}")` : "";
      throw new OwlError(`Missing template: "${name}"${extraInfo}`);
    }
    return (this.templates[name] =
      typeof raw === "function" ? raw : this._compileTemplate(name, raw));
  }

  _compileTemplate(name: string, template: string | Element, refs?: References): Template {
    throw new OwlError(`Unable to compile a template. Please use owl full build instead`);
  }

  private _parseXML(xml: string): Document {
    throw new OwlError(
      `Unable to parse XML templates. Please use owl full build instead, or pass a Document instance.`
    );
  }
}

// -----------------------------------------------------------------------------
//  xml tag helper
// -----------------------------------------------------------------------------
export const globalTemplates: Record<string, RawTemplate> = Object.create(null);

// Inline templates are ordinary render functions. Compilation depends on the
// app's translations and custom directives, so share it only within one app.
const forApp = Symbol("compile inline template");

export function resolveInline(template: Template, app: TemplateSet): Template {
  const resolve = (template as { [forApp]?: (app: TemplateSet) => Template })[forApp];
  return resolve ? resolve(app) : template;
}

export function xml(
  strings: Parameters<typeof String.raw>[0],
  ...values: any[]
): Template & { isTemplate: true } {
  let refs: References | undefined;
  for (let i = 0; i < values.length; i++) {
    if (typeof values[i] === "function") {
      // Keep interpolated t-call targets local to this template.
      const key = `__inline__${i}`;
      (refs ??= Object.create(null))[key] = values[i];
      values[i] = key;
    }
  }
  const source = String.raw(strings, ...values);
  let compiled: WeakMap<TemplateSet, Template> | undefined;
  function resolve(app: TemplateSet): Template {
    let render = compiled?.get(app);
    if (!render) {
      render = app._compileTemplate("", source, refs);
      (compiled ??= new WeakMap()).set(app, render);
    }
    return render;
  }
  function template(this: any, ctx: any, node: any) {
    return resolve(node.app).call(this, ctx, node);
  }
  template[forApp] = resolve;
  template.isTemplate = true as const;
  return template;
}

function areTemplatesEqual(t1: any, t2: any): boolean {
  if (t1 === t2) {
    return true;
  }
  if (typeof t1 === "function" || typeof t2 === "function") {
    return false;
  }
  const s1 = t1 instanceof Element ? t1.outerHTML : String(t1);
  const s2 = t2 instanceof Element ? t2.outerHTML : String(t2);
  return s1 === s2;
}

import { OwlError } from "@odoo/owl-core";
import { CodeGenerator, Config } from "./code_generator";
import { parse } from "./parser";

export type CustomDirectives = Record<
  string,
  (node: Element, value: string, modifier: string[]) => void
>;

export type Template = {
  (context: any, node: any): any;
  isTemplate?: boolean;
  nodeFree?: boolean;
};
type TemplateFactory = (helpers: object, refs?: Record<string, Template>) => Template;

interface CompileOptions extends Config {
  name?: string;
  customDirectives?: CustomDirectives;
  hasReferences?: boolean;
}

function generate(template: string | Element, options: CompileOptions, module = false) {
  const generator = new CodeGenerator(parse(template, options.customDirectives), options);
  return {
    code: generator.generateCode(module),
    helpers: generator.helpers,
    nodeFree: !generator.needsNode,
  };
}

/** Link dynamic XML against the full build's helper namespace. */
export function compile(template: string | Element, options: CompileOptions = {}) {
  const { code, helpers, nodeFree } = generate(template, options);
  const body = `  const { ${[...helpers].join(", ")} } = helpers;\n  ${code}`;
  try {
    const factory = new Function("helpers", "refs", body) as TemplateFactory;
    return Object.assign(factory, { nodeFree });
  } catch (originalError: any) {
    const nameStr = options.name ? `template "${options.name}"` : "anonymous template";
    const err = new OwlError(
      `Failed to compile ${nameStr}: ${originalError.message}\n\ngenerated code:\nfunction(helpers, refs) {\n${body}\n}`
    );
    err.cause = originalError;
    throw err;
  }
}

/** Emit ordinary templates. Only the dynamic XML path needs a Function constructor. */
export function compileModule(
  templates: Record<string, string | Element>,
  options: Config & { customDirectives?: CustomDirectives; global?: boolean } = {}
): string {
  const imports = new Set<string>();
  const definitions: string[] = [];
  const entries: string[] = [];
  for (const [name, source] of Object.entries(templates)) {
    const { code, helpers } = generate(source, { ...options, name }, true);
    for (const helper of helpers) imports.add(helper);
    // Each template owns its hoisted blocks and readers. A named import can
    // drop every other template, even when they came from the same XML file.
    const id = `t${entries.length}`;
    definitions.push(`const ${id} = /* @__PURE__ */ (() => {\n  ${code}\n})();`);
    if (name !== "templates" && /^[a-zA-Z_$][\w$]*$/.test(name)) {
      definitions.push(`export { ${id} as ${name} };`);
    }
    entries.push(`  [${JSON.stringify(name)}]: ${id}`);
  }
  const names = [...imports].sort().join(", ");
  const header = options.global
    ? `const { ${names} } = owl.__templates;`
    : `import { ${names} } from "@odoo/owl-runtime/internal";`;
  return `${header}\n${definitions.join("\n")}\nexport const templates = {\n${entries.join(",\n")}\n};\n`;
}

export { parseXML } from "./parse_xml";

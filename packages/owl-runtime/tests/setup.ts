// Wire compile + parseXML into TemplateSet for tests that use xml templates.
// Import from the specific module to avoid triggering runtime/index side
// effects (which would overwrite config.mainEventHandler and break blockdom
// tests that rely on the default).
import { compile, parseXML } from "@odoo/owl-compiler";
import { TemplateSet } from "../src/template_set";

import * as helpers from "../src/internal";

TemplateSet.prototype._compileTemplate = function (name, template, refs) {
  return compile(template, { ...this, name, hasReferences: !!refs })(helpers, refs);
};
(TemplateSet.prototype as any)._parseXML = parseXML;

const consoleOutput: string[] = [];
(globalThis as any).__owl_console_output = consoleOutput;

for (const method of ["warn", "info", "log", "error"] as const) {
  console[method] = (...args: any[]) => {
    consoleOutput.push(`${method}:${args[0]}`);
  };
}

afterEach(() => {
  const remaining = consoleOutput.splice(0);
  if (remaining.length > 0) {
    throw new Error(`Unexpected console output:\n${remaining.join("\n")}`);
  }
});

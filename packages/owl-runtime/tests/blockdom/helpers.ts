import { parseXML } from "@odoo/owl-compiler";
import { compileBlock } from "@odoo/owl-compiler/src/block";
import * as helpers from "../../src/internal";

// Block-level tests use the compiler's marker format as a fixture shorthand.
export function createBlock(xml: string): ReturnType<typeof helpers.createBlock> {
  const root = parseXML(xml).documentElement;
  const imports = new Set<string>();
  const code = compileBlock(root, imports);
  return new Function("helpers", `const { ${[...imports]} } = helpers; return ${code}`)(helpers);
}

let lastFixture: any = null;

export function makeTestFixture() {
  let fixture = document.createElement("div");
  document.body.appendChild(fixture);
  if (lastFixture) {
    lastFixture.remove();
  }
  lastFixture = fixture;
  return fixture;
}

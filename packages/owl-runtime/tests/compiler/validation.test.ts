import { compile } from "@odoo/owl-compiler";
import { TemplateSet } from "../../src/template_set";
import { getConsoleOutput, renderToString, snapshotTemplate, TestContext } from "../helpers";

// -----------------------------------------------------------------------------
// basic validation
// -----------------------------------------------------------------------------

describe("basic validation", () => {
  test("error if no template with given name", () => {
    const context = new TemplateSet();
    expect(() => context.getTemplate("invalidname")).toThrow("Missing template");
  });

  test("cannot add a different template with the same name in dev mode", () => {
    const context = new TemplateSet({ dev: true });
    context.addTemplate("test", `<t/>`);
    // Same template with the same name is fine
    expect(() => context.addTemplate("test", "<t/>")).not.toThrow();
    // Different template with the same name crashes
    expect(() => context.addTemplate("test", "<div/>")).toThrow("already defined");
  });

  test("adding different template with same name outside dev mode silently ignores it", () => {
    const context = new TemplateSet({ dev: false });
    context.addTemplate("test", `<t/>`);
    expect(() => context.addTemplate("test", "<div/>")).not.toThrow();
    expect(context.rawTemplates.test).toBe("<t/>");
  });

  test("can add a template as a precompiled function in dev mode", () => {
    const context = new TemplateSet({ dev: true });
    const fn = compile(`<t/>`);
    context.addTemplate("test", fn);
    // Re-adding the same function reference is a no-op
    expect(() => context.addTemplate("test", fn)).not.toThrow();
    // Same source code (different function instance) is fine too
    expect(() => context.addTemplate("test", compile(`<t/>`))).not.toThrow();
    // A function with different generated code throws
    expect(() => context.addTemplate("test", compile(`<div/>`))).toThrow("already defined");
    // Mixing a function and a string also throws
    expect(() => context.addTemplate("test", `<div/>`)).toThrow("already defined");
  });

  test("invalid xml", () => {
    const template = "<div>";
    expect(() => snapshotTemplate(template)).toThrow("Invalid XML in template");
  });

  test("missing template in template set", () => {
    const context = new TestContext();
    const template = `<t t-call="othertemplate" />`;

    context.addTemplate("template", template);
    expect(() => context.renderToString("template")).toThrow("Missing");
  });

  test("error when unknown directive", () => {
    const template = `<div t-best-beer="rochefort 10">test</div>`;
    expect(() => renderToString(template)).toThrow("Unknown QWeb directive: 't-best-beer'");
  });

  test("directives with no effect are ignored, with a warning", () => {
    const context = new TestContext();
    context.addTemplate("sub", `<span>sub</span>`);
    context.addTemplate(
      "main",
      `<div>
        <t t-att-class="'a'" t-on-click="this.onClick">a</t>
        <t t-call="sub" t-key="1"/>
        <t t-best-beer="2">b</t>
        <t t-set="x" t-value="1" t-out="'c'"/>
        <t t-out="'d'" t-ref="this.ref"/>
      </div>`
    );
    expect(context.renderToString("main")).toBe("<div>a<span>sub</span>bcd</div>");
    expect(getConsoleOutput()).toEqual([
      `warn:Directive 't-att-class' is not supported on <t> nodes: it is ignored (template "main")`,
      `warn:Directive 't-on-click' is not supported on <t> nodes: it is ignored (template "main")`,
      `warn:Directive 't-key' cannot be used with 't-call': it is ignored (template "main")`,
      `warn:Unknown QWeb directive: 't-best-beer': it is ignored (template "main")`,
      `warn:Directive 't-set' cannot be used with 't-out': it is ignored (template "main")`,
      `warn:Directive 't-ref' is not supported on <t> nodes: it is ignored (template "main")`,
    ]);
  });

  test("compilation error", () => {
    const template = `<div t-att-class="a b">test</div>`;
    expect(() => renderToString(template))
      .toThrow(`Failed to compile anonymous template: Unexpected identifier 'ctx'

generated code:
function(app, bdom, helpers) {
  let { text, createBlock, list, multi, html, toggler } = bdom;
  
  let block1 = createBlock(\`<div block-attribute-0="class">test</div>\`);
  
  return function template(ctx, node, key = "") {
    let attr1 = ctx['a']ctx['b'];
    return block1([attr1]);
  }
}`);
  });
});

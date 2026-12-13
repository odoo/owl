import { compile, compileModule } from "@odoo/owl-compiler";
import { App, globalTemplates, signal, use, xml } from "../../src";
import * as helpers from "../../src/internal";
import { makeTestFixture, nextTick } from "../helpers";

test("the compiler imports only the helpers used by each module", () => {
  const code = compileModule({ Button: '<button t-on-click="() => this.click()"/>' });
  expect(code.split("\n")[0]).toBe(
    'import { createElementHandler, elementFactory } from "@odoo/owl-runtime/internal";'
  );
  expect(code).not.toContain("createSyntheticHandler");
  const delegated = compileModule({
    Button: '<button t-on-click.synthetic.capture.passive="this.click"/>',
  });
  expect(delegated).toContain('createSyntheticHandler("click", true, true)');
  expect(delegated).not.toContain("createElementHandler");
  expect(code).not.toContain("block-handler-");
  expect(code).not.toContain("new Function");
  const text = compileModule({ Title: "Title" });
  expect(text.split("\n")[0]).toBe('import { text } from "@odoo/owl-runtime/internal";');
});

test("inline and precompiled templates agree on which bindings need the host node", () => {
  for (const [source, nodeFree] of [
    ["<i/>", true],
    ['<li t-out="this.label()"/>', true],
    ['<button t-on-click="this.save"/>', false],
    ['<input t-model="this.value"/>', false],
    ['<li t-out="index"/>', false],
    ['<li t-out="__globals__.label"/>', false],
    ['<t t-call="other"/>', false],
    ['<t t-call-slot="default"/>', false],
    ["<Child/>", false],
    ['<t t-if="this.show()"><Child/></t>', false],
  ] as const) {
    expect(compile(source).nodeFree, source).toBe(nodeFree);
    expect(compileModule({ Item: source }).includes(".nodeFree = true"), source).toBe(nodeFree);
  }
});

test("a sole output fills the block root while nested outputs keep their clone paths", () => {
  const single = compileModule({ Label: '<li t-out="this.label()"/>' });
  expect(single).toContain('elementFactory("li")');
  expect(single).not.toContain("cloneTemplate");
  expect(single).toContain("bindContent(");
  expect(single).not.toContain(".firstChild");
  const nested = compileModule({ Row: '<li><b t-out="this.id"/><i t-out="this.name"/></li>' });
  expect(nested).toContain("bindGroup(");
  expect(nested).not.toContain("bindContent");
});

test("a component binding can take its instance directly without exposing its fields as locals", async () => {
  const code = compileModule({
    Label: '<li t-out="this.label()"/>',
  });
  expect(code).toContain("(self) => (self.label())");
  expect(code).toContain("bindContent(el1, self, binding1)");
  expect(code).not.toContain("__owl__");
  const action = compileModule({ Button: '<button t-on-click="this.save"/>' });
  expect(action).toContain("[hdlr_fn1, self, node]");
  expect(action).not.toContain("__owl__");
  class Root {
    static template = xml`<p><i t-out="this.label()"/><i t-out="label"/>
      <i t-out="this.label() + (suffix || '!')"/></p>`;
    label = signal("a");
    suffix = "private";
  }
  const app = new App();
  const fixture = makeTestFixture();
  const root = await app.createRoot(Root).mount(fixture);
  expect(fixture.innerHTML).toBe("<p><i>a</i><i></i><i>a!</i></p>");
  root.label.set("b");
  await nextTick();
  expect(fixture.innerHTML).toBe("<p><i>b</i><i></i><i>b!</i></p>");
  app.destroy();
});

test("self-contained rows read atoms and other rows retain the template context", () => {
  const compileRow = (body: string, key = "r.id") =>
    compileModule({ List: `<t t-foreach="this.items" t-as="r" t-key="${key}">${body}</t>` });
  const direct = compileRow('<Item label="() => r.label"/>');
  expect(direct).toContain("(ctx1, index, value, last) => (ctx1.id)");
  expect(direct).toContain("label: ()=>readAtom(ctx1).label");
  expect(direct).not.toContain("ctx1['r']");
  const inline = compileRow('<li t-att-title="r.label"><b t-out="r.id"/><i t-out="r_index"/></li>');
  expect(inline).toContain("readAtom(ctx1).label");
  expect(inline).toContain("readAtom(ctx1.index)");
  expect(compileRow('<li t-out="r"/>', "r_index")).toContain("=> (index), 15,");
  expect(compileRow('<li t-out="r"/>', "this.key(r)")).not.toContain("readAtom");
  for (const body of [
    '<li t-out="r.label + suffix"/>',
    '<li t-out="r()"/>',
    '<li t-on-click="this.click" t-out="r"/>',
    '<t t-call="other"/>',
    '<Item><t t-out="r"/></Item>',
    '<li><t t-set="r" t-value="1"/><t t-out="r"/></li>',
  ]) {
    expect(compileRow(body)).not.toContain("readAtom");
  }
});

test("keyed rows use ordinary component calls and keep direct row readers", () => {
  const compileRow = (body: string) =>
    compileModule({ List: `<t t-foreach="this.items" t-as="item" t-key="item.id">${body}</t>` });
  const direct = compileRow('<Item label="() => item.label"><i t-out="item_index"/></Item>');
  expect(direct).toContain('component(this, node, "Item",');
  const simple = compileRow('<Item label="() => item.label"/>');
  expect(simple).toContain('component(this, node, "Item",');
  expect(simple).toContain("readAtom(");
  for (const body of [
    '<Item t-if="item.visible"/>',
    '<t t-component="item.View"/>',
    "<Item.label/>",
    '<Item t-on-click="this.select"/>',
    "<Item/><i/>",
    "<div><Item/></div>",
  ]) {
    expect(compileRow(body)).not.toContain("componentRows");
  }
});

test("literal text containing __globals__ keeps its clone factory outside the render function", () => {
  const code = compileModule({ Label: "<p>__globals__</p>" });
  expect(code).toContain('cloneTemplate(["p",null,["__globals__"]])');
  expect(code).not.toContain("node.app.globalValues");
});

test("inline templates compile once per app and keep interpolated calls local", async () => {
  const names = Object.keys(globalTemplates);
  const child = xml`<i t-out="__globals__.label"/>`;
  class Root {
    static template = xml`<div t-custom-stamp="">Hi<t t-call="${child}"/></div>`;
  }
  expect(Object.keys(globalTemplates)).toEqual(names);
  for (const label of ["A", "B"]) {
    const stamp = vi.fn((el: Element) => el.setAttribute("id", label));
    const app = new App({
      globalValues: { label },
      translateFn: (s) => label + s,
      customDirectives: { stamp },
    });
    try {
      const fixture = makeTestFixture();
      await app.createRoot(Root).mount(fixture);
      await app.createRoot(Root).mount(fixture);
      expect(fixture.innerHTML).toBe(
        `<div id="${label}">${label}Hi<i>${label}</i></div>`.repeat(2)
      );
      expect(stamp).toHaveBeenCalledTimes(1);
      expect(Object.keys(app.rawTemplates)).toEqual([]);
    } finally {
      app.destroy();
    }
  }
  expect(Object.keys(globalTemplates)).toEqual(names);
});

test("one module shares functions across apps while resolving globals, calls and views locally", async () => {
  const source = compileModule(
    {
      Main: `<section><Model.scoped index="2"/><t t-call="local"/></section>`,
      Badge: `<button t-on-click="() => __globals__.clicked()"><t t-out="this.n() + index"/></button>`,
      "label.text": `<b t-out="__globals__.label"/>`,
      'strange."name': `<p>quoted</p>`,
    },
    { global: true }
  );
  vi.stubGlobal("owl", { __templates: helpers });
  try {
    const { Main, Badge, templates } = await import(
      /* @vite-ignore */ "data:text/javascript," + encodeURIComponent(source)
    );
    expect(Main).toBe(templates.Main);
    expect(typeof templates['strange."name']).toBe("function");
    class Model {
      static scoped = Badge;
      n = signal(0);
    }
    class Root {
      static components = { Model };
      static template = Main;
      model = use(Model);
    }
    for (const label of ["one", "two"]) {
      const clicked = vi.fn();
      const app = new App({
        providers: [Model],
        templates: { local: templates["label.text"] },
        globalValues: { label, clicked },
      });
      try {
        const fixture = makeTestFixture();
        const root = await app.createRoot(Root).mount(fixture);
        expect(fixture.innerHTML).toBe(`<section><button>2</button><b>${label}</b></section>`);
        root.model.n.set(4);
        await nextTick();
        expect(fixture.querySelector("button")!.textContent).toBe("6");
        fixture.querySelector("button")!.click();
        expect(clicked).toHaveBeenCalledTimes(1);
      } finally {
        app.destroy();
      }
    }
  } finally {
    vi.unstubAllGlobals();
  }
});

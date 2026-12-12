import {
  renderToString,
  renderToBdom,
  snapshotEverything,
  TestContext,
  makeTestFixture,
  getConsoleOutput,
  nextTick,
} from "../helpers";
import { signal } from "../../src";
import { mount } from "../../src/blockdom";
import { createBlock } from "../../src/blockdom/index";
import { markup } from "../../src/utils";

snapshotEverything();

// -----------------------------------------------------------------------------
// t-out
// -----------------------------------------------------------------------------

describe("t-out", () => {
  let fixture: HTMLElement;

  beforeEach(() => {
    fixture = makeTestFixture();
  });

  test("literal", () => {
    const template = `<span><t t-out="'ok'"/></span>`;
    expect(renderToString(template)).toBe("<span>ok</span>");
  });

  test("number literal", () => {
    const template = `<span><t t-out="1"/></span>`;
    expect(renderToString(template)).toBe("<span>1</span>");
  });

  test("literal, no outside html element", () => {
    const template = `<t t-out="'ok'"/>`;
    expect(renderToString(template)).toBe("ok");
  });

  test("variable", () => {
    const template = `<span><t t-out="var"/></span>`;
    expect(renderToString(template, { var: "ok" })).toBe("<span>ok</span>");
  });

  test("with a String class", () => {
    const template = `<span><t t-out="var"/></span>`;
    expect(renderToString(template, { var: new String("ok") })).toBe("<span>ok</span>");
  });

  test("t-out with the 0 number", () => {
    const template = `<t t-out="var"/>`;
    expect(renderToString(template, { var: 0 })).toBe("0");
  });

  test("t-out with the 0 number, in a p", () => {
    const template = `<p><t t-out="var"/></p>`;
    expect(renderToString(template, { var: 0 })).toBe("<p>0</p>");
  });

  test("top level t-out with undefined", () => {
    const template = `<t t-out="var"/>`;
    expect(renderToString(template, { var: undefined })).toBe("");
  });

  test("top level t-out with null", () => {
    const template = `<t t-out="var"/>`;
    expect(renderToString(template, { var: null })).toBe("");
  });

  test("with an extended String class", () => {
    class LoveString extends String {
      valueOf(): string {
        return `<3 ${super.valueOf()} <3`;
      }
      toString(): string {
        return this.valueOf();
      }
    }
    const template = `<span><t t-out="var"/></span>`;
    expect(renderToString(template, { var: new LoveString("ok") })).toBe(
      "<span>&lt;3 ok &lt;3</span>"
    );
  });

  test("not escaping", () => {
    const template = `<div><t t-out="var"/></div>`;
    expect(renderToString(template, { var: markup("<ok></ok>") })).toBe("<div><ok></ok></div>");
  });

  test("t-out and another sibling node", () => {
    const template = `<span><span>hello</span><t t-out="var"/></span>`;
    expect(renderToString(template, { var: markup("<ok>world</ok>") })).toBe(
      "<span><span>hello</span><ok>world</ok></span>"
    );
  });

  test("t-out with comment", () => {
    const template = `<span><t t-out="var"/></span>`;
    expect(renderToString(template, { var: markup("<p>text<!-- top secret --></p>") })).toBe(
      "<span><p>text<!-- top secret --></p></span>"
    );
  });

  test("t-out on a node with a body, as a default", () => {
    const template = `<span t-out="var">nope</span>`;
    expect(renderToString(template)).toBe("<span>nope</span>");
  });

  test("t-out with a <t/> in body", () => {
    const template = `<t t-out="var"><t></t></t>`;
    expect(renderToString(template, { var: "coucou" })).toBe("coucou");
  });

  test("t-out with just a t-set t-value in body", () => {
    const template = `<t t-out="var"><t t-set="a" t-value="1" /></t>`;
    expect(renderToString(template, { var: "coucou" })).toBe("coucou");
  });

  test("t-out on a node with a dom node in body, as a default", () => {
    const template = `<span t-out="var"><div>nope</div></span>`;
    expect(renderToString(template)).toBe("<span><div>nope</div></span>");
  });

  test("multiple calls to t-out", () => {
    const context = new TestContext();
    const sub = `
        <div>
          <t t-out="0"/>
          <div>Greeter</div>
          <t t-out="0"/>
        </div>`;

    const main = `
        <div>
          <t t-call="sub">
            <span>coucou</span>
          </t>
        </div>`;

    context.addTemplate("sub", sub);
    context.addTemplate("main", main);
    const expected =
      "<div><div><span>coucou</span><div>Greeter</div><span>coucou</span></div></div>";
    expect(context.renderToString("main")).toBe(expected);
  });

  test("t-out escaped", () => {
    const template = `<span t-out="var" />`;
    expect(renderToString(template, { var: "<div>nope</div>" })).toBe(
      "<span>&lt;div&gt;nope&lt;/div&gt;</span>"
    );
  });

  test("t-out markedup", () => {
    const template = `<span t-out="var" />`;
    expect(renderToString(template, { var: markup("<div>nope</div>") })).toBe(
      "<span><div>nope</div></span>"
    );
  });

  test("switch between escaped text and markup without replacing siblings", async () => {
    const value = signal<string | String>("<b>plain</b>");
    const template = `<span>before<t t-out="value()"/><i>after</i></span>`;
    mount(renderToBdom(template, { value }), fixture);
    const span = fixture.firstElementChild!;
    const after = span.lastChild;
    const text = span.childNodes[1];
    expect(span.innerHTML).toBe("before&lt;b&gt;plain&lt;/b&gt;<i>after</i>");

    value.set("<b>next</b>");
    await nextTick();
    expect(span.childNodes[1]).toBe(text);
    expect(span.innerHTML).toBe("before&lt;b&gt;next&lt;/b&gt;<i>after</i>");

    value.set(markup("<b>one</b><em>two</em>"));
    await nextTick();
    expect(span.innerHTML).toBe("before<b>one</b><em>two</em><i>after</i>");
    value.set(markup("<u>three</u>"));
    await nextTick();
    expect(span.innerHTML).toBe("before<u>three</u><i>after</i>");
    value.set("<b>plain</b>");
    await nextTick();
    expect(span.innerHTML).toBe("before&lt;b&gt;plain&lt;/b&gt;<i>after</i>");
    expect(span.lastChild).toBe(after);
  });

  test.skip("t-out block", () => {
    const block = createBlock("<div>block</div>");
    const template = `<span t-out="bdom"/>`;
    expect(renderToString(template, { bdom: block() })).toBe("<span><div>block</div></span>");
  });

  test("t-out bdom", () => {
    const template = `<div><t t-set="var"><ol>set</ol></t><span t-out="var" /></div>`;
    expect(renderToString(template)).toBe("<div><span><ol>set</ol></span></div>");
  });

  test("a single output can alternate between a template body and markup", async () => {
    const template = `<div>
      <t t-set="body"><ol>set</ol></t>
      <span t-out="show() ? body : html"/>
    </div>`;
    const show = signal(true);
    mount(renderToBdom(template, { show, html: markup("<li>yep</li>") }), fixture);
    expect(fixture.innerHTML).toBe("<div><span><ol>set</ol></span></div>");
    show.set(false);
    await nextTick();
    expect(fixture.innerHTML).toBe("<div><span><li>yep</li></span></div>");
    show.set(true);
    await nextTick();
    expect(fixture.innerHTML).toBe("<div><span><ol>set</ol></span></div>");
  });

  test("t-out 0", () => {
    const context = new TestContext();
    context.addTemplate("_basic-callee", `<div><t t-out="0" /></div>`);
    context.addTemplate("caller", `<div><t t-call="_basic-callee"><div>zero</div></t></div>`);
    const node = context.getTemplate("caller")({}, null, "");
    mount(node, fixture);
    expect(fixture.innerHTML).toBe("<div><div><div>zero</div></div></div>");
  });

  test("t-out with arbitrary object", () => {
    const template = `<div t-out="var" />`;
    const node = renderToBdom(template, { var: { someKey: "someValue" } });
    mount(node, fixture);
    expect(fixture.innerHTML).toBe(`<div>[object Object]</div>`);
  });

  test("t-out with arbitrary object 2", () => {
    const template = `<div t-out="var" />`;
    const node = renderToBdom(template, { var: ["someValue"] });
    mount(node, fixture);
    expect(fixture.innerHTML).toBe(`<div>someValue</div>`);
  });
});

describe("t-esc is deprecated", () => {
  test("should warn", () => {
    const template = `<div t-esc="var" />`;
    expect(renderToString(template, { var: "<div>escaped</div>" })).toBe(
      "<div>&lt;div&gt;escaped&lt;/div&gt;</div>"
    );
    expect(getConsoleOutput()).toEqual([
      'warn:t-esc has been deprecated in favor of t-out. If the value to render is not wrapped by the "markup" function, it will be escaped',
    ]);
  });

  test("t-out is actually called in t-esc's place", () => {
    const template = `<div t-esc="var" />`;
    expect(renderToString(template, { var: markup("<div>esc</div>") })).toBe(
      "<div><div>esc</div></div>"
    );
    expect(getConsoleOutput()).toEqual([
      'warn:t-esc has been deprecated in favor of t-out. If the value to render is not wrapped by the "markup" function, it will be escaped',
    ]);
  });
});

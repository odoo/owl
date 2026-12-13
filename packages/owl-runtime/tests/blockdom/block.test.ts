import { markup, signal } from "@odoo/owl-core";
import { mount } from "../../src/blockdom";
import { cloneTemplate } from "../../src/blockdom/template";
import { renderToContent, waitScheduler } from "../helpers";
import { makeTestFixture } from "./helpers";

let fixture: HTMLElement;

beforeEach(() => {
  fixture = makeTestFixture();
});

afterEach(() => {
  fixture.remove();
});

test("a compiled subtree is the element itself", () => {
  const tree = renderToContent("<div>foo</div>");
  expect(tree).toBeInstanceOf(HTMLDivElement);
  expect((tree as HTMLElement).isConnected).toBe(false);
  mount(tree, fixture);
  expect(tree).toBe(fixture.firstChild);
  expect(fixture.innerHTML).toBe("<div>foo</div>");
});

test("deep clones are independent and preserve empty text nodes", () => {
  const clone = cloneTemplate(["div", undefined, [["p", undefined, [""]]]]);
  const first = clone();
  const second = clone();
  expect(first).not.toBe(second);
  expect(first.firstChild!.firstChild).toBeInstanceOf(Text);
  first.firstChild!.firstChild!.textContent = "changed";
  expect(second.innerHTML).toBe("<p></p>");
  expect(clone().innerHTML).toBe("<p></p>");
});

test("a text binding updates the original node", async () => {
  const label = signal("foo");
  const tree = renderToContent('<div><p t-out="label()"/></div>', { label });
  mount(tree, fixture);
  const node = fixture.querySelector("p")!.firstChild;
  for (const next of ["bar", "foo"]) {
    label.set(next);
    await waitScheduler();
    expect(fixture.innerHTML).toBe(`<div><p>${next}</p></div>`);
    expect(fixture.querySelector("p")!.firstChild).toBe(node);
  }
});

test("a sole output keeps its text node through empty values and upgrades to markup", async () => {
  const value = signal<string | String | number | null>("");
  const el = renderToContent('<p t-out="value()"/>', { value }) as HTMLElement;
  mount(el, fixture);
  const label = el.firstChild;
  expect(label).toBeInstanceOf(Text);
  const icon = document.createElement("i");
  el.prepend(icon);
  for (const next of [0, "next", null, "<b>plain</b>"]) {
    value.set(next);
    await waitScheduler();
    expect(el.lastChild).toBe(label);
    expect(label!.textContent).toBe(String(next ?? ""));
  }
  value.set(markup("<b>rich</b>"));
  await waitScheduler();
  expect(el.innerHTML).toBe("<i></i><b>rich</b>");
  value.set("plain");
  await waitScheduler();
  expect(el.innerHTML).toBe("<i></i>plain");
  expect(el.firstChild).toBe(icon);
});

test("two dynamic text nodes", async () => {
  const a = signal("foo"),
    b = signal("bar");
  mount(renderToContent('<div><p t-out="a()"/><span t-out="b()"/></div>', { a, b }), fixture);
  expect(fixture.innerHTML).toBe("<div><p>foo</p><span>bar</span></div>");
  a.set("appa");
  b.set("yip yip");
  await waitScheduler();
  expect(fixture.innerHTML).toBe("<div><p>appa</p><span>yip yip</span></div>");
});

test("multiple references at different depths", () => {
  mount(
    renderToContent(`<div><t t-out="1"/><p><t t-out="2"/><t t-out="3"/></p><t t-out="4"/></div>`),
    fixture
  );
  expect(fixture.innerHTML).toBe("<div>1<p>23</p>4</div>");
});

test.each([
  [false, "false"],
  [undefined, ""],
  [null, ""],
  [0, "0"],
  ["", ""],
] as const)("falsy values in cloned text nodes %s", (value, result) => {
  mount(renderToContent('<p t-out="value"/>', { value }), fixture);
  expect(fixture.innerHTML).toBe(`<p>${result}</p>`);
});

test.each([
  ['<p t-if="true">yip yip</p>', "<p>yip yip</p>"],
  ['<p t-if="true">yip yip</p><span>something</span>', "<p>yip yip</p><span>something</span>"],
  ['<span>something</span><p t-if="true">yip yip</p>', "<span>something</span><p>yip yip</p>"],
  ['<p t-if="true">yip yip</p><t t-if="true">appa</t>', "<p>yip yip</p>appa"],
  ['<p>1</p><p t-if="true">yip yip</p><p>2</p>', "<p>1</p><p>yip yip</p><p>2</p>"],
  [
    '<p>before<t t-if="true">water</t>after</p><t t-if="true">fire</t>',
    "<p>beforewaterafter</p>fire",
  ],
])("structural children keep their position in %s", (body, expected) => {
  mount(renderToContent(`<div>${body}</div>`), fixture);
  expect(fixture.innerHTML).toBe(`<div>${expected}</div>`);
});

test("a conditional only child needs no extra anchor", async () => {
  const show = signal(false);
  mount(renderToContent('<div><p><span t-if="show()">foo</span></p></div>', { show }), fixture);
  expect(fixture.innerHTML).toBe("<div><p></p></div>");
  show.set(true);
  await waitScheduler();
  expect(fixture.innerHTML).toBe("<div><p><span>foo</span></p></div>");
  expect(fixture.querySelector("p")!.childNodes).toHaveLength(1);
  show.set(false);
  await waitScheduler();
  expect(fixture.innerHTML).toBe("<div><p></p></div>");
});

test.each([
  ['<p t-if="true" t-out="value()"/>', ""],
  ['<p t-if="true">sub block</p><p t-out="value()"/>', "<p>sub block</p>"],
])("dynamic content inside or after a structural child in %s", async (body, prefix) => {
  const value = signal("yip yip");
  mount(renderToContent(`<div>${body}</div>`, { value }), fixture);
  expect(fixture.innerHTML).toBe(`<div>${prefix}<p>yip yip</p></div>`);
  value.set("foo");
  await waitScheduler();
  expect(fixture.innerHTML).toBe(`<div>${prefix}<p>foo</p></div>`);
});

test("a cloned element can be removed", () => {
  const tree = renderToContent("<div>foo</div>");
  mount(tree, fixture);
  expect(fixture.innerHTML).toBe("<div>foo</div>");
  tree.remove();
  expect(fixture.childNodes).toHaveLength(0);
});

test("a tr can be a root element", () => {
  const table = document.createElement("table");
  mount(renderToContent("<tr><td>tomato</td></tr>"), table);
  expect(table.outerHTML).toBe("<table><tr><td>tomato</td></tr></table>");
});

test("inline expressions stringify functions and objects", () => {
  const f = () => 3;
  const g = () => 4;
  g.toString = () => "tostring";
  mount(renderToContent('<p><t t-out="f"/><t t-out="g"/></p>', { f, g }), fixture);
  expect(fixture.innerHTML).toBe("<p>() =&gt; 3tostring</p>");
});

test.each(["", ' t-att-hello="value"'])(
  "nested structural children with attributes %s",
  (attrs) => {
    mount(
      renderToContent(`<a${attrs}><b><c><t t-if="true">1</t>2</c></b><t t-if="true">3</t></a>`, {
        value: "world",
      }),
      fixture
    );
    expect(fixture.innerHTML).toBe(`<a${attrs ? ' hello="world"' : ""}><b><c>12</c></b>3</a>`);
  }
);

test("namespace is not propagated to siblings", () => {
  mount(renderToContent('<div><svg xmlns="someNameSpace"><g/></svg><div></div></div>'), fixture);
  expect(fixture.innerHTML).toBe('<div><svg xmlns="someNameSpace"><g></g></svg><div></div></div>');
  expect(fixture.querySelector("svg")!.namespaceURI).toBe("someNameSpace");
  expect(fixture.querySelector("g")!.namespaceURI).toBe("someNameSpace");
  expect(Array.from(fixture.querySelectorAll("div")).map((el) => el.namespaceURI)).toEqual([
    "http://www.w3.org/1999/xhtml",
    "http://www.w3.org/1999/xhtml",
  ]);
});

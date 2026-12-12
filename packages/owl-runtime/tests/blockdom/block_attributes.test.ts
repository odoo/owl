import { signal } from "@odoo/owl-core";
import { mount } from "../../src/blockdom";
import { renderToContent, waitScheduler } from "../helpers";
import { makeTestFixture } from "./helpers";

//------------------------------------------------------------------------------
// Setup and helpers
//------------------------------------------------------------------------------

let fixture: HTMLElement;

beforeEach(() => {
  fixture = makeTestFixture();
});

afterEach(() => {
  fixture.remove();
});

test("simple attribute", async () => {
  const value = signal("world");
  const tree = renderToContent('<div t-att-hello="value()"></div>', { value });
  mount(tree, fixture);
  expect(fixture.innerHTML).toBe(`<div hello="world"></div>`);

  value.set("owl");
  await waitScheduler();
  expect(fixture.innerHTML).toBe(`<div hello="owl"></div>`);
});

test("updating attribute with falsy value", async () => {
  const value = signal<string | boolean | undefined>(false);
  const tree = renderToContent('<div t-att-hello="value()"></div>', { value });
  mount(tree, fixture);
  expect(fixture.innerHTML).toBe(`<div></div>`);

  value.set("owl");
  await waitScheduler();
  expect(fixture.innerHTML).toBe(`<div hello="owl"></div>`);

  value.set(false);
  await waitScheduler();
  expect(fixture.innerHTML).toBe(`<div></div>`);

  value.set("owl");
  await waitScheduler();
  expect(fixture.innerHTML).toBe(`<div hello="owl"></div>`);

  value.set(undefined);
  await waitScheduler();
  expect(fixture.innerHTML).toBe(`<div></div>`);
});

test("dynamic attribute (pair)", async () => {
  const value = signal(["hello", "world"]);
  const tree = renderToContent('<div t-att="value()"></div>', { value });
  mount(tree, fixture);
  expect(fixture.innerHTML).toBe(`<div hello="world"></div>`);

  value.set(["ola", "mundo"]);
  await waitScheduler();
  expect(fixture.innerHTML).toBe(`<div ola="mundo"></div>`);
});

test("dynamic attribute (pair, with false value)", async () => {
  const value = signal<[string, string | boolean]>(["hello", false]);
  const tree = renderToContent('<div t-att="value()"></div>', { value });
  mount(tree, fixture);
  expect(fixture.innerHTML).toBe(`<div></div>`);

  value.set(["hello", "world"]);
  await waitScheduler();
  expect(fixture.innerHTML).toBe(`<div hello="world"></div>`);

  value.set(["hello", false]);
  await waitScheduler();
  expect(fixture.innerHTML).toBe(`<div></div>`);
});

test("dynamic attribute (object)", async () => {
  const value = signal<Record<string, string>>({ hello: "world" });
  const tree = renderToContent('<div t-att="value()"></div>', { value });
  mount(tree, fixture);
  expect(fixture.innerHTML).toBe(`<div hello="world"></div>`);

  value.set({ ola: "mundo" });
  await waitScheduler();
  expect(fixture.innerHTML).toBe(`<div ola="mundo"></div>`);
});

test("dynamic attribute (object), with falsy values", async () => {
  const value = signal<Record<string, unknown>>({ hello: "world", blip: false });
  const tree = renderToContent('<div t-att="value()"></div>', { value });
  mount(tree, fixture);
  expect(fixture.innerHTML).toBe(`<div hello="world"></div>`);

  value.set({ ola: "mundo", blip: undefined });
  await waitScheduler();
  expect(fixture.innerHTML).toBe(`<div ola="mundo"></div>`);

  value.set({ ola: false, blip: 1 });
  await waitScheduler();
  expect(fixture.innerHTML).toBe(`<div blip="1"></div>`);

  value.set({ ola: undefined, blip: undefined });
  await waitScheduler();
  expect(fixture.innerHTML).toBe(`<div></div>`);
});

test("class attribute", async () => {
  const value = signal<string | number>("fire");
  const tree = renderToContent('<div t-att-class="value()"></div>', { value });
  mount(tree, fixture);
  expect(fixture.innerHTML).toBe(`<div class="fire"></div>`);

  value.set("water");
  await waitScheduler();
  expect(fixture.innerHTML).toBe(`<div class="water"></div>`);

  value.set("");
  await waitScheduler();
  expect(fixture.innerHTML).toBe(`<div class=""></div>`);

  value.set(0);
  await waitScheduler();
  expect(fixture.innerHTML).toBe(`<div class="0"></div>`);
});

test("attribute with undefined value", async () => {
  const value = signal(undefined);
  const tree = renderToContent('<div t-att-abc="value()"></div>', { value });
  mount(tree, fixture);
  expect(fixture.innerHTML).toBe(`<div></div>`);
});

test("class attribute with undefined value", async () => {
  const value = signal(undefined);
  const tree = renderToContent('<div t-att-class="value()"></div>', { value });
  mount(tree, fixture);
  expect(fixture.innerHTML).toBe(`<div></div>`);
});

test("class attribute (with a preexisting value", async () => {
  const value = signal("potato");
  const tree = renderToContent('<div class="tomato" t-att-class="value()"></div>', { value });
  mount(tree, fixture);
  expect(fixture.innerHTML).toBe(`<div class="tomato potato"></div>`);

  value.set("squash");
  await waitScheduler();
  expect(fixture.innerHTML).toBe(`<div class="tomato squash"></div>`);

  value.set("");
  await waitScheduler();
  expect(fixture.innerHTML).toBe(`<div class="tomato"></div>`);
});

test("block-class attributes with preexisting class attribute", async () => {
  const value = signal<{ class?: string }>({ class: "eagle" });
  const tree = renderToContent('<div t-att="value()" class="owl"></div>', { value });
  mount(tree, fixture);
  expect(fixture.innerHTML).toBe(`<div class="owl eagle"></div>`);

  value.set({ class: "falcon" });
  await waitScheduler();
  expect(fixture.innerHTML).toBe(`<div class="owl falcon"></div>`);

  value.set({});
  await waitScheduler();
  expect(fixture.innerHTML).toBe(`<div class="owl"></div>`);
});

test("block-class attributes (array syntax) with preexisting class attribute", async () => {
  const value = signal(["class", "eagle"]);
  const tree = renderToContent('<div t-att="value()" class="owl"></div>', { value });
  mount(tree, fixture);
  expect(fixture.innerHTML).toBe(`<div class="owl eagle"></div>`);

  value.set(["class", "falcon"]);
  await waitScheduler();
  expect(fixture.innerHTML).toBe(`<div class="owl falcon"></div>`);

  value.set(["class", ""]);
  await waitScheduler();
  expect(fixture.innerHTML).toBe(`<div class="owl"></div>`);

  value.set(["class", "buzzard"]);
  await waitScheduler();
  expect(fixture.innerHTML).toBe(`<div class="owl buzzard"></div>`);
});

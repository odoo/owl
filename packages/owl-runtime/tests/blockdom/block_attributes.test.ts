import { mount } from "../../src/blockdom";
import { createBlock, makeTestFixture } from "./helpers";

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
  const block = createBlock('<div block-attribute-0="hello"></div>');
  const tree = block();
  tree.set(0, "world");

  mount(tree, fixture);
  expect(fixture.innerHTML).toBe(`<div hello="world"></div>`);

  tree.set(0, "owl");
  expect(fixture.innerHTML).toBe(`<div hello="owl"></div>`);
});

test("updating attribute with falsy value", async () => {
  const block = createBlock('<div block-attribute-0="hello"></div>');
  const tree = block();
  tree.set(0, false);

  mount(tree, fixture);
  expect(fixture.innerHTML).toBe(`<div></div>`);

  tree.set(0, "owl");
  expect(fixture.innerHTML).toBe(`<div hello="owl"></div>`);

  tree.set(0, false);
  expect(fixture.innerHTML).toBe(`<div></div>`);

  tree.set(0, "owl");
  expect(fixture.innerHTML).toBe(`<div hello="owl"></div>`);

  tree.set(0, undefined);
  expect(fixture.innerHTML).toBe(`<div></div>`);
});

test("dynamic attribute (pair)", async () => {
  const block = createBlock('<div block-attributes="0"></div>');
  const tree = block();
  tree.set(0, ["hello", "world"]);

  mount(tree, fixture);
  expect(fixture.innerHTML).toBe(`<div hello="world"></div>`);

  tree.set(0, ["ola", "mundo"]);
  expect(fixture.innerHTML).toBe(`<div ola="mundo"></div>`);
});

test("dynamic attribute (pair, with false value)", async () => {
  const block = createBlock('<div block-attributes="0"></div>');
  const tree = block();
  tree.set(0, ["hello", false]);

  mount(tree, fixture);
  expect(fixture.innerHTML).toBe(`<div></div>`);

  tree.set(0, ["hello", "world"]);
  expect(fixture.innerHTML).toBe(`<div hello="world"></div>`);

  tree.set(0, ["hello", false]);
  expect(fixture.innerHTML).toBe(`<div></div>`);
});

test("dynamic attribute (object)", async () => {
  const block = createBlock('<div block-attributes="0"></div>');
  const tree = block();
  tree.set(0, { hello: "world" });

  mount(tree, fixture);
  expect(fixture.innerHTML).toBe(`<div hello="world"></div>`);

  tree.set(0, { ola: "mundo" });
  expect(fixture.innerHTML).toBe(`<div ola="mundo"></div>`);
});

test("dynamic attribute (object), with falsy values", async () => {
  const block = createBlock('<div block-attributes="0"></div>');
  const tree = block();
  tree.set(0, { hello: "world", blip: false });

  mount(tree, fixture);
  expect(fixture.innerHTML).toBe(`<div hello="world"></div>`);

  tree.set(0, { ola: "mundo", blip: undefined });
  expect(fixture.innerHTML).toBe(`<div ola="mundo"></div>`);

  tree.set(0, { ola: false, blip: 1 });
  expect(fixture.innerHTML).toBe(`<div blip="1"></div>`);

  tree.set(0, { ola: undefined, blip: undefined });
  expect(fixture.innerHTML).toBe(`<div></div>`);
});

test("class attribute", async () => {
  const block = createBlock('<div block-attribute-0="class"></div>');
  const tree = block();
  tree.set(0, "fire");

  mount(tree, fixture);
  expect(fixture.innerHTML).toBe(`<div class="fire"></div>`);

  tree.set(0, "water");
  expect(fixture.innerHTML).toBe(`<div class="water"></div>`);

  tree.set(0, "");
  expect(fixture.innerHTML).toBe(`<div class=""></div>`);

  tree.set(0, 0);
  expect(fixture.innerHTML).toBe(`<div class="0"></div>`);
});

test("attribute with undefined value", async () => {
  const block = createBlock('<div block-attribute-0="abc"></div>');
  const tree = block();
  tree.set(0, undefined);

  mount(tree, fixture);
  expect(fixture.innerHTML).toBe(`<div></div>`);
});

test("class attribute with undefined value", async () => {
  const block = createBlock('<div block-attribute-0="class"></div>');
  const tree = block();
  tree.set(0, undefined);

  mount(tree, fixture);
  expect(fixture.innerHTML).toBe(`<div></div>`);
});

test("class attribute (with a preexisting value", async () => {
  const block = createBlock('<div class="tomato" block-attribute-0="class"></div>');
  const tree = block();
  tree.set(0, "potato");

  mount(tree, fixture);
  expect(fixture.innerHTML).toBe(`<div class="tomato potato"></div>`);

  tree.set(0, "squash");
  expect(fixture.innerHTML).toBe(`<div class="tomato squash"></div>`);

  tree.set(0, "");
  expect(fixture.innerHTML).toBe(`<div class="tomato"></div>`);
});

test("block-class attributes with preexisting class attribute", async () => {
  const block = createBlock('<div block-attributes="0" class="owl"></div>');
  const tree = block();
  tree.set(0, { class: "eagle" });

  mount(tree, fixture);
  expect(fixture.innerHTML).toBe(`<div class="owl eagle"></div>`);

  tree.set(0, { class: "falcon" });
  expect(fixture.innerHTML).toBe(`<div class="owl falcon"></div>`);

  tree.set(0, {});
  expect(fixture.innerHTML).toBe(`<div class="owl"></div>`);
});

test("block-class attributes (array syntax) with preexisting class attribute", async () => {
  const block = createBlock('<div block-attributes="0" class="owl"></div>');
  const tree = block();
  tree.set(0, ["class", "eagle"]);

  mount(tree, fixture);
  expect(fixture.innerHTML).toBe(`<div class="owl eagle"></div>`);

  tree.set(0, ["class", "falcon"]);
  expect(fixture.innerHTML).toBe(`<div class="owl falcon"></div>`);

  tree.set(0, ["class", ""]);
  expect(fixture.innerHTML).toBe(`<div class="owl"></div>`);

  tree.set(0, ["class", "buzzard"]);
  expect(fixture.innerHTML).toBe(`<div class="owl buzzard"></div>`);
});

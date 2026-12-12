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

test("input with value property", () => {
  // render input with initial value
  const block = createBlock(`<input block-property-0="value"/>`);

  const tree = block();
  tree.set(0, "zucchini");
  mount(tree, fixture);
  const input = fixture.querySelector("input")!;
  expect(input.value).toBe("zucchini");

  // change value manually in input, to simulate user input
  input.value = "tomato";
  expect(input.value).toBe("tomato");

  tree.set(0, "potato");
  expect(input.value).toBe("potato");
});

test("input with value property, and falsy value given", () => {
  const block = createBlock(`<input block-property-0="value"/>`);

  const tree = block();
  tree.set(0, undefined);
  mount(tree, fixture);
  const input = fixture.querySelector("input")!;
  expect(input.value).toBe("");

  tree.set(0, null);
  expect(input.value).toBe("");

  tree.set(0, 0);
  expect(input.value).toBe("0");

  tree.set(0, "");
  expect(input.value).toBe("");

  tree.set(0, false);
  expect(input.value).toBe("");
});

test("input type=checkbox with checked property", () => {
  // render input with initial value
  const block = createBlock(`<input type="checkbox" block-property-0="checked"/>`);

  const tree = block();
  tree.set(0, true);
  mount(tree, fixture);
  expect(fixture.innerHTML).toBe(`<input type="checkbox">`);
  const input = fixture.querySelector("input")!;
  expect(input.checked).toBe(true);
});

test("select with value property and options in child block", () => {
  const block = createBlock(
    `<select block-property-0="value"><option value="a"/><block-child-0/></select>`
  );
  const childBlock = createBlock(`<option value="b">b</option>`);

  const tree = block();
  tree.insert(0, childBlock());
  tree.set(0, "b");
  mount(tree, fixture);
  const select = fixture.querySelector("select")!;
  expect(select.value).toBe("b");
});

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

test("input with value property", async () => {
  // render input with initial value
  const value = signal("zucchini");
  const tree = renderToContent(`<input t-att-value="value()"/>`, { value });
  mount(tree, fixture);
  const input = fixture.querySelector("input")!;
  expect(input.value).toBe("zucchini");

  // change value manually in input, to simulate user input
  input.value = "tomato";
  expect(input.value).toBe("tomato");

  value.set("potato");
  await waitScheduler();
  expect(input.value).toBe("potato");
});

test("input with value property, and falsy value given", async () => {
  const value = signal<unknown>(undefined);
  const tree = renderToContent(`<input t-att-value="value()"/>`, { value });
  mount(tree, fixture);
  const input = fixture.querySelector("input")!;
  expect(input.value).toBe("");

  value.set(null);
  await waitScheduler();
  expect(input.value).toBe("");

  value.set(0);
  await waitScheduler();
  expect(input.value).toBe("0");

  value.set("");
  await waitScheduler();
  expect(input.value).toBe("");

  value.set(false);
  await waitScheduler();
  expect(input.value).toBe("");
});

test("input type=checkbox with checked property", async () => {
  // render input with initial value
  const value = signal(true);
  const tree = renderToContent(`<input type="checkbox" t-att-checked="value()"/>`, { value });
  mount(tree, fixture);
  expect(fixture.innerHTML).toBe(`<input type="checkbox">`);
  const input = fixture.querySelector("input")!;
  expect(input.checked).toBe(true);
});

test("select with value property and options in child block", async () => {
  const value = signal("b");
  const tree = renderToContent(
    `<select t-att-value="value()"><option value="a"/><option t-if="true" value="b">b</option></select>`,
    { value }
  );
  mount(tree, fixture);
  const select = fixture.querySelector("select")!;
  expect(select.value).toBe("b");
});

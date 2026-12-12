import { proxy, signal } from "../../src";
import { mount } from "../../src/blockdom";
import {
  makeTestFixture,
  renderToContent,
  renderToString,
  snapshotEverything,
  waitScheduler,
} from "../helpers";

snapshotEverything();
test("changing an attribute with t-att-", async () => {
  // render input with initial value
  const template = `<div t-att-value="v"/>`;
  const state = proxy({ v: "zucchini" });
  const content = renderToContent(template, state);
  const fixture = makeTestFixture();
  mount(content, fixture);

  expect(fixture.innerHTML).toBe('<div value="zucchini"></div>');

  state.v = "potato";
  await waitScheduler();
  expect(fixture.innerHTML).toBe('<div value="potato"></div>');

  state.v = "";
  await waitScheduler();
  // not sure about this. maybe we want to remove the attribute?
  expect(fixture.innerHTML).toBe('<div value=""></div>');
});

test("dynamic input value: falsy values", () => {
  // 0 doesn't fall back to empty string
  for (const [expression, expected] of [
    ["0", "0"],
    ["false", ""],
    ["undefined", ""],
    ["''", ""],
  ]) {
    const fixture = makeTestFixture();
    mount(renderToContent(`<input t-att-value="${expression}"/>`), fixture);
    expect(fixture.querySelector("input")!.value).toBe(expected);
  }
});

test("updating property with falsy value", async () => {
  // render input with initial value
  const template = `<input t-att-value="v"></input>`;
  const state = proxy<{ v: unknown }>({ v: false });
  const content = renderToContent(template, state);
  const fixture = makeTestFixture();
  mount(content, fixture);

  const input = fixture.querySelector("input")!;
  expect(input.value).toBe("");

  state.v = "owl";
  await waitScheduler();
  expect(input.value).toBe("owl");

  state.v = false;
  await waitScheduler();
  expect(input.value).toBe("");

  state.v = "owl";
  await waitScheduler();
  expect(input.value).toBe("owl");

  state.v = undefined;
  await waitScheduler();
  expect(input.value).toBe("");

  state.v = "owl";
  await waitScheduler();
  expect(input.value).toBe("owl");

  state.v = null;
  await waitScheduler();
  expect(input.value).toBe("");
});

test("input type= checkbox, with t-att-checked", () => {
  const template = `<input type="checkbox" t-att-checked="flag"/>`;
  const result = renderToString(template, { flag: true });
  expect(result).toBe(`<input type="checkbox">`);
});

test("various boolean html attributes", () => {
  // will cause the template to be snapshotted
  renderToString(`
      <div>
        <input type="checkbox" checked="checked"/>
        <input checked="checked"/>
        <div checked="checked"/>
        <div selected="selected"/>
        <option selected="selected" other="1"/>
        <input readonly="readonly"/>
        <button disabled="disabled"/>
      </div>
      `);
});

test("input with t-att-value", async () => {
  // render input with initial value
  const template = `<input  t-att-value="v"/>`;
  const state = proxy({ v: "zucchini" });
  const content = renderToContent(template, state);
  const fixture = makeTestFixture();
  mount(content, fixture);
  const input = fixture.querySelector("input")!;
  expect(input.value).toBe("zucchini");

  // change value manually in input, to simulate user input
  input.value = "tomato";
  expect(input.value).toBe("tomato");

  state.v = "potato";
  await waitScheduler();
  expect(input.value).toBe("potato");
});

test("input with t-att-value on explicit invalidation", async () => {
  // render input with initial value
  const template = `<input t-att-value="v"/>`;
  const v = signal("zucchini");
  const content = renderToContent(template, {
    get v() {
      return v();
    },
  });
  const fixture = makeTestFixture();
  mount(content, fixture);
  const input = fixture.querySelector("input")!;
  expect(input.value).toBe("zucchini");

  // change value manually in input, to simulate user input
  input.value = "tomato";
  expect(input.value).toBe("tomato");

  // An explicit invalidation reapplies the controlled property.
  signal.trigger(v);
  await waitScheduler();
  expect(input.value).toBe("zucchini");
});

test("input, type checkbox, with t-att-checked on explicit invalidation", async () => {
  // render input with initial value
  const template = `<input type="checkbox" t-att-checked="v"/>`;
  const v = signal(true);
  const content = renderToContent(template, {
    get v() {
      return v();
    },
  });
  const fixture = makeTestFixture();
  mount(content, fixture);
  const input = fixture.querySelector("input")!;
  expect(input.checked).toBe(true);

  // change checked manually in input, to simulate user input
  input.checked = false;
  expect(input.checked).toBe(false);

  // An explicit invalidation reapplies the controlled property.
  signal.trigger(v);
  await waitScheduler();
  expect(input.checked).toBe(true);
});

test("input of type checkbox with t-att-indeterminate", () => {
  const template = `<input type="checkbox" t-att-indeterminate="v"/>`;
  const content = renderToContent(template, { v: true });
  const fixture = makeTestFixture();
  mount(content, fixture);
  const input = fixture.querySelector("input")!;
  expect(input.indeterminate).toBe(true);
});

test("textarea with t-att-value", async () => {
  // render textarea with initial value
  const template = `<textarea t-att-value="v"/>`;
  const state = proxy({ v: "zucchini" });
  const content = renderToContent(template, state);
  const fixture = makeTestFixture();
  mount(content, fixture);
  const elm = fixture.querySelector("textarea")!;
  expect(elm.value).toBe("zucchini");

  // change value manually in textarea, to simulate user textarea
  elm.value = "tomato";
  expect(elm.value).toBe("tomato");

  // rerender with a different value, and patch actual dom, to check that
  // textarea value was properly reset by owl
  state.v = "potato";
  await waitScheduler();
  expect(elm.value).toBe("potato");
});

test("select with t-att-value", async () => {
  const template = `
      <select t-att-value="value">
        <option value="potato">Potato</option>
        <option value="tomato">Tomato</option>
        <option value="onion">Onion</option>
      </select>`;
  const state = proxy({ value: "tomato" });
  const content = renderToContent(template, state);
  const fixture = makeTestFixture();
  mount(content, fixture);
  const elm = fixture.querySelector("select")!;
  expect(elm.value).toBe("tomato");

  elm.value = "potato";
  expect(elm.value).toBe("potato");

  // rerender with a different value, and patch actual dom, to check that
  // select value was properly reset by owl
  state.value = "onion";
  await waitScheduler();
  expect(elm.value).toBe("onion");
});

test("readonly and readOnly are both interpreted as the readOnly property", async () => {
  // render input with initial value
  const staticTemplates = [`<input readonly=""/>`, `<input readOnly=""/>`];
  for (let template of staticTemplates) {
    const fixture = makeTestFixture();
    const content = renderToContent(template);
    mount(content, fixture);
    const input = fixture.querySelector("input")!;
    expect(input.readOnly).toBe(true);
  }

  const dynamicTemplates = [`<input t-att-readonly="val"/>`, `<input t-att-readOnly="val"/>`];
  for (let template of dynamicTemplates) {
    const fixture = makeTestFixture();
    const state = proxy({ val: true });
    const content = renderToContent(template, state);
    mount(content, fixture);
    const input = fixture.querySelector("input")!;
    expect(input.readOnly).toBe(true);

    state.val = false;
    await waitScheduler();
    expect(input.readOnly).toBe(false);
  }
});

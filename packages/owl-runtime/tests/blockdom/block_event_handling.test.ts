import { mount, config } from "../../src/blockdom";
import { multi } from "../../src/rendering/content";
import { cloneTemplate } from "../../src/blockdom/template";
import { createEventHandler } from "../../src/blockdom/events";
import { makeTestFixture } from "./helpers";

//------------------------------------------------------------------------------
// Setup and helpers
//------------------------------------------------------------------------------

let fixture: HTMLElement;
let initialHandler = config.mainEventHandler;

beforeEach(() => {
  fixture = makeTestFixture();
  config.mainEventHandler = initialHandler;
});

afterEach(() => {
  fixture.remove();
});

test("simple event handling, with function", async () => {
  const clone = cloneTemplate(["div"]);
  const event0 = createEventHandler("click");
  let n = 0;
  const tree = clone();
  event0.setup.call(tree, () => n++);

  mount(tree, fixture);
  expect(fixture.innerHTML).toBe("<div></div>");

  expect(fixture.firstChild).toBeInstanceOf(HTMLDivElement);
  expect(n).toBe(0);
  (fixture.firstChild as HTMLDivElement).click();
  expect(n).toBe(1);
});

test("simple event handling, with function and argument", async () => {
  const clone = cloneTemplate(["div"]);
  const event0 = createEventHandler("click");
  let n = 0;
  const onClick = (arg: number) => {
    n += arg;
  };
  const tree = clone();
  event0.setup.call(tree, [onClick, 3]);

  mount(tree, fixture);
  expect(fixture.innerHTML).toBe("<div></div>");

  expect(fixture.firstChild).toBeInstanceOf(HTMLDivElement);
  expect(n).toBe(0);
  (fixture.firstChild as HTMLDivElement).click();
  expect(n).toBe(3);

  event0.update.call(tree, [onClick, 5]);
  (fixture.firstChild as HTMLDivElement).click();
  expect(n).toBe(8);
});

test("simple event handling ", async () => {
  config.mainEventHandler = (data, ev) => {
    if (typeof data === "function") {
      data();
    } else {
      const [owner, method] = data;
      owner[method]();
    }
    return false;
  };

  const clone = cloneTemplate(["div"]);
  const event0 = createEventHandler("click");
  let n = 0;
  const obj = { f: () => n++ };
  const tree = clone();
  event0.setup.call(tree, [obj, "f"]);

  mount(tree, fixture);
  expect(fixture.innerHTML).toBe("<div></div>");

  expect(fixture.firstChild).toBeInstanceOf(HTMLDivElement);
  expect(n).toBe(0);
  (fixture.firstChild as HTMLDivElement).click();
  expect(n).toBe(1);
});

test("can bind two handlers on same node", async () => {
  const clone = cloneTemplate(["div"]);
  const event0 = createEventHandler("click");
  const event1 = createEventHandler("dblclick");
  let steps: string[] = [];
  let handleClick = () => steps.push("click");
  let handleDblClick = () => steps.push("dblclick");
  const tree = clone();
  event0.setup.call(tree, handleClick);
  event1.setup.call(tree, handleDblClick);

  mount(tree, fixture);
  expect(fixture.innerHTML).toBe("<div></div>");

  (fixture.firstChild as HTMLDivElement).click();
  (fixture.firstChild as HTMLDivElement).dispatchEvent(new Event("dblclick", { bubbles: true }));
  expect(steps).toEqual(["click", "dblclick"]);
});

test("two clones with different handlers", async () => {
  const clone = cloneTemplate(["div"]);
  const event0 = createEventHandler("click");
  let steps: string[] = [];
  let handler1 = () => steps.push("1");
  let handler2 = () => steps.push("2");
  const first = clone();
  event0.setup.call(first, handler1);
  const second = clone();
  event0.setup.call(second, handler2);
  const tree = multi([first, second]);

  mount(tree, fixture);
  expect(fixture.innerHTML).toBe("<div></div><div></div>");

  (fixture.firstChild as HTMLDivElement).click();
  (fixture.firstChild!.nextSibling as HTMLDivElement).click();
  expect(steps).toEqual(["1", "2"]);
});

test("two clones with different handlers (synthetic)", async () => {
  const clone = cloneTemplate(["div"]);
  const event0 = createEventHandler("click.synthetic");
  let steps: string[] = [];
  let handler1 = () => steps.push("1");
  let handler2 = () => steps.push("2");
  const first = clone();
  event0.setup.call(first, handler1);
  const second = clone();
  event0.setup.call(second, handler2);
  const tree = multi([first, second]);

  mount(tree, fixture);
  expect(fixture.innerHTML).toBe("<div></div><div></div>");

  (fixture.firstChild as HTMLDivElement).click();
  (fixture.firstChild!.nextSibling as HTMLDivElement).click();
  expect(steps).toEqual(["1", "2"]);
});

test("two event handlers on same event", async () => {
  const clone = cloneTemplate(["div"]);
  const event0 = createEventHandler("click");
  const event1 = createEventHandler("click");
  let n = 0;
  let m = 0;
  const tree = clone();
  event0.setup.call(tree, () => m++);
  event1.setup.call(tree, () => n++);

  mount(tree, fixture);
  expect(fixture.innerHTML).toBe("<div></div>");

  expect(m).toBe(0);
  expect(n).toBe(0);
  (fixture.firstChild as HTMLDivElement).click();
  expect(m).toBe(1);
  expect(n).toBe(1);
});

test("two synthetic event handlers on same event", async () => {
  const clone = cloneTemplate(["div"]);
  const event0 = createEventHandler("click.synthetic");
  const event1 = createEventHandler("click.synthetic");
  let n = 0;
  let m = 0;
  const tree = clone();
  event0.setup.call(tree, () => m++);
  event1.setup.call(tree, () => n++);

  mount(tree, fixture);
  expect(fixture.innerHTML).toBe("<div></div>");

  expect(m).toBe(0);
  expect(n).toBe(0);
  (fixture.firstChild as HTMLDivElement).click();
  expect(m).toBe(1);
  expect(n).toBe(1);
});

test("synthetic and native handlers can cohabitate", async () => {
  const clone = cloneTemplate(["div", undefined, [["div"]]]);
  const event0 = createEventHandler("click.synthetic");
  const event1 = createEventHandler("click");
  let steps: string[] = [];
  let handler1 = () => steps.push("1");
  let handler2 = () => steps.push("2");
  const tree = clone();
  event0.setup.call(tree, handler1);
  event1.setup.call(tree.firstElementChild as HTMLElement, handler2);

  mount(tree, fixture);
  expect(fixture.innerHTML).toBe("<div><div></div></div>");

  (fixture.firstChild!.firstChild as HTMLDivElement).click();
  expect(steps).toEqual(["2", "1"]);
  (fixture.firstChild as HTMLDivElement).click();
  expect(steps).toEqual(["2", "1", "1"]);
});

test("synthetic and native handlers can cohabitate (2)", async () => {
  const clone = cloneTemplate(["div", undefined, [["div"]]]);
  const event0 = createEventHandler("click");
  const event1 = createEventHandler("click.synthetic");
  let steps: string[] = [];
  let handler1 = () => steps.push("1");
  let handler2 = () => steps.push("2");
  const tree = clone();
  event0.setup.call(tree, handler1);
  event1.setup.call(tree.firstElementChild as HTMLElement, handler2);

  mount(tree, fixture);
  expect(fixture.innerHTML).toBe("<div><div></div></div>");

  (fixture.firstChild!.firstChild as HTMLDivElement).click();
  expect(steps).toEqual(["1", "2"]);
  (fixture.firstChild as HTMLDivElement).click();
  expect(steps).toEqual(["1", "2", "1"]);
});

test("synthetic and native handlers can cohabitate (3)", async () => {
  const parent = cloneTemplate(["div"]);
  const parentEvent = createEventHandler("click");
  const clone = cloneTemplate(["div"]);
  const event0 = createEventHandler("click");
  const cloneSynth = cloneTemplate(["div"]);
  const synthetic = createEventHandler("click.synthetic");
  let steps: string[] = [];
  const handler0 = () => steps.push("0");
  let handler1 = () => steps.push("1");
  let handler2 = () => steps.push("2");
  const tree = parent();
  parentEvent.setup.call(tree, handler0);
  const first = clone();
  event0.setup.call(first, handler1);
  const second = cloneSynth();
  synthetic.setup.call(second, handler2);
  tree.append(first, second);

  mount(tree, fixture);
  expect(fixture.innerHTML).toBe("<div><div></div><div></div></div>");

  const children = fixture.children[0].children;

  (children[0] as HTMLElement).click();
  expect(steps).toEqual(["1", "0"]);
  (children[1] as HTMLElement).click();
  expect(steps).toEqual(["1", "0", "0", "2"]);
});

test("synthetic and native handlers can cohabitate (4)", async () => {
  const parent = cloneTemplate(["div"]);
  const parentEvent = createEventHandler("click");
  const clone = cloneTemplate(["div"]);
  const event0 = createEventHandler("click");
  const cloneSynth = cloneTemplate(["div"]);
  const synthetic = createEventHandler("click.synthetic");
  let steps: string[] = [];
  const handler0 = (ev: Event) => {
    steps.push("0");
    ev.stopPropagation();
  };
  let handler1 = () => steps.push("1");
  let handler2 = () => steps.push("2");
  const tree = parent();
  parentEvent.setup.call(tree, handler0);
  const first = clone();
  event0.setup.call(first, handler1);
  const second = cloneSynth();
  synthetic.setup.call(second, handler2);
  tree.append(first, second);

  mount(tree, fixture);
  expect(fixture.innerHTML).toBe("<div><div></div><div></div></div>");

  const children = fixture.children[0].children;

  (children[0] as HTMLElement).click();
  expect(steps).toEqual(["1", "0"]);
  (children[1] as HTMLElement).click();
  expect(steps).toEqual(["1", "0", "0"]);
});

test("synthetic and native handlers can cohabitate (5)", async () => {
  const clone = cloneTemplate(["div"]);
  const event0 = createEventHandler("click.synthetic");
  const event1 = createEventHandler("click");
  let steps: string[] = [];
  let handler1 = () => steps.push("1");
  let handler2 = () => steps.push("2");
  const tree = clone();
  event0.setup.call(tree, handler1);
  event1.setup.call(tree, handler2);

  mount(tree, fixture);
  expect(fixture.innerHTML).toBe("<div></div>");

  (fixture.firstChild as HTMLDivElement).click();
  expect(steps).toEqual(["2", "1"]);
});

test("synthetic and native handlers can cohabitate (6)", async () => {
  const clone = cloneTemplate(["div"]);
  const event0 = createEventHandler("click.synthetic");
  const event1 = createEventHandler("click");
  const event2 = createEventHandler("click.synthetic");
  const event3 = createEventHandler("click");
  let steps: string[] = [];
  const handler1 = () => steps.push("1");
  const handler2 = () => steps.push("2");
  const handler3 = () => steps.push("3");
  const handler4 = () => steps.push("4");
  const tree = clone();
  event0.setup.call(tree, handler1);
  event1.setup.call(tree, handler2);
  event2.setup.call(tree, handler3);
  event3.setup.call(tree, handler4);
  mount(tree, fixture);
  expect(fixture.innerHTML).toBe("<div></div>");

  (fixture.firstChild as HTMLDivElement).click();
  expect(steps).toEqual(["2", "4", "1", "3"]);
});

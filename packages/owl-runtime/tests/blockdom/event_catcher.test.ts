import { catcher } from "../../src/rendering/content";
import { config, mount } from "../../src/blockdom";
import { cloneTemplate } from "../../src/blockdom/template";
import { makeTestFixture } from "./helpers";
import { mainEventHandler } from "../../src/event_handling";

//------------------------------------------------------------------------------
// Setup and helpers
//------------------------------------------------------------------------------

let fixture: HTMLElement;
config.mainEventHandler = mainEventHandler;

beforeEach(() => {
  fixture = makeTestFixture();
});

afterEach(() => {
  fixture.remove();
});

test("simple event catcher", async () => {
  const block = cloneTemplate(["div"]);
  let n = 0;
  let ctx = {};
  let handler = [() => n++, ctx];
  const tree = catcher(block(), { click: handler });

  mount(tree, fixture);
  expect(fixture.innerHTML).toBe("<div></div>");

  expect(fixture.firstChild).toBeInstanceOf(HTMLDivElement);
  expect(n).toBe(0);
  (fixture.firstChild as HTMLDivElement).click();
  expect(n).toBe(1);
});

test("do not catch events outside of itself", async () => {
  const childBlock = cloneTemplate(["div"]);
  const parentBlock = cloneTemplate(["button"]);
  let n = 0;
  let ctx = {};
  let handler = [() => n++, ctx];
  const tree = parentBlock();
  mount(catcher(childBlock(), { click: handler }), tree);

  mount(tree, fixture);
  expect(fixture.innerHTML).toBe("<button><div></div></button>");

  expect(n).toBe(0);
  fixture.querySelector("div")!.click();
  expect(n).toBe(1);
  fixture.querySelector("button")!.click();
  expect(n).toBe(1);
});

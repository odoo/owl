import { createBlock } from "../../src/blockdom";
import { multi, text } from "../../src/rendering/content";
import { signal } from "../../src";
import { renderToContent, waitScheduler } from "../helpers";

test("a multi-node range can move and leaves no nodes on removal", () => {
  const host = document.createElement("div");
  const sibling = host.appendChild(document.createElement("hr"));
  const first = text("foo"),
    last = text("bar");
  const content = multi([first, createBlock("<i/>")(), last]);
  content.mount(host, sibling);
  expect(host.innerHTML).toBe("foo<i></i>bar<hr>");
  expect(content.firstNode()).toBe(host.firstChild);
  expect(content.lastNode()).toBe(sibling.previousSibling);
  content.mount(host, null);
  expect(host.innerHTML).toBe("<hr>foo<i></i>bar");
  content.remove();
  expect(host.childNodes).toHaveLength(1);
  expect(host.firstChild).toBe(sibling);
});

test("a block can insert multiple children into one position", () => {
  const host = document.createElement("div");
  const block = createBlock("<section><block-child-0/><hr/></section>")();
  block.insert(0, multi([text("hello"), text("world")]));
  block.mount(host, null);
  expect(host.innerHTML).toBe("<section>helloworld<hr></section>");
});

test("independent roots update around an initially empty branch", async () => {
  const value = signal("a"),
    show = signal(false);
  const host = document.createElement("div");
  const content = renderToContent('<b t-out="value()"/><i t-if="show()"/><span>tail</span>', {
    value,
    show,
  });
  content.mount(host, null);
  const last = host.lastChild;
  expect(host.innerHTML).toBe("<b>a</b><span>tail</span>");
  value.set("b");
  show.set(true);
  await waitScheduler();
  expect(host.innerHTML).toBe("<b>b</b><i></i><span>tail</span>");
  expect(host.lastChild).toBe(last);
  content.remove();
  expect(host.childNodes).toHaveLength(0);
});

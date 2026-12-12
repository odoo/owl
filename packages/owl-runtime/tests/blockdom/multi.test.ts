import { insert, multi, text } from "../../src/rendering/content";
import { signal } from "../../src";
import { renderToContent, waitScheduler } from "../helpers";

test("a multi-node range can move and leaves no nodes on removal", () => {
  const host = document.createElement("div");
  const sibling = host.appendChild(document.createElement("hr"));
  const first = text("foo"),
    last = text("bar");
  const content = multi([first, document.createElement("i"), last]);
  content.mount(host, sibling);
  expect(host.innerHTML).toBe("foo<i></i>bar<hr>");
  expect(content.firstNode()).toBe(host.firstChild);
  expect(content.lastNode()).toBe(sibling.previousSibling);
  insert(content, host);
  expect(host.innerHTML).toBe("<hr>foo<i></i>bar");
  content.remove();
  expect(host.childNodes).toHaveLength(1);
  expect(host.firstChild).toBe(sibling);
});

test("a block can insert multiple children into one position", () => {
  const host = document.createElement("div");
  const block = renderToContent(
    '<section><t t-if="true">hello<t t-out="word"/></t><hr/></section>',
    { word: "world" }
  );
  insert(block, host);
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
  insert(content, host);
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

import { text } from "../../src/rendering/content";
import { renderToContent, waitScheduler } from "../helpers";
import { signal } from "../../src";

test("text inserts before a sibling, moves and detaches without a marker", () => {
  const host = document.createElement("section");
  const other = document.createElement("div");
  const sibling = host.appendChild(document.createElement("i"));
  const node = text("<b>hi</b>");
  node.mount(host, sibling);
  expect(host.innerHTML).toBe("&lt;b&gt;hi&lt;/b&gt;<i></i>");
  const initial = host.firstChild;
  node.mount(other, null);
  expect(host.firstChild).toBe(sibling);
  expect(other.firstChild).toBe(initial);
  node.remove();
  expect(other.childNodes).toHaveLength(0);
});

test.each([
  [false, "false"],
  [undefined, ""],
  [null, ""],
  [0, "0"],
  ["", ""],
] as const)("live text for %s", async (value, expected) => {
  const host = document.createElement("div");
  const current = signal<unknown>("before");
  const content = renderToContent('<t t-out="current()"/>', { current });
  content.mount(host, null);
  const initial = host.firstChild;
  current.set(value);
  await waitScheduler();
  expect(host.textContent).toBe(expected);
  if (value != null) expect(host.firstChild).toBe(initial);
  expect(host.childNodes).toHaveLength(1);
  current.set("after");
  await waitScheduler();
  expect(host.textContent).toBe("after");
});

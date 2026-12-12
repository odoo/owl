import { insert } from "../../src/rendering/content";
import { signal } from "../../src";
import { renderToContent, waitScheduler } from "../helpers";

test.each(["<t t-out='value()'/>", "<b t-out='value()'/>"])(
  "t-key resets %s only on a new key",
  async (body) => {
    const key = signal(1),
      value = signal("a");
    const host = document.createElement("section");
    const content = renderToContent(`<t t-key="key()">${body}</t>`, { key, value });
    insert(content, host);
    let first = host.firstChild;
    value.set("b");
    await waitScheduler();
    expect(host.textContent).toBe("b");
    expect(host.firstChild).toBe(first);
    for (const id of [2, 1]) {
      key.set(id);
      await waitScheduler();
      expect(host.firstChild).not.toBe(first);
      expect(host.textContent).toBe("b");
      first = host.firstChild;
    }
  }
);

test("a conditional range switches between text, a block and an empty position", async () => {
  const state = signal(0);
  const host = document.createElement("section");
  const content = renderToContent(
    '<t t-if="state() === 0">text</t><b t-elif="state() === 1">block</b><hr/>',
    {
      state,
    }
  );
  insert(content, host);
  const last = host.lastChild;
  for (const [k, html] of [
    [0, "text"],
    [1, "<b>block</b>"],
    [2, ""],
    [0, "text"],
  ] as const) {
    state.set(k);
    await waitScheduler();
    expect(host.innerHTML).toBe(html + "<hr>");
    expect(host.lastChild).toBe(last);
  }
});

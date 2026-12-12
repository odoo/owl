import { App, signal, xml } from "../../src";
import { makeTestFixture, waitScheduler } from "../helpers";

test("a ref publishes on insertion, survives updates and clears on removal", async () => {
  const events: HTMLElement[] = [];
  class Root {
    static template = xml`<div><span t-ref="this.ref" t-out="this.label()"/></div>`;
    label = signal("hey");
    ref = {
      add(el: HTMLElement) {
        expect(el.isConnected).toBe(true);
        events.push(el);
      },
      delete(el: HTMLElement) {
        expect(el.isConnected).toBe(false);
        events.push(el);
      },
    };
  }
  const host = makeTestFixture(),
    app = new App();
  const root = app.createRoot(Root);
  await root.prepare();
  expect(events).toEqual([]);
  const instance = await root.mount(host);
  const el = host.querySelector("span");
  expect(events).toEqual([el]);
  instance.label.set("updated");
  await waitScheduler();
  expect(events).toHaveLength(1);
  expect(el!.textContent).toBe("updated");
  app.destroy();
  expect(events).toHaveLength(2);
  expect(events[1]).toBe(el);
});

test("nested instances of a block publish child refs before their parent", async () => {
  const events: string[] = [];
  class Item {
    static template = xml`<p t-ref="this.ref"><t t-call-slot="default"/></p>`;
    ref = { add: (el: HTMLElement) => events.push(el.outerHTML), delete: () => {} };
  }
  class Root {
    static components = { Item };
    static template = xml`<Item>parent<Item>child</Item></Item>`;
  }
  const app = new App();
  await app.createRoot(Root).mount(makeTestFixture());
  expect(events).toEqual(["<p>child</p>", "<p>parent<p>child</p></p>"]);
  app.destroy();
});
